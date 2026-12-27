#!/usr/bin/env node
/* Home TV: a small web client for the Dispatcharr channel line-up.

   Stage 1. Proves three things: the real channels and guide load, a channel
   plays in an ordinary phone or laptop browser, and it plays with sound.

   What it does
     1. Reads the playlist and guide that Dispatcharr already publishes
        (/output/m3u and /output/epg, no login needed) and keeps them in memory.
     2. Serves the pages in ./public.
     3. Plays a channel by pulling it from Dispatcharr and repackaging it as
        HLS with AAC stereo sound, which every browser can play. The picture
        is copied untouched, only the sound is converted, so the NAS does
        very little work. Because the stream still comes through Dispatcharr,
        its connection counting stays correct.

   A session is shared by everyone watching the same channel and is stopped
   as soon as nobody is asking for it.

   Settings come from the environment:
     DISPATCHARR_URL   default http://192.168.1.29:9191
     PORT              default 8412
     REFRESH_MINUTES   how often to re-read playlist and guide, default 30
     MAX_SESSIONS      channels playing at once through this app, default 3
     WORK_DIR          where HLS segments are written, default <tmp>/home-tv
     FFMPEG            ffmpeg binary, default "ffmpeg"
     TMDB_KEY          optional. A TMDB API key (v3) or read access token (v4).
                       With it, programme pages gain cast, artwork and episodes
     CACHE_FILE        where TMDB answers are kept, default /data/tmdb-cache.json

   Routes
     /health                 one JSON line: version, counts, guide horizon
     /api/channels           channels with what is on now and next
     /api/guide?start=&hours=   guide window for every channel
     /api/channel/<id>       one channel with its next 24 hours in detail
     /api/play/<id>?c=<client>   start (or join) playback, returns the HLS url
     /api/stop?s=<session>&c=<client>   leave playback
     /hls/<session>/<client>/<file>     playlist and segments
     /logo/<id>              channel logo, fetched once and cached
     /api/programme?ch=<id>&s=<start>   one programme: guide data, other showings,
                             and TMDB details when a key is set and the title matches
     /api/season?id=<tmdb id>&n=<season>   episode list for a series
*/
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');

const VERSION = '0.4.1';
const DISPATCHARR = (process.env.DISPATCHARR_URL || 'http://192.168.1.29:9191').replace(/\/$/, '');
const PORT = parseInt(process.env.PORT || '8412', 10);
const REFRESH_MS = parseInt(process.env.REFRESH_MINUTES || '30', 10) * 60000;
const MAX_SESSIONS = parseInt(process.env.MAX_SESSIONS || '3', 10);
const WORK = process.env.WORK_DIR || path.join(os.tmpdir(), 'home-tv');
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const PUBLIC = path.join(__dirname, 'public');
const IDLE_MS = 25000;        // a viewer who has not asked for anything this long has gone
const START_TIMEOUT_MS = 20000;
const KEEP_PAST_MS = 6 * 3600000;
const TMDB_KEY = (process.env.TMDB_KEY || '').trim();
const TMDB = (process.env.TMDB_URL || 'https://api.themoviedb.org/3').replace(/\/$/, '');
const TMDB_IMG = process.env.TMDB_IMG || 'https://image.tmdb.org/t/p/';
const CACHE_FILE = process.env.CACHE_FILE || '/data/tmdb-cache.json';
const TMDB_TTL_MS = 7 * 86400000;

const state = { channels: [], byId: new Map(), guide: new Map(), programmes: 0,
  refreshedAt: null, error: null, horizon: null };
const sessions = new Map();   // channel id -> session
const logos = new Map();      // channel id -> {type, body}
const titles = new Map();     // normalised title -> [{c: channel, p: programme}]
const tmdbCache = new Map();  // lookup key -> {at, body}
const tmdbState = { ok: null, error: TMDB_KEY ? null : 'key not set', dirty: false };

function log() { console.log(new Date().toISOString(), ...arguments); }

// ---------- playlist and guide ----------

