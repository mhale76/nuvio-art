#!/usr/bin/env python3
"""Rewrites ErsatzTV's XMLTV so the BBFC certificate survives into Dispatcharr.

ErsatzTV emits the certificate as two unlabelled <rating> elements: a country
code then the value. Dispatcharr keeps only the first, so TiviMate shows "gb",
or nothing, or a substituted US rating (Forrest Gump showed PG-13 against a
real BBFC 12). The <desc> element passes through untouched, so we prefix the
certificate there instead.

Serves:  /xmltv.xml   the rewritten guide
         /health      200 OK plus a one-line status

Deployed as the TrueNAS app "epg-rewrite" on port 8410. Dispatcharr EPG
source 16 points at it instead of ErsatzTV directly.
"""
import re, time, threading, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

SOURCE = "http://192.168.1.29:8409/iptv/xmltv.xml"
CACHE_SECONDS = 60
LISTEN_PORT = 8410
SEP = " \u00b7 "

_lock = threading.Lock()
_cache = {"at": 0.0, "body": b"", "count": 0, "error": None}

_country = re.compile(r"^[a-z]{2}$")
_prog = re.compile(r"<programme\b([^>]*)>([\s\S]*?)</programme>")
_rating = re.compile(r"<rating[^>]*>\s*<value>([^<]*)</value>\s*</rating>")
_date = re.compile(r"<date>(\d{4})</date>")
_cat = re.compile(r"<category[^>]*>([^<]*)</category>")
_desc = re.compile(r"(<desc[^>]*>)([\s\S]*?)(</desc>)")

SKIP = {"", "Not Rated", "NR", "Unrated"}


def certificate(body):
    """The real certificate, or None.

    Films carry two ratings: a country code then the value. TV episodes carry
    one (TV-PG, TV-14). Anything explicitly unrated is skipped.
    """
    vals = _rating.findall(body)
    if len(vals) >= 2 and _country.match(vals[0]):
        cert = vals[1]
    elif len(vals) == 1:
        cert = vals[0]
    else:
        return None
    return None if cert in SKIP else cert


def rewrite(xml):
    changed = [0]

    def fix(m):
        attrs, body = m.group(1), m.group(2)
        cert = certificate(body)
        if not cert:
            return m.group(0)
        bits = [cert]
        d = _date.search(body)
        if d:
            bits.append(d.group(1))
        cats = [c for c in _cat.findall(body) if c not in ("Movie", "Series")]
        if cats:
            bits.append(", ".join(cats[:3]))
        prefix = SEP.join(bits) + " \u2014 "

        def add(dm):
            inner = dm.group(2)
            if inner.startswith(cert + SEP) or inner.startswith(cert + " \u2014 "):
                return dm.group(0)
            changed[0] += 1
            return dm.group(1) + prefix + inner + dm.group(3)

        return "<programme" + attrs + ">" + _desc.sub(add, body, count=1) + "</programme>"

    return _prog.sub(fix, xml), changed[0]


def build():
    with urllib.request.urlopen(SOURCE, timeout=60) as r:
        xml = r.read().decode("utf-8", "replace")
    out, n = rewrite(xml)
    return out.encode("utf-8"), n


def cached():
    """Rebuild at most once a CACHE_SECONDS window.

    If the upstream is unreachable, keep serving the last good copy rather
    than returning nothing: a stale guide beats no guide.
    """
    with _lock:
        if time.time() - _cache["at"] < CACHE_SECONDS and _cache["body"]:
            return _cache["body"], None
    try:
        body, n = build()
    except Exception as e:
        with _lock:
            _cache["error"] = str(e)
            if _cache["body"]:
                return _cache["body"], str(e)
        return None, str(e)
    with _lock:
        _cache.update({"at": time.time(), "body": body, "count": n, "error": None})
    return body, None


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
        if path in ("/health", "/healthz"):
            body, err = cached()
            ok = body is not None
            msg = ("ok programmes_tagged=%d age=%ds"
                   % (_cache["count"], int(time.time() - _cache["at"]))
                   if ok else "error: %s" % err)
            self._send(200 if ok else 503, msg.encode(), "text/plain; charset=utf-8")
            return
        if path in ("/", "/xmltv.xml", "/iptv/xmltv.xml"):
            body, err = cached()
            if body is None:
                self._send(503, ("upstream unavailable: %s" % err).encode(),
                           "text/plain; charset=utf-8")
                return
            self._send(200, body, "application/xml; charset=utf-8")
            return
        self.send_response(404)
        self.send_header("Content-Length", "0")
        self.end_headers()


if __name__ == "__main__":
    ThreadingHTTPServer(("0.0.0.0", LISTEN_PORT), H).serve_forever()
