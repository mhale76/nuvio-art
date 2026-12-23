#!/usr/bin/env python3
"""Domain-aware health checks for the TV stack.

Container restart policies catch processes that die. Nothing here dies: it
keeps running and quietly stops doing its job. Every check below corresponds
to something that actually went wrong, not something that theoretically could.

  profiles_stuck    Dispatcharr 0.31.0 leaks connection slots. On 19 Dec both
                    Strong profiles read 1/1 with a single stream playing, so
                    the second TV was refused for six hours. Signature: a
                    profile at max while fewer streams are actually running.

  thin_channels     Removing Barfik's wrapper streams on 19 Dec left 337
                    channels with no fallback. ITV 1 then stalled with nothing
                    to switch to.

  epg_horizon       A stalled playout or a dead EPG source shows up as the
                    guide running out, usually noticed when the telly says
                    "No Information".

                    1.1.0: hours_ahead is the latest stop across the WHOLE
                    merged guide, so a source with a week of data hides one
                    that died. On 23 Dec the ErsatzTV source had not imported
                    since 21 Dec, its refresh_interval was 0, the Plex Shows
                    guide was empty on the telly, and this check reported 166
                    hours ahead and ok. Status was "success" throughout: that
                    field means the last import parsed, not that one happened.
                    So each active source is now also judged on how long ago
                    it actually landed.

  stale_streams     Renaming a Dispatcharr channel group orphaned 25 streams
                    against a 7-day deletion timer on 20 Dec.

  rewriter          epg-rewrite serving a guide with nothing tagged means the
                    certificate fix has silently stopped working.

Serves /health (one line, 200 or 503) and /report (full JSON) on port 8411.
Re-checks every CHECK_INTERVAL seconds.

Settings come from the environment, so no credentials live in this file:
  DISPATCHARR_URL   default http://192.168.1.29:9191
  DISPATCHARR_USER  required for the Dispatcharr checks
  DISPATCHARR_PASS  required for the Dispatcharr checks
  REWRITER_URL      default http://192.168.1.29:8410
  IGNORE_EPG_SOURCES comma-separated source names that are idle by design
  CHECK_INTERVAL    seconds, default 900
"""
import json, os, re, threading, time, urllib.error, urllib.request
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

DISPATCHARR = os.environ.get("DISPATCHARR_URL", "http://192.168.1.29:9191").rstrip("/")
USER = os.environ.get("DISPATCHARR_USER", "")
PASS = os.environ.get("DISPATCHARR_PASS", "")
REWRITER = os.environ.get("REWRITER_URL", "http://192.168.1.29:8410").rstrip("/")
INTERVAL = int(os.environ.get("CHECK_INTERVAL", "900"))
LISTEN_PORT = 8411
REPORT_PATH = "/data/report.json"

HORIZON_WARN_HOURS = 6   # guide data ahead of now
# Sources that are idle by design and must not be reported as faults.
# "Dummy (4K intl)" carries no programmes at all; epg-freshness.py already
# ignores the same source (noted 18 Nov).
IGNORE_SOURCES = {n.strip() for n in
                  os.environ.get("IGNORE_EPG_SOURCES", "Dummy (4K intl)").split(",") if n.strip()}

_lock = threading.Lock()
_report = {"at": None, "ok": None, "checks": {}}


def _get(url, headers=None, timeout=30):
    req = urllib.request.Request(url, headers=headers or {})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def _items(parsed):
    """Some Dispatcharr endpoints paginate, some return a bare list."""
    if isinstance(parsed, dict):
        return parsed.get("results", parsed)
    return parsed


def _post(url, payload, headers=None, timeout=30):
    data = json.dumps(payload).encode()
    h = {"Content-Type": "application/json"}
    h.update(headers or {})
    req = urllib.request.Request(url, data=data, headers=h, method="POST")
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def token():
    if not USER or not PASS:
        raise RuntimeError("DISPATCHARR_USER / DISPATCHARR_PASS not set")
    body = _post(DISPATCHARR + "/api/accounts/token/", {"username": USER, "password": PASS})
    return json.loads(body)["access"]