function unxml(s) {
  return s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (m, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&');
}

function parseM3U(text) {
  const out = [];
  let cur = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('#EXTINF')) {
      const attrs = {};
      line.replace(/([\w-]+)="([^"]*)"/g, (m, k, v) => { attrs[k] = v; return m; });
      cur = { attrs, name: line.slice(line.lastIndexOf(',') + 1).trim() };
    } else if (cur && line && !line.startsWith('#')) {
      const m = line.match(/([0-9a-f]{8}-[0-9a-f-]{27})/i);
      const id = m ? m[1].toLowerCase() : crypto.createHash('sha1').update(line).digest('hex').slice(0, 16);
      out.push({ id, url: line, name: cur.attrs['tvg-name'] || cur.name,
        num: parseFloat(cur.attrs['tvg-chno']) || null, tvg: cur.attrs['tvg-id'] || '',
        group: cur.attrs['group-title'] || '', logo: cur.attrs['tvg-logo'] || '' });
      cur = null;
    }
  }
  out.sort((a, b) => (a.num === null) - (b.num === null) || a.num - b.num || a.name.localeCompare(b.name));
  return out;
}

function xmltvTime(s) {
  const m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)?\s*([+-]\d{4})?/.exec(s || '');
  if (!m) return NaN;
  let t = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0));
  if (m[7]) {
    const sign = m[7][0] === '-' ? -1 : 1;
    t -= sign * (parseInt(m[7].slice(1, 3), 10) * 60 + parseInt(m[7].slice(3), 10)) * 60000;
  }
  return t;
}

function tag(body, name) {
  const m = new RegExp('<' + name + '\\b[^>]*>([\\s\\S]*?)</' + name + '>').exec(body);
  return m ? unxml(m[1].trim()) : '';
}

function episode(body) {
  let m = /<episode-num[^>]*system="onscreen"[^>]*>([^<]*)</.exec(body);
  if (m && m[1].trim()) return m[1].trim();
  m = /<episode-num[^>]*system="xmltv_ns"[^>]*>\s*(\d*)[^.]*\.\s*(\d*)/.exec(body);
  if (m && (m[1] || m[2])) {
    return (m[1] !== '' ? 'S' + (+m[1] + 1) : '') + (m[2] !== '' ? 'E' + (+m[2] + 1) : '');
  }
  return '';
}

function parseEPG(xml) {
  const guide = new Map();
  const cutoff = Date.now() - KEEP_PAST_MS;
  const re = /<programme\b([^>]*)>([\s\S]*?)<\/programme>/g;
  let m, count = 0, horizon = 0;
  while ((m = re.exec(xml))) {
    const head = m[1], body = m[2];
    const ch = (/channel="([^"]*)"/.exec(head) || [])[1];
    const s = xmltvTime((/start="([^"]*)"/.exec(head) || [])[1]);
    const e = xmltvTime((/stop="([^"]*)"/.exec(head) || [])[1]);
    if (!ch || isNaN(s) || isNaN(e) || e < cutoff) continue;
    const p = { s, e, t: tag(body, 'title') };
    const st = tag(body, 'sub-title'); if (st) p.st = st;
    const d = tag(body, 'desc'); if (d) p.d = d;
    const c = tag(body, 'category'); if (c) p.c = c;
    const y = tag(body, 'date'); if (y) p.y = y.slice(0, 4);
    const ep = episode(body); if (ep) p.ep = ep;
    const ic = /<icon[^>]*src="([^"]*)"/.exec(body); if (ic) p.i = unxml(ic[1]);
    const key = unxml(ch);
    if (!guide.has(key)) guide.set(key, []);
    guide.get(key).push(p);
    count++;
    if (e > horizon) horizon = e;
  }
  for (const list of guide.values()) list.sort((a, b) => a.s - b.s);
  return { guide, count, horizon };
}

async function refresh() {
  try {
    const [m3u, epg] = await Promise.all([
      fetch(DISPATCHARR + '/output/m3u').then((r) => { if (!r.ok) throw new Error('playlist ' + r.status); return r.text(); }),
      fetch(DISPATCHARR + '/output/epg').then((r) => { if (!r.ok) throw new Error('guide ' + r.status); return r.text(); })
    ]);
    const channels = parseM3U(m3u);
    if (!channels.length) throw new Error('playlist came back empty');
    const g = parseEPG(epg);
    state.channels = channels;
    state.byId = new Map(channels.map((c) => [c.id, c]));
    state.guide = g.guide; state.programmes = g.count; state.horizon = g.horizon || null;
    titles.clear();
    for (const c of channels) {
      for (const pr of g.guide.get(c.tvg) || []) {
        const k = norm(pr.t);
        if (!k) continue;
        if (!titles.has(k)) titles.set(k, []);
        titles.get(k).push({ c, p: pr });
      }
    }
    state.refreshedAt = Date.now(); state.error = null;
    log('refreshed:', channels.length, 'channels,', g.count, 'programmes');
  } catch (err) {
    state.error = String(err.message || err);   // keep serving the last good copy
    log('refresh failed:', state.error);
  }
}

function progsFor(ch) { return state.guide.get(ch.tvg) || []; }

function nowNext(ch, now) {
  const list = progsFor(ch);
  let lo = 0, hi = list.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (list[mid].e <= now) lo = mid + 1; else hi = mid; }
  const cur = list[lo] && list[lo].s <= now ? list[lo] : null;
  const next = cur ? list[lo + 1] : list[lo];
  return { cur, next: next || null };
}

const brief = (p) => p && { s: p.s, e: p.e, t: p.t };

// ---------- programme details ----------

function cleanTitle(t) {
  return String(t || '').replace(/^(new|live|brand new)\s*[:\-]\s*/i, '')
    .replace(/\s*\((\d{4}|new|repeat|hd)\)\s*$/i, '').replace(/\s+/g, ' ').trim();
}
function norm(t) {
  return cleanTitle(t).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
}
function parseEp(ep) {
  const m = /S\s*(\d+)\s*[ ,.:-]*\s*E(?:p)?\s*(\d+)/i.exec(ep || '');
  return m ? { s: +m[1], e: +m[2] } : null;
}
// Film, series, or not sure. Only used to choose which TMDB search to run.
function guessKind(p, ch) {
  if (p.ep || p.st) return 'tv';
  const mins = (p.e - p.s) / 60000;
  if (/movie|film/i.test(p.c || '') || /movie|cinema|film/i.test(ch.group || '')) return mins >= 60 ? 'movie' : null;
  if (p.y && mins >= 75) return 'movie';
  return null;
}

async function tmdbGet(pathq) {
  if (!TMDB_KEY) return null;
  const bearer = TMDB_KEY.length > 40;
  const url = TMDB + pathq + (bearer ? '' : (pathq.includes('?') ? '&' : '?') + 'api_key=' + encodeURIComponent(TMDB_KEY));
  const headers = { Accept: 'application/json' };
  if (bearer) headers.Authorization = 'Bearer ' + TMDB_KEY;
  try {
    const r = await fetch(url, { headers, signal: AbortSignal.timeout(8000) });
    if (r.status === 401) { tmdbState.ok = false; tmdbState.error = 'key rejected'; return undefined; }
    if (r.status === 404) return null;
    if (!r.ok) { tmdbState.error = 'TMDB answered ' + r.status; return undefined; }
    tmdbState.ok = true; tmdbState.error = null;
    return await r.json();
  } catch (e) { tmdbState.error = 'TMDB could not be reached'; return undefined; }
}
// Cached wrapper. A miss (null) is cached too; a failure (undefined) is not.
async function cached(key, make) {
  const hit = tmdbCache.get(key);
  if (hit && Date.now() - hit.at < TMDB_TTL_MS) return hit.body;
  const body = await make();
  if (body === undefined) return null;
  tmdbCache.set(key, { at: Date.now(), body }); tmdbState.dirty = true;
  if (tmdbCache.size > 4000) tmdbCache.delete(tmdbCache.keys().next().value);
  return body;
}
const yearOf = (d) => (d ? String(d).slice(0, 4) : '');