def check_profiles(tok):
    """A profile reporting full while fewer streams are actually running."""
    h = {"Authorization": "Bearer " + tok}
    status = json.loads(_get(DISPATCHARR + "/proxy/ts/status", h) or b"{}")
    live = []

    def walk(o):
        if isinstance(o, dict):
            if o.get("stream_id") or o.get("m3u_profile_id"):
                live.append(o.get("m3u_profile_id"))
            for v in o.values():
                walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)

    walk(status)
    in_use = {}
    for p in live:
        if p is not None:
            in_use[p] = in_use.get(p, 0) + 1

    accounts = _items(json.loads(_get(DISPATCHARR + "/api/m3u/accounts/", h)))
    stuck = []
    for a in accounts:
        if not a.get("is_active"):
            continue
        profs = _items(json.loads(_get("%s/api/m3u/accounts/%s/profiles/" % (DISPATCHARR, a["id"]), h)))
        for p in profs:
            if not p.get("is_active"):
                continue
            mx = p.get("max_streams") or 0
            if mx and in_use.get(p["id"], 0) >= mx and in_use.get(p["id"], 0) == 0:
                stuck.append({"account": a.get("name"), "profile": p.get("name"),
                              "max": mx, "actually_streaming": 0})
    return {"ok": not stuck, "streams_live": len([p for p in live if p is not None]),
            "stuck": stuck,
            "note": "a profile counted full with nothing playing means a leaked slot; restart Dispatcharr"}


def check_channels(tok):
    h = {"Authorization": "Bearer " + tok}
    chans = _items(json.loads(_get(DISPATCHARR + "/api/channels/channels/?page_size=1000", h)))
    depth = {}
    empty = []
    for c in chans:
        n = len(c.get("streams") or [])
        depth[n] = depth.get(n, 0) + 1
        if n == 0:
            empty.append(c.get("channel_number"))
    thin = depth.get(1, 0)
    return {"ok": not empty,
            "total": len(chans), "by_stream_count": depth,
            "single_stream": thin, "empty": sorted(x for x in empty if x is not None),
            "note": "single_stream is informational: those channels have no fallback. "
                    "Only an empty stack is treated as a fault, because it cannot play at all."}


def check_epg(tok):
    h = {"Authorization": "Bearer " + tok}
    xml = _get(DISPATCHARR + "/output/epg").decode("utf-8", "replace")
    stops = re.findall(r'stop="(\d{14})', xml)
    now = datetime.now(timezone.utc)
    latest = None
    for s in stops:
        try:
            d = datetime.strptime(s, "%Y%m%d%H%M%S").replace(tzinfo=timezone.utc)
        except ValueError:
            continue
        if latest is None or d > latest:
            latest = d
    hours = round((latest - now).total_seconds() / 3600, 1) if latest else -1
    srcs = _items(json.loads(_get(DISPATCHARR + "/api/epg/sources/", h)))
    active = [s for s in srcs
              if s.get("is_active", True) and s.get("name") not in IGNORE_SOURCES]
    bad = [{"name": s.get("name"), "status": s.get("status")}
           for s in active if s.get("status") not in ("success", None)]
    stale = []
    for s in active:
        up = s.get("updated_at")
        iv = s.get("refresh_interval") or 0
        # An interval of 0 means nothing auto-refreshes this source. Some are
        # driven from elsewhere (Provider EPG rides the Xtream sync), so 0 is
        # not a fault by itself; judge every source on when it last landed.
        # The floor is 26 hours, not 48: ErsatzTV builds only two days of
        # playout ahead, so a source fed from it runs the guide dry well
        # inside two days. On 23 Dec the gap was 47 hours and the telly was
        # already showing "No Information", which a 48-hour limit would miss.
        limit = max(2 * iv, 26)
        if not up:
            stale.append({"name": s.get("name"), "age_hours": None,
                          "limit_hours": limit, "refresh_interval": iv,
                          "why": "never imported"})
            continue
        try:
            t = datetime.strptime(up[:19], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=timezone.utc)
        except ValueError:
            continue
        age = round((now - t).total_seconds() / 3600, 1)
        if age > limit:
            stale.append({"name": s.get("name"), "age_hours": age,
                          "limit_hours": limit, "refresh_interval": iv,
                          "why": "no import within twice its refresh interval"})
    return {"ok": hours >= HORIZON_WARN_HOURS and not bad and not stale,
            "hours_ahead": hours, "programmes": len(stops),
            "failing_sources": bad, "stale_sources": stale,
            "note": "hours_ahead is the whole merged guide, so one healthy source "
                    "hides a dead one; stale_sources is the check that catches that"}