function pickResult(results, title, kind, year, mins) {
  const want = norm(title);
  const ok = (results || []).filter((r) => {
    const mt = r.media_type || kind;
    if (mt !== 'movie' && mt !== 'tv') return false;
    return [r.title, r.name, r.original_title, r.original_name].some((x) => x && norm(x) === want);
  }).map((r) => Object.assign({ mt: r.media_type || kind }, r));
  if (!ok.length) return null;
  if (year) {
    const y = ok.find((r) => r.mt === 'movie' && Math.abs(+yearOf(r.release_date) - +year) <= 1);
    if (y) return y;
  }
  if (!kind) {
    const prefer = mins >= 70 ? 'movie' : 'tv';
    const pr = ok.find((r) => r.mt === prefer);
    if (pr) return pr;
  }
  return ok[0];
}

function shapeMovie(d) {
  const gb = ((d.release_dates || {}).results || []).find((x) => x.iso_3166_1 === 'GB');
  const cert = gb ? (gb.release_dates.find((x) => x.certification) || {}).certification || '' : '';
  const crew = (d.credits || {}).crew || [];
  return { kind: 'movie', id: d.id, title: d.title, year: yearOf(d.release_date), runtime: d.runtime || 0,
    genres: (d.genres || []).map((g) => g.name).slice(0, 3), rating: d.vote_count > 20 ? Math.round(d.vote_average * 10) / 10 : 0,
    overview: d.overview || '', backdrop: d.backdrop_path || '', poster: d.poster_path || '', cert,
    by: crew.filter((c) => c.job === 'Director').map((c) => c.name).slice(0, 2),
    cast: ((d.credits || {}).cast || []).slice(0, 10).map((c) => ({ n: c.name, r: c.character || '', p: c.profile_path || '' })) };
}
function shapeTv(d) {
  const gb = ((d.content_ratings || {}).results || []).find((x) => x.iso_3166_1 === 'GB');
  const first = yearOf(d.first_air_date), last = yearOf(d.last_air_date);
  const ended = /ended|canceled|cancelled/i.test(d.status || '');
  return { kind: 'tv', id: d.id, title: d.name, year: first, years: first ? (ended && last && last !== first ? first + ' to ' + last : first) : '',
    seasons: (d.seasons || []).filter((x) => x.season_number > 0).map((x) => ({ n: x.season_number, count: x.episode_count })),
    genres: (d.genres || []).map((g) => g.name).slice(0, 3), rating: d.vote_count > 20 ? Math.round(d.vote_average * 10) / 10 : 0,
    overview: d.overview || '', backdrop: d.backdrop_path || '', poster: d.poster_path || '', cert: gb ? gb.rating || '' : '',
    by: (d.created_by || []).map((c) => c.name).slice(0, 2),
    cast: ((d.aggregate_credits || {}).cast || []).slice(0, 10).map((c) => ({ n: c.name, r: ((c.roles || [])[0] || {}).character || '', p: c.profile_path || '' })) };
}

async function lookup(p, ch) {
  if (!TMDB_KEY) return null;
  const title = cleanTitle(p.t), kind = guessKind(p, ch), mins = (p.e - p.s) / 60000;
  if (norm(title).length < 2) return null;
  const key = 'find|' + (kind || 'any') + '|' + norm(title) + '|' + (kind === 'tv' ? '' : p.y || '');
  const found = await cached(key, async () => {
    const q = encodeURIComponent(title);
    let res;
    if (kind === 'movie') res = await tmdbGet('/search/movie?language=en-GB&query=' + q + (p.y ? '&year=' + p.y : ''));
    else if (kind === 'tv') res = await tmdbGet('/search/tv?language=en-GB&query=' + q);
    else res = await tmdbGet('/search/multi?language=en-GB&query=' + q);
    if (res === undefined) return undefined;
    let hit = pickResult(res && res.results, title, kind, p.y, mins);
    if (!hit && kind === 'movie' && p.y) {      // guide year can be wrong: try without it
      const again = await tmdbGet('/search/movie?language=en-GB&query=' + q);
      hit = pickResult(again && again.results, title, kind, '', mins);
    }
    return hit ? { mt: hit.mt, id: hit.id } : null;
  });
  if (!found) return null;
  return cached(found.mt + '|' + found.id, async () => {
    const d = found.mt === 'movie'
      ? await tmdbGet('/movie/' + found.id + '?language=en-GB&append_to_response=credits,release_dates')
      : await tmdbGet('/tv/' + found.id + '?language=en-GB&append_to_response=aggregate_credits,content_ratings');
    if (!d) return d;
    return found.mt === 'movie' ? shapeMovie(d) : shapeTv(d);
  });
}
function season(id, n) {
  return cached('season|' + id + '|' + n, async () => {
    const d = await tmdbGet('/tv/' + id + '/season/' + n + '?language=en-GB');
    if (!d) return d;
    return { n: d.season_number, episodes: (d.episodes || []).map((e) => ({ n: e.episode_number, name: e.name || '',
      air: e.air_date || '', still: e.still_path || '', o: e.overview || '', rt: e.runtime || 0 })) };
  });
}

function loadCache() {
  try {
    for (const [k, v] of JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'))) tmdbCache.set(k, v);
    log('TMDB cache loaded:', tmdbCache.size);
  } catch (e) { /* no cache yet */ }
}
setInterval(() => {
  if (!tmdbState.dirty) return;
  tmdbState.dirty = false;
  fs.writeFile(CACHE_FILE, JSON.stringify([...tmdbCache]), (err) => { if (err) log('TMDB cache not saved:', err.code || err.message); });
}, 120000).unref();

// ---------- playback ----------

function endSession(sess, why) {
  if (sessions.get(sess.ch) === sess) sessions.delete(sess.ch);
  try { sess.proc.kill('SIGKILL'); } catch (e) { /* already gone */ }
  fs.rm(sess.dir, { recursive: true, force: true }, () => {});
  log('stopped', sess.ch, why);
}

function startSession(ch) {
  const sid = crypto.randomBytes(8).toString('hex');
  const dir = path.join(WORK, sid);
  fs.mkdirSync(dir, { recursive: true });
  const args = ['-hide_banner', '-loglevel', 'warning', '-fflags', '+genpts+discardcorrupt',
    '-i', ch.url, '-map', '0:v:0', '-map', '0:a:0?', '-c:v', 'copy',
    '-c:a', 'aac', '-ac', '2', '-b:a', '160k',
    '-f', 'hls', '-hls_time', '2', '-hls_list_size', '8',
    '-hls_flags', 'delete_segments+independent_segments+omit_endlist',
    '-hls_segment_type', 'fmp4', '-hls_fmp4_init_filename', 'init.mp4',
    '-hls_segment_filename', path.join(dir, 's%05d.m4s'), path.join(dir, 'index.m3u8')];
  const proc = spawn(FFMPEG, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  const sess = { sid, ch: ch.id, dir, proc, viewers: new Map(), startedAt: Date.now(), exited: false, lastErr: '' };
  proc.stderr.on('data', (b) => { sess.lastErr = (sess.lastErr + b).slice(-400); });
  proc.on('error', (e) => { sess.exited = true; sess.lastErr = String(e.message); });
  proc.on('exit', () => { sess.exited = true; if (sessions.get(ch.id) === sess) endSession(sess, 'source ended'); });
  sessions.set(ch.id, sess);
  log('started', ch.id, sid);
  return sess;
}

function waitReady(sess) {
  const playlist = path.join(sess.dir, 'index.m3u8');
  return new Promise((resolve) => {
    const tick = () => {
      if (fs.existsSync(playlist)) return resolve(true);
      if (sess.exited || Date.now() - sess.startedAt > START_TIMEOUT_MS) return resolve(false);
      setTimeout(tick, 250);
    };
    tick();
  });
}

setInterval(() => {
  const now = Date.now();
  for (const sess of [...sessions.values()]) {
    for (const [c, seen] of sess.viewers) if (now - seen > IDLE_MS) sess.viewers.delete(c);
    if (!sess.viewers.size && now - sess.startedAt > IDLE_MS) endSession(sess, 'nobody watching');
  }
}, 5000).unref();

// ---------- http ----------

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.m3u8': 'application/vnd.apple.mpegurl', '.m4s': 'video/iso.segment', '.mp4': 'video/mp4',
  '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json' };

function send(res, code, body, type, extra) {
  const h = Object.assign({ 'Content-Type': type || 'application/json', 'Cache-Control': 'no-store' }, extra || {});
  res.writeHead(code, h);
  res.end(body);
}
const json = (res, code, obj) => send(res, code, JSON.stringify(obj));

function sendFile(res, file, cache) {
  fs.readFile(file, (err, buf) => {
    if (err) return send(res, 404, 'not found', 'text/plain');
    send(res, 200, buf, TYPES[path.extname(file)] || 'application/octet-stream',
      { 'Cache-Control': cache || 'no-store' });
  });
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;
  const now = Date.now();

  if (p === '/health') {
    const ahead = state.horizon ? Math.round((state.horizon - now) / 360000) / 10 : null;
    return json(res, state.channels.length ? 200 : 503, { version: VERSION, channels: state.channels.length,
      programmes: state.programmes, guide_hours_ahead: ahead, refreshed_at: state.refreshedAt,
      playing: sessions.size, error: state.error,
      tmdb: !TMDB_KEY ? 'key not set' : tmdbState.ok ? 'connected' : tmdbState.error || 'not checked yet' });
  }

  if (p === '/api/channels') {
    return json(res, 200, { now, channels: state.channels.map((c) => {
      const nn = nowNext(c, now);
      return { id: c.id, num: c.num, name: c.name, group: c.group, logo: !!c.logo,
        now: brief(nn.cur), next: brief(nn.next) };
    }) });
  }

  if (p === '/api/guide') {
    const start = parseInt(url.searchParams.get('start'), 10) || now;
    const hours = Math.min(parseFloat(url.searchParams.get('hours')) || 6, 24);
    const end = start + hours * 3600000;
    return json(res, 200, { start, end, channels: state.channels.map((c) => ({ id: c.id,
      progs: progsFor(c).filter((x) => x.e > start && x.s < end).map(brief) })) });
  }

  let m = /^\/api\/channel\/([\w-]+)$/.exec(p);
  if (m) {
    const c = state.byId.get(m[1]);
    if (!c) return json(res, 404, { error: 'unknown channel' });
    const list = progsFor(c).filter((x) => x.e > now && x.s < now + 24 * 3600000);
    return json(res, 200, { now, id: c.id, num: c.num, name: c.name, group: c.group, logo: !!c.logo, progs: list });
  }

  if (p === '/api/programme') {
    const c = state.byId.get(url.searchParams.get('ch'));
    const start = parseInt(url.searchParams.get('s'), 10);
    const pr = c && progsFor(c).find((x) => x.s === start);
    if (!pr) return json(res, 404, { error: 'unknown programme' });
    const t = await lookup(pr, c);
    const ep = parseEp(pr.ep);
    const shows = (titles.get(norm(pr.t)) || []).filter((x) => x.p.e > now && !(x.c === c && x.p === pr))
      .sort((a, b) => a.p.s - b.p.s).slice(0, 40)
      .map((x) => ({ ch: x.c.id, num: x.c.num, name: x.c.name, s: x.p.s, e: x.p.e, ep: x.p.ep || '', st: x.p.st || '' }));
    let eps = null;
    if (t && t.kind === 'tv') eps = await season(t.id, ep ? ep.s : (t.seasons[0] || { n: 1 }).n);
    return json(res, 200, { now, img: TMDB_IMG, channel: { id: c.id, num: c.num, name: c.name }, prog: pr,
      ep, tmdb: t, season: eps, showings: shows, tmdbStatus: !TMDB_KEY ? 'key not set' : tmdbState.error || 'ok' });
  }

  if (p === '/api/season') {
    const id = parseInt(url.searchParams.get('id'), 10), n = parseInt(url.searchParams.get('n'), 10);
    if (!id || isNaN(n)) return json(res, 404, { error: 'unknown season' });
    return json(res, 200, { season: await season(id, n) });
  }

  m = /^\/api\/play\/([\w-]+)$/.exec(p);
  if (m) {
    const c = state.byId.get(m[1]);
    const client = (url.searchParams.get('c') || '').replace(/[^\w-]/g, '').slice(0, 40);
    if (!c || !client) return json(res, 404, { error: 'unknown channel' });
    // One client watches one channel: joining a new one leaves the old one
    // straight away, so a quick channel change never holds two connections.
    for (const other of [...sessions.values()]) {
      if (other.ch !== c.id && other.viewers.delete(client) && !other.viewers.size) endSession(other, 'viewer changed channel');
    }
    let sess = sessions.get(c.id);
    if (!sess) {
      if (sessions.size >= MAX_SESSIONS) return json(res, 503, { error: 'busy', detail: 'too many channels playing through Home TV' });
      sess = startSession(c);
    }
    sess.viewers.set(client, Date.now());
    const ok = await waitReady(sess);
    if (!ok) {
      const detail = sess.lastErr.split('\n').filter(Boolean).pop() || 'no picture arrived';
      if (sessions.get(c.id) === sess) endSession(sess, 'did not start');
      return json(res, 503, { error: 'unavailable', detail });
    }
    return json(res, 200, { session: sess.sid, url: '/hls/' + sess.sid + '/' + client + '/index.m3u8' });
  }

  if (p === '/api/stop') {
    const sid = url.searchParams.get('s'), client = url.searchParams.get('c');
    for (const sess of [...sessions.values()]) {
      if (sess.sid !== sid) continue;
      sess.viewers.delete(client);
      if (!sess.viewers.size) endSession(sess, 'viewer left');
    }
    return json(res, 200, { ok: true });
  }

  m = /^\/hls\/([0-9a-f]{16})\/([\w-]{1,40})\/([\w.]+)$/.exec(p);
  if (m) {
    const sess = [...sessions.values()].find((s) => s.sid === m[1]);
    if (!sess) return send(res, 404, 'session ended', 'text/plain');
    sess.viewers.set(m[2], Date.now());
    return sendFile(res, path.join(sess.dir, path.basename(m[3])));
  }

  m = /^\/logo\/([\w-]+)$/.exec(p);
  if (m) {
    const c = state.byId.get(m[1]);
    if (!c || !c.logo) return send(res, 404, '', 'text/plain');
    if (!logos.has(c.id)) {
      try {
        const r = await fetch(new URL(c.logo, DISPATCHARR + '/'));
        if (!r.ok) throw new Error(String(r.status));
        logos.set(c.id, { type: r.headers.get('content-type') || 'image/png', body: Buffer.from(await r.arrayBuffer()) });
      } catch (e) { logos.set(c.id, null); }
    }
    const l = logos.get(c.id);
    if (!l) return send(res, 404, '', 'text/plain');
    return send(res, 200, l.body, l.type, { 'Cache-Control': 'public, max-age=86400' });
  }

  // pages
  const rel = p === '/' ? 'index.html' : p.replace(/^\/+/, '');
  const file = path.join(PUBLIC, rel);
  if (!file.startsWith(PUBLIC + path.sep)) return send(res, 403, 'no', 'text/plain');
  sendFile(res, file);
}

fs.rmSync(WORK, { recursive: true, force: true });
fs.mkdirSync(WORK, { recursive: true });
loadCache();
if (TMDB_KEY) tmdbGet('/configuration').then(() => log('TMDB:', tmdbState.ok ? 'connected' : tmdbState.error));
refresh();
setInterval(refresh, REFRESH_MS).unref();
http.createServer((req, res) => {
  handle(req, res).catch((err) => { log('error', req.url, err); if (!res.headersSent) json(res, 500, { error: 'server error' }); });
}).listen(PORT, () => log('Home TV', VERSION, 'on port', PORT, 'reading', DISPATCHARR));
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { for (const s of [...sessions.values()]) endSession(s, 'shutdown'); process.exit(0); });