def check_stale(tok):
    h = {"Authorization": "Bearer " + tok}
    accounts = _items(json.loads(_get(DISPATCHARR + "/api/m3u/accounts/", h)))
    stale = []
    for a in accounts:
        for g in a.get("channel_groups") or []:
            if g.get("is_stale") and (g.get("stream_count") or 0) > 0:
                stale.append({"account": a.get("name"), "group": g.get("channel_group"),
                              "streams": g.get("stream_count"),
                              "deleted_after_days": a.get("stale_stream_days")})
    return {"ok": not stale, "stale_groups": stale,
            "note": "stale streams are deleted after the account's stale_stream_days"}


def check_rewriter():
    try:
        txt = _get(REWRITER + "/health", timeout=20).decode()
    except Exception as e:
        return {"ok": False, "error": str(e), "note": "epg-rewrite is not answering"}
    m = re.search(r"programmes_tagged=(\d+)", txt)
    n = int(m.group(1)) if m else 0
    return {"ok": txt.startswith("ok") and n > 0, "status": txt.strip()[:80], "tagged": n,
            "note": "zero tagged means the certificate fix has stopped working"}


def run_checks():
    checks = {}
    checks["rewriter"] = check_rewriter()
    try:
        tok = token()
    except Exception as e:
        checks["dispatcharr"] = {"ok": False, "error": str(e)}
        return checks
    for name, fn in (("profiles_stuck", check_profiles), ("thin_channels", check_channels),
                     ("epg_horizon", check_epg), ("stale_streams", check_stale)):
        try:
            checks[name] = fn(tok)
        except Exception as e:
            checks[name] = {"ok": False, "error": "%s: %s" % (type(e).__name__, e)}
    return checks


def cycle():
    while True:
        checks = run_checks()
        ok = all(c.get("ok") for c in checks.values())
        rep = {"at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
               "ok": ok, "failing": [k for k, v in checks.items() if not v.get("ok")],
               "checks": checks}
        with _lock:
            _report.clear()
            _report.update(rep)
        try:
            with open(REPORT_PATH, "w") as f:
                json.dump(rep, f, indent=1)
        except OSError:
            pass
        time.sleep(INTERVAL)


class H(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def _send(self, code, data, ctype):
        self.send_response(code)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        path = self.path.split("?")[0]
        with _lock:
            rep = dict(_report)
        if path == "/report":
            self._send(200, json.dumps(rep, indent=1).encode(), "application/json; charset=utf-8")
            return
        if path in ("/", "/health", "/healthz"):
            if rep.get("at") is None:
                self._send(503, b"starting", "text/plain; charset=utf-8")
                return
            failing = rep.get("failing") or []
            msg = "ok checked=%s" % rep["at"] if not failing else "FAIL %s" % ",".join(failing)
            self._send(200 if not failing else 503, msg.encode(), "text/plain; charset=utf-8")
            return
        self.send_response(404)
        self.send_header("Content-Length", "0")
        self.end_headers()


if __name__ == "__main__":
    threading.Thread(target=cycle, daemon=True).start()
    ThreadingHTTPServer(("0.0.0.0", LISTEN_PORT), H).serve_forever()
