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
     DISPATCHARR_USER  optional, with DISPATCHARR_PASS. An administrator sign-in for
     DISPATCHARR_PASS  Dispatcharr. With both set, the TVs come first: when a TV is
                       refused a connection that a phone is holding, the phone's
                       stream is stopped so the TV gets it. Used only to read
                       Dispatcharr's log and status and to stop this app's own stream
     AWAY_SECONDS      a stream paused with the page out of sight (phone locked, or
                       another app in front) is stopped after this long, default 60
     TRACKS_FILE       where the notes on each channel's sound and subtitle tracks are
                       kept, default /data/tracks.json
     ADDON_STREAM_HOST optional. Host name to put in the stream addresses the add-on hands out.
                       Default: the name the request came in on (so Tailscale works too)
     ADDON_NOW_SKIP    groups left out of the add-on's "On TV now" row, default Timeshift
     FY_SERVICES       optional. Which "New on" rows the For you page has, and their order: ids from
                       netflix,bbc,itv,c4,c5,u,sky,prime,hbo,disney,apple,paramount,discovery. Default: all but discovery
     MDBLIST_KEY       optional. An MDBList API key. Read: watched history, part-watched titles, watchlist,
                       list names and a title's ratings. Changed only by a button on a title's page: the
                       watchlist (add, take off) and a film's watched mark. Empty: off
     MDBLIST_READONLY  optional. 1: never change anything on the MDBList account (the buttons are not shown)
     ME_FILE           where that is kept, default /data/me.json
     POS_FILE          where part-watched positions from the app's player are kept, default /data/positions.json
     HIDE_FILE         where titles hidden from a row of Discover are kept, default /data/hidden.json
     SPORTS_FILE       where the household's sports list (levels and favourites) is kept, default /data/sports.json
     FY_LEAD           0 puts Picks back to score order alone (default: what is on now and is his leads)
     TMDB_KEY          optional. A TMDB API key (v3) or read access token (v4).
     STREAM_KEY        optional. A key for the Streaming Availability API (Movie of the Night).
                       Gives each service's own page for a title and for an episode. Empty: off.
                       A key from RapidAPI is recognised by its shape and sent there instead.
                       With it, programme pages gain cast, artwork and episodes
     CACHE_FILE        where TMDB answers are kept, default /data/tmdb-cache.json
     LINKS_FILE        our own store of links into services, default /data/links.json

   Routes
     /health                 one JSON line: version, counts, guide horizon
     /api/channels           channels with what is on now and next
     /api/guide?start=&hours=   guide window for every channel
     /api/channel/<id>       one channel with its next 24 hours in detail
     /api/play/<id>?c=<client>   start (or join) playback, returns the HLS url
     /api/stop?s=<session>&c=<client>   leave playback
     /hls/<session>/<client>/<file>     playlist and segments
     /api/search?q=                     programmes in the whole guide, by title
     /logo/<id>              channel logo, fetched once and cached
     /api/foryou             the "For you" page: carry on watching, next episodes, watchlist, from MDBList
     /api/find               any film or series by name, from TMDB (the guide search is /api/search)
     /go                     sends the browser on to a service's page for a title (kind, tmdb, svc), by the best link kept or found
     /api/title              one film or series by TMDB or IMDb id, for the For you hero: details, trailer, where else it is
     /api/me                 whether MDBList is connected, and how much it holds (counts only)
     /api/me/mark   (POST)   put a title on the watchlist or take it off; mark a film watched or not. Home TV's pages only
     /addon/manifest.json    the add-on for Nuvio (Stremio-style): channels, and rows of what is on TV
     /api/programme?ch=<id>&s=<start>   one programme: guide data, other showings,
                             and TMDB details when a key is set and the title matches
     /api/season?id=<tmdb id>&n=<season>   episode list for a series
*/
'use strict';
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');

const VERSION = '0.54.0';
const DISPATCHARR = (process.env.DISPATCHARR_URL || 'http://192.168.1.29:9191').replace(/\/$/, '');
const PORT = parseInt(process.env.PORT || '8412', 10);
const REFRESH_MS = parseInt(process.env.REFRESH_MINUTES || '30', 10) * 60000;
// Which Dispatcharr channel profiles make up the line-up, by name, in order: "Lounge,Live". Empty means
// every channel Dispatcharr has, which includes ones the TVs never see because they are in no profile.
const PROFILES = (process.env.CHANNEL_PROFILES || '').split(',').map((x) => x.trim()).filter(Boolean);
// The Live profile holds the event channels. In this app they show as one group. A channel counts when it is in that
// profile and in no other, or when its number is in the event range (those can sit in a second profile as well).
const LIVE_PROFILE = (process.env.LIVE_PROFILE || 'Live').trim().toLowerCase();
const LIVE_GROUP = (process.env.LIVE_GROUP === undefined ? 'Live Sport' : process.env.LIVE_GROUP).trim();   // empty: groups stay as they are
const LIVE_RANGE = (process.env.LIVE_RANGE || '1000-1999').split('-').map(Number);
const MAX_SESSIONS = parseInt(process.env.MAX_SESSIONS || '3', 10);
const WORK = process.env.WORK_DIR || path.join(os.tmpdir(), 'home-tv');
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const PUBLIC = path.join(__dirname, 'public');
const IDLE_MS = 25000;        // a viewer who has not asked for anything this long has gone
const PAUSE_MS = parseInt(process.env.PAUSE_SECONDS || '135', 10) * 1000;   // paused this long: let the connection go (the page does it at two minutes; this is the backstop)
const AWAY_MS = parseInt(process.env.AWAY_SECONDS || '60', 10) * 1000;      // paused with the page out of sight: phone locked, or another app in front
const COOL_MS = parseInt(process.env.COOL_SECONDS || '20', 10) * 1000;      // after a TV is given a connection, phones leave those connections alone this long
const UA = 'HomeTV/' + VERSION;   // how Dispatcharr sees this app, so its own streams can be told from the TVs'
const D_USER = (process.env.DISPATCHARR_USER || '').trim();
const D_PASS = process.env.DISPATCHARR_PASS || '';
const START_TIMEOUT_MS = 20000;
// Programmes already shown are kept for this many days, so the guide can go back and a missed
// programme can be opened for its catch-up links. The feed itself only carries today onwards, so
// the app keeps its own record in HISTORY_FILE. 0 turns it off (six hours are still kept).
const HISTORY_DAYS = Math.max(0, Math.min(30, parseInt(process.env.HISTORY_DAYS || '7', 10) || 0));
const HISTORY_FILE = process.env.HISTORY_FILE || '/data/history.json';
const KEEP_PAST_MS = HISTORY_DAYS ? HISTORY_DAYS * 86400000 : 6 * 3600000;
const TMDB_KEY = (process.env.TMDB_KEY || '').trim();
const STREAM_KEY = (process.env.STREAM_KEY || '').trim();
const STREAM_RAPID = /^[0-9a-f]{8,}msh[0-9a-f]+p\d[0-9a-f]+jsn[0-9a-f]+$/i.test(STREAM_KEY);
const STREAM_URL = (process.env.STREAM_URL || (STREAM_RAPID ? 'https://streaming-availability.p.rapidapi.com' : 'https://api.movieofthenight.com/v4')).replace(/\/+$/, '');
const STREAM_DAILY = Math.max(1, parseInt(process.env.STREAM_DAILY || '90', 10) || 90);   // the free plan allows about 100 a day
const STREAM_TTL_MS = 86400000;   // catch-up episodes come and go, so a day, not a week
const TMDB = (process.env.TMDB_URL || 'https://api.themoviedb.org/3').replace(/\/$/, '');
const TMDB_IMG = process.env.TMDB_IMG || 'https://image.tmdb.org/t/p/';
const CACHE_FILE = process.env.CACHE_FILE || '/data/tmdb-cache.json';
const LINKS_FILE = process.env.LINKS_FILE || '/data/links.json';   // our own store of links, kept for good
const CHECK_VIA = process.env.CHECK_VIA || '';   // tests only: fetch guessed pages through this address
// Whether the NAS opens a guessed programme page, once per title, to confirm it. On. It was switched off in
// 0.16.0 because Channel 4's terms of use do not allow automated tools on its services; Mark's decision,
// 28 Dec 2026, was to switch it back on: personal use at home, one page per title. CHECK_GUESSES=0 turns it off.
// 5's pages are never opened: the check gave wrong answers there, so a 5 guess stays a best guess.
const CHECK_GUESSES = process.env.CHECK_GUESSES !== '0';
const TMDB_TTL_MS = 7 * 86400000;
const TRACKS_FILE = process.env.TRACKS_FILE || '/data/tracks.json';
const WIKIDATA = process.env.WIKIDATA_URL || 'https://www.wikidata.org/wiki/Special:EntityData/';
const BBC_PROG = process.env.BBC_PROGRAMMES_URL || 'https://www.bbc.co.uk/programmes/';
// iPlayer's own schedule, by channel and day: it names the episode in each slot, which gives the exact
// iPlayer address for a programme on a BBC channel. Not documented by the BBC for outside use. Mark's
// decision, 28 Dec 2026: personal use at home, and the link only opens the iPlayer app. BBC_EPISODES=0 turns it off.
const BBC_SCHED = (process.env.BBC_SCHEDULE_URL || 'https://ibl.api.bbci.co.uk/ibl/v1').replace(/\/$/, '');
const BBC_EPISODES = process.env.BBC_EPISODES !== '0';
const WIKIDATA_API = process.env.WIKIDATA_API || 'https://www.wikidata.org/w/api.php';

const state = { channels: [], byId: new Map(), guide: new Map(), programmes: 0,
  refreshedAt: null, error: null, horizon: null };
const sessions = new Map();   // channel id -> session
const logos = new Map();      // channel id -> {type, body}
const titles = new Map();     // normalised title -> [{c: channel, p: programme}]
const tmdbCache = new Map();  // lookup key -> {at, body}
const tracks = new Map();     // channel id -> what the stream carried the last time it was played
let tracksDirty = false;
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
        group: groupName(cur.attrs['group-title'] || ''), raw: cur.attrs['group-title'] || '', logo: cur.attrs['tvg-logo'] || '' });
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

// ---------- programmes already shown ----------
const past = { guide: new Map(), count: 0, dirty: false, savedAt: 0 };
function loadHistory() {
  if (!HISTORY_DAYS) return;
  try {
    const j = JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8')), cutoff = Date.now() - KEEP_PAST_MS;
    for (const [k, list] of Object.entries(j.guide || {})) {
      const keep = (Array.isArray(list) ? list : []).filter((p) => p && p.s > 0 && p.e > cutoff && typeof p.t === 'string');
      if (keep.length) { past.guide.set(k, keep); past.count += keep.length; }
    }
    log('history loaded:', past.count, 'programmes');
  } catch (e) { /* none yet */ }
}
// Copy what has finished out of the guide in memory, so the next refresh (which brings a feed
// without it) does not lose it.
function archive(now) {
  if (!HISTORY_DAYS) return;
  const cutoff = now - KEEP_PAST_MS;
  let count = 0;
  const next = new Map();
  for (const [k, list] of state.guide) {
    const fin = list.filter((p) => p.e <= now && p.e > cutoff);
    if (fin.length) { next.set(k, fin); count += fin.length; }
  }
  for (const [k, list] of past.guide) {   // a channel that has left the line-up keeps its history until it ages out
    if (next.has(k) || state.guide.has(k)) continue;
    const fin = list.filter((p) => p.e > cutoff);
    if (fin.length) { next.set(k, fin); count += fin.length; }
  }
  const last = (m) => { let e = 0; for (const l of m.values()) if (l[l.length - 1].e > e) e = l[l.length - 1].e; return e; };
  if (count !== past.count || last(next) !== last(past.guide)) past.dirty = true;
  past.guide = next; past.count = count;
}
// Put the kept programmes in front of what the feed brought. The feed wins wherever the two overlap.
function mergePast(guide) {
  for (const [k, old] of past.guide) {
    const fresh = guide.get(k) || [], first = fresh.length ? fresh[0].s : Infinity;
    const keep = old.filter((p) => p.s < first && p.e <= first + 60000);
    if (keep.length) guide.set(k, keep.concat(fresh));
  }
}
function saveHistory() {
  if (!HISTORY_DAYS || !past.dirty) return;
  past.dirty = false; past.savedAt = Date.now();
  try {
    const tmp = HISTORY_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify({ v: 1, at: past.savedAt, guide: Object.fromEntries(past.guide) }));
    fs.renameSync(tmp, HISTORY_FILE);
  } catch (e) { log('history not saved:', e.message); }
}
setInterval(() => { if (state.channels.length) { archive(Date.now()); if (Date.now() - past.savedAt > 15 * 60000) saveHistory(); } }, 10 * 60000).unref();

async function refresh() {
  try {
    const lists = PROFILES.length ? PROFILES.map((n) => '/output/m3u/' + encodeURIComponent(n)) : ['/output/m3u'];
    const [m3us, epg] = await Promise.all([
      Promise.all(lists.map((u) => fetch(DISPATCHARR + u).then((r) => { if (!r.ok) throw new Error('playlist ' + u + ' ' + r.status); return r.text(); }))),
      fetch(DISPATCHARR + '/output/epg').then((r) => { if (!r.ok) throw new Error('guide ' + r.status); return r.text(); })
    ]);
    // one line-up from the profiles asked for: a channel in two of them counts once, and the whole is in number order
    const channels = [], got = new Map();      // channel id -> which of the profiles it is in
    m3us.forEach((text, i) => { for (const c of parseM3U(text)) { if (!got.has(c.id)) { got.set(c.id, []); channels.push(c); } got.get(c.id).push(i); } });
    const live = PROFILES.findIndex((n) => n.toLowerCase() === LIVE_PROFILE);
    if (live >= 0 && LIVE_GROUP) for (const c of channels) {
      const inP = got.get(c.id);
      if (!inP.includes(live)) continue;
      const event = typeof c.num === 'number' && c.num >= LIVE_RANGE[0] && c.num <= LIVE_RANGE[1];
      if (inP.length === 1 || event) { c.group = LIVE_GROUP; c.sub = subName(c.raw); c.empty = emptySlot(c.name); }
    }
    for (const c of channels) if (c.group === 'Live Sport' && c.sub === undefined) { c.sub = subName(c.raw); c.empty = emptySlot(c.name); }   // folded by its name alone
    if (PROFILES.length > 1) { const n = (c) => (typeof c.num === 'number' ? c.num : 1e9); channels.sort((a, b) => n(a) - n(b)); }
    if (!channels.length) throw new Error('playlist came back empty');
    const g = parseEPG(epg);
    archive(Date.now());      // from the guide about to be replaced
    mergePast(g.guide);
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
    archive(state.refreshedAt);
    let from = Infinity; for (const l of state.guide.values()) if (l.length && l[0].s < from) from = l[0].s;
    state.from = isFinite(from) ? from : null;
    log('refreshed:', channels.length, 'channels,', g.count, 'programmes');
  } catch (err) {
    state.error = String(err.message || err);   // keep serving the last good copy
    log('refresh failed:', state.error);
  }
}

// Group names as this app shows them. The provider's event channels arrive in groups named after
// whatever is on ("Live: Motorsport"): here they are one group, "Live Sport". Dispatcharr and TiviMate keep their own names.
function groupName(g) { return /^Live\s*:/i.test(g) ? 'Live Sport' : g; }
// Inside Live Sport: the competition, from the provider's group name ("UK| EPL PREMIER LEAGUE PPV" -> "EPL").
const KEEP_CAPS = new Set(['EPL', 'UEFA', 'NFL', 'NBA', 'NHL', 'MLB', 'UFC', 'WWE', 'MXGP', 'F1', 'US', 'UK']);
function subName(raw) {
  const us = /^US\s*[|:]/i.test(raw);
  let g = String(raw || '').replace(/^[A-Za-z]{2,3}\s*[|:]\s*/, '').replace(/^Live\s*:\s*/i, '').replace(/\bPPV\b/gi, ' ').replace(/\s+/g, ' ').trim();
  if (/\bEPL\b/i.test(g)) return 'EPL';
  if (/^(live )?football$/i.test(g)) return 'Football';
  if (/^events?$/i.test(g)) return us ? 'US events' : 'Events';
  return g.split(' ').map((w) => (KEEP_CAPS.has(w.toUpperCase()) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())).join(' ');
}
// An event channel with nothing on it, going by its name: "NO EVENT", a slot name that stops at its
// separator ("Live Football 18:", "UEFA | 37 -"), a numbered placeholder ("| Event 19"), or a "#### ... ####" heading.
function emptySlot(name) {
  const n = String(name || '').trim();
  return /\bNO EVENT\b/i.test(n) || /[:\-\u2013|]\s*$/.test(n) || /\|\s*Event\s*\d+\s*$/i.test(n) || /^#+.*#+$/.test(n);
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
const asking = new Map();   // lookups under way, so two pages asking at once make one request
async function cached(key, make, ttl) {
  const hit = tmdbCache.get(key);
  if (hit && Date.now() - hit.at < (ttl || TMDB_TTL_MS)) return hit.body;
  if (asking.has(key)) return asking.get(key);
  const job = (async () => {
    const body = await make();
    if (body === undefined) return null;
    tmdbCache.set(key, { at: Date.now(), body }); tmdbState.dirty = true;
    if (tmdbCache.size > 4000) tmdbCache.delete(tmdbCache.keys().next().value);
    return body;
  })();
  asking.set(key, job);
  try { return await job; } finally { asking.delete(key); }
}
const yearOf = (d) => (d ? String(d).slice(0, 4) : '');

// Some guides give a film's year only in its description ("1953. Drama. Director: ..."), or as "(1953)" near its start.
function descYear(d) {
  const s = String(d || '').slice(0, 80), m = /^\s*\(?((?:19|20)\d\d)\)?\s*[.,:;-]\s/.exec(s) || /\(((?:19|20)\d\d)\)/.exec(s);
  return m && +m[1] <= new Date().getFullYear() + 1 ? m[1] : '';
}
// "Part One" in the guide is "Part 1" in TMDB's name (Harry Potter and the Deathly Hallows, 1 Jan 2027).
const partNum = (t) => t.replace(/\bpart (one|two|three|four|five|six)\b/g, (m, w) => 'part ' + (['one', 'two', 'three', 'four', 'five', 'six'].indexOf(w) + 1));
function pickResult(results, title, kind, year, mins, home) {
  const want = partNum(norm(title));
  let ok = (results || []).filter((r) => {
    const mt = r.media_type || kind;
    if (mt !== 'movie' && mt !== 'tv') return false;
    return [r.title, r.name, r.original_title, r.original_name].some((x) => x && partNum(norm(x)) === want);
  }).map((r) => Object.assign({ mt: r.media_type || kind }, r));
  // Two series of one name (The Traitors, here and in America): on a British broadcaster's channel, the British one first.
  if (home) { const gb = (r) => (r.mt === 'tv' && (r.origin_country || []).indexOf('GB') >= 0 ? 0 : 1); ok = ok.map((r, i) => [r, i]).sort((a, b) => (gb(a[0]) - gb(b[0])) || a[1] - b[1]).map((x) => x[0]); }
  if (!ok.length) return nearFilm(results, title, kind, year);
  if (year) {
    const y = ok.find((r) => r.mt === 'movie' && Math.abs(+yearOf(r.release_date) - +year) <= 1);
    if (y) return y;
    // a film of the same name from another time is a different film (Inferno, 1953, is not Inferno, 2016)
    const near = ok.filter((r) => !(r.mt === 'movie' && r.release_date && Math.abs(+yearOf(r.release_date) - +year) > 3));
    if (!near.length) return null;
    if (!kind) { const pr = near.find((r) => r.mt === (mins >= 70 ? 'movie' : 'tv')); if (pr) return pr; }
    return near[0];
  }
  if (!kind) {
    const prefer = mins >= 70 ? 'movie' : 'tv';
    const pr = ok.find((r) => r.mt === prefer);
    if (pr) return pr;
  }
  return ok[0];
}

// A film whose guide title is not quite TMDB's: "Star Wars: Attack of the Clones" in the guide is
// "Star Wars: Episode II - Attack of the Clones" there, and "Star Wars: Episode IV -- A New Hope" is "Star Wars".
// Taken only for films, only when the guide gives a year and TMDB's is within one of it, and only when every
// word of one title is in the other, with two or more words that carry meaning. The closest wins.
const SMALL = new Set(['the', 'a', 'an', 'of', 'and', 'in', 'on', 'to', 'at', 'for']);
function nearFilm(results, title, kind, year) {
  if (!year || (kind && kind !== 'movie')) return null;
  const words = (x) => new Set(norm(x).split(' ').filter(Boolean));
  const want = words(title);
  let best = null;
  for (const r of results || []) {
    if ((r.media_type || kind) !== 'movie') continue;
    if (Math.abs(+yearOf(r.release_date) - +year) > 1) continue;
    for (const x of [r.title, r.original_title]) {
      if (!x) continue;
      const got = words(x), small = got.size <= want.size ? got : want, big = small === got ? want : got;
      if ([...small].filter((w) => !SMALL.has(w)).length < 2) continue;
      if (![...small].every((w) => big.has(w))) continue;
      const score = small.size / big.size;
      if (!best || score > best.score) best = { score, r };
    }
  }
  return best ? Object.assign({ mt: 'movie' }, best.r) : null;
}

// Which UK services have a title, from TMDB (the data is JustWatch's). Subscription, free and
// with-adverts only; channel add-ons and "with ads" tiers are folded into their parent service.
function shapeWatch(d) {
  const gb = (((d['watch/providers'] || {}).results) || {}).GB;
  if (!gb) return null;
  const seen = new Set(), list = [];
  for (const [kind, label] of [['free', 'Free'], ['flatrate', 'Subscription'], ['ads', 'With adverts']]) {
    for (const x of gb[kind] || []) {
      let name = String(x.provider_name || '');
      if (/Amazon Channel|Apple TV Channel|Roku Premium Channel/i.test(name)) continue;
      name = name.replace(/\s+(standard|basic)?\s*with ads$/i, '').replace(/\bPlus\b/g, '+').replace(/\s+\+/g, '+').trim();
      const k = name.toLowerCase();
      if (!name || seen.has(k)) continue;
      seen.add(k);
      list.push({ name, logo: x.logo_path || '', kind: label });
    }
  }
  return { link: gb.link || '', list: list.slice(0, 8), more: !!((gb.rent || []).length || (gb.buy || []).length) };
}
// Where a tap on a service goes. Only a few services have an address that can be built from
// a title; the rest go to TMDB's own where-to-watch page for the title, which links on.
const slug = (t) => norm(t).replace(/ /g, '-');
const DIRECT = [
  [/^bbc iplayer$/i, (t) => 'https://www.bbc.co.uk/iplayer/search?q=' + encodeURIComponent(t), 'search'],
  [/^netflix$/i, (t) => 'https://www.netflix.com/search?q=' + encodeURIComponent(t), 'search'],
  [/^channel 4$/i, (t) => 'https://www.channel4.com/programmes/' + slug(t), '']
];
// A programme shown on a UK broadcaster's channel is almost always in that broadcaster's own
// app, and TMDB's list often misses those. So the channel it is on decides this, not TMDB.
const BROADCASTERS = [
  [/^(BBC\b|CBBC|CBeebies)/i, 'BBC iPlayer', (t) => 'https://www.bbc.co.uk/iplayer/search?q=' + encodeURIComponent(t), true],
  [/^(ITV|CITV)/i, 'ITVX', () => 'https://www.itv.com/', false],
  [/^(Channel 4|E4|More4|Film4|4seven)/i, 'Channel 4', (t) => 'https://www.channel4.com/programmes/' + slug(t), true],
  [/^(Channel 5|5 ?(USA|STAR|Action|Select))/i, '5', () => 'https://www.channel5.com/', false]
];
async function providerLogos() {
  const j = await cached('providers|GB', async () => {
    const r = await tmdbGet('/watch/providers/tv?language=en-GB&watch_region=GB');
    if (!r) return r;
    const m = {};
    for (const x of r.results || []) m[String(x.provider_name || '').toLowerCase()] = x.logo_path || '';
    return m;
  });
  return j || {};
}
// ---------- service links from the Streaming Availability API ----------
// One request per title gives every UK service's own address for the title, and for each
// episode a service has now. Kept for a day. Off unless STREAM_KEY is set.
const saState = { ok: null, error: STREAM_KEY ? null : 'key not set', day: '', used: 0, holdUntil: 0 };
// One name for a service, however TMDB, the guide or this API spells it.
function canon(name) {
  const n = String(name || '').toLowerCase().replace(/\s+premium$/, '').trim();
  if (/iplayer/.test(n)) return 'iplayer';
  if (/^itv/.test(n)) return 'itvx';
  if (/^(channel 4|all ?4)$/.test(n)) return 'all4';
  if (/^(5|my5|channel ?5)$/.test(n)) return 'channel5';
  if (/netflix/.test(n)) return 'netflix';
  if (/disney/.test(n)) return 'disney';
  if (/amazon|^prime( video)?$/.test(n)) return 'prime';
  if (/^apple tv/.test(n)) return 'apple';
  if (/^now( tv)?$/.test(n)) return 'now';
  if (/discovery/.test(n)) return 'discovery';
  if (/paramount/.test(n)) return 'paramount';
  if (/^(hbo )?max$|^hbo max/.test(n)) return 'hbo';
  if (/^(u|uktv play)$/.test(n)) return 'u';
  return n.replace(/[^a-z0-9]+/g, '');
}
const SA_NAMES = { iplayer: 'BBC iPlayer', itvx: 'ITVX', all4: 'Channel 4', channel5: '5', netflix: 'Netflix', disney: 'Disney+',
  prime: 'Amazon Prime Video', apple: 'Apple TV+', now: 'NOW', discovery: 'Discovery+', paramount: 'Paramount+', hbo: 'HBO Max' };
const httpsOnly = (u) => (/^https:\/\/[^\s"'<>]+$/.test(u || '') ? u : '');
// Free and subscription only, one per service, free first. rent/buy/add-on are counted, not listed.
function saOptions(arr) {
  const out = new Map(); let paid = false;
  for (const o of Array.isArray(arr) ? arr : []) {
    const id = canon(((o || {}).service || {}).id || ((o || {}).service || {}).name);
    if (!id) continue;
    if (o.type !== 'free' && o.type !== 'subscription') { if (o.type === 'rent' || o.type === 'buy') paid = true; continue; }
    const page = httpsOnly(o.link), play = httpsOnly(o.videoLink);
    if (!page && !play) continue;
    const had = out.get(id);
    if (had && !(had.type !== 'free' && o.type === 'free')) continue;
    out.set(id, { id, name: SA_NAMES[id] || String(o.service.name || id).slice(0, 40), type: o.type, page: page || play, play: play || page });
  }
  return { list: [...out.values()], paid };
}
function shapeSa(d) {
  const top = saOptions(((d || {}).streamingOptions || {}).gb);
  const seasons = [];
  for (const sn of Array.isArray((d || {}).seasons) ? d.seasons : []) {
    const eps = [];
    (Array.isArray(sn.episodes) ? sn.episodes : []).forEach((e, i) => {
      const o = saOptions(((e || {}).streamingOptions || {}).gb).list;
      if (o.length) eps.push({ i: i + 1, t: String(e.title || '').slice(0, 120), o: o.map((x) => ({ id: x.id, u: x.play })) });
    });
    const m = /(\d+)/.exec(String(sn.title || ''));
    if (eps.length) seasons.push({ n: m ? +m[1] : 0, eps });
  }
  return { list: top.list, paid: top.paid, seasons };
}
async function saShow(t) {
  if (!STREAM_KEY || !t) return null;
  const id = t.imdb || (t.kind === 'tv' ? 'tv/' : 'movie/') + t.id;
  return cached('sa1|' + id, async () => {
    const day = new Date().toISOString().slice(0, 10);
    if (saState.day !== day) { saState.day = day; saState.used = 0; if (saState.error === 'daily limit reached') saState.error = null; }
    if (saState.used >= STREAM_DAILY) { saState.error = 'daily limit reached'; return undefined; }
    if (Date.now() < saState.holdUntil) return undefined;   // a refused key or a fault: do not keep asking
    saState.used++;
    const headers = { Accept: 'application/json' };
    if (STREAM_RAPID) { headers['X-RapidAPI-Key'] = STREAM_KEY; headers['X-RapidAPI-Host'] = new URL(STREAM_URL).host; } else headers['X-API-Key'] = STREAM_KEY;
    try {
      const r = await fetch(STREAM_URL + '/shows/' + id + '?country=gb&series_granularity=episode&output_language=en', { headers, signal: AbortSignal.timeout(10000) });
      if (r.status === 401 || r.status === 403) { saState.ok = false; saState.error = 'key rejected'; saState.holdUntil = Date.now() + 3600000; return undefined; }
      if (r.status === 404) { saState.ok = true; saState.error = null; return null; }
      if (r.status === 429) { saState.error = 'daily limit reached'; saState.used = STREAM_DAILY; return undefined; }
      if (!r.ok) { saState.error = 'answered ' + r.status; saState.holdUntil = Date.now() + 300000; return undefined; }
      saState.ok = true; saState.error = null;
      return shapeSa(await r.json());
    } catch (e) { saState.error = 'could not be reached'; saState.holdUntil = Date.now() + 300000; return undefined; }
  }, STREAM_TTL_MS);
}
// The episode in the guide, among the episodes a service has now. By title; or by number only
// when the service's own title for it is just "Episode N", so a wrong episode is never offered.
function saEpisode(sa, epNo, names) {
  if (!sa || !sa.seasons.length) return null;
  const want = (names || []).map((x) => norm(x || '')).filter(Boolean);
  const order = sa.seasons.slice().sort((a, b) => (epNo && b.n === epNo.s ? 1 : 0) - (epNo && a.n === epNo.s ? 1 : 0));
  for (const sn of order) for (const e of sn.eps) if (want.includes(norm(e.t)) && !/^episode \d+$/.test(norm(e.t))) return e;
  if (epNo && epNo.s && epNo.e) {
    const sn = sa.seasons.find((x) => x.n === epNo.s);
    const e = sn && sn.eps.find((x) => x.i === epNo.e);
    if (e && norm(e.t) === 'episode ' + epNo.e) return e;
  }
  return null;
}

// ---------- direct links into services ----------
// A service's address for a title carries the service's own id for it, which cannot be worked out
// from the title. Wikidata, an open database, records those ids for many titles: each kind of id
// is a "property" with a name ("Netflix ID") and an address pattern. TMDB gives a title's Wikidata
// entry. So: read the ids on the entry, find the property that belongs to a service by its name,
// and fill in its address pattern. Nothing here is guessed: no id found means no direct link.

async function getJson(address) {
  const r = await fetch(address, { headers: { Accept: 'application/json', 'User-Agent': UA + ' (home use; github.com/mhale76/nuvio-art)' }, signal: AbortSignal.timeout(7000) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(String(r.status));
  return r.json();
}
const best = (claims) => (claims || []).filter((c) => c.rank !== 'deprecated' && c.mainsnak && c.mainsnak.datavalue)
  .sort((x, y) => (y.rank === 'preferred') - (x.rank === 'preferred')).map((c) => String(c.mainsnak.datavalue.value));

// The ids on a title's Wikidata entry: { P827: ['b006t0bv'], P1874: ['80057281'], ... }
function wdIds(qid) {
  if (!/^Q\d+$/.test(qid || '')) return null;
  return cached('wd|' + qid, async () => {
    try {
      const wd = await getJson(WIKIDATA + qid + '.json');
      if (!wd) return null;
      const e = Object.values(wd.entities || {})[0] || {};
      const out = {};
      for (const [prop, claims] of Object.entries(e.claims || {})) {
        if (!claims[0] || !claims[0].mainsnak || claims[0].mainsnak.datatype !== 'external-id') continue;
        const vals = best(claims).filter((v) => v.length < 120).slice(0, 3);
        if (vals.length) out[prop] = vals;
      }
      return out;
    } catch (err) { return undefined; }
  });
}

// The id properties that belong to one service, found by name: [{id, label, fmt}]
function serviceProps(key) {
  return cached('wds|' + key, async () => {
    try {
      const found = await getJson(WIKIDATA_API + '?action=wbsearchentities&format=json&language=en&uselang=en&type=property&limit=20&search=' + encodeURIComponent(key));
      const ids = ((found || {}).search || []).filter((x) => String(x.label || '').toLowerCase().indexOf(key) === 0 && / id$/i.test(x.label || '')).map((x) => x.id).slice(0, 8);
      if (!ids.length) return [];
      const got = await getJson(WIKIDATA_API + '?action=wbgetentities&format=json&props=labels%7Cclaims&languages=en&ids=' + ids.join('%7C'));
      const out = [];
      for (const id of ids) {
        const e = ((got || {}).entities || {})[id];
        if (!e) continue;
        const fmt = best((e.claims || {}).P1630).find((v) => /^https:\/\/[^\s"<>]+$/.test(v) && v.indexOf('$1') > 0) || '';
        if (fmt) out.push({ id, label: e.labels && e.labels.en ? e.labels.en.value : '', fmt });
      }
      return out;
    } catch (err) { return undefined; }
  });
}
// Which name to look a service up by. Empty: do not try. Amazon is left out because its ids
// differ from country to country, so a recorded one may open the wrong shop.
function serviceKey(name) {
  const n = name.toLowerCase();
  if (/amazon|prime video|^sky|^now( tv)?$|bbc iplayer/.test(n)) return '';
  if (n === '5' || n === 'my5') return 'my5';
  if (n.indexOf('apple tv') === 0) return 'apple tv';
  return n;
}
async function directLink(name, t, ids, dbg) {
  const key = serviceKey(name);
  if (!key || !ids) return '';
  const known = await serviceProps(key) || [];
  const props = known.filter((x) => ids[x.id]);
  if (dbg) dbg.services[name] = { lookedUpAs: key, idKindsWikidataHas: known.map((x) => x.label), thisTitleHasOne: props.length > 0 };
  if (!props.length) return '';
  const want = t.kind === 'tv' ? /series|show|programme|tv/i : /movie|film/i;
  const pick = props.find((x) => want.test(x.label)) || props[0];
  const v = ids[pick.id][0];
  return /^[A-Za-z0-9_\-./:%+~=]+$/.test(v) ? pick.fmt.replace('$1', v) : '';
}

// BBC. Wikidata's BBC id can be for one episode or one series, not the whole programme (for
// Countryfile it gave an episode). So each id is checked with the BBC's own programme data and
// followed up to the top-level programme, and used only when that programme's title is ours.
async function bbcPid(ids, title) {
  const pids = ((ids || {}).P827 || []).filter((x) => /^[a-z0-9]{8,12}$/.test(x));
  if (!pids.length) return '';
  const v = await cached('bbc3|' + pids.join(',') + '|' + norm(title), async () => {
    try {
      for (const pid of pids) {
        const j = await getJson(BBC_PROG + pid + '.json');
        let top = j && j.programme;
        for (let i = 0; top && top.parent && top.parent.programme && i < 5; i++) top = top.parent.programme;
        if (top && /^[a-z0-9]{8,12}$/.test(top.pid || '') && norm(top.title || '') === norm(title)) return top.pid;
      }
      return null;
    } catch (err) { return undefined; }
  });
  return v || '';
}
// The episodes of a BBC programme that iPlayer has now, from the BBC's programme data. The list
// changes daily, so it is kept for three hours only. The shape of the data is not relied on:
// every entry marked as an episode with an id is taken, wherever it sits.
const bbcEps = new Map();
async function bbcEpisodes(pid) {
  const hit = bbcEps.get(pid);
  if (hit && Date.now() - hit.at < 3 * 3600000) return hit.list;
  const list = [], seen = new Set();
  const walk = (o, depth) => {
    if (!o || typeof o !== 'object' || depth > 8) return;
    if (Array.isArray(o)) { for (const x of o) walk(x, depth + 1); return; }
    if (typeof o.pid === 'string' && o.type === 'episode' && /^[a-z0-9]{8,12}$/.test(o.pid) && !seen.has(o.pid)) {
      seen.add(o.pid);
      list.push({ pid: o.pid, title: String(o.title || ''), syn: String(o.short_synopsis || o.medium_synopsis || o.synopsis || '') });
    }
    for (const k of Object.keys(o)) if (k !== 'parent') walk(o[k], depth + 1);
  };
  try {
    for (let page = 1; page <= 2; page++) {
      const j = await getJson(BBC_PROG + pid + '/episodes/player.json' + (page > 1 ? '?page=' + page : ''));
      const before = list.length;
      walk(j, 0);
      if (!j || list.length === before || list.length < 20) break;
    }
  } catch (err) { if (!list.length) return hit ? hit.list : []; }
  bbcEps.set(pid, { at: Date.now(), list });
  if (bbcEps.size > 200) bbcEps.delete(bbcEps.keys().next().value);
  return list;
}
// ---------- BBC: the episode in a slot, from iPlayer's schedule ----------
// Our channel name to iPlayer's channel ids. The first id that answers is used.
const BBC_CH = [
  [/^BBC One\b.*\bWales/i, ['bbc_one_wales']], [/^BBC One\b.*\bScot/i, ['bbc_one_scotland']], [/^BBC One\b.*\b(NI|Northern)/i, ['bbc_one_northern_ireland']],
  [/^BBC One\b/i, ['bbc_one_london', 'bbc_one_hd']],
  [/^BBC Two\b.*\bWales/i, ['bbc_two_wales']], [/^BBC Two\b.*\b(NI|Northern)/i, ['bbc_two_northern_ireland']],
  [/^BBC Two\b/i, ['bbc_two_england', 'bbc_two_hd']],
  [/^BBC Three\b/i, ['bbc_three']], [/^BBC Four\b/i, ['bbc_four']], [/^CBBC\b/i, ['cbbc']], [/^CBeebies\b/i, ['cbeebies']],
  [/^BBC News\b/i, ['bbc_news24', 'bbc_news_channel_hd']], [/^BBC Parliament\b/i, ['bbc_parliament']],
  [/^BBC Scotland\b/i, ['bbc_scotland']], [/^BBC Alba\b/i, ['bbc_alba']]
];
const bbcDays = new Map();   // "<channel id>|<day>" -> { at, list, status }
const dayOfUk = (t) => { const d = new Date(t), z = (n) => String(n).padStart(2, '0'); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()); };
// One channel's schedule for one day. The shape of the answer is not relied on: every entry with a
// start time and an episode id is taken, wherever it sits. A past day is kept a day, today an hour.
async function bbcDay(id, day) {
  const key = id + '|' + day, hit = bbcDays.get(key), now = Date.now();
  if (hit && now - hit.at < (hit.status !== 'ok' ? 30 * 60000 : day < dayOfUk(now) ? 24 * 3600000 : 3600000)) return hit;
  const out = { at: now, list: [], status: 'ok' };
  try {
    const j = await getJson(BBC_SCHED + '/channels/' + id + '/schedule/' + day);
    if (!j) out.status = 'not found';
    const walk = (o, depth) => {
      if (!o || typeof o !== 'object' || depth > 8) return;
      if (Array.isArray(o)) { for (const x of o) walk(x, depth + 1); return; }
      const st = Date.parse(o.scheduled_start || o.start_time || ''), ep = o.episode;
      if (st && ep && typeof ep === 'object' && /^[a-z0-9]{8,12}$/.test(ep.id || '')) {
        out.list.push({ s: st, pid: ep.id, title: String(ep.title || ''), sub: String(ep.subtitle || ''), tleo: /^[a-z0-9]{8,12}$/.test(ep.tleo_id || '') ? ep.tleo_id : '' });
        return;
      }
      for (const k of Object.keys(o)) walk(o[k], depth + 1);
    };
    walk(j, 0);
  } catch (err) { out.status = 'failed: ' + String(err.message || err).slice(0, 40); }
  bbcDays.set(key, out);
  if (bbcDays.size > 80) bbcDays.delete(bbcDays.keys().next().value);
  return out;
}
// The slot for a guide programme: same channel, start within five minutes, and a title that agrees
// (a regional programme in that slot has a different title and gives no answer).
async function bbcSlot(chName, pr, dbg) {
  const row = BBC_CH.find((x) => x[0].test(chName || ''));
  if (!BBC_EPISODES || !row) return null;
  const want = norm(pr.t), wantW = new Set(want.split(' '));
  const agrees = (t) => {
    const got = norm(t);
    if (!got || !want) return false;
    if (got === want || got.includes(want) || want.includes(got)) return true;
    const w = got.split(' '), same = w.filter((x) => wantW.has(x)).length;
    return same >= 2 && same / Math.max(w.length, wantW.size) >= 0.6;
  };
  let seen = null;
  for (const id of row[1]) {
    for (const day of [dayOfUk(pr.s), dayOfUk(pr.s - 86400000)]) {   // a programme after midnight can sit in the day before's schedule
      const d = await bbcDay(id, day);
      if (!seen || d.status === 'ok') seen = { channel: id, day, status: d.status, slots: d.list.length };
      const hit = d.list.find((x) => Math.abs(x.s - pr.s) <= 5 * 60000 && agrees(x.title));
      if (hit) { if (dbg) dbg.bbcSchedule = Object.assign(seen, { channel: id, day, matched: true }); return hit; }
      if (d.status !== 'ok') break;        // this id does not answer: try the next id, not the day before
    }
    if (seen && seen.status === 'ok' && seen.slots) break;   // this id answers: the slot is simply not there
  }
  if (dbg) dbg.bbcSchedule = Object.assign(seen || {}, { matched: false });
  return null;
}

// Which of those is the one in the guide: by episode title, or by the description, which the
// guide takes from the broadcaster and so usually matches the BBC's own summary.
const words = (t) => norm(String(t || '').replace(/\[[A-Z,]+\]/g, ' ')).split(' ').filter((w) => w.length > 2);
function matchEpisode(list, pr, epName) {
  // 1. by episode title: the guide's own, or the one TMDB gives for this series and episode number
  for (const name of [pr.st, epName]) {
    const k = norm(name || '');
    if (k.length < 4) continue;
    const hits = list.filter((x) => norm(x.title) === k);
    if (hits.length === 1) return hits[0];
  }
  // 2. by description. Only a clear winner counts: a programme whose summaries all read alike
  //    (or a tie) gives no answer, and the button then opens the programme page.
  const mine = new Set(words(pr.d));
  if (mine.size < 6) return null;
  let top = null, score = 0, second = 0;
  for (const e of list) {
    const theirs = words(e.syn);
    if (theirs.length < 5) continue;
    const share = theirs.filter((w) => mine.has(w)).length / theirs.length;
    if (share > score) { second = score; score = share; top = e; } else if (share > second) second = share;
  }
  return score >= 0.7 && score - second >= 0.15 ? top : null;
}

// ---------- our own store of links ----------
// Every link the app finds or is given is kept here, per title and per service, with where it
// came from. The best one wins: checked by you, then the service's own data, then Wikidata or a
// guess whose page was opened and matched, then an unchecked guess. A link marked wrong is never
// offered again. Links are kept for good. One found by the links service goes when that service
// answers and no longer lists it; one you gave or checked goes only when you mark it wrong.
const RANK = { you: 5, service: 4, wikidata: 3, checked: 3, title: 2 };
const links = { titles: {}, dirty: false };
try {
  const j = JSON.parse(fs.readFileSync(LINKS_FILE, 'utf8'));
  if (j && j.titles && typeof j.titles === 'object') links.titles = j.titles;
  log('links store loaded:', Object.keys(links.titles).length, 'titles');
} catch (e) { if (e.code !== 'ENOENT') log('links store not read:', e.code || e.message); }
setInterval(() => {
  if (!links.dirty) return;
  links.dirty = false;
  const tmp = LINKS_FILE + '.tmp';
  fs.writeFile(tmp, JSON.stringify({ v: 1, titles: links.titles }), (err) => {
    if (err) return log('links store not saved:', err.code || err.message);
    fs.rename(tmp, LINKS_FILE, (e2) => { if (e2) log('links store not saved:', e2.code || e2.message); });
  });
}, 10000).unref();
const linkKey = (t, title) => (t ? (t.imdb || (t.kind === 'tv' ? 'tv/' : 'movie/') + t.id) : 't:' + norm(title));
function linkRec(key, title, make) {
  let r = links.titles[key];
  if (!r && make) r = links.titles[key] = { title: String(title || '').slice(0, 120), s: {}, e: {}, bad: {}, chk: {} };
  return r || null;
}
// Which episode a showing is: its number, else its episode title, else the day it is shown.
function epKeyOf(pr, epNo) {
  if (epNo && epNo.s && epNo.e) return epNo.s + 'x' + epNo.e;
  if (pr.st && norm(pr.st)) return 't:' + norm(pr.st);
  return 'd:' + new Date(pr.s).toISOString().slice(0, 10);
}
const HOSTS = [[/(^|\.)bbc\.co\.uk$/, 'BBC iPlayer'], [/(^|\.)itv\.com$/, 'ITVX'], [/(^|\.)channel4\.com$/, 'Channel 4'],
  [/(^|\.)(channel5\.com|my5\.tv)$/, '5'], [/(^|\.)netflix\.com$/, 'Netflix'], [/(^|\.)disneyplus\.com$/, 'Disney+'],
  [/(^|\.)sky\.com$/, 'Sky Go'], [/(^|\.)nowtv\.com$/, 'NOW'], [/(^|\.)(primevideo\.com|amazon\.co\.uk|amazon\.com)$/, 'Amazon Prime Video'],
  [/(^|\.)apple\.com$/, 'Apple TV+'], [/(^|\.)discoveryplus\.com$/, 'Discovery+'], [/(^|\.)paramountplus\.com$/, 'Paramount+'],
  [/(^|\.)(hbomax\.com|max\.com)$/, 'HBO Max'], [/(^|\.)u\.co\.uk$/, 'U'], [/(^|\.)stv\.tv$/, 'STV Player'],
  [/(^|\.)(youtube\.com|youtu\.be)$/, 'YouTube'], [/(^|\.)pluto\.tv$/, 'Pluto TV']];
// The first https address in a pasted piece of text (a share from an app is often a title, then the address).
function readLink(text) {
  const m = /https:\/\/[^\s"'<>]+/.exec(String(text || '').slice(0, 2000));
  if (!m) return null;
  let u;
  try { u = new URL(m[0].replace(/[).,;]+$/, '')); } catch (e) { return null; }
  if (u.protocol !== 'https:' || u.username || u.password || !/\./.test(u.hostname) || /^[\d.]+$/.test(u.hostname) || u.href.length > 600) return null;
  for (const k of [...u.searchParams.keys()]) if (/^utm_/i.test(k)) u.searchParams.delete(k);
  const host = u.hostname.replace(/^www\./, '');
  const hit = HOSTS.find((r) => r[0].test(host));
  return { url: u.href, name: hit ? hit[1] : host };
}
// A guessed address is opened once, in the background, and kept only if the page is about the title.
// 5's programme pages are channel5.com/show/<title>, confirmed by a link pasted from the 5 app
// (27 Dec 2026). Its pages do not carry the programme's title where a check can read it, so the
// guess is offered unchecked, marked as a best guess, and "Wrong" removes it.
const GUESS = { channel5: (t) => 'https://www.channel5.com/show/' + slug(t) };
const NO_CHECK = /^https:\/\/www\.channel5\.com\//;
const guessing = new Set(), guessTried = new Map();
const unent = (x) => String(x).replace(/&amp;/g, '&').replace(/&#0?39;|&apos;|&#x27;/gi, "'").replace(/&quot;/g, '"').replace(/&[a-z0-9#]+;/gi, ' ');
async function checkGuess(key, title, url) {
  if (guessing.has(url) || Date.now() - (guessTried.get(url) || 0) < 6 * 3600000) return;
  guessing.add(url); guessTried.set(url, Date.now());
  let verdict = '';
  try {
    const r = await fetch(CHECK_VIA ? CHECK_VIA + encodeURIComponent(url) : url, { headers: { 'User-Agent': UA + ' (home use; github.com/mhale76/nuvio-art)', Accept: 'text/html' }, redirect: 'follow', signal: AbortSignal.timeout(8000) });
    if (r.status === 404 || r.status === 410) verdict = 'fail';
    else if (r.ok) {
      const html = (await r.text()).slice(0, 300000);
      const a = /<title[^>]*>([^<]*)<\/title>/i.exec(html);
      const b = /property=["']og:title["'][^>]*content=["']([^"']*)["']/i.exec(html) || /content=["']([^"']*)["'][^>]*property=["']og:title["']/i.exec(html);
      const seen = [a && a[1], b && b[1]].filter(Boolean).map((x) => ' ' + norm(unent(x)) + ' ');
      const want = ' ' + norm(title) + ' ';
      if (seen.some((x) => x.includes(want))) verdict = 'ok';
      else if (seen.length) verdict = 'fail';   // a page came back, and it is about something else
    }
  } catch (e) { /* not reachable: leave it unchecked and try again later */ }
  guessing.delete(url);
  if (verdict) { linkRec(key, title, true).chk[url] = verdict; links.dirty = true; }
  log('guess', verdict || 'not checked', new URL(url).hostname, norm(title));
}

// t: the TMDB match or null. pr: the programme in the guide. names: channels it is shown on.
// ---------- ITVX's and 5's own listings (0.50.0) ----------
// Both apps take an ordinary web address for a programme and for an episode (asked of the apps on the Shield, 1 Jan
// 2027), but the address is made of the service's own ids and names, which only its own listings give. Agreed by Mark
// on 1 Jan 2027 ("Yes pls"), as for the BBC's schedule: home use, one question at a time with a gap, answers kept.
// LISTINGS=0 switches both off. Nothing is played or downloaded from them: only the listing is read.
const LISTINGS = !/^(0|false|no)$/i.test(process.env.LISTINGS || '');
const ITVX_SEARCH = (process.env.ITVX_SEARCH_URL || 'https://textsearch.prd.oasvc.itv.com/search').replace(/\/+$/, '');
const ITVX_SITE = (process.env.ITVX_SITE_URL || 'https://www.itv.com').replace(/\/+$/, '');   // where the listing is read
const ITVX_WEB = 'https://www.itv.com';
// itv.com's own pages do not answer this app (tried 1 Jan 2027: every request timed out, nine seconds each), so by
// default only ITVX's search is asked, which gives the programme's page and a one-off's. ITVX_PAGES=1 asks the pages too.
const ITVX_PAGES = /^(1|true|yes)$/i.test(process.env.ITVX_PAGES || '');                                                       // what a link is made of
const C5_API = (process.env.C5_API_URL || 'https://corona.channel5.com').replace(/\/+$/, '');
const C5_SITE = 'https://www.channel5.com';
const LIST_GAP_MS = Math.max(0, parseInt(process.env.LIST_GAP_MS || '400', 10) || 0);
const listState = { asked: 0, failed: 0, last: '' };
let listTurn = Promise.resolve();
// One question at a time, a gap between them. Gives the answer as text, null for "not there", and throws on a refusal.
function catalogueGet(address, accept) {
  const run = async () => {
    listState.asked++;
    const r = await fetch(address, { headers: { Accept: accept || 'application/json', 'User-Agent': UA + ' (home use; github.com/mhale76/nuvio-art)' }, signal: AbortSignal.timeout(9000) });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error(String(r.status));
    return r.text();
  };
  const job = listTurn.then(run, run), gap = () => new Promise((r) => setTimeout(r, LIST_GAP_MS));
  listTurn = job.then(gap, gap);
  return job.catch((e) => { listState.failed++; listState.last = String(e.message || e).slice(0, 40); throw e; });
}
const sameName = (a, b) => !!a && !!b && partNum(norm(cleanTitle(a))) === partNum(norm(cleanTitle(b)));
const itvId = (official) => (/^[0-9A-Za-z]+(\/[0-9A-Za-z]+){1,2}$/.test(official || '') ? official.split('/') : null);

// ITVX: its search gives the programme's id; the programme's own page lists every episode with its id, its series and
// episode numbers and when it was last broadcast. { page, ep, how } or null.
async function itvxFind(title, t, pr, epNo, chName) {
  const found = await cached('itvx1|' + norm(title), async () => {
    let j = null;
    try { j = JSON.parse(await catalogueGet(ITVX_SEARCH + '?broadcaster=itv&featureSet=clearkey,outband-webvtt,hls,aes,playready,widevine,fairplay,bbts,progressive,hd,rtmpe&onlyFree=false&platform=dotcom&size=8&query=' + encodeURIComponent(title)) || 'null'); }
    catch (e) { log('ITVX search did not answer:', e.message); return undefined; }   // not kept: asked again next time
    const rows = ((j && j.results) || []).map((r) => {
      const d = r.data || {}, name = d.programmeTitle || d.filmTitle || d.specialTitle || '';
      return { type: String(r.entityType || ''), name, id: itvId(d.legacyId && d.legacyId.officialFormat), of: d.specialProgramme ? itvId(d.specialProgramme.legacyId && d.specialProgramme.legacyId.officialFormat) : null };
    }).filter((x) => x.id && sameName(x.name, title));
    const want = t && t.kind === 'movie' ? 'film' : 'programme';
    const hit = rows.find((x) => x.type === want) || rows.find((x) => x.type === 'programme') || rows[0];
    return hit ? { type: hit.type, id: hit.id, of: hit.of } : { none: true };
  }, 3 * 86400000);
  if (!found || found.none) return null;
  // a one-off that belongs to a programme (a Christmas special) is an episode of it; a film or a programme stands alone
  const prog = found.of || found.id.slice(0, 2), A = (x) => x.join('a');
  const one = found.id.length === 3 ? found.id : null;
  const page = !ITVX_PAGES ? null : await cached('itvx2|' + A(prog), async () => {
    let html = null;
    try { html = await catalogueGet(ITVX_SITE + '/watch/' + slug(title) + '/' + A(prog), 'text/html'); } catch (e) { return undefined; }
    const m = html && /<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/.exec(html);
    if (!m) return { slug: '', eps: [] };
    let pp = null;
    try { pp = (JSON.parse(m[1]).props || {}).pageProps || {}; } catch (e) { return { slug: '', eps: [] }; }
    const eps = [];
    for (const se of pp.seriesList || []) for (const x of se.titles || []) {
      const id = itvId(x.episodeId);
      if (id && id.length === 3) eps.push({ id: A(id), s: Number(x.series) || 0, e: Number(x.episode) || 0, at: Date.parse(x.broadcastDateTime || '') || 0, name: String(x.episodeTitle || '').slice(0, 80) });
    }
    return { slug: String((pp.programme && pp.programme.titleSlug) || '').replace(/[^a-z0-9-]/gi, ''), eps: eps.slice(0, 600) };
  }, 6 * 3600000);
  const sl = (page && page.slug) || slug(title), base = ITVX_WEB + '/watch/' + sl + '/' + A(prog);
  const out = { page: base, ep: '', how: page ? 'listing' : 'search only' };
  if (one && (!t || t.kind !== 'movie')) { out.ep = base + '/' + A(one); out.how = 'a one-off'; return out; }
  if (!page || !page.eps.length || !pr || (t && t.kind === 'movie')) return out;
  // which episode was in this slot: the one ITVX says went out then (an hour later on a +1 channel), else by its numbers
  const shift = /\+ ?1\b/.test(chName || '') ? 3600000 : 0;
  const byTime = pr.s ? page.eps.filter((x) => x.at && Math.abs(x.at - (pr.s - shift)) <= 10 * 60000) : [];
  const byNo = epNo && epNo.s && epNo.e ? page.eps.filter((x) => x.s === epNo.s && x.e === epNo.e) : [];
  const hit = byTime.length === 1 ? byTime[0] : byNo.length === 1 ? byNo[0] : null;
  if (hit) { out.ep = base + '/' + hit.id; out.how = byTime.length === 1 ? 'by broadcast time' : 'by episode number'; }
  return out;
}

// 5: its search gives the programme's name in addresses; a series' list gives each episode's.
async function c5Find(title, t, pr, epNo) {
  const q = '?platform=my5desktop&friendly=1';
  const show = await cached('c5a2|' + norm(title), async () => {
    const ask = async (text) => { const j = JSON.parse(await catalogueGet(C5_API + '/shows/search.json' + q + '&limit=8&query=' + encodeURIComponent(text)) || 'null'); return ((j && j.shows) || []).filter((x) => /^[a-z0-9-]+$/.test(x.f_name || '')); };
    try {
      let hit = (await ask(title)).find((x) => sameName(x.title, title)), rest = '';
      // "World's Strongest Man: 2026: The Final": the guide puts the episode after the programme's name
      const parts = title.split(':').map((x) => x.trim()).filter(Boolean);
      if (!hit && parts.length > 1) {
        const found = await ask(parts[0]);
        for (let k = parts.length - 1; k >= 1 && !hit; k--) { hit = found.find((x) => sameName(x.title, parts.slice(0, k).join(' '))); if (hit) rest = parts.slice(k).join(': '); }
      }
      return hit ? { f: hit.f_name, alone: !!hit.standalone, rest } : { none: true };
    } catch (e) { log('5\'s listing did not answer:', e.message); return undefined; }
  }, 3 * 86400000);
  if (!show || show.none) return null;
  const out = { page: C5_SITE + '/show/' + show.f, ep: '', how: 'listing' };
  if (show.alone || !pr || (t && t.kind === 'movie')) return out;
  const season = (n) => cached('c5b2|' + show.f + '|' + n, async () => {
    let j = null;
    try { j = JSON.parse(await catalogueGet(C5_API + '/shows/' + show.f + '/seasons/' + encodeURIComponent(n) + '/episodes.json' + q) || 'null'); } catch (e) { return undefined; }
    return ((j && j.episodes) || []).filter((x) => /^[a-z0-9-]+$/.test(x.f_name || '') && /^[a-z0-9-]+$/.test(x.sea_f_name || ''))
      .map((x) => ({ f: x.f_name, sf: x.sea_f_name, e: Number(x.ep_num) || 0, name: String(x.title || '').slice(0, 80), from: (Number(x.vod_s) || 0) * 1000 })).slice(0, 200);
  }, 6 * 3600000);
  let hit = null, how = '';
  if (epNo && epNo.s && epNo.e) { hit = ((await season(String(epNo.s))) || []).find((x) => x.e === epNo.e); how = 'by episode number'; }
  if (!hit) {
    // no numbers in the guide: by the episode's name, else by when 5 added it (around the time it was shown), in the two latest series
    const all = await cached('c5c|' + show.f, async () => {
      let j = null;
      try { j = JSON.parse(await catalogueGet(C5_API + '/shows/' + show.f + '/seasons.json' + q) || 'null'); } catch (e) { return undefined; }
      return ((j && j.seasons) || []).map((x) => String(x.seasonNumber || '')).filter((x) => /^[0-9A-Za-z-]+$/.test(x));
    }, 86400000);
    const names = [pr.st, show.rest, show.rest && show.rest.split(':').pop()].filter((x) => x && norm(x));
    const late = [];
    for (const n of (all || []).slice(-2).reverse()) {
      const eps = (await season(n)) || [];
      hit = eps.find((x) => names.some((nm) => sameName(x.name, nm)));
      if (hit) { how = 'by episode name'; break; }
      if (pr.s) late.push(...eps.filter((x) => x.from && x.from >= pr.s - 2 * 3600000 && x.from <= (pr.e || pr.s) + 6 * 3600000));
    }
    if (!hit && late.length === 1) { hit = late[0]; how = 'by when it was added'; }
  }
  if (hit) { out.ep = C5_SITE + '/show/' + show.f + '/' + hit.sf + '/' + hit.f; out.how = how; }
  return out;
}

async function waysFor(t, pr, names, epName, dbg, epNo) {
  const title = cleanTitle(pr.t);
  const w = (t && t.watch) || { link: '', list: [], more: false };
  const mk = (o) => Object.assign({ cands: [], base: null, ep: false }, o);
  const offer = (x, url, src, note) => { if (url) x.cands.push({ url, src, note }); };
  // A paid tier of a service already listed ("ITVX Premium" beside "ITVX") is the same place to go.
  const base = (n) => n.replace(/\s+premium$/i, '');
  const have = new Set(w.list.map((x) => x.name.toLowerCase()));
  const list = w.list.filter((x) => base(x.name) === x.name || !have.has(base(x.name).toLowerCase())).map((x) => {
    const d = DIRECT.find((r) => r[0].test(x.name));
    const viaTmdb = w.link ? { url: w.link, direct: false, note: 'via TMDB' } : null;
    if (d && d[2] !== 'search') { const y = mk({ name: x.name, logo: x.logo, kind: x.kind, base: viaTmdb }); offer(y, d[1](t.title), 'title', ''); return y; }
    return mk({ name: x.name, logo: x.logo, kind: x.kind, base: d ? { url: d[1](t.title), direct: true, note: d[2] } : viaTmdb });
  }).filter((x) => x.base || x.cands.length);
  const own = [];
  for (const [re, name, url, exact] of BROADCASTERS) {
    const on = (names || []).find((n) => re.test(n));
    if (!on) continue;
    const i = list.findIndex((x) => base(x.name).toLowerCase() === name.toLowerCase());
    const logo = i >= 0 ? list[i].logo : '';
    if (i >= 0) list.splice(i, 1);
    if (exact && name !== 'BBC iPlayer') {   // an address built from the title: a guess, with the front page behind it
      const y = mk({ name, logo, kind: 'Shown on ' + on, base: { url: new URL(url(title)).origin + '/', direct: true, note: 'open and search' } });
      offer(y, url(title), 'title', ''); own.push(y);
    } else own.push(mk({ name, logo, kind: 'Shown on ' + on, base: { url: url(title), direct: true, note: exact ? 'search' : 'open and search' } }));
  }
  let plogos = null;
  const logoFor = async (name) => {
    if (!TMDB_KEY) return '';
    plogos = plogos || await providerLogos();
    const id = canon(name);
    for (const k of Object.keys(plogos)) if (canon(k) === id && plogos[k]) return plogos[k];
    return '';
  };
  for (const x of own) if (!x.logo) x.logo = await logoFor(x.name);
  let all = own.concat(list);
  const eps = [];   // links to this one episode, found now
  // Each service's own page for the title, and for this episode, from the Streaming Availability API.
  const sa = await saShow(t);
  let credit = false, more = w.more;
  if (sa) {
    for (const o of sa.list) {
      let x = all.find((y) => canon(y.name) === o.id);
      if (!x) { x = mk({ name: o.name, logo: await logoFor(o.name), kind: o.type === 'free' ? 'Free' : 'Subscription' }); all.push(x); }
      offer(x, o.page, 'service', o.id === 'iplayer' && /\/iplayer\/episodes\//.test(o.page) ? 'all episodes' : 'its own page');
      x.sa = true; credit = true;
    }
    if (sa.paid) more = true;
    const e = saEpisode(sa, epNo, [pr.st, epName]);
    if (e) for (const o of e.o) { eps.push({ id: o.id, name: SA_NAMES[o.id] || o.id, url: o.u, by: 'sa' }); credit = true; }
    if (dbg) dbg.links = { servicesWithOwnPage: sa.list.length, seasonsWithEpisodeLinks: sa.seasons.length, episodesWithLinks: sa.seasons.reduce((n, x) => n + x.eps.length, 0), thisEpisodeFound: !!e };
  }
  if (dbg) Object.assign(dbg, { serviceLinks: !STREAM_KEY ? 'key not set' : saState.error || (sa ? 'found' : 'title not in its list'), linkLookupsToday: saState.used });
  const ids = t && t.wikidata ? await wdIds(t.wikidata) : null;
  if (dbg) Object.assign(dbg, { tmdbMatch: !!t, wikidataEntry: !!(t && t.wikidata), idsOnEntry: ids ? Object.keys(ids).length : 0, services: {}, bbc: null });
  if (ids) {
    // the title's own page on each service, where its id is recorded
    await Promise.all(all.map(async (x) => offer(x, await directLink(x.name, t, ids, dbg), 'wikidata', 'its own page')));
    const bbc = all.find((x) => x.name === 'BBC iPlayer');
    const pid = bbc ? await bbcPid(ids, t.title) : '';
    if (dbg && bbc) dbg.bbc = { idsFromWikidata: (ids.P827 || []).length, programmeFound: !!pid };
    if (pid) {
      offer(bbc, 'https://www.bbc.co.uk/iplayer/episodes/' + pid + '/' + slug(t.title), 'service', 'all episodes');
      const epList = await bbcEpisodes(pid);
      const ep = matchEpisode(epList, pr, epName);
      if (dbg) Object.assign(dbg.bbc, { episodesOnIplayer: epList.length, withSummary: epList.filter((x) => x.syn).length, guideHasEpisodeTitle: !!(pr.st || epName), guideDescriptionWords: words(pr.d).length, matched: !!ep });
      if (ep && !eps.some((x) => x.id === 'iplayer')) eps.push({ id: 'iplayer', name: 'BBC iPlayer', by: 'bbc', url: 'https://www.bbc.co.uk/iplayer/episode/' + ep.pid + '/' + slug(t.title + ' ' + ep.title) });
    }
  }

  // A programme on a BBC channel: iPlayer's schedule names the episode in that slot, so the link is exact.
  // It replaces a match made by title or description, and gives the programme's own page where nothing else did.
  const bbcBtn = all.find((x) => x.name === 'BBC iPlayer');
  if (bbcBtn && pr.s) {
    const slot = await bbcSlot(names[0], pr, dbg);
    if (slot) {
      const e = { id: 'iplayer', name: 'BBC iPlayer', by: 'bbc', url: 'https://www.bbc.co.uk/iplayer/episode/' + slot.pid + '/' + slug((slot.title + ' ' + slot.sub).trim()) };
      if (t && t.kind !== 'tv') {
        // a film has no episodes: the page in that slot is the film's own page, and it goes first
        bbcBtn.cands.unshift({ url: e.url, src: 'service', note: 'its own page' });
      } else {
        const i = eps.findIndex((x) => x.id === 'iplayer');
        if (i >= 0) eps[i] = e; else eps.push(e);
        if (slot.tleo && slot.tleo !== slot.pid) offer(bbcBtn, 'https://www.bbc.co.uk/iplayer/episodes/' + slot.tleo + '/' + slug(slot.title), 'service', 'all episodes');
      }
    }
  }

  // ITVX and 5: the programme's own page and this episode's, from the service's own listing. Like the BBC's schedule,
  // it replaces what was found another way.
  if (LISTINGS) for (const [id, find] of [['itvx', itvxFind], ['channel5', c5Find]]) {
    const btn = all.find((x) => canon(x.name) === id);
    if (!btn) continue;
    let r = null;
    try { r = await find(title, t, pr, epNo, names && names[0]); } catch (e) { log(id + ' listing failed:', e.message); }
    if (dbg) dbg[id] = r ? { programmePage: !!r.page, thisEpisode: !!r.ep, how: r.how } : { found: false, asked: listState.asked, failed: listState.failed, last: listState.last };
    if (!r) continue;
    if (r.page) btn.cands.unshift({ url: r.page, src: 'service', note: 'its own page' });
    if (r.ep && (!t || t.kind === 'tv')) {
      const e = { id, name: SA_NAMES[id], by: id, url: r.ep }, i = eps.findIndex((x) => x.id === id);
      if (i >= 0) eps[i] = e; else eps.push(e);
    } else if (r.ep && r.how === 'a one-off') btn.cands.unshift({ url: r.ep, src: 'service', note: 'its own page' });
  }

  // ---- our own store: what is kept wins by rank, what is found now is kept for next time
  const key = linkKey(t, title), now = Date.now();
  let rec = linkRec(key, title, false);
  const isBad = (u) => !!(rec && rec.bad[u]);
  const keep = (sid, name, c, by) => {
    rec = linkRec(key, title, true);
    const had = rec.s[sid];
    if (had && had.url === c.url && had.src === c.src) return;
    rec.s[sid] = { url: c.url, src: c.src, note: c.note || '', name, by: by || '', at: now }; links.dirty = true;
  };
  const out = [];
  for (const x of all) {
    const sid = canon(x.name);
    let cands = x.cands.slice();
    if (!cands.some((c) => c.src !== 'title') && GUESS[sid]) cands.push({ url: GUESS[sid](title), src: 'title', note: '' });
    cands = cands.map((c) => {
      if (c.src !== 'title') return c;
      if (!CHECK_GUESSES || NO_CHECK.test(c.url)) return { url: c.url, src: 'title', note: 'best guess' };
      const v = rec && rec.chk[c.url];
      if (v === 'ok') return { url: c.url, src: 'checked', note: 'its own page' };
      if (v === 'fail') return null;
      checkGuess(key, title, c.url);            // in the background; the answer is used next time
      return { url: c.url, src: 'title', note: 'best guess' };
    }).filter((c) => c && !isBad(c.url));
    let st = rec && rec.s[sid];
    // the service answered and no longer lists this: its old link goes
    if (st && st.by === 'sa' && sa && !x.sa) { delete rec.s[sid]; links.dirty = true; st = null; }
    if (st && isBad(st.url)) st = null;
    let pick = null;
    for (const c of cands) if (!pick || RANK[c.src] > RANK[pick.src]) pick = c;
    if (pick && RANK[pick.src] >= 3 && !(st && RANK[st.src] > RANK[pick.src])) keep(sid, x.name, pick, x.sa && pick.src === 'service' ? 'sa' : '');
    if (st && (!pick || RANK[st.src] > RANK[pick.src])) pick = { url: st.url, src: st.src, note: st.src === 'you' ? 'checked by you' : st.note || 'its own page' };
    if (pick) out.push({ name: x.name, logo: x.logo, kind: x.kind, url: pick.url, direct: true, note: pick.note, src: pick.src, sid });
    else if (x.base) out.push({ name: x.name, logo: x.logo, kind: x.kind, url: x.base.url, direct: x.base.direct, note: x.base.note, src: '', sid });
  }
  // links you gave for a service that is not otherwise listed, and kept ones when the service could not be asked
  if (rec) for (const sid of Object.keys(rec.s)) {
    const st = rec.s[sid];
    if (out.some((x) => x.sid === sid) || isBad(st.url)) continue;
    if (st.src === 'you' || (st.by === 'sa' && !sa)) out.push({ name: st.name, logo: await logoFor(st.name), kind: st.src === 'you' ? 'Added by you' : 'Saved',
      url: st.url, direct: true, note: st.src === 'you' ? 'checked by you' : st.note || 'its own page', src: st.src, sid });
  }
  // this one episode
  if (!t || t.kind === 'tv') {
    const ek = epKeyOf(pr, epNo);
    for (const e of eps) {
      if (isBad(e.url)) continue;
      rec = linkRec(key, title, true);
      const slot = rec.e[ek] = rec.e[ek] || {};
      if (!slot[e.id] || slot[e.id].src !== 'you') { if (!slot[e.id] || slot[e.id].url !== e.url) links.dirty = true; slot[e.id] = { url: e.url, src: 'service', name: e.name, by: e.by, at: slot[e.id] && slot[e.id].url === e.url ? slot[e.id].at : now }; }
    }
    const slot = (rec && rec.e[ek]) || {};
    for (const sid of Object.keys(slot)) {
      const st = slot[sid];
      if (isBad(st.url)) continue;
      // found by the links service earlier, and that service now answers without it: it has gone
      if (st.src !== 'you' && st.by !== 'bbc' && sa && !eps.some((e) => e.id === sid && e.url === st.url)) { delete slot[sid]; links.dirty = true; continue; }
      const i = out.findIndex((x) => x.sid === sid && !x.ep);
      const at = i >= 0 ? out[i] : null;
      out.splice(i >= 0 ? i : out.length, 0, { name: at ? at.name : st.name, logo: at ? at.logo : await logoFor(st.name), kind: 'This episode', url: st.url, direct: true,
        note: st.src === 'you' ? 'checked by you' : '', src: st.src, sid, ep: true });
    }
    if (rec && rec.e[ek] && !Object.keys(rec.e[ek]).length) delete rec.e[ek];
  }
  if (dbg) dbg.store = { episodeLinksKept: rec ? Object.values(rec.e).reduce((n, e) => n + Object.keys(e).length, 0) : 0, kept: rec ? Object.keys(rec.s).length : 0, checkedByYou: rec ? Object.values(rec.s).filter((x) => x.src === 'you').length : 0,
    markedWrong: rec ? Object.keys(rec.bad).length : 0, guesses: rec ? Object.values(rec.chk) : [] };
  const nuvio = !t ? '' : t.imdb ? 'nuvio://' + (t.kind === 'tv' ? 'series' : 'movie') + '/' + t.imdb
    : 'nuvio://tmdb/' + (t.kind === 'tv' ? 'tv' : 'movie') + '/' + t.id;
  return { nuvio, link: w.link, more: more && !!w.link, credit, episodic: !t || t.kind === 'tv',
    // ask: what the page may ask after a tap. verify: was it the right place. remove: take a link you gave away again.
    list: out.map((x) => ({ name: x.name, logo: x.logo, kind: x.kind, url: x.url, direct: x.direct, note: x.note, ep: !!x.ep,
      mark: x.src === 'you' ? 'you' : x.src === 'title' ? 'guess' : '', ask: x.src === 'you' ? 'remove' : x.src ? 'verify' : '' })) };
}
// ---------- the big-screen home page (/tv) ----------
// One request gives the page its rows: a spotlight, what is on now, films on TV in the next
// day or so, and catch-up links from our own store. Worked out at most once a minute.
const isFilm = (p, c) => p.e - p.s >= 70 * 60000 && (/film|movie/i.test(p.c || '') || /movie|cinema|film/i.test(c.group || '') || /film|cinema|movies/i.test(c.name));
const tvCache = { at: 0, body: null };
// A picture for a programme: its own, else one from another showing of the same title anywhere in the guide.
const artCache = { at: 0, by: new Map() };
function artFor(p) {
  if (!p) return '';
  if (p.i) return p.i;
  if (artCache.at !== state.refreshedAt) {
    artCache.at = state.refreshedAt; artCache.by = new Map();
    for (const [k, arr] of titles) {
      const hit = arr.find((x) => x.p.i);
      if (!hit) continue;
      artCache.by.set(k, hit.p.i);
      const k2 = norm(cleanTitle(hit.p.t)); if (!artCache.by.has(k2)) artCache.by.set(k2, hit.p.i);
    }
  }
  return artCache.by.get(norm(p.t)) || artCache.by.get(norm(cleanTitle(p.t))) || '';
}
async function tvHome(now) {
  if (tvCache.body && now - tvCache.at < 60000) return tvCache.body;
  const onNow = [], cand = [], horizon = now + 30 * 3600000;
  for (const c of state.channels) {
    const cur = nowNext(c, now).cur;
    if (cur && onNow.length < 30) onNow.push({ id: c.id, num: c.num, name: c.name, logo: !!c.logo, t: cleanTitle(cur.t), s: cur.s, e: cur.e, img: artFor(cur) });
    for (const p of progsFor(c)) {
      if (p.e <= now || p.s > horizon) continue;
      if (p.e - now >= 20 * 60000 && isFilm(p, c)) cand.push({ c, p });
    }
  }
  const num = (c) => (typeof c.num === 'number' ? c.num : 1e9);
  cand.sort((a, b) => (a.p.s <= now ? 0 : a.p.s) - (b.p.s <= now ? 0 : b.p.s) || num(a.c) - num(b.c));
  const seen = new Set(), per = new Map(), films = [];
  let live = 0;
  for (const x of cand) {
    const k = norm(cleanTitle(x.p.t)), on = x.p.s <= now, n = per.get(x.c.id) || 0;
    if (seen.has(k) || n >= 2 || (on && live >= 10)) continue;
    seen.add(k); per.set(x.c.id, n + 1); if (on) live++;
    films.push({ ch: x.c.id, num: x.c.num, name: x.c.name, logo: !!x.c.logo, s: x.p.s, e: x.p.e, t: cleanTitle(x.p.t), img: artFor(x.p), wide: '', on, _p: x.p, _c: x.c });
    if (films.length >= 24) break;
  }
  // Films get TMDB's wide still where there is one: guide pictures are often posters, which crop badly.
  // Answers are kept for a week, so only the first build after a guide change waits. Capped at four seconds.
  await Promise.race([Promise.all(films.map(async (f) => { try { const t = await lookup(f._p, f._c); if (t && t.backdrop) f.wide = t.backdrop; if (t && t.kind === 'movie' && t.id) { f.tmdb = t.id; f.rating = t.rating || 0; f.year = t.year || 0; } } catch (e) { /* guide picture */ } })),
    new Promise((r) => setTimeout(r, 4000))]);
  for (const f of films) { delete f._p; delete f._c; }
  // the spotlight: a film that is on now with a good while left, a different one every ten minutes
  const spots = cand.filter((x) => x.p.s <= now && x.p.e - now >= 25 * 60000).slice(0, 5);
  let spot = null;
  const pickd = spots.length ? spots[Math.floor(now / 600000) % spots.length] : null;
  const first = pickd || (() => { for (const c of state.channels) { const cur = nowNext(c, now).cur; if (cur && cur.e - now >= 15 * 60000) return { c, p: cur }; } return null; })();
  if (first) {
    let t = null;
    try { t = await lookup(first.p, first.c); } catch (e) { /* guide details only */ }
    spot = { ch: first.c.id, num: first.c.num, name: first.c.name, s: first.p.s, e: first.p.e, t: cleanTitle(first.p.t),
      d: (t && t.overview) || first.p.d || '', img: first.p.i || '', backdrop: (t && t.backdrop) || '',
      meta: t ? [t.year, t.cert, (t.genres || [])[0]].filter(Boolean) : [] };
  }
  const catchup = [];
  for (const r of Object.values(links.titles)) for (const sid of ['iplayer', 'itvx', 'all4', 'channel5']) {
    const x = r.s[sid];
    if (x && !r.bad[x.url]) catchup.push({ t: r.title, name: x.name, url: x.url, at: x.at, img: artFor({ t: r.title }) });
  }
  catchup.sort((a, b) => b.at - a.at);
  tvCache.at = now;
  // Shown in the days kept, on a channel whose broadcaster has a catch-up app: evening programmes, newest first,
  // one card per title, at most five per channel. Each opens its details, where the links are.
  const missed = [];
  if (HISTORY_DAYS) {
    const all = [], seenT = new Set(), perCh = new Map();
    for (const c of state.channels) {
      const b = BROADCASTERS.find((x) => x[0].test(c.name));
      if (!b) continue;
      for (const p of progsFor(c)) {
        if (p.e > now) break;
        if (new Date(p.s).getHours() < 18 || p.e - p.s < 25 * 60000 || /\b(news|weather|newsnight)\b/i.test(p.t)) continue;
        all.push({ c, p, svc: b[1] });
      }
    }
    all.sort((a, b) => b.p.s - a.p.s || num(a.c) - num(b.c));
    for (const x of all) {
      const k = norm(x.p.t), n = perCh.get(x.c.id) || 0;
      if (seenT.has(k) || n >= 5) continue;
      seenT.add(k); perCh.set(x.c.id, n + 1);
      missed.push({ ch: x.c.id, num: x.c.num, name: x.c.name, logo: !!x.c.logo, s: x.p.s, e: x.p.e, t: cleanTitle(x.p.t), img: artFor(x.p), svc: x.svc });
      if (missed.length >= 24) break;
    }
  }
  tvCache.body = { now, img: TMDB_IMG, spot, onNow, films, missed, catchup: catchup.slice(0, 20) };
  return tvCache.body;
}

// A link you give, or your verdict on one that was offered.
function saveVerdict(t, pr, epNo, body) {
  const title = cleanTitle(pr.t), key = linkKey(t, title), now = Date.now();
  const got = readLink(body.text || body.url);
  if (!got) return { error: 'no link' };
  const name = body.name && canon(body.name) ? String(body.name).slice(0, 40) : got.name;
  const sid = canon(name);
  const rec = linkRec(key, title, true);
  const ek = epKeyOf(pr, epNo);
  links.dirty = true;
  if (body.ok === false) {   // wrong: never offer it again, and forget it wherever it is kept
    rec.bad[got.url] = now;
    for (const k of Object.keys(rec.s)) if (rec.s[k].url === got.url) delete rec.s[k];
    for (const k of Object.keys(rec.e)) for (const k2 of Object.keys(rec.e[k])) if (rec.e[k][k2].url === got.url) delete rec.e[k][k2];
    return { ok: true, name, removed: true };
  }
  delete rec.bad[got.url];
  const episode = body.scope === 'episode' && (!t || t.kind === 'tv');
  if (episode) { rec.e[ek] = rec.e[ek] || {}; rec.e[ek][sid] = { url: got.url, src: 'you', name, at: now }; }
  else rec.s[sid] = { url: got.url, src: 'you', note: '', name, by: '', at: now };
  return { ok: true, name, scope: episode ? 'episode' : 'programme' };
}
function shapeMovie(d) {
  const gb = ((d.release_dates || {}).results || []).find((x) => x.iso_3166_1 === 'GB');
  const cert = gb ? (gb.release_dates.find((x) => x.certification) || {}).certification || '' : '';
  const crew = (d.credits || {}).crew || [];
  return { kind: 'movie', id: d.id, title: d.title, year: yearOf(d.release_date), runtime: d.runtime || 0,
    genres: (d.genres || []).map((g) => g.name).slice(0, 3), rating: d.vote_count > 20 ? Math.round(d.vote_average * 10) / 10 : 0,
    overview: d.overview || '', backdrop: d.backdrop_path || '', poster: d.poster_path || '', cert,
    imdb: /^tt\d+$/.test(d.imdb_id || '') ? d.imdb_id : '', watch: shapeWatch(d),
    wikidata: /^Q\d+$/.test((d.external_ids || {}).wikidata_id || '') ? d.external_ids.wikidata_id : '',
    by: crew.filter((c) => c.job === 'Director').map((c) => c.name).slice(0, 2),
    cast: ((d.credits || {}).cast || []).slice(0, 10).map((c) => ({ id: c.id || 0, n: c.name, r: c.character || '', p: c.profile_path || '' })) };
}
function shapeTv(d) {
  const gb = ((d.content_ratings || {}).results || []).find((x) => x.iso_3166_1 === 'GB');
  const first = yearOf(d.first_air_date), last = yearOf(d.last_air_date);
  const ended = /ended|canceled|cancelled/i.test(d.status || '');
  return { kind: 'tv', id: d.id, title: d.name, year: first, years: first ? (ended && last && last !== first ? first + ' to ' + last : first) : '',
    seasons: (d.seasons || []).filter((x) => x.season_number > 0).map((x) => ({ n: x.season_number, count: x.episode_count })),
    genres: (d.genres || []).map((g) => g.name).slice(0, 3), rating: d.vote_count > 20 ? Math.round(d.vote_average * 10) / 10 : 0,
    overview: d.overview || '', backdrop: d.backdrop_path || '', poster: d.poster_path || '', cert: gb ? gb.rating || '' : '',
    imdb: /^tt\d+$/.test((d.external_ids || {}).imdb_id || '') ? d.external_ids.imdb_id : '', watch: shapeWatch(d),
    wikidata: /^Q\d+$/.test((d.external_ids || {}).wikidata_id || '') ? d.external_ids.wikidata_id : '',
    by: (d.created_by || []).map((c) => c.name).slice(0, 2),
    cast: ((d.aggregate_credits || {}).cast || []).slice(0, 10).map((c) => ({ id: c.id || 0, n: c.name, r: ((c.roles || [])[0] || {}).character || '', p: c.profile_path || '' })) };
}

async function lookup(p, ch) {
  if (!TMDB_KEY) return null;
  const title = cleanTitle(p.t), kind = guessKind(p, ch), mins = (p.e - p.s) / 60000;
  if (norm(title).length < 2) return null;
  const yr = kind === 'tv' ? '' : p.y || descYear(p.d);
  const home = !!ch && BROADCASTERS.some((b) => b[0].test(ch.name || ''));
  const key = 'find4|' + (kind || 'any') + '|' + norm(title) + '|' + yr + (home ? '|gb' : '');   // "find4": answers kept before a title could be matched by another name TMDB has for it
  const found = await cached(key, async () => {
    const q = encodeURIComponent(title), asked = [];
    let res, hit = null;
    if (!kind && yr && mins >= 70) {            // film length and a year: ask for the film of that year first
      const byYear = await tmdbGet('/search/movie?language=en-GB&query=' + q + '&year=' + yr);
      if (byYear === undefined) return undefined;
      hit = pickResult(byYear && byYear.results, title, 'movie', yr, mins);
      if (hit) return { mt: hit.mt, id: hit.id };
      asked.push(...((byYear && byYear.results) || []).slice(0, 2).map((r) => Object.assign({ mt: 'movie' }, r)));
    }
    if (kind === 'movie') res = await tmdbGet('/search/movie?language=en-GB&query=' + q + (yr ? '&year=' + yr : ''));
    else if (kind === 'tv') res = await tmdbGet('/search/tv?language=en-GB&query=' + q);
    else res = await tmdbGet('/search/multi?language=en-GB&query=' + q);
    if (res === undefined) return undefined;
    hit = pickResult(res && res.results, title, kind, yr, mins, home);
    if (!hit && kind === 'movie' && yr) {      // guide year can be a little out: try without it, but not a film from another time
      const again = await tmdbGet('/search/movie?language=en-GB&query=' + q);
      hit = pickResult(((again && again.results) || []).filter((r) => !r.release_date || Math.abs(+yearOf(r.release_date) - +yr) <= 3), title, kind, '', mins);
      asked.push(...((again && again.results) || []).slice(0, 2).map((r) => Object.assign({ mt: r.media_type || kind }, r)));
    }
    // TMDB found something, but under another name: the guide says "Zootropolis", TMDB's own name for it is "Zootopia".
    // It stands only if the guide's title is one of the names TMDB lists for it (and a film is not from another time).
    if (!hit) {
      asked.unshift(...((res && res.results) || []).slice(0, 3).map((r) => Object.assign({ mt: r.media_type || kind }, r)));
      const tried = new Set(), want = partNum(norm(title));
      for (const r of asked) {
        if ((r.mt !== 'movie' && r.mt !== 'tv') || tried.has(r.mt + r.id) || tried.size >= 3) continue;
        if (r.mt === 'movie' && ((yr && r.release_date && Math.abs(+yearOf(r.release_date) - +yr) > 3) || (kind === 'tv'))) continue;
        if (r.mt === 'tv' && (kind === 'movie' || (!kind && mins >= 70 && yr))) continue;
        tried.add(r.mt + r.id);
        const alt = await tmdbGet('/' + r.mt + '/' + r.id + '/alternative_titles');
        if (((alt && (alt.titles || alt.results)) || []).some((x) => x && x.title && partNum(norm(x.title)) === want)) { hit = r; break; }
      }
    }
    return hit ? { mt: hit.mt, id: hit.id } : null;
  });
  if (!found) return null;
  return cached(found.mt + '|' + found.id + '|w4', async () => {   // "w3": answers kept by earlier versions lack where-to-watch and the Wikidata id
    const d = found.mt === 'movie'
      ? await tmdbGet('/movie/' + found.id + '?language=en-GB&append_to_response=credits,release_dates,watch/providers,external_ids')
      : await tmdbGet('/tv/' + found.id + '?language=en-GB&append_to_response=aggregate_credits,content_ratings,watch/providers,external_ids');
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
// A session is one channel pulled from Dispatcharr and repackaged for browsers. The app
// makes the request to Dispatcharr itself and feeds ffmpeg, so it can tell a refusal
// ("all connections in use") from a stream that is down.

const ended = new Map();        // client -> {why, at, ch}: lets the page say why its stream stopped
const ownTries = [];            // stream requests this app made itself: [{uuid, at}]
const chanProfile = new Map();  // channel id -> the Dispatcharr connection profile it last played on
const cool = { until: 0, profiles: new Set() };
const chUuid = (ch) => (/\/stream\/([0-9a-f-]{36})/i.exec(ch.url) || [])[1] || '';

// What a stream carries: picture, sound tracks, subtitle tracks. Read from ffmpeg's own
// description of its input whenever a channel is played, so it costs no extra connection.
// It is what reaches this app after Dispatcharr, which may pass on fewer tracks than the provider sends.
function parseTracks(text) {
  const out = { video: null, audio: [], subs: [] };
  let inInput = false;
  for (const line of text.split('\n')) {
    if (/^Input #0/.test(line)) { inInput = true; continue; }
    if (/^(Output #0|Stream mapping:)/.test(line)) break;
    if (!inInput) continue;
    const m = /^\s*Stream #0:\d+(?:\[[^\]]*\])?(?:\((\w+)\))?: (Video|Audio|Subtitle): ([\w-]+)(.*)$/.exec(line);
    if (!m) continue;
    const lang = m[1] || '', codec = m[3], rest = m[4];
    if (m[2] === 'Video' && !out.video) out.video = { codec, size: (/(\d{3,4}x\d{3,4})/.exec(rest) || [])[1] || '',
      fps: +((/([\d.]+) fps/.exec(rest) || [])[1] || 0) || 0, bits: /p10(le|be)?\b|Main 10/.test(rest) ? 10 : 8,
      hdr: /arib-std-b67/.test(rest) ? 'HLG' : /smpte2084/.test(rest) ? 'HDR10' : /bt2020/.test(rest) ? 'wide colour' : '' };
    else if (m[2] === 'Audio') out.audio.push({ lang, codec, ch: (/(mono|stereo|5\.1|7\.1|\d+ channels)/.exec(rest) || [])[1] || '',
      note: /visual impaired|descriptions/.test(rest) ? 'audio description' : /hearing impaired/.test(rest) ? 'hearing impaired' : '' });
    else if (m[2] === 'Subtitle') out.subs.push({ lang, codec });
  }
  return out.video || out.audio.length ? out : null;
}
function loadTracks() {
  try { for (const [k, v] of JSON.parse(fs.readFileSync(TRACKS_FILE, 'utf8'))) tracks.set(k, v); log('track notes loaded:', tracks.size); } catch (e) { /* none yet */ }
}
setInterval(() => {
  if (!tracksDirty) return;
  tracksDirty = false;
  fs.writeFile(TRACKS_FILE, JSON.stringify([...tracks]), (err) => { if (err) log('track notes not saved:', err.code || err.message); });
}, 30000).unref();

// When this app lets go of a stream, Dispatcharr takes a few seconds to count the connection as free.
// A channel asked for inside that time is refused once, then gets a second and third go straight away:
// that is what a change of channel is when a TV holds the other connection.
let letGoAt = 0;
const SOON_MS = 9000, AGAIN_MS = 2000;
function endSession(sess, why) {
  if (sess.rq && why !== 'no free connection') letGoAt = Date.now();
  if (why !== 'no free connection') try { logPlay(sess, Date.now()); } catch (e) { log('viewing log:', e.message); }
  if (sessions.get(sess.ch) === sess) sessions.delete(sess.ch);
  for (const c of sess.viewers.keys()) ended.set(c, { why, at: Date.now(), ch: sess.ch });
  sess.viewers.clear();
  try { if (sess.rq) sess.rq.destroy(); } catch (e) { /* already gone */ }
  try { if (sess.proc) sess.proc.kill('SIGKILL'); } catch (e) { /* already gone */ }
  fs.rm(sess.dir, { recursive: true, force: true }, () => {});
  log('stopped', sess.ch, why);
}

// The same, for a try that never got a connection: it must not count as giving one up.
function endSessionQuiet(sess) { const at = letGoAt; endSession(sess, 'no free connection'); letGoAt = at; }

function dropViewer(sess, client, why) {
  if (!sess.viewers.delete(client)) return;
  ended.set(client, { why, at: Date.now(), ch: sess.ch });
  if (!sess.viewers.size) endSession(sess, why);
}

// Ask Dispatcharr for the stream. Resolves {up} with the open response, or {error, detail}.
function openUpstream(address, sess, hops) {
  return new Promise((resolve) => {
    let u;
    try { u = new URL(address); } catch (e) { return resolve({ error: 'unavailable', detail: 'bad stream address' }); }
    const rq = (u.protocol === 'https:' ? https : http).get(u, { headers: { 'User-Agent': UA } }, (up) => {
      rq.setTimeout(0);
      if (up.statusCode >= 300 && up.statusCode < 400 && up.headers.location && (hops || 0) < 3) {
        up.resume();
        return resolve(openUpstream(new URL(up.headers.location, u).href, sess, (hops || 0) + 1));
      }
      if (up.statusCode !== 200) {
        let body = '';
        up.on('data', (d) => { if (body.length < 2000) body += d; });
        up.on('end', () => {
          let msg = '';
          try { msg = String(JSON.parse(body).error || ''); } catch (e) { msg = body.slice(0, 120); }
          const full = up.statusCode === 429 || /maximum connection limits|limit exceeded/i.test(msg);
          resolve({ error: full ? 'busy' : 'unavailable', why: 'limit', detail: 'Dispatcharr answered ' + up.statusCode + (msg ? ': ' + msg : '') });
        });
        return;
      }
      resolve({ up });
    });
    sess.rq = rq;
    rq.setTimeout(15000, () => rq.destroy(new Error('no answer from Dispatcharr')));
    rq.on('error', (e) => resolve({ error: 'unavailable', detail: e.message }));
  });
}

// After a restart the app answers before ffmpeg has been put back (it is installed in the background).
// Until it is there nothing can play, and no connection is taken to find that out.
const ff = { ok: false, at: 0 };
function ffmpegReady() {
  if (ff.ok) return true;
  if (Date.now() - ff.at < 3000) return false;
  ff.at = Date.now();
  try { ff.ok = spawnSync(FFMPEG, ['-version'], { stdio: 'ignore', timeout: 5000 }).status === 0; } catch (e) { ff.ok = false; }
  if (ff.ok) log('ffmpeg is ready');
  return ff.ok;
}

// Update from the app itself. The container fetches the code at each start, so stopping the app is the update:
// Docker starts it again at once. The check asks the same place the start command fetches from.
const SOURCE_URL = (process.env.SOURCE_URL || 'https://raw.githubusercontent.com/mhale76/nuvio-art/home-tv-stage1/tools/home-tv').replace(/\/+$/, '');
const BOOT = Date.now();
const upd = { at: 0, latest: '', error: '' };
const newer = (a, b) => { const x = String(a).split('.').map(Number), y = String(b).split('.').map(Number); for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); } return false; };
async function latestVersion() {
  if (Date.now() - upd.at < 60000) return upd;
  upd.at = Date.now();
  try {
    const r = await fetch(SOURCE_URL + '/server.js', { signal: AbortSignal.timeout(10000), headers: { 'User-Agent': 'HomeTV/' + VERSION } });
    if (!r.ok) throw new Error('answered ' + r.status);
    const m = /const VERSION = '([\d.]+)'/.exec(await r.text());
    if (!m) throw new Error('no version found');
    upd.latest = m[1]; upd.error = '';
  } catch (e) { upd.error = e.name === 'TimeoutError' ? 'no answer' : String(e.message || e); }
  return upd;
}

function startSession(ch) {
  const sid = crypto.randomBytes(8).toString('hex');
  const dir = path.join(WORK, sid);
  fs.mkdirSync(dir, { recursive: true });
  const sess = { sid, ch: ch.id, uuid: chUuid(ch), dir, proc: null, rq: null, viewers: new Map(),
    startedAt: Date.now(), exited: false, lastErr: '', ready: null, profile: null };
  sessions.set(ch.id, sess);
  tv.resync = true;
  ownTries.push({ uuid: sess.uuid, at: Date.now() });
  while (ownTries.length > 50) ownTries.shift();
  log('starting', ch.id, sid);
  sess.ready = (async () => {
    if (!ffmpegReady()) return { error: 'unavailable', why: 'setup', detail: 'Home TV was restarted a moment ago and the player is still being set up. Try again in a minute.' };
    const r = await openUpstream(ch.url, sess);
    if (sessions.get(ch.id) !== sess) { if (r.up) r.up.destroy(); return { error: 'unavailable', detail: 'stopped before it started' }; }
    if (r.error) return r;
    const args = ['-hide_banner', '-loglevel', 'info', '-nostats', '-fflags', '+genpts+discardcorrupt',
      '-i', 'pipe:0', '-map', '0:v:0', '-map', '0:a:0?', '-c:v', 'copy',
      '-c:a', 'aac', '-ac', '2', '-b:a', '160k',
      '-f', 'hls', '-hls_time', '2', '-hls_list_size', '8',
      '-hls_flags', 'delete_segments+independent_segments+omit_endlist',
      '-hls_segment_type', 'fmp4', '-hls_fmp4_init_filename', 'init.mp4',
      '-hls_segment_filename', path.join(dir, 's%05d.m4s'), path.join(dir, 'index.m3u8')];
    const proc = sess.proc = spawn(FFMPEG, args, { stdio: ['pipe', 'ignore', 'pipe'] });
    let head = '';
    proc.stderr.on('data', (b) => {
      const text = String(b);
      if (head !== null) {   // the opening lines describe the input: note what the channel carries
        head += text;
        if (/\n(Output #0|Stream mapping:)/.test(head) || head.length > 20000) {
          const t = parseTracks(head); head = null;
          if (t) { t.at = Date.now(); tracks.set(ch.id, t); tracksDirty = true; }
        }
      }
      // keep the last real message for error reports; skip the routine chatter
      const keep = text.split('\n').filter((l) => l.trim() && !/Opening '|^\s*(Stream|Input|Output|Metadata|Duration|Program|encoder|service_|variant_|major_brand|minor_version|compatible_brands|Press \[q\])|^\[(hls|mp4|aac) @/.test(l)).join('\n');
      if (keep) sess.lastErr = (sess.lastErr + '\n' + keep).slice(-400);
    });
    proc.stdin.on('error', () => {});   // ffmpeg has gone; the exit handler deals with it
    proc.on('error', (e) => { sess.exited = true; sess.lastErr = String(e.message); });
    proc.on('exit', () => { sess.exited = true; if (sessions.get(ch.id) === sess) endSession(sess, 'source ended'); });
    r.up.on('error', () => {});
    r.up.pipe(proc.stdin);
    const ok = await waitReady(sess);
    if (!ok) return { error: 'unavailable', detail: sess.lastErr.split('\n').filter(Boolean).pop() || 'no picture arrived' };
    log('started', ch.id, sid);
    learnProfile(sess);
    return { ok: true };
  })();
  return sess;
}

function waitReady(sess) {
  const playlist = path.join(sess.dir, 'index.m3u8');
  return new Promise((resolve) => {
    const tick = () => {
      if (fs.existsSync(playlist)) return resolve(true);
      if (sess.exited || sessions.get(sess.ch) !== sess || Date.now() - sess.startedAt > START_TIMEOUT_MS) return resolve(false);
      setTimeout(tick, 250);
    };
    tick();
  });
}

// A viewer holds a session by asking for the playlist and segments. One who pauses, or whose
// phone is locked or showing another app, tells us; the stream is then let go after a while,
// decided here, because a page that is out of sight cannot be trusted to keep time.
setInterval(() => {
  const now = Date.now();
  for (const sess of [...sessions.values()]) {
    for (const [c, v] of [...sess.viewers]) {
      if (v.state === 'ok') { if (now - v.seen > IDLE_MS) dropViewer(sess, c, 'gone'); }
      else if (now - v.since > (v.state === 'away' ? AWAY_MS : PAUSE_MS)) dropViewer(sess, c, v.state);
    }
    if (sessions.get(sess.ch) === sess && !sess.viewers.size && now - sess.startedAt > IDLE_MS) endSession(sess, 'nobody watching');
  }
  for (const [c, e] of ended) if (now - e.at > 600000) ended.delete(c);
}, 5000).unref();

// ---------- TVs come first ----------
// Dispatcharr has no priority setting: when every connection is in use it refuses the next
// request, whoever asks. This watches Dispatcharr's log for a refusal that is not this app's
// own, and lets go of a phone's stream so the TV gets the connection. The TV players ask
// again by themselves about once a second, so they normally start a few seconds later.
// Needs an administrator sign-in for Dispatcharr (DISPATCHARR_USER / DISPATCHARR_PASS),
// used only to read its log and status, and to stop this app's own stream there.

const tv = { on: !!(D_USER && D_PASS), token: '', error: D_USER && D_PASS ? null : 'sign-in details not set',
  cursor: '', polling: false, lastPoll: 0, resync: false, backoff: 0, full: [], yielding: false, lastYield: 0, yields: 0, last: null };

async function dLogin() {
  const r = await fetch(DISPATCHARR + '/api/accounts/token/', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: D_USER, password: D_PASS }) });
  if (!r.ok) throw new Error(r.status === 401 || r.status === 400 ? 'Dispatcharr did not accept the sign-in details' : 'Dispatcharr sign-in answered ' + r.status);
  tv.token = (await r.json()).access || '';
  if (!tv.token) throw new Error('Dispatcharr sign-in gave no token');
}
async function dFetch(pathq, opt) {
  if (!tv.token) await dLogin();
  const go = () => fetch(DISPATCHARR + pathq, Object.assign({}, opt, { headers: { Authorization: 'Bearer ' + tv.token } }));
  let r = await go();
  if (r.status === 401) { await dLogin(); r = await go(); }
  return r;
}
async function dStatus() {
  const r = await dFetch('/proxy/ts/status');
  if (!r.ok) throw new Error('Dispatcharr status answered ' + r.status);
  return new Map(((await r.json()).channels || []).map((c) => [String(c.channel_id), c]));
}
const onlyOurs = (d) => (d.clients || []).length > 0 && d.clients.every((c) => String(c.user_agent || '').indexOf('HomeTV') === 0);

function learnProfile(sess) {
  if (!tv.on) return;
  setTimeout(async () => {
    try {
      const d = (await dStatus()).get(sess.uuid);
      if (d && d.m3u_profile_id != null) { sess.profile = Number(d.m3u_profile_id); chanProfile.set(sess.ch, sess.profile); }
    } catch (e) { /* learned next time */ }
  }, 1500);
}

async function yieldToTv(uuid) {
  const now = Date.now();
  if (tv.yielding || now - tv.lastYield < 2500 || !sessions.size) return;
  tv.yielding = true;
  try {
    const full = new Set(tv.full.filter((x) => now - x.at < 5000).map((x) => x.p));
    const status = await dStatus();
    const mine = [...sessions.values()].filter((s) => s.uuid && s.uuid !== uuid)
      .map((s) => ({ s, d: status.get(s.uuid) }))
      .filter((x) => x.d && onlyOurs(x.d) && (!full.size || full.has(Number(x.d.m3u_profile_id))))
      .sort((a, b) => b.s.startedAt - a.s.startedAt);
    if (!mine.length) { log('a TV was refused a connection, but no phone stream is holding one it could use'); return; }
    const v = mine[0];
    cool.until = Date.now() + COOL_MS;
    cool.profiles = full.size ? full : new Set([Number(v.d.m3u_profile_id)]);
    const wanted = state.channels.find((c) => chUuid(c) === uuid);
    tv.yields++; tv.last = { at: Date.now(), gave: v.s.ch, to: wanted ? wanted.name : 'a channel' };
    log('TV needs a connection for', wanted ? wanted.name : uuid, '- letting go of', v.s.ch);
    const gone = v.s.uuid;
    endSession(v.s, 'tv');
    // Tell Dispatcharr to let go now, not when it notices the phone has left.
    dFetch('/proxy/ts/stop/' + gone, { method: 'POST' }).catch(() => {});
  } catch (e) { tv.error = e.message; log('TV priority:', e.message); }
  finally { tv.yielding = false; tv.lastYield = Date.now(); }
}

async function watchLog() {
  if (!tv.on || tv.polling) return;
  const now = Date.now();
  // Once a second while a phone is watching; otherwise just often enough to keep our place in the log.
  if (now < tv.backoff || now - tv.lastPoll < (sessions.size && !tv.resync ? 900 : tv.resync ? 0 : 20000)) return;
  tv.polling = true; tv.lastPoll = now;
  // A stream has just started: skip what the log said before it did, so an old refusal is not acted on.
  const resync = tv.resync; tv.resync = false;
  try {
    const r = await dFetch('/api/core/logs/dispatcharr.log/' + (tv.cursor ? '?cursor=' + encodeURIComponent(tv.cursor) : ''));
    if (!r.ok) throw new Error('Dispatcharr log answered ' + r.status);
    const j = await r.json();
    const first = !tv.cursor;
    tv.cursor = j.cursor || '';
    tv.error = null;
    if (first || j.reset || resync || !sessions.size) return;   // old news, or nothing of ours to give up
    for (const line of String(j.content || '').split('\n')) {
      if (/Requested stream for channel/.test(line)) { tv.full.length = 0; continue; }   // a new request: its full connections follow
      let m = /Profile (\d+) at max connections/.exec(line);
      if (m) { tv.full.push({ p: Number(m[1]), at: now }); if (tv.full.length > 40) tv.full.shift(); continue; }
      m = /No stream available for channel ([0-9a-f-]{36}): .*maximum connection limits/i.exec(line);
      if (!m) continue;
      const uuid = m[1];
      if (ownTries.some((t) => t.uuid === uuid && now - t.at < 8000)) continue;   // that was a phone asking
      yieldToTv(uuid);
    }
  } catch (e) { tv.error = e.message; tv.token = ''; tv.backoff = Date.now() + 30000; }   // wrong details or Dispatcharr down: do not hammer it
  finally { tv.polling = false; }
}
if (tv.on) setInterval(watchLog, 500).unref();

// ---------- http ----------

// ---------- you: what has been watched, from MDBList ----------
// With MDBLIST_KEY set, the app reads the account's watched history, part-watched titles,
// watchlist and list names, keeps them in a small file, and builds the "For you" page from them.
// Nuvio reports viewing to MDBList (and to Trakt) once MDBList is connected in Nuvio's Tracking settings.
const MDB_KEY = (process.env.MDBLIST_KEY || '').trim();
// His AIOStreams add-on's address (the manifest link, or the address without /manifest.json). It carries his own
// details, so it lives only in this setting: it is never logged, never sent to a page or the app, and not kept in the cache file.
// The Series Fix add-on on the same box (tools/series-fix.js): shows whose numbering the databases split (Bake Off) or
// whose specials are numbered differently by the releases only find their sources through it. A series is asked for
// there first; it answers nothing for a show it has no fix for, and the question then goes to AIOStreams itself.
// SERIES_FIX_URL=off switches that off; unset, it is looked for beside Dispatcharr on port 7020.
const FIX_URL = /^(off|no|0)$/i.test((process.env.SERIES_FIX_URL || '').trim()) ? ''
  : ((process.env.SERIES_FIX_URL || '').trim() || DISPATCHARR.replace(/:\d+$/, '') + ':7020').replace(/\/manifest\.json.*$/, '').replace(/\/+$/, '');
const AIO_URL = (process.env.AIOSTREAMS_URL || '').trim().replace(/^stremio:\/\//, 'https://').replace(/\/manifest\.json.*$/, '').replace(/\/+$/, '');
const MDB = (process.env.MDBLIST_URL || 'https://api.mdblist.com').replace(/\/$/, '');
const ME_FILE = process.env.ME_FILE || '/data/me.json';
const ME_REFRESH_MS = Math.max(2, parseInt(process.env.MDBLIST_MINUTES || '10', 10) || 10) * 60000;
const me = { ok: null, error: MDB_KEY ? null : 'key not set', at: 0, user: '', films: [], shows: [], playback: [], watchlist: [], lists: [], busy: false, shape: {} };
const fy = { at: 0, body: null };

async function mdbGet(pathq, query) {
  const u = new URL(MDB + pathq);
  for (const [k, v] of Object.entries(query || {})) u.searchParams.set(k, v);
  u.searchParams.set('apikey', MDB_KEY);
  const r = await fetch(u, { headers: { Accept: 'application/json', 'User-Agent': UA }, signal: AbortSignal.timeout(15000) });
  if (r.status === 401 || r.status === 403) throw new Error('key rejected');
  if (r.status === 429) throw new Error('MDBList asked us to slow down');
  if (!r.ok) throw new Error('MDBList answered ' + r.status);
  return r.json();
}
// Every page of a list: MDBList pages by cursor or by offset, depending on the endpoint.
async function mdbPages(pathq, query) {
  const out = [];
  let q = Object.assign({ limit: '1000' }, query);
  for (let n = 0; n < 20; n++) {
    const body = await mdbGet(pathq, q);
    out.push(body);
    const pg = (body && !Array.isArray(body) && (body.pagination || body)) || {};
    const more = pg.has_more === true || (pg.has_more === undefined && pg.offset != null && pg.limit != null && pg.total != null && pg.offset + pg.limit < pg.total);
    if (pg.next_cursor) q = Object.assign({ limit: '1000' }, query, { cursor: String(pg.next_cursor) });
    else if (more && pg.offset != null && pg.limit != null) q = Object.assign({ limit: '1000' }, query, { offset: String(pg.offset + pg.limit) });
    else break;
  }
  return out;
}
const mdbTime = (v) => { const t = Date.parse(v || ''); return isNaN(t) ? 0 : t; };
function mdbMedia(o) {
  o = o || {};
  const ids = o.ids || o;
  const imdb = String(ids.imdb || ids.imdbid || o.imdb_id || '');
  return { imdb: /^tt\d+$/.test(imdb) ? imdb : '', tmdb: Number(ids.tmdb || ids.tmdbid || 0) || 0, title: String(o.title || o.name || ''),
    year: parseInt(o.year || o.release_year, 10) || 0, poster: String(o.poster || ''), backdrop: String(o.backdrop || o.background || '') };
}
const meKey = (m) => m.imdb || (m.tmdb ? 'tmdb:' + m.tmdb : 'title:' + norm(m.title));
function parseWatched(bodies) {
  const films = new Map(), shows = new Map();
  const show = (o) => { const m = mdbMedia(o), k = meKey(m); if (!shows.has(k)) shows.set(k, Object.assign(m, { eps: {}, last: 0 })); return shows.get(k); };
  const mark = (sh, s, e, at) => { if (!(s >= 0) || !(e >= 1) || !at) return; const k = s + ':' + e; if (!sh.eps[k] || at > sh.eps[k]) sh.eps[k] = at; if (at > sh.last) sh.last = at; };
  for (const b of bodies) {
    if (!b || Array.isArray(b)) continue;
    for (const row of b.movies || []) {
      const m = mdbMedia(row.movie || row), at = mdbTime(row.last_watched_at || row.watched_at);
      if (!m.title && !m.imdb && !m.tmdb) continue;
      const k = meKey(m), old = films.get(k);
      if (!old || at > old.at) films.set(k, Object.assign(m, { at }));
    }
    for (const row of b.shows || []) {
      const sh = show(row.show || row);
      const at = mdbTime(row.last_watched_at || row.watched_at);
      if (at > sh.last && !(row.seasons || []).length) sh.whole = at;      // marked watched as a whole, no episodes listed
      for (const se of row.seasons || []) for (const ep of se.episodes || []) mark(sh, Number(se.number != null ? se.number : se.season), Number(ep.number != null ? ep.number : ep.episode), mdbTime(ep.last_watched_at || ep.watched_at));
    }
    for (const row of b.episodes || []) {
      const ep = row.episode || {}, parent = row.show || ep.show;
      if (!parent) continue;
      mark(show(parent), Number(ep.season), Number(ep.number != null ? ep.number : ep.episode), mdbTime(row.last_watched_at || row.watched_at));
    }
  }
  for (const sh of shows.values()) if (!sh.last && sh.whole) sh.last = sh.whole;
  return { films: [...films.values()].sort((a, b) => b.at - a.at), shows: [...shows.values()].filter((x) => x.last).sort((a, b) => b.last - a.last) };
}
function parsePlayback(body) {
  const out = [];
  for (const row of Array.isArray(body) ? body : (body && body.playback) || []) {
    const ep = row.episode || null, film = row.type === 'movie';
    const parent = film ? row.movie : row.show || (ep && ep.show);
    if (!parent || (!film && row.type !== 'episode')) continue;
    const pct = parseFloat(row.progress);
    if (!(pct >= 0 && pct <= 100)) continue;
    const m = mdbMedia(parent);
    out.push(Object.assign(m, { kind: film ? 'movie' : 'tv', pct: Math.round(pct * 10) / 10, at: mdbTime(row.paused_at || row.updated_at),
      s: ep ? Number(ep.season) : null, e: ep ? Number(ep.number != null ? ep.number : ep.episode) : null, epTitle: ep ? String(ep.title || ep.name || '') : '', runtime: parseInt(row.runtime, 10) || 0 }));
  }
  return out.sort((a, b) => b.at - a.at);
}
function parseListItems(bodies) {
  const out = [], seen = new Set();
  const add = (row, kind) => {
    const t = String(row.mediatype || row.type || kind || '');
    if (t === 'season' || t === 'episode') return;
    const m = mdbMedia(row.movie || row.show || row);
    if (!m.tmdb && Number(row.id) > 0 && !row.ids) m.tmdb = Number(row.id);
    m.kind = /show|series|tv/.test(t) ? 'tv' : 'movie';
    m.desc = String(row.description || '');
    m.genres = Array.isArray(row.genres) ? row.genres.map((g) => String((g && g.title) || (g && g.name) || g)).slice(0, 3) : [];
    const k = m.kind + '|' + meKey(m);
    if ((!m.title && !m.imdb && !m.tmdb) || seen.has(k)) return;
    seen.add(k); out.push(m);
  };
  for (const b of bodies) {
    if (Array.isArray(b)) { b.forEach((r) => add(r)); continue; }
    if (!b) continue;
    if (Array.isArray(b.items)) b.items.forEach((r) => add(r));
    (b.movies || []).forEach((r) => add(r, 'movie'));
    (b.shows || []).forEach((r) => add(r, 'show'));
  }
  return out;
}
// The outline of an answer (names of fields and how many), never the contents. For checking a new source from outside.
function shapeOf(v, depth) {
  if (Array.isArray(v)) return '[' + v.length + (v.length && depth > 0 ? ' x ' + shapeOf(v[0], depth - 1) : '') + ']';
  if (v && typeof v === 'object') return depth > 0 ? '{' + Object.keys(v).slice(0, 24).map((k) => k + ':' + shapeOf(v[k], depth - 1)).join(', ') + '}' : '{…}';
  return typeof v;
}
function loadMe() {
  try {
    const j = JSON.parse(fs.readFileSync(ME_FILE, 'utf8'));
    if (j && j.v === 1) for (const k of ['at', 'user', 'films', 'shows', 'playback', 'watchlist', 'lists']) if (j[k] !== undefined) me[k] = j[k];
    if (me.at) log('MDBList: loaded', me.films.length, 'films and', me.shows.length, 'series from the last read');
  } catch (e) { /* first run */ }
}
async function refreshMe() {
  if (!MDB_KEY || me.busy) return;
  me.busy = true;
  try {
    let good = 0, firstErr = null;
    const step = async (name, job) => { try { const v = await job(); good++; return v; } catch (e) { if (/key rejected/.test(e.message)) throw e; me.shape[name] = 'failed: ' + e.message; firstErr = firstErr || e; return null; } };
    const user = await step('user', () => mdbGet('/user'));
    if (user) { me.user = String(user.username || user.name || user.user_name || ''); me.shape.user = shapeOf(user, 1); }
    const w = await step('watched', () => mdbPages('/sync/watched', { append_to_response: 'poster' }));
    if (w) { me.shape.watched = shapeOf(w[0], 3); const p = parseWatched(w); me.films = p.films; me.shows = p.shows; }
    const pb = await step('playback', () => mdbGet('/sync/playback'));
    if (pb) { me.shape.playback = shapeOf(pb, 3); me.playback = parsePlayback(pb); mergePositions(true); }
    const wl = await step('watchlist', () => mdbPages('/watchlist/items', { unified: 'true', append_to_response: 'poster,description,genres' }));
    if (wl) { me.shape.watchlist = shapeOf(wl[0], 2); me.watchlist = parseListItems(wl); }
    const ls = await step('lists', () => mdbGet('/lists/user', { unified: 'false', sort: 'ranked' }));
    if (ls) {
      me.shape.lists = shapeOf(ls, 2);
      me.lists = (Array.isArray(ls) ? ls : ls.lists || []).map((x) => ({ id: Number(x.id) || 0, name: String(x.name || ''), count: Number(x.items != null ? x.items : x.item_count) || 0, kind: String(x.mediatype || ''), dynamic: x.dynamic === true || x.type === 'dynamic' })).filter((x) => x.id && x.name);
    }
    if (!w && !pb && !wl && !ls) throw firstErr || new Error('could not be read');
    me.ok = true; me.error = null; me.at = Date.now(); fy.at = 0;
    saveMe();
    log('MDBList:', me.films.length, 'films,', me.shows.length, 'series,', me.playback.length, 'part-watched,', me.watchlist.length, 'on the watchlist');
  } catch (e) {
    me.ok = false; me.error = e.message || 'could not be read';
    log('MDBList:', me.error);
  }
  me.busy = false;
}
const meCounts = () => ({ films: me.films.length, series: me.shows.length, episodes: me.shows.reduce((n, s) => n + Object.keys(s.eps || {}).length, 0),
  part_watched: me.playback.length, watchlist: me.watchlist.length, lists: me.lists.length });
const meStatus = () => (!MDB_KEY ? 'key not set' : me.ok ? 'connected' : me.error || (me.at ? 'using the last read' : 'not read yet'));
// ---------- the two things Home TV may change on the MDBList account ----------
// Agreed with Mark on 31 Dec: add to or take off the watchlist, and mark a film watched or not watched. Nothing else
// is ever written, and only when a button is pressed on one of Home TV's own pages. MDBLIST_READONLY=1 turns it off.
const MDB_WRITE = !!MDB_KEY && !/^(1|true|yes)$/i.test(process.env.MDBLIST_READONLY || '');
async function mdbPost(pathq, body, query) {
  const u = new URL(MDB + pathq);
  for (const [k, v] of Object.entries(query || {})) u.searchParams.set(k, v);
  u.searchParams.set('apikey', MDB_KEY);
  const r = await fetch(u, { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'User-Agent': UA }, body: JSON.stringify(body), signal: AbortSignal.timeout(15000) });
  if (r.status === 401 || r.status === 403) throw new Error('key rejected');
  if (r.status === 429) throw new Error('MDBList asked us to slow down');
  if (!r.ok) throw new Error('MDBList answered ' + r.status);
  return r.json().catch(() => ({}));
}
// How many of one kind an answer counts under a name: {added: {movies: 1}} or {added: 1}; a list counts by its length.
function mdbCount(body, name, bucket) {
  const v = body && body[name];
  const n = v && typeof v === 'object' && !Array.isArray(v) ? v[bucket] : v;
  return Array.isArray(n) ? n.length : Number(n) || 0;
}
const sameTitle = (x, mt, t) => (x.kind === undefined || x.kind === mt) && ((x.tmdb && x.tmdb === t.id) || (x.imdb && t.imdb && x.imdb === t.imdb));
function saveMe() {
  try { fs.writeFileSync(ME_FILE + '.tmp', JSON.stringify({ v: 1, at: me.at, user: me.user, films: me.films, shows: me.shows, playback: me.playback, watchlist: me.watchlist, lists: me.lists })); fs.renameSync(ME_FILE + '.tmp', ME_FILE); } catch (e) { /* kept in memory */ }
}
// what: 'watchlist' (a film or a series) or 'watched' (a film only: a series is watched episode by episode, in Nuvio).
async function markTitle(what, on, mt, t) {
  if (!MDB_WRITE) throw Object.assign(new Error(MDB_KEY ? 'changes are switched off' : 'MDBList is not connected'), { code: 409 });
  if (what === 'watched' && mt !== 'movie') throw Object.assign(new Error('a series is marked episode by episode, in Nuvio'), { code: 400 });
  const ids = {};
  if (t.imdb) ids.imdb = t.imdb;
  ids.tmdb = t.id;
  const bucket = mt === 'movie' ? 'movies' : 'shows';
  let body, done, missing;
  if (what === 'watchlist') {
    body = await mdbPost('/watchlist/items/' + (on ? 'add' : 'remove'), { [bucket]: [{ ids }] });
    done = on ? mdbCount(body, 'added', bucket) + mdbCount(body, 'existing', bucket) : mdbCount(body, 'removed', bucket) + mdbCount(body, 'deleted', bucket);
    missing = mdbCount(body, 'not_found', bucket);
    if (on && missing) throw Object.assign(new Error('MDBList does not know this title'), { code: 502 });
    me.watchlist = me.watchlist.filter((x) => !sameTitle(x, mt, t));
    if (on) me.watchlist.unshift({ imdb: t.imdb || '', tmdb: t.id, title: t.title, year: parseInt(t.year, 10) || 0, poster: t.poster ? TMDB_IMG + 'w342' + t.poster : '', backdrop: t.backdrop ? TMDB_IMG + 'w780' + t.backdrop : '',
      kind: mt, desc: t.overview || '', genres: (t.genres || []).slice(0, 3) });
  } else {
    const at = Date.now();
    body = on ? await mdbPost('/sync/watched', { movies: [{ ids, watched_at: new Date(at).toISOString() }] }, { report_added: 'true' })
      : await mdbPost('/sync/watched/remove', { movies: [{ ids }] });
    done = on ? mdbCount(body, 'updated', 'movies') + mdbCount(body, 'added', 'movies') + mdbCount(body, 'existing', 'movies') : mdbCount(body, 'deleted', 'movies') + mdbCount(body, 'removed', 'movies');
    missing = mdbCount(body, 'not_found', 'movies');
    if (on && missing) throw Object.assign(new Error('MDBList does not know this title'), { code: 502 });
    me.films = me.films.filter((x) => !sameTitle(x, 'movie', t));
    if (on) me.films.unshift({ imdb: t.imdb || '', tmdb: t.id, title: t.title, year: parseInt(t.year, 10) || 0, poster: '', backdrop: '', at });
    else me.playback = me.playback.filter((x) => !(x.kind === 'movie' && sameTitle({ tmdb: x.tmdb, imdb: x.imdb }, 'movie', t)));
  }
  saveMe(); fy.at = 0;
  log('MDBList: ' + what + (on ? ' on' : ' off') + ' for "' + t.title + '"' + (done ? '' : ' (sent; the answer did not count it)'));
  setTimeout(() => { refreshMe().catch(() => {}); }, 20000);   // then read the account again, so what is shown is what MDBList holds
  return { ok: true, confirmed: done > 0, listed: me.watchlist.some((x) => sameTitle(x, mt, t)), seen: mt === 'movie' && me.films.some((x) => sameTitle(x, 'movie', t)) };
}
// What the rating sites say, from MDBList (one read a title, kept three days): IMDb out of 10, Letterboxd out of 5,
// the rest out of 100. Left out when a site has no figure.
const RATE_ORDER = ['imdb', 'tomatoes', 'audience', 'metacritic', 'letterboxd', 'trakt'];
const rateDay = { day: '', n: 0, max: Math.max(0, parseInt(process.env.MDBLIST_RATINGS_DAILY || '600', 10) || 0) };   // most rating reads a day, so browsing cannot run the account's allowance down
async function ratingsFor(mt, id) {
  if (!MDB_KEY) return [];
  const got = await cached('mdbr|' + mt + '|' + id, async () => {
    const today = new Date().toISOString().slice(0, 10);
    if (rateDay.day !== today) { rateDay.day = today; rateDay.n = 0; }
    if (rateDay.n >= rateDay.max) return undefined;
    rateDay.n++;
    let d;
    try { d = await mdbGet('/tmdb/' + (mt === 'movie' ? 'movie' : 'show') + '/' + id); } catch (e) { return undefined; }
    const out = {};
    for (const r of (d && Array.isArray(d.ratings) ? d.ratings : [])) {
      const src = /^(popcorn|audience|tomatoesaudience)$/.test(r.source) ? 'audience' : r.source;
      if (!RATE_ORDER.includes(src) || out[src] !== undefined) continue;
      const v = src === 'letterboxd' && r.score != null ? Number(r.score) / 20 : Number(r.value);
      const max = src === 'imdb' ? 10 : src === 'letterboxd' ? 5 : 100;
      if (!(v > 0 && v <= max)) continue;
      out[src] = src === 'imdb' || src === 'letterboxd' ? Math.round(v * 10) / 10 : Math.round(v);
    }
    return { list: RATE_ORDER.filter((k) => out[k] !== undefined).map((k) => ({ src: k, value: out[k] })) };
  }, 3 * 86400000);
  return (got && got.list) || [];
}
const nuvioLink = (kind, m) => (m.imdb ? 'nuvio://' + (kind === 'tv' ? 'series' : 'movie') + '/' + m.imdb : m.tmdb ? 'nuvio://tmdb/' + (kind === 'tv' ? 'tv' : 'movie') + '/' + m.tmdb : '');
// Showings of a title in the guide, now or in the days ahead, soonest first. A film must be film-length.
// A series is never matched to a showing that looks like a film (the film of the same name), and the
// always-on single-programme channels (group 24/7) come after real showings.
const isLoop = (c) => c.group === '24/7';
function showingsFor(title, kind, now) {
  const arr = titles.get(norm(title));
  if (!arr) return [];
  const out = [];
  for (const x of arr) {
    if (x.p.e <= now || x.c.empty) continue;
    if (kind === 'movie' && x.p.e - x.p.s < 60 * 60000) continue;
    if (kind === 'tv' && !isLoop(x.c) && (isFilm(x.p, x.c) || guessKind(x.p, x.c) === 'movie')) continue;
    out.push(x);
  }
  return out.sort((a, b) => (isLoop(a.c) - isLoop(b.c)) || a.p.s - b.p.s);
}
// The first showing that TMDB does not say is a different title. No TMDB answer: the title match stands.
async function onTvFor(m, kind, now, skip) {
  const verdict = new Map();
  for (const x of showingsFor(m.title, kind, now)) {
    if (skip && skip(x.c)) continue;
    const k = x.c.id + '|' + (x.p.y || '') + '|' + (x.p.ep ? 1 : 0);
    if (!verdict.has(k)) {
      if (verdict.size >= 5) break;
      let t = null;
      try { t = await lookup(x.p, x.c); } catch (e) { t = null; }
      verdict.set(k, !(t && t.id && ((t.kind === 'tv') !== (kind === 'tv') || (m.tmdb && t.id !== m.tmdb) || (!m.tmdb && m.imdb && t.imdb && t.imdb !== m.imdb))));
    }
    if (verdict.get(k)) return { ch: x.c.id, num: x.c.num, name: x.c.name, s: x.p.s, e: x.p.e, on: x.p.s <= now, loop: isLoop(x.c) };
  }
  return null;
}
async function tmdbIdFor(kind, m) {
  if (m.tmdb) return m.tmdb;
  if (!m.imdb || !TMDB_KEY) return 0;
  const hit = await cached('imdb|' + m.imdb, async () => {
    const d = await tmdbGet('/find/' + m.imdb + '?external_source=imdb_id');
    if (d === undefined) return undefined;
    const r = d && ((d.tv_results || [])[0] || (d.movie_results || [])[0]);
    return r ? { id: r.id } : null;
  });
  return hit ? hit.id : 0;
}
// The next episode after the furthest one watched, if it has been shown.
async function nextEpisode(sh, now) {
  const id = await tmdbIdFor('tv', sh);
  if (!id) return null;
  let top = null;
  for (const k of Object.keys(sh.eps || {})) { const [s, e] = k.split(':').map(Number); if (s > 0 && (!top || s > top.s || (s === top.s && e > top.e))) top = { s, e }; }
  if (!top) return null;
  const today = new Date(now).toISOString().slice(0, 10);
  for (const [sn, after] of [[top.s, top.e], [top.s + 1, 0]]) {
    const se = await cached('season|' + id + '|' + sn + '|day', async () => {
      const d = await tmdbGet('/tv/' + id + '/season/' + sn + '?language=en-GB');
      if (!d) return d;
      return { n: d.season_number, episodes: (d.episodes || []).map((e) => ({ n: e.episode_number, name: e.name || '', air: e.air_date || '', still: e.still_path || '' })) };
    }, 86400000);
    const ep = se && se.episodes.find((x) => x.n > after);
    if (ep) return ep.air && ep.air <= today ? { s: sn, e: ep.n, name: ep.name, still: ep.still, tmdb: id } : (ep.air ? { soon: ep.air, s: sn, e: ep.n, name: ep.name, still: ep.still, tmdb: id } : null);
  }
  return null;
}
// A wide picture and a poster for a title, by its TMDB id. Kept, so each title is asked for once.
async function artById(kind, m) {
  const id = await tmdbIdFor(kind, m);
  if (!id) return null;
  return cached('art|' + kind + '|' + id, async () => {
    const d = await tmdbGet('/' + (kind === 'tv' ? 'tv' : 'movie') + '/' + id + '?language=en-GB');
    if (d === undefined) return undefined;
    return d ? { id, backdrop: d.backdrop_path || '', poster: d.poster_path || '' } : null;
  });
}
async function pool(items, size, job) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => { while (i < items.length) { const x = items[i++]; try { await job(x); } catch (e) { /* that one goes without */ } } }));
}
// ---------- "New on" rows: one per service or broadcaster, from TMDB's UK where-to-watch data ----------
// The names mirror the Channels and Streaming groups of Mark's Nuvio. Provider ids are read from TMDB's own
// UK list by name, with known ids as the fallback. FY_SERVICES (a comma list of ids) picks and orders them.
const FY_ALL = [
  { id: 'netflix', name: 'Netflix', re: /^netflix$/i, ids: [8] },
  { id: 'bbc', name: 'BBC', re: /^bbc iplayer$/i, ids: [38] },
  { id: 'itv', name: 'ITV', re: /^itvx$/i, ids: [41] },
  { id: 'c4', name: 'Channel 4', re: /^channel 4$/i, ids: [103] },
  { id: 'c5', name: '5', re: /^(my5|5|channel 5)$/i, ids: [333] },
  { id: 'u', name: 'U', re: /^(u|uktv play)$/i, ids: [] },
  { id: 'sky', name: 'Sky', re: /^(sky go|now tv|now)$/i, ids: [29, 39] },
  { id: 'prime', name: 'Prime Video', re: /^amazon prime video$/i, ids: [9] },
  { id: 'hbo', name: 'HBO Max', re: /^(hbo max|max)$/i, ids: [1899, 384] },
  { id: 'disney', name: 'Disney+', re: /^disney plus$/i, ids: [337] },
  { id: 'apple', name: 'Apple TV+', re: /^apple tv ?(\+|plus)?$/i, ids: [350] },
  { id: 'paramount', name: 'Paramount+', re: /^paramount plus( premium)?$/i, ids: [531, 582] },
  { id: 'discovery', name: 'Discovery+', re: /^discovery ?(\+|plus)$/i, ids: [524] },
];
const FY_PICK = (process.env.FY_SERVICES === undefined ? 'netflix,bbc,itv,c4,c5,u,sky,prime,hbo,disney,apple,paramount' : process.env.FY_SERVICES).split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
const FY_SERVICES = FY_PICK.map((id) => FY_ALL.find((x) => x.id === id)).filter(Boolean);
const dayStr = (t) => new Date(t).toISOString().slice(0, 10);
async function fyProviders() {
  return cached('fyprov|GB', async () => {
    const [a, b] = await Promise.all([tmdbGet('/watch/providers/tv?language=en-GB&watch_region=GB'), tmdbGet('/watch/providers/movie?language=en-GB&watch_region=GB')]);
    if (a === undefined && b === undefined) return undefined;
    const out = {};
    for (const x of [].concat((a && a.results) || [], (b && b.results) || [])) out[x.provider_id] = String(x.provider_name || '');
    return out;
  }, 7 * 86400000);
}
async function fyService(svc, now) {
  const day = dayStr(now);
  return cached('fysvc2|' + svc.id + '|' + day, async () => {
    const names = (await fyProviders()) || {};
    const ids = new Set(svc.ids);
    for (const [id, name] of Object.entries(names)) if (svc.re.test(name)) ids.add(Number(id));
    if (!ids.size) return [];
    const prov = '&watch_region=GB&with_watch_providers=' + [...ids].join('%7C') + '&with_watch_monetization_types=flatrate%7Cfree%7Cads';
    const [tv, mv] = await Promise.all([
      tmdbGet('/discover/tv?language=en-GB&sort_by=popularity.desc&vote_count.gte=5&without_genres=10763%7C10767%7C10766%7C10762&first_air_date.gte=' + dayStr(now - 365 * 86400000) + '&first_air_date.lte=' + day + prov),
      tmdbGet('/discover/movie?language=en-GB&region=GB&sort_by=popularity.desc&vote_count.gte=30&primary_release_date.gte=' + dayStr(now - 540 * 86400000) + '&primary_release_date.lte=' + day + prov)]);
    if (tv === undefined && mv === undefined) return undefined;
    const shape = (kind) => (x) => ({ kind, tmdb: x.id, imdb: '', title: String(x.name || x.title || ''), year: Number(yearOf(x.first_air_date || x.release_date)) || 0,
      backdrop: x.backdrop_path || '', poster: x.poster_path || '', desc: String(x.overview || ''), rating: x.vote_count > 20 ? Math.round(x.vote_average * 10) / 10 : 0 });
    const ok = (x) => (x.backdrop_path || x.poster_path) && !((x.genre_ids || []).includes(16) && x.original_language === 'ja');     // no anime, as in Nuvio
    const t = ((tv && tv.results) || []).filter(ok).slice(0, 14).map(shape('tv'));
    const m = ((mv && mv.results) || []).filter(ok).slice(0, 8).map(shape('movie'));
    const out = [];
    while (t.length || m.length) { out.push(...t.splice(0, 2), ...m.splice(0, 1)); }
    return out;
  }, 6 * 3600000);
}
// A title's trailer on YouTube, when TMDB lists one. A trailer is preferred to a teaser, an official one to others.
async function trailerFor(mt, id) {
  const v0 = await cached('vid|' + mt + '|' + id, async () => {
    const d = await tmdbGet('/' + mt + '/' + id + '/videos?language=en-GB&include_video_language=en');
    if (d === undefined) return undefined;
    const v = ((d && d.results) || []).filter((x) => x.site === 'YouTube' && /^[\w-]{6,20}$/.test(x.key || '') && /trailer|teaser/i.test(x.type || ''));
    v.sort((a, b) => (/trailer/i.test(b.type) - /trailer/i.test(a.type)) || ((b.official === true) - (a.official === true)));
    return v.length ? { key: v[0].key } : null;
  }, 7 * 86400000);
  return v0 ? 'https://www.youtube.com/watch?v=' + v0.key : '';
}
// What the viewing history says about one title: seen or not, which episodes, and the episode Nuvio will offer next.
async function mineFor(mt, t, now) {
  const m = { imdb: t.imdb, tmdb: t.id, title: t.title }, k = meKey(m), same = (x) => meKey(x) === k || (x.tmdb && x.tmdb === t.id);
  const pb = me.playback.find((x) => x.kind === mt && same(x) && x.pct >= 1 && x.pct < 95);
  if (mt === 'movie') { const f = me.films.find(same); return f || pb ? { at: f ? f.at : 0, pct: pb ? pb.pct : 0 } : null; }
  const sh = me.shows.find(same);
  if (!sh && !pb) return null;
  let next = null;
  if (pb && pb.s != null && pb.e != null) next = { s: pb.s, e: pb.e, name: pb.epTitle || '', resume: true };
  else if (sh) { let n = null; try { n = await nextEpisode(sh, now); } catch (e) { n = null; } if (n) next = { s: n.s, e: n.e, name: n.name || '', soon: n.soon || '' }; }
  return { at: sh ? sh.last : 0, episodes: sh ? Object.keys(sh.eps || {}).length : 0, seen: sh ? Object.keys(sh.eps || {}) : [], next, pct: pb ? pb.pct : 0 };
}
// Everything the hero shows for one title, by TMDB or IMDb id: details, a trailer, where else it is, what has been seen.
// A paid tier of a service already listed ("ITVX Premium" beside "ITVX") is the same place to go: keep one.
function foldTiers(list) {
  const base = (n) => String(n).replace(/\s+premium$/i, ''), have = new Set(list.map((x) => String(x.name).toLowerCase()));
  return list.filter((x) => base(x.name) === x.name || !have.has(base(x.name).toLowerCase()));
}
// "More like this" for a title's page: TMDB's own recommendations, a dozen at most, kept a week.
async function moreLike(mt, id) {
  const list = await cached('more|' + mt + '|' + id, async () => {
    const d = await tmdbGet('/' + mt + '/' + id + '/recommendations?language=en-GB&page=1');
    if (d === undefined) return undefined;
    return ((d && Array.isArray(d.results) && d.results) || []).filter((x) => x && x.id && (x.backdrop_path || x.poster_path) && (x.title || x.name)).slice(0, 12)
      .map((x) => ({ kind: mt, tmdb: x.id, title: x.title || x.name, year: Number(yearOf(x.release_date || x.first_air_date)) || 0, backdrop: x.backdrop_path || '', poster: x.poster_path || '' }));
  }, 7 * 86400000);
  return list || [];
}
async function titleById(kind, tmdb, imdb, now) {
  const mt = kind === 'tv' ? 'tv' : 'movie';
  const id = Number(tmdb) || (await tmdbIdFor(mt, { imdb: /^tt\d+$/.test(imdb || '') ? imdb : '', tmdb: 0 }));
  if (!id) return null;
  const t = await cached(mt + '|' + id + '|w4', async () => {
    const d = mt === 'movie'
      ? await tmdbGet('/movie/' + id + '?language=en-GB&append_to_response=credits,release_dates,watch/providers,external_ids')
      : await tmdbGet('/tv/' + id + '?language=en-GB&append_to_response=aggregate_credits,content_ratings,watch/providers,external_ids');
    if (!d) return d;
    return mt === 'movie' ? shapeMovie(d) : shapeTv(d);
  });
  if (!t) return null;
  const trailer = await trailerFor(mt, id);
  const m = { imdb: t.imdb, tmdb: t.id, title: t.title };
  const k = meKey(m), film = me.films.find((x) => meKey(x) === k || (x.tmdb && x.tmdb === t.id)), show = me.shows.find((x) => meKey(x) === k || (x.tmdb && x.tmdb === t.id));
  const out = { kind: mt, tmdb: t.id, imdb: t.imdb, title: t.title, year: t.year, years: t.years || '', runtime: t.runtime || 0, seasons: (t.seasons || []).length,
    genres: t.genres, rating: t.rating, cert: t.cert, overview: t.overview, backdrop: t.backdrop, poster: t.poster, by: t.by,
    nuvio: nuvioLink(mt, m), trailer, mine: await mineFor(mt, t, now), cast: (t.cast || []).slice(0, 10), seasonList: t.seasons || [],
    watch: t.watch ? { link: t.watch.link || '', list: foldTiers(t.watch.list || []).map((x) => ({ name: x.name, kind: x.kind, logo: x.logo || '',
      go: '/go?kind=' + mt + '&tmdb=' + t.id + '&svc=' + encodeURIComponent(x.name) })) } : null,
    tv: await onTvFor(m, mt, now), seen: null, more: await moreLike(mt, t.id), ratings: await ratingsFor(mt, t.id),
    listed: me.watchlist.some((x) => sameTitle(x, mt, t)), canMark: MDB_WRITE };
  if (mt === 'movie' && film) out.seen = { at: film.at };
  if (mt === 'tv' && show) out.seen = { at: show.last, episodes: Object.keys(show.eps || {}).length };
  return out;
}

// When a series' next episode is due and when its last one was shown, from TMDB. One request a series a day.
async function showAir(sh) {
  const id = await tmdbIdFor('tv', sh);
  if (!id) return null;
  return cached('air|' + id, async () => {
    const d = await tmdbGet('/tv/' + id + '?language=en-GB');
    if (d === undefined) return undefined;
    if (!d) return null;
    const ep = (e) => (e && e.air_date ? { s: e.season_number, e: e.episode_number, air: e.air_date, name: e.name || '', still: e.still_path || '' } : null);
    return { id, next: ep(d.next_episode_to_air), last: ep(d.last_episode_to_air), backdrop: d.backdrop_path || '', poster: d.poster_path || '' };
  }, 20 * 3600000);
}
const topEpisode = (sh) => { let top = null; for (const k of Object.keys(sh.eps || {})) { const [s2, e2] = k.split(':').map(Number); if (s2 > 0 && (!top || s2 > top.s || (s2 === top.s && e2 > top.e))) top = { s: s2, e: e2 }; } return top; };
// The next film in a series: for a film that has been watched, the first later film of its TMDB collection
// that is out and not yet seen. One per collection.
async function filmCollection(tmdbId) {
  const cid = await cached('collof|' + tmdbId, async () => {
    const d = await tmdbGet('/movie/' + tmdbId + '?language=en-GB');
    if (d === undefined) return undefined;
    return { id: (d && d.belongs_to_collection && d.belongs_to_collection.id) || 0 };
  }, 30 * 86400000);
  if (!cid || !cid.id) return null;
  return cached('coll|' + cid.id, async () => {
    const d = await tmdbGet('/collection/' + cid.id + '?language=en-GB');
    if (d === undefined) return undefined;
    if (!d) return null;
    return { id: d.id, name: String(d.name || ''), parts: (d.parts || []).filter((x) => x.release_date).map((x) => ({ tmdb: x.id, title: String(x.title || ''), date: x.release_date,
      year: Number(yearOf(x.release_date)) || 0, backdrop: x.backdrop_path || '', poster: x.poster_path || '', desc: String(x.overview || '') })).sort((p, q) => (p.date < q.date ? -1 : 1)) };
  }, 7 * 86400000);
}
// Can a film be watched at home yet? Yes once TMDB lists a digital, disc or TV release that has passed; with none
// listed, once it has been out four months. A film still only in cinemas cannot be played in Nuvio, so it is not offered.
async function filmOut(id, date, now) {
  const first = Date.parse(date || '') || 0;
  if (first && now - first > 150 * 86400000) return true;                      // long out: no need to ask
  if (!id || !TMDB_KEY) return !first || now - first > 75 * 86400000;
  const r = await cached('rel|' + id, async () => {
    const d = await tmdbGet('/movie/' + id + '/release_dates');
    if (d === undefined) return undefined;
    let home = '', cinema = '';
    for (const c of (d && d.results) || []) for (const x of c.release_dates || []) {
      const day = String(x.release_date || '').slice(0, 10);
      if (!day) continue;
      if (x.type >= 4) { if (!home || day < home) home = day; } else if (x.type >= 2 && (!cinema || day < cinema)) cinema = day;
    }
    return { home, cinema };
  }, 86400000);
  if (r && r.home) return r.home <= dayStr(now);
  const c = (r && r.cinema && Date.parse(r.cinema)) || first;
  return !c || now - c > 120 * 86400000;
}
async function nextFilms(now) {
  const today = dayStr(now), recent = me.films.filter((f) => f.tmdb && now - f.at < 400 * 86400000).slice(0, 40);
  const seenId = new Set(me.films.map((f) => f.tmdb).filter(Boolean)), seenTitle = new Set(me.films.map((f) => norm(f.title) + '|' + f.year));
  const inPlay = new Set(me.playback.filter((x) => x.kind === 'movie').map((x) => x.tmdb).filter(Boolean));
  const colls = new Map();
  await pool(recent, 8, async (f) => { const c = await filmCollection(f.tmdb); if (c && !colls.has(c.id)) colls.set(c.id, { c, f }); else if (c && colls.get(c.id).f.at < f.at) colls.get(c.id).f = f; });
  const out = [];
  for (const { c, f } of colls.values()) {
    const seen = (p) => seenId.has(p.tmdb) || seenTitle.has(norm(p.title) + '|' + p.year);
    let last = -1;
    c.parts.forEach((p, i) => { if (seen(p)) last = i; });
    const nx = c.parts.slice(last + 1).find((p) => p.date <= today && !seen(p));
    if (last >= 0 && nx && !inPlay.has(nx.tmdb) && await filmOut(nx.tmdb, nx.date, now)) out.push({ kind: 'movie', tmdb: nx.tmdb, imdb: '', title: nx.title, year: nx.year, backdrop: nx.backdrop, poster: nx.poster, desc: nx.desc, after: c.parts[last].title, series: c.name, last: f.at });
  }
  return out.sort((p, q) => q.last - p.last).slice(0, 12);
}

// ---------------------------------------------------------------------------------------------
// What is watched when. A viewing log on the NAS, and hero picks that follow the time of day:
// each candidate is scored for the slot it is being offered in (part of the day, and weekday,
// weekend or holiday), from starting weights and from what the history says about that slot.
// ---------------------------------------------------------------------------------------------
const VIEW_FILE = process.env.VIEW_FILE || '/data/viewing.json';
const BANK_URL = process.env.BANK_URL === undefined ? 'https://www.gov.uk/bank-holidays.json' : process.env.BANK_URL;
const FY_SPORT = (process.env.FY_SPORT || '').split(',').map((s) => norm(s)).filter(Boolean);   // sports, competitions or teams to favour
// Horse racing is left out of the picks unless it is one of the big races (FY_SPORT naming it brings it back).
const RACING = /\bracing\b|\braces\b/i, NOT_HORSE = /\b(motor|touring|cars?|trucks?|bikes?|motogp|cycling|drag|speedway|formula|nascar|indycar|rally|sailing|rowing|boat)\b/i;
const BIG_RACE = /grand national|gold cup|\bderby\b|royal ascot|cheltenham festival|king george|champion hurdle|champion chase|guineas|st\.? leger|\boaks\b|champions day/i;
// The same event on two channels is one pick. Channels word a title differently ("Live 3rd Women's T20 SA v IND",
// "Live Women's 3rd T20 - SA v IND"), so titles are compared as sets of words, whatever their order: the same set, or
// nearly (seven words in ten shared), is the same event when the two showings also overlap in time.
const EV_STOP = new Set(['live', 'the', 'a', 'of', 'and', 'v', 'vs', 'at', 'from', 'in', 'day', 'coverage']);
const evWords = (t) => [...new Set(norm(t).split(' ').filter((w) => w && !EV_STOP.has(w) && (w.length > 1 || /\d/.test(w))))].sort();
// A fixture ("X v Y") is also the same when both sides match, however the rest is worded or shortened
// ("Perth.S v Sydney.T" and "Perth Scorchers v Sydney Thunder"): the word nearest the "v" on each side must be among the
// two words the other title has on that side.
function evSides(t) {
  const w = norm(t).split(' '), i = w.indexOf('v') >= 0 ? w.indexOf('v') : w.indexOf('vs'), ok = (x) => (x.length > 1 || /\d/.test(x)) && !EV_STOP.has(x);
  if (i < 1 || i >= w.length - 1) return null;
  const before = w.slice(0, i).filter(ok).slice(-2), after = w.slice(i + 1).filter(ok).slice(0, 2);
  return before.length && after.length ? { before, after } : null;
}
function sameEvent(a, b) {
  const A = evWords(a), B = new Set(evWords(b));
  if (!A.length || !B.size) return false;
  const both = A.filter((w) => B.has(w)).length;
  if (both / (A.length + B.size - both) >= 0.7) return true;
  const x = evSides(a), y = evSides(b);
  if (!x || !y) return false;
  const nb = (s) => s.before[s.before.length - 1], na = (s) => s.after[0];
  return (y.before.includes(nb(x)) || x.before.includes(nb(y))) && (y.after.includes(na(x)) || x.after.includes(na(y)));
}
const overlaps = (p, q) => Math.min(p.e, q.e) - Math.max(p.s, q.s) >= 0.5 * Math.min(p.e - p.s, q.e - q.s);
const dullRacing = (t, c, d) => ((RACING.test(t) && !NOT_HORSE.test(t)) || /\bracing\b/i.test(c.name || '')) && !BIG_RACE.test(t + ' ' + (d || '')) && !FY_SPORT.some((s) => norm(t).includes(s));
// Channel groups kept off the For you page: the viewer knows these are there (his own Plex-built show channels).
const FY_SKIP_GROUPS = (process.env.FY_SKIP_GROUPS === undefined ? 'Plex Shows' : process.env.FY_SKIP_GROUPS).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
const fySkip = (c) => FY_SKIP_GROUPS.indexOf(String((c && c.group) || '').toLowerCase()) >= 0;
// ... and the shows those channels are for, by title, are kept out of every For you list: he knows he has them.
function fySkipTitles(now) {
  const out = new Set();
  for (const c of state.channels) {
    if (!fySkip(c)) continue;
    out.add(norm(cleanTitle(c.name)));
    const cur = nowNext(c, now).cur; if (cur) out.add(norm(cleanTitle(cur.t)));
  }
  out.delete('');
  return out;
}
// Starting habits, in the viewer's own words (30 Dec 2026), used until the log has evidence: "part:Title|Title;part:Title".
const FY_SEEDS = (() => {
  const out = {}, src = process.env.FY_SEEDS === undefined ? 'morning:Good Morning Britain|Everybody Loves Raymond' : process.env.FY_SEEDS;
  for (const seg of src.split(';')) { const i = seg.indexOf(':'); if (i > 0) out[seg.slice(0, i).trim()] = seg.slice(i + 1).split('|').map((t) => norm(t)).filter(Boolean); }
  return out;
})();
const FY_LEAD = !/^(0|false|no)$/i.test(process.env.FY_LEAD || '');   // what is on now and is his leads Picks; FY_LEAD=0 puts it back to score order alone
const FY_ORDER = process.env.FY_ORDER === 'fixed' ? 'fixed' : 'slots';   // 'fixed' puts the hero back to its set order
const VIEW_MIN_MS = +process.env.VIEW_MIN_MS || 5 * 60000;   // a play shorter than this is not logged
const view = { plays: [], taps: [], dirty: false };
try { const j = JSON.parse(fs.readFileSync(VIEW_FILE, 'utf8')); if (j && Array.isArray(j.plays)) { view.plays = j.plays; view.taps = Array.isArray(j.taps) ? j.taps : []; } } catch (e) { /* none yet */ }
function saveView() {
  if (!view.dirty) return;
  view.dirty = false;
  try { fs.writeFileSync(VIEW_FILE + '.tmp', JSON.stringify({ v: 1, plays: view.plays, taps: view.taps })); fs.renameSync(VIEW_FILE + '.tmp', VIEW_FILE); } catch (e) { log('viewing log not saved:', e.code || e.message); }
}
setInterval(saveView, 30000).unref();
// A hero button was pressed: kept so that a watch the hero itself suggested counts for less (it must not teach itself).
function logTap(k, t, why, now) {
  view.taps.push({ at: now, k: String(k || '').slice(0, 80), t: String(t || '').slice(0, 120), why: String(why || '').slice(0, 20) });
  if (view.taps.length > 3000) view.taps.splice(0, view.taps.length - 3000);
  view.dirty = true;
}
const tapNear = (test, at, before) => view.taps.some((x) => x.at <= at + 60000 && at - x.at < before && test(x));
// A stream played through Home TV has ended: one line per programme watched for five minutes or more.
function logPlay(sess, end) {
  const c = state.byId.get(sess.ch), from = sess.startedAt;
  if (!c || end - from < VIEW_MIN_MS) return;
  const hero = tapNear((x) => x.k === 'ch:' + c.id, from, 3 * 60000) ? 1 : 0;
  let any = false;
  for (const p of progsFor(c)) {
    if (p.e <= from) continue;
    if (p.s >= end) break;
    const a = Math.max(from, p.s), b = Math.min(end, p.e);
    if (b - a < VIEW_MIN_MS) continue;
    any = true;
    pushPlay({ at: a, min: Math.round((b - a) / 6000) / 10, ch: c.id, num: c.num, name: c.name, t: cleanTitle(p.t), ps: p.s, pe: p.e, src: 'hometv', dev: 'hometv', hero });
  }
  if (!any) pushPlay({ at: from, min: Math.round((end - from) / 6000) / 10, ch: c.id, num: c.num, name: c.name, t: '', src: 'hometv', dev: 'hometv', hero });
}
// One line in the log. The same device, channel and start is only ever logged once (a restart reads the TVs' streams again).
function pushPlay(p) {
  for (let i = view.plays.length - 1, n = 0; i >= 0 && n < 400; i--, n++) { const q = view.plays[i]; if (q.at === p.at && q.ch === p.ch && q.dev === p.dev) { if ((p.min || 0) > (q.min || 0)) { q.min = p.min; view.dirty = true; } return false; } }
  view.plays.push(p);
  if (view.plays.length > 30000) view.plays.splice(0, view.plays.length - 30000);
  view.dirty = true;
  return true;
}
// ---------------------------------------------------------------------------------------------
// MDBList's public lists: a catalogue, scored for this viewer, with the crossovers folded.
// Popular (/lists/top, by likes), Curated (/lists/curated) and Official (/lists/official) come
// from the API. "Most used" and the franchise index have no API: they are the two snapshots
// below, read from MDBList's own pages, and every list in them is then read through the API.
// Read only. Nothing here changes the For you page yet: /api/lists/survey shows the result.
// ---------------------------------------------------------------------------------------------
const LISTS_FILE = process.env.LISTS_FILE || '/data/lists.json';
const LISTS_ON = process.env.LISTS === undefined ? true : process.env.LISTS !== '0';
const LISTS_TOP_N = 100;                                   // items read per list: the head of a list is what a row would show
// [owner, slug, people who opened or synced it that week] from mdblist.com/toplists/used/ on 30 Dec 2026.
const USED_SEED = [["garycrawfordgc", "latest-tv-shows", 5701], ["snoak", "latest-movies-digital-release", 4870], ["snoak", "trending-movies", 3631], ["snoak", "trakt-s-trending-shows", 3474], ["k0meta", "certifiedfreshmovies", 3335], ["k0meta", "verifiedhotmovies", 3142], ["k0meta", "christmas-extravaganza", 2999], ["k0meta", "metacriticmustseemovies", 2739], ["k0meta", "certifiedfreshshows", 2718], ["snoak", "latest-netflix-tv-shows", 2668], ["fa11en82", "dc-extended-universe", 2602], ["johnfawkes", "dca", 2510], ["tvgeniekodi", "latest-movies", 2489], ["k0meta", "cssfamiliesmovies", 2471], ["linaspurinis", "top-watched-movies-of-the-week", 2398], ["snoak", "latest-tv-shows", 2369], ["k0meta", "metacriticmustseeshows", 2264], ["hdlists", "mindfuck-movies", 2238], ["snoak", "imdb-top-250-movies", 2199], ["DanaramaPyjama", "latest-physical-releases", 2106], ["garycrawfordgc", "top-movies-of-the-week", 2069], ["k0meta", "cssfamiliesshows", 2061], ["snoak", "latest-max-tv-shows", 2057], ["snoak", "latest-max-movies", 2046], ["snoak", "latest-amazon-prime-tv-shows", 2014], ["snoak", "2026-christmas-movies", 2008], ["snoak", "latest-disney-plus-movies", 2006], ["snoak", "latest-amazon-prime-movies", 1971], ["snoak", "latest-disney-plus-tv-shows", 1865], ["snoak", "latest-paramount-plus-movies", 1670], ["snoak", "latest-paramount-plus-tv-shows", 1667], ["hdlists", "latest-hd-horror-movies-top-rated-from-1980-to-today", 1636], ["tvgeniekodi", "netflix-movies", 1570], ["snoak", "imdb-top-250-shows", 1557], ["tvgeniekodi", "trending-kids-tv-shows", 1532], ["garycrawfordgc", "netflix-shows", 1485], ["tvgeniekodi", "apple-movies", 1440], ["tvgeniekodi", "trending-kids-movies", 1400], ["snoak", "latest-netflix-movies", 1367], ["snoak", "top-1990s-movies", 1340], ["snoak", "top-2000s-movies", 1338], ["snoak", "top-2020s-movies", 1335], ["tvgeniekodi", "apple-tv-shows", 1311], ["snoak", "top-2010s-movies", 1308], ["snoak", "must-see-modern-horror", 1291], ["garycrawfordgc", "netflix-movies", 1279], ["snoak", "thriller-shows", 1251], ["snoak", "top-1980s-movies", 1250], ["snoak", "trending-anime-shows", 1246], ["tvgeniekodi", "top-documentary-movies", 1228]];
const USED_SEED_DATE = '2026-12-30';
// The 84 most popular franchises on mdblist.com/franchises/ (read 23 Dec 2026), most popular first. Each is a list of MDBList's "system" user.
const FRANCHISE_SEED = 'marvel-cinematic-universe star-wars-universe batman-all-films star-wars x-men-universe middle-earth wizarding-world dc-extended-universe the-dark-knight spider-man-all-films harry-potter the-lord-of-the-rings james-bond the-avengers the-godfather x-men alien-universe pirates-of-the-caribbean breaking-bad-universe the-matrix the-fast-and-the-furious the-terminator jurassic-park game-of-thrones-universe mission-impossible toy-story indiana-jones star-trek-all-films iron-man thor captain-america spider-man-mcu superman-all-films the-hunger-games guardians-of-the-galaxy deadpool back-to-the-future alien die-hard spider-man rocky-and-creed the-bourne the-hannibal-lecter avatar john-wick the-hobbit dune-films-and-series planet-of-the-apes-all-films kill-bill gladiator transformers mad-max the-conjuring-universe the-wolverine shrek dune saw joker the-hangover rocky godzilla-all-films stranger-things-universe twilight blade-runner-films-and-series knives-out man-of-steel blade-runner planet-of-the-apes-reboot ant-man predator finding-nemo monsterverse the-mummy-all-films ice-age the-walking-dead-universe three-flavours-cornetto-trilogy men-in-black monsters-inc ocean-s scream how-to-train-your-dragon the-shining sonys-spider-man-universe top-gun'.split(' ');
// Left out whatever their score: not for this household, or about discs and picture formats, not about what to watch.
const LIST_SKIP = [[/anime/i, 'anime'], [/k-?drama/i, 'Korean drama'], [/\bhulu\b/i, 'not a UK service'], [/remux|blu-?ray|\buhd\b|\b4k\b|dolby|atmos|physical/i, 'about discs and formats'],
  [/sexploitation|exploitation|grindhouse|\badult\b/i, 'adult or exploitation'], [/wolfmax|películas|ultimas series/i, 'not in English']];
const lists = { at: 0, busy: false, error: null, step: '', done: 0, total: 0, requests: 0, slowed: 0, failed: 0, firstFail: '', missing: {}, cat: new Map(), quota: null, scoredAt: 0, scoredMe: -1, result: null };
try {
  const j = JSON.parse(fs.readFileSync(LISTS_FILE, 'utf8'));
  if (j && j.v === 1 && Array.isArray(j.cat)) { lists.cat = new Map(j.cat.map((l) => [l.key, l])); lists.at = j.at || 0; lists.missing = j.missing || {}; }
} catch (e) { /* none yet */ }
const LISTS_GAP_MS = process.env.LISTS_GAP_MS === undefined ? 300 : +process.env.LISTS_GAP_MS;
let listChain = Promise.resolve();
function listGet(pathq, query) {
  const run = async () => {
    for (let attempt = 0; ; attempt++) {
      const u = new URL(MDB + pathq);
      for (const [k, v] of Object.entries(query || {})) u.searchParams.set(k, v);
      u.searchParams.set('apikey', MDB_KEY);
      const r = await fetch(u, { headers: { Accept: 'application/json', 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
      lists.requests++;
      if (r.status === 429 && attempt < 4) { lists.slowed++; const wait = Math.min(60, Math.max(2, +r.headers.get('retry-after') || 5 * (attempt + 1))); await new Promise((res) => setTimeout(res, wait * 1000 * (LISTS_GAP_MS ? 1 : 0.01))); continue; }
      if (r.status === 401 || r.status === 403) throw new Error('key rejected');
      if (r.status === 404) { const e = new Error('not found'); e.missing = true; throw e; }
      if (!r.ok) throw new Error('MDBList answered ' + r.status);
      return r.json();
    }
  };
  const next = listChain.then(() => new Promise((res) => setTimeout(res, LISTS_GAP_MS))).then(run);
  listChain = next.catch(() => {});
  return next;
}
const listKey = (owner, slug) => String(owner).toLowerCase() + '/' + String(slug).toLowerCase();
function listMeta(l, owner) {
  return { id: l.id, key: listKey(owner || l.user_name, l.slug), owner: owner || l.user_name, slug: l.slug, name: String(l.name || '').trim(), desc: String(l.description || '').slice(0, 200),
    media: l.mediatype || l.media || '', count: l.items || (l.movies || 0) + (l.shows || 0), movies: l.movies || 0, shows: l.shows || 0, likes: l.likes || 0, dynamic: !!l.dynamic, updated: l.updated || '' };
}
const listItem = (x, kind) => ({ k: kind, t: Number(x.id) || 0, i: /^tt\d+$/.test(x.imdb_id || '') ? x.imdb_id : '', n: String(x.title || ''), y: x.release_year || 0, d: x.release_date || '', r: x.rank || 0 });
async function listItems(l) {
  const j = l.official ? await listGet('/lists/official/' + l.slug + '/items', { mediatype: l.media, limit: String(LISTS_TOP_N) }) : await listGet('/lists/' + l.id + '/items', { limit: String(LISTS_TOP_N) });
 
  const all = (j.movies || []).map((x) => listItem(x, 'movie')).concat((j.shows || []).map((x) => listItem(x, 'tv'))).filter((x) => x.t || x.i);
  return all.sort((a, b) => (a.r || 1e9) - (b.r || 1e9)).slice(0, LISTS_TOP_N);
}
// Read the catalogue. Dynamic lists are read again after a day, the rest after a week. Stops short if the day's API allowance is low.
async function refreshLists(force) {
  if (!MDB_KEY || !LISTS_ON || lists.busy) return;
  lists.busy = true; lists.error = null; lists.requests = 0; lists.slowed = 0; lists.failed = 0; lists.firstFail = '';
  const now = Date.now();
  try {
    lists.step = 'allowance';
    const u = await listGet('/user');
    lists.quota = { day: u.api_requests || 0, used: u.api_requests_count || 0, supporter: !!u.is_supporter };
    if (lists.quota.day && lists.quota.day - lists.quota.used < 800) throw new Error('too little of the day\'s MDBList allowance left (' + (lists.quota.day - lists.quota.used) + ')');
    const cat = new Map([...lists.cat].map(([k, l]) => [k, Object.assign({}, l, { kinds: [] })]));
    const put = (m, kind, extra) => { const old = cat.get(m.key); const l = Object.assign(old || { items: null, readAt: 0 }, m, extra || {}); l.kinds = (old ? old.kinds : []).filter((x) => x !== kind).concat(kind); cat.set(m.key, l); return l; };
    lists.step = 'popular'; for (const l of await listGet('/lists/top')) put(listMeta(l), 'popular');
    lists.step = 'curated'; for (const l of await listGet('/lists/curated')) put(listMeta(l), 'curated');
    lists.step = 'official';
    for (const media of ['movie', 'show']) { for (const l of await listGet('/lists/official', { mediatype: media })) put(Object.assign(listMeta(l, 'official'), { key: 'official/' + media + '/' + l.slug, media }), 'official', { official: true }); }
    lists.step = 'most used';
    const gone = (key) => lists.missing[key] && now - lists.missing[key] < 7 * 86400000 && !force;
    const tryJob = (label, job) => async (x) => { try { await job(x); } catch (e) { if (e.missing) return; lists.failed++; lists.firstFail = lists.firstFail || label + ' ' + (Array.isArray(x) ? x.slice(0, 2).join('/') : '') + ': ' + e.message; } };
    await pool(USED_SEED, 4, tryJob('most used', async ([owner, slug, people]) => {
      const key = listKey(owner, slug);
      if (!cat.has(key) || !cat.get(key).id) {
        if (gone(key)) return;
        let a; try { a = await listGet('/lists/' + owner + '/' + slug); } catch (e) { if (e.missing) lists.missing[key] = now; throw e; }
        const l = Array.isArray(a) ? a[0] : a; if (!l || !l.id) { lists.missing[key] = now; return; } put(listMeta(l, owner), 'used');
      }
      else put({ key }, 'used');
      cat.get(key).used = people;
    }));
    lists.step = 'franchises';
    await pool(FRANCHISE_SEED.map((slug, i) => [slug, i]), 4, tryJob('franchise', async ([slug, i]) => {
      const key = 'system/' + slug, old = cat.get(key);
      if (old && old.id && now - (old.infoAt || 0) < 7 * 86400000 && !force) { put({ key }, 'franchise'); return; }
      if (gone(key)) return;
      let a; try { a = await listGet('/lists/system/' + slug); } catch (e) { if (e.missing) lists.missing[key] = now; throw e; }
      const l = Array.isArray(a) ? a[0] : a;
      if (l && l.id) put(listMeta(l, 'system'), 'franchise', { franchise: true, pop: i, infoAt: now });
      else lists.missing[key] = now;
    }));
    for (const [k, l] of cat) if (!l.kinds.length) cat.delete(k);            // no longer in any catalogue
    lists.step = 'items';
    const due = [...cat.values()].filter((l) => force || !l.items || now - (l.readAt || 0) > (l.dynamic || l.official ? 1 : 7) * 86400000);
    lists.total = due.length; lists.done = 0;
    await pool(due, 4, async (l) => { try { l.items = await listItems(l); l.readAt = Date.now(); delete l.err; } catch (e) { l.err = e.message; lists.failed++; lists.firstFail = lists.firstFail || l.name + ': ' + e.message; } lists.done++; });
    lists.cat = cat; lists.at = Date.now(); lists.scoredAt = 0; lists.step = lists.failed > Math.max(3, due.length * 0.2) ? 'partly read' : 'done';
    try { fs.writeFileSync(LISTS_FILE + '.tmp', JSON.stringify({ v: 1, at: lists.at, cat: [...cat.values()], missing: lists.missing })); fs.renameSync(LISTS_FILE + '.tmp', LISTS_FILE); } catch (e) { log('lists not saved:', e.code || e.message); }
    log('MDBList lists read:', cat.size, 'lists,', lists.requests, 'requests');
  } catch (e) { lists.error = e.message; lists.step = 'stopped'; log('MDBList lists:', e.message); }
  finally { lists.busy = false; }
}
// ---- scoring ----
// A list's score, 0 to 100: how well it is thought of (likes, and people using it this week), times how it suits a row
// (size), times how well it fits this viewer (how much of its head he has already watched), times what is left to watch.
// Then the crossovers: lists whose heads are mostly the same titles are one cluster and only the best is kept; a list
// that sits inside a bigger one is marked as part of it; and rows are chosen so each adds titles the others do not have.
function scoreLists(now) {
  if (lists.result && lists.scoredAt >= lists.at && lists.scoredMe === me.at && now - lists.scoredAt < 3600000) return lists.result;
  const seenM = new Set(me.films.map((f) => f.tmdb).filter(Boolean)), seenMi = new Set(me.films.map((f) => f.imdb).filter(Boolean));
  const seenS = new Set(me.shows.map((s) => s.tmdb).filter(Boolean)), seenSi = new Set(me.shows.map((s) => s.imdb).filter(Boolean));
  const filmAt = new Map(); for (const f of me.films) { if (f.tmdb) filmAt.set('movie|' + f.tmdb, f.at); if (f.imdb) filmAt.set('movie|' + f.imdb, f.at); }
  for (const s of me.shows) { if (s.tmdb) filmAt.set('tv|' + s.tmdb, s.last); if (s.imdb) filmAt.set('tv|' + s.imdb, s.last); }
  const idOf = (x) => x.k + '|' + (x.t || x.i), seen = (x) => (x.k === 'movie' ? seenM.has(x.t) || seenMi.has(x.i) : seenS.has(x.t) || seenSi.has(x.i));
  const all = [...lists.cat.values()].filter((l) => l.items && l.items.length);
  const maxLikes = Math.max(1, ...all.map((l) => l.likes || 0)), maxUsed = Math.max(1, ...all.map((l) => l.used || 0));
  const lg = (v, m) => Math.log10(1 + v) / Math.log10(1 + m);
  const today = dayStr(now);
  for (const l of all) {
    const text = l.name + ' ' + l.owner + ' ' + l.slug;
    const skip = LIST_SKIP.find(([re]) => re.test(text));
    l._ids = new Set(l.items.map(idOf));
    l._unseen = l.items.filter((x) => !seen(x) && (!x.d || x.d <= today));
    l._seen = l.items.length - l.items.filter((x) => !seen(x)).length;
    const seenShare = l._seen / l.items.length;
    const pop = l.official ? 0.8 : l.franchise ? 0.5 + 0.4 * (1 - (l.pop || 0) / FRANCHISE_SEED.length) : (l.used ? 0.45 * lg(l.likes, maxLikes) + 0.55 * lg(l.used, maxUsed) : 0.75 * lg(l.likes, maxLikes));
    const bonus = (l.kinds.includes('curated') ? 0.1 : 0) + (l.kinds.includes('popular') && l.kinds.includes('used') ? 0.05 : 0);
    const size = l.count < 10 ? 0.4 : l.count < 20 ? 0.7 : l.count <= 600 ? 1 : l.count <= 2000 ? 0.85 : 0.6;
    const taste = clamp(0.7 + 2 * seenShare, 0.7, 1.3), left = l._unseen.length < 8 ? 0.3 : l._unseen.length < 16 ? 0.7 : 1;
    l._parts = { pop: Math.round(100 * Math.min(1, pop + bonus)), size, taste: Math.round(taste * 100) / 100, left, seenPct: Math.round(100 * seenShare), unseen: l._unseen.length };
    l._skip = skip ? skip[1] : '';
    l._score = skip ? 0 : Math.round(100 * Math.min(1, pop + bonus) * size * taste * left / 1.3);     // 1.3 is the best taste factor, so 100 is reachable
  }
  // crossovers: the same titles at the head of two lists
  const row = all.filter((l) => !l.franchise && !l._skip), parent = new Map(all.map((l) => [l, l])), find = (l) => { while (parent.get(l) !== l) l = parent.get(l); return l; };
  const overlap = (a, b) => { let n = 0; const [s, t] = a._ids.size <= b._ids.size ? [a._ids, b._ids] : [b._ids, a._ids]; for (const x of s) if (t.has(x)) n++; return n / Math.max(1, s.size); };
  const partOf = new Map();
  for (let i = 0; i < row.length; i++) for (let j = i + 1; j < row.length; j++) {
    const a = row[i], b = row[j], o = overlap(a, b);
    if (o < 0.6) continue;
    const ratio = Math.max(a.count, b.count) / Math.max(1, Math.min(a.count, b.count));
    if (ratio <= 3) { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra._score >= rb._score ? rb : ra, ra._score >= rb._score ? ra : rb); }
    else { const small = a.count < b.count ? a : b, big = small === a ? b : a; if (!partOf.has(small) || partOf.get(small).count > big.count) partOf.set(small, big); }
  }
  const clusters = new Map();
  for (const l of row) { const r = find(l); if (!clusters.has(r)) clusters.set(r, []); clusters.get(r).push(l); }
  const reps = [...clusters.entries()].map(([r, members]) => { const best = members.slice().sort((a, b) => b._score - a._score)[0]; return { best, same: members.filter((x) => x !== best) }; });
  // rows: best first, each next one worth less for the titles already offered
  const offered = new Set(), rows = [], pickable = reps.filter((c) => c.best._score > 0).map((c) => Object.assign(c, { eff: c.best._score }));
  while (rows.length < 14 && pickable.length) {
    for (const c of pickable) { const fresh = c.best._unseen.filter((x) => !offered.has(idOf(x))).length; c.novel = c.best._unseen.length ? fresh / c.best._unseen.length : 0; c.eff = c.best._score * (0.25 + 0.75 * c.novel); }
    pickable.sort((a, b) => b.eff - a.eff);
    const c = pickable.shift();
    if (c.eff < 15) break;
    rows.push(c); c.best._unseen.slice(0, 30).forEach((x) => offered.add(idOf(x)));
  }
  const tell = (l) => ({ name: l.name, owner: l.owner, slug: l.slug, kinds: l.kinds, score: l._score, likes: l.likes, used: l.used || 0, items: l.count, dynamic: l.dynamic, parts: l._parts, skip: l._skip || undefined, part_of: partOf.has(l) ? partOf.get(l).name : undefined });
  // titles: unseen titles that the most (and the best) lists agree on, each cluster counted once
  const votes = new Map();
  for (const c of reps) { if (c.best._score <= 0) continue; c.best._unseen.forEach((x, i) => { if (x.d && x.d > today) return; const k = idOf(x); let v = votes.get(k); if (!v) { v = { title: x.n, year: x.y, kind: x.k, tmdb: x.t, score: 0, lists: 0 }; votes.set(k, v); } v.score += (c.best._score / 100) / (1 + i / 25); v.lists++; }); }
  // standing: how well any title is placed in the kept lists, seen or not (used to order rows of films on TV)
  const stand = new Map();
  for (const c of reps) { if (c.best._score <= 0) continue; c.best.items.forEach((x, i) => { const k = idOf(x); stand.set(k, (stand.get(k) || 0) + (c.best._score / 100) / (1 + i / 25)); }); }
  lists.stand = stand;
  const titles = [...votes.values()].sort((a, b) => b.score - a.score).slice(0, 30).map((v) => Object.assign(v, { score: Math.round(v.score * 100) / 100 }));
  // franchises: where he is in each, the most specific one first when one sits inside another
  const fr = all.filter((l) => l.franchise).map((l) => {
    // Next is the first unwatched title after the furthest one he has watched. Unwatched titles before that are gaps:
    // most were seen before his history began, so they are counted, not offered (unless nothing later is left).
    const rel = l.items.filter((x) => !x.d || x.d <= today), watched = rel.filter(seen);
    let far = -1; rel.forEach((x, i) => { if (seen(x)) far = i; });
    const gaps = rel.slice(0, far + 1).filter((x) => !seen(x)), next = rel.slice(far + 1).find((x) => !seen(x)) || gaps[0] || null;
    const fresh = !!(next && next.d && (now - Date.parse(next.d)) / 86400000 < 75);          // out under 75 days: may still be cinema only
    const last = Math.max(0, ...watched.map((x) => filmAt.get(idOf(x)) || filmAt.get(x.k + '|' + x.i) || 0));
    const days = last ? (now - last) / 86400000 : 1e6, prog = rel.length ? watched.length / rel.length : 0;
    const score = !watched.length || !next ? 0 : Math.round(100 * (days <= 30 ? 1 : days <= 180 ? 0.75 : days <= 730 ? 0.5 : 0.3) * (0.6 + 0.4 * prog) * (1 - 0.4 * (l.pop || 0) / FRANCHISE_SEED.length));
    return { l, name: l.name, slug: l.slug, total: rel.length, watched: watched.length, gaps: gaps.length, coming: l.items.length - rel.length, next: next && { title: next.n, year: next.y, kind: next.k, tmdb: next.t, imdb: next.i, released: next.d || '', may_be_cinema_only: fresh, a_gap: gaps.indexOf(next) >= 0 }, last: last || null, score: fresh ? Math.round(score * 0.6) : score,
      state: !watched.length ? 'not started' : !next ? 'finished' : 'in progress' };
  });
  const inside = (a, b) => a.l !== b.l && a.l._ids.size < b.l._ids.size && [...a.l._ids].every((x) => b.l._ids.has(x));
  for (const f of fr) { const bigger = fr.filter((g) => inside(f, g)).sort((a, b) => a.l._ids.size - b.l._ids.size); f.part_of = bigger.length ? bigger[0].name : undefined; }
  // one suggestion per next title: the smallest franchise that offers it speaks for it
  const byNext = new Map();
  for (const f of fr.filter((x) => x.state === 'in progress').sort((a, b) => a.total - b.total)) { const k = f.next.kind + '|' + (f.next.tmdb || f.next.imdb); if (!byNext.has(k)) byNext.set(k, f); else byNext.get(k).also = (byNext.get(k).also || []).concat(f.name); }
  const strip = (f) => { const o = Object.assign({}, f); delete o.l; return o; };
  const result = { at: now, read_at: lists.at || null, used_seed: USED_SEED_DATE, counts: { lists: all.length, popular: all.filter((l) => l.kinds.includes('popular')).length, curated: all.filter((l) => l.kinds.includes('curated')).length,
      used: all.filter((l) => l.kinds.includes('used')).length, official: all.filter((l) => l.official).length, franchises: all.filter((l) => l.franchise).length,
      in_two_or_more: all.filter((l) => l.kinds.length > 1).length, left_out: all.filter((l) => l._skip).length, clusters: reps.length, folded: row.length - reps.length },
    rows: rows.map((c) => Object.assign(tell(c.best), { worth: Math.round(c.eff), new_titles_pct: Math.round(100 * c.novel), same_as: c.same.map((x) => x.name + ' (' + x.owner + ')'), sample: c.best._unseen.slice(0, 5).map((x) => x.n) })),
    folded: reps.filter((c) => c.same.length).map((c) => ({ kept: c.best.name + ' (' + c.best.owner + ')', score: c.best._score, dropped: c.same.map((x) => x.name + ' (' + x.owner + ') ' + x._score) })),
    all: all.filter((l) => !l.franchise).map(tell).sort((a, b) => b.score - a.score),
    titles, franchises: { next: [...byNext.values()].sort((a, b) => b.score - a.score).slice(0, 20).map(strip), states: { in_progress: fr.filter((f) => f.state === 'in progress').length, finished: fr.filter((f) => f.state === 'finished').length, not_started: fr.filter((f) => f.state === 'not started').length },
      nested: fr.filter((f) => f.part_of).length, finished: fr.filter((f) => f.state === 'finished').map((f) => f.name) } };
  for (const l of all) { delete l._ids; delete l._unseen; }
  lists.result = result; lists.scoredAt = now; lists.scoredMe = me.at;
  return result;
}
if (MDB_KEY && LISTS_ON) { setTimeout(() => { if (!lists.at || Date.now() - lists.at > 20 * 3600000) refreshLists(false); }, 90000).unref(); setInterval(() => { if (Date.now() - lists.at > 24 * 3600000) refreshLists(false); }, 3600000).unref(); }
// ---- What the TVs are watching. Dispatcharr's status names every stream and each device on it; read once a minute
// with the sign-in, and written to the same log as Home TV's own plays: channel, programme, minutes, device.
const TVW_MS = +process.env.TVW_MS || 60000;
const tvw = { busy: false, at: 0, error: null, views: new Map(), uuidAt: null, byUuid: new Map() };
function chanByUuid(uuid) {
  if (tvw.uuidAt !== state.refreshedAt) { tvw.uuidAt = state.refreshedAt; tvw.byUuid = new Map(state.channels.map((c) => [chUuid(c), c])); }
  return tvw.byUuid.get(uuid) || null;
}
// Log what a view has covered so far: each programme once it has ended, and the rest when the view closes.
function flushView(v, upTo, final) {
  const c = state.byId.get(v.ch);
  if (!c) { if (final && upTo - v.from >= VIEW_MIN_MS) pushPlay({ at: v.from, min: Math.round((upTo - v.from) / 6000) / 10, ch: v.ch || v.uuid, num: null, name: v.name || '', t: '', src: 'tv', dev: v.ip, hero: 0 }); return; }
  let any = v.any;
  for (const p of progsFor(c)) {
    if (p.e <= v.flushed) continue;
    if (p.s >= upTo) break;
    if (p.e > upTo && !final) break;                       // still on: wait for it to end
    const a = Math.max(v.from, p.s), b = Math.min(upTo, p.e);
    v.flushed = Math.min(upTo, p.e);
    if (b - a < VIEW_MIN_MS) continue;
    any = v.any = true;
    pushPlay({ at: a, min: Math.round((b - a) / 6000) / 10, ch: c.id, num: c.num, name: c.name, t: cleanTitle(p.t), ps: p.s, pe: p.e, src: 'tv', dev: v.ip, hero: 0 });
  }
  if (final && !any && upTo - v.from >= VIEW_MIN_MS) pushPlay({ at: v.from, min: Math.round((upTo - v.from) / 6000) / 10, ch: c.id, num: c.num, name: c.name, t: '', src: 'tv', dev: v.ip, hero: 0 });
}
async function watchTvs() {
  if (!tv.on || tvw.busy) return;
  tvw.busy = true;
  try {
    const status = await dStatus(), now = Date.now(), seen = new Set();
    for (const [uuid, d] of status) {
      const c = chanByUuid(uuid);
      for (const cl of d.clients || []) {
        if (String(cl.user_agent || '').indexOf('HomeTV') === 0) continue;       // this app's own streams are logged when they end
        const key = uuid + '|' + (cl.client_id || cl.ip_address || '');
        seen.add(key);
        let v = tvw.views.get(key);
        if (!v) {
          const since = cl.connected_at ? Math.round(cl.connected_at * 1000) : now;
          v = { uuid, ch: c ? c.id : '', name: d.channel_name || (c ? c.name : ''), ip: String(cl.ip_address || ''), ua: String(cl.user_agent || '').slice(0, 40),
            from: since <= now && now - since < 24 * 3600000 ? since : now, flushed: 0, any: false, last: now };
          v.flushed = v.from;
          tvw.views.set(key, v);
        }
        v.last = now;
        flushView(v, now, false);
      }
    }
    for (const [key, v] of tvw.views) if (!seen.has(key)) { flushView(v, v.last, true); tvw.views.delete(key); }
    tvw.error = null; tvw.at = now;
  } catch (e) { tvw.error = e.message; }
  finally { tvw.busy = false; }
}
if (D_USER && D_PASS) { setTimeout(() => { watchTvs(); setInterval(watchTvs, TVW_MS).unref(); }, 4000).unref(); }
// Programmes left part-way on a TV or in Home TV: still on (go back to it), or ended in the last three days (catch up).
// Not the rolling daytime shows, news or sport, which nobody "finishes".
function livePart(now) {
  const by = new Map(), watching = new Set([...tvw.views.values()].map((v) => v.ch));
  for (const p of view.plays) {
    if (!p.ps || !p.pe || !p.t || now - p.pe > 3 * 86400000) continue;
    const k = p.ch + '|' + p.ps;
    let o = by.get(k);
    if (!o) { o = { ch: p.ch, num: p.num, name: p.name, t: p.t, s: p.ps, e: p.pe, ms: 0, end: 0 }; by.set(k, o); }
    o.ms += (p.min || 0) * 60000; o.end = Math.max(o.end, p.at + (p.min || 0) * 60000);
  }
  const out = [], seen = new Set();
  for (const o of [...by.values()].sort((a, b) => b.end - a.end)) {
    const len = o.e - o.s, c = state.byId.get(o.ch), k = norm(o.t);
    if (!c || fySkip(c) || seen.has(k) || len < 25 * 60000 || len > 150 * 60000 || o.ms < 2 * VIEW_MIN_MS) continue;
    if (/sport|news/i.test(c.group || '') || /\bnews\b|weather|breakfast|^good morning|^this morning|^live\b/i.test(o.t)) continue;
    const on = o.e > now;
    if (on ? (watching.has(o.ch) || sessions.has(o.ch) || now - o.end < Math.min(3 * 60000, VIEW_MIN_MS) || o.e - now < 2 * VIEW_MIN_MS) : (o.ms >= 0.8 * len || o.e - o.end < 8 * 60000)) continue;
    seen.add(k);
    out.push({ at: o.end, chan: { id: c.id, num: c.num, name: c.name, logo: !!c.logo, t: o.t, s: o.s, e: o.e, img: '', on }, title: o.t, kind: 'ch', watched: Math.round(o.ms / 60000), left: Math.max(1, Math.round((on ? o.e - now : o.e - o.end) / 60000)) });
    if (out.length >= 6) break;
  }
  return out;
}
// How much live viewing happens in this part of the day, against an even spread. 1 until the log has enough.
function liveBoost(slot) {
  const b = habit.by.get('*live');
  return b && b.n >= 10 ? clamp(((b.p[slot.part] || 0) / b.n) / 0.25, 0.5, 1.5) : 1;
}
const PART_OF = (h) => (h >= 5 && h < 11 ? 'morning' : h >= 11 && h < 17 ? 'daytime' : h >= 17 && h < 22 ? 'evening' : 'late');
const bank = { at: 0, days: new Set() };
async function bankDays(now) {
  if (!BANK_URL || now - bank.at < 86400000) return;
  bank.at = now;
  try { const j = await getJson(BANK_URL), ev = j && j['england-and-wales'] && j['england-and-wales'].events; if (ev) bank.days = new Set(ev.map((e) => e.date)); }
  catch (e) { bank.at = now - 82800000; }   // not reached: try again in an hour
}
// Which slot a moment falls in. The small hours belong to the evening before; Christmas week counts as holiday.
function slotOf(t, hol) {
  const part = PART_OF(new Date(t).getHours()), d = new Date(t - 5 * 3600000);
  const ymd = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'), md = ymd.slice(5);
  const day = hol || bank.days.has(ymd) || md >= '12-24' || md <= '01-01' ? 'holiday' : (d.getDay() === 0 || d.getDay() === 6 ? 'weekend' : 'weekday');
  return { part, day, ymd };
}
// Habits: how much each title and channel is watched in each slot, recent months counting most (half as much every 180 days).
// A watch time shared by three or more entries, or with no time of day, was marked in bulk and says nothing about when.
const habit = { at: 0, meAt: -1, plays: -1, taps: -1, by: new Map(), events: 0, bulk: 0 };
function buildHabits(now) {
  if (habit.meAt === me.at && habit.plays === view.plays.length && habit.taps === view.taps.length && now - habit.at < 3600000) return;
  const raw = [], minute = new Map(), by = new Map();
  for (const f of me.films) if (f.at) raw.push([norm(f.title), f.at]);
  for (const s of me.shows) for (const at of Object.values(s.eps || {})) if (at) raw.push([norm(s.title), at]);
  for (const r of raw) { const m = Math.floor(r[1] / 60000); minute.set(m, (minute.get(m) || 0) + 1); }
  const add = (key, slot, w) => {
    let o = by.get(key);
    if (!o) { o = { n: 0, p: {}, pd: {} }; by.set(key, o); }
    o.n += w; o.p[slot.part] = (o.p[slot.part] || 0) + w; o.pd[slot.part + '|' + slot.day] = (o.pd[slot.part + '|' + slot.day] || 0) + w;
  };
  let events = 0, bulk = 0;
  const take = (k, ch, at, w0, kind) => {
    const age = (now - at) / 86400000;
    if (age < 0 || age > 730) return;
    const w = w0 * Math.pow(0.5, age / 180), slot = slotOf(at, false);
    events++;
    if (k) add('t|' + k, slot, w);
    if (ch) add('c|' + ch, slot, w);
    add('*' + kind, slot, w); add('*all', slot, w);
  };
  for (const r of raw) {
    if (minute.get(Math.floor(r[1] / 60000)) >= 3 || r[1] % 3600000 === 0) { bulk++; continue; }
    take(r[0], '', r[1], tapNear((x) => norm(x.t) === r[0], r[1], 6 * 3600000) ? 0.5 : 1, 'od');
  }
  for (const p of view.plays) take(norm(p.t), p.ch, p.at, (p.hero ? 0.5 : 1) * Math.min(1, (p.min || 0) / 20), 'live');
  Object.assign(habit, { at: now, meAt: me.at, plays: view.plays.length, taps: view.taps.length, by, events, bulk });
}
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
// How much more (or less) than usual this title or channel is watched in this slot. 1 when there is too little to tell.
function affinity(key, slot) {
  const o = habit.by.get(key), b = habit.by.get('*all');
  if (!o || o.n < 1.5) return { f: 1, strong: false, n: o ? o.n : 0 };
  const inPart = o.p[slot.part] || 0, share = inPart / o.n, bShare = b && b.n ? (b.p[slot.part] || 0) / b.n : 0.25;
  let f = (share + 0.08) / (bShare + 0.08);
  if (inPart >= 1.5) {
    const dShare = (o.pd[slot.part + '|' + slot.day] || 0) / inPart, bPart = b ? b.p[slot.part] || 0 : 0, bd = bPart ? (b.pd[slot.part + '|' + slot.day] || 0) / bPart : 0.33;
    f *= clamp((dShare + 0.15) / (bd + 0.15), 0.6, 1.5);
  }
  return { f: clamp(f, 0.3, 2.5), strong: share >= 0.5 && inPart >= 2, n: o.n };
}
// How much on-demand viewing happens in this part of the day, against an even spread. 1 until there is enough history.
function odBoost(slot) {
  const b = habit.by.get('*od');
  return b && b.n >= 20 ? clamp(((b.p[slot.part] || 0) / b.n) / 0.25, 0.45, 1.5) : 1;
}
// Starting weights per part of the day, from what the viewer said he watches when.
const PRIOR = {
  morning: { live: 1.0, poplive: 0.5, sport: 0.4, filmtv: 0.3, resume: 0.6, next: 0.5, nextfilm: 0.15, tonight: 0.7, fresh: 0.35 },
  daytime: { live: 0.6, poplive: 0.4, sport: 1.0, filmtv: 0.95, resume: 0.6, next: 0.5, nextfilm: 0.7, tonight: 0.7, fresh: 0.45 },
  evening: { live: 0.8, poplive: 0.85, sport: 0.8, filmtv: 0.55, resume: 1.0, next: 0.95, nextfilm: 0.6, tonight: 0.8, fresh: 0.8 },
  late: { live: 0.4, poplive: 0.3, sport: 0.4, filmtv: 0.45, resume: 0.9, next: 0.85, nextfilm: 0.4, tonight: 0.5, fresh: 0.55 } };
const FY_CAP = { tvpart: 1, resume: 2, next: 2, nextfilm: 1, tonight: 2, fresh: 2, live: 2, poplive: 1, sport: 2, filmtv: 2 };
const partWord = { morning: 'morning', daytime: 'daytime', evening: 'evening', late: 'late-night' };
const hash32 = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
// What is on TV now, or about to start, that could lead the page: regular live programmes, live sport, films, and
// the main channels' bigger programmes. Returns candidates without a score for the history; liveCands scores timing only.
async function liveCands(now, slot, card, seenShow) {
  const raw = [], sport = new Map(), seeds = FY_SEEDS[slot.part] || [];
  const timing = (p) => (p.s > now ? 0.95 : (p.e - now) / (p.e - p.s) >= 0.3 ? 1 : 0.4);
  const mainNum = (c) => typeof c.num === 'number' && c.num >= 101 && c.num <= 105;
  for (const c of state.channels) {
    if (c.empty || fySkip(c) || c.group === LIVE_GROUP || isLoop(c) || /timeshift|^plex\b/i.test(c.group || '')) continue;   // broadcast channels only: not the always-on ones, nor the ones built from the Plex library
    const nn = nowNext(c, now), sporty = /sport/i.test(c.group || '');
    for (const p of [nn.cur, nn.next]) {
      if (!p || p.e - now < 10 * 60000 || p.s - now > (sporty ? 60 : 45) * 60000) continue;
      const t = cleanTitle(p.t), k = norm(t), mins = (p.e - p.s) / 60000;
      if (k.length < 2 || dullRacing(t, c, p.d)) continue;
      const liveEvent = isLiveSport(c, p, t);
      if (liveEvent) { let o = [...sport.values()].find((y) => y.k === k || (sameEvent(y.t, t) && overlaps(y.list[0].p, p))); if (!o) { o = { t, k, list: [] }; sport.set(k, o); } o.list.push({ c, p, t }); continue; }
      if (sporty) continue;
      const seed = seeds.some((s) => k === s || k.startsWith(s)), aT = affinity('t|' + k, slot), aC = affinity('c|' + c.id, slot), known = seenShow.has(k);
      if (isFilm(p, c)) { if (p.s > now || (now - p.s) / (p.e - p.s) <= 0.35) raw.push({ why: 'filmtv', c, p, t, k, base: timing(p) }); continue; }
      if (seed || aT.strong || (aT.n >= 1.5 && aT.f > 1.2) || (aC.strong && aC.f > 1.2)) {
        raw.push({ why: 'live', c, p, t, k, base: timing(p) * (seed ? 1.5 : 1) * Math.max(aT.f, aC.strong ? aC.f : 0, 1), seed, strong: aT.strong || aC.strong, his: seed || aT.strong || (aT.n >= 1.5 && aT.f > 1.2) });
      } else if (mainNum(c) && mins >= 25) raw.push({ why: 'poplive', c, p, t, k, base: timing(p) * (known ? 1.3 : 1), known });
    }
  }
  // the same title once, on its lowest channel number
  const num = (c) => (typeof c.num === 'number' ? c.num : 1e9), once = new Map();
  for (const x of raw.sort((a, b) => num(a.c) - num(b.c))) if (!once.has(x.why + '|' + x.k) && ![...once.values()].some((y) => y.why === x.why && sameEvent(y.t, x.t) && overlaps(y.p, x.p))) once.set(x.why + '|' + x.k, x);
  const list = [...once.values()];
  const films = list.filter((x) => x.why === 'filmtv').slice(0, 14), pops = list.filter((x) => x.why === 'poplive').slice(0, 10), lives = list.filter((x) => x.why === 'live').slice(0, 10);
  const look = films.concat(pops, lives);
  if (TMDB_KEY) await Promise.race([pool(look, 6, async (x) => { try { x.tm = await lookup(x.p, x.c); } catch (e) { x.tm = null; } }), new Promise((r) => setTimeout(r, 5000))]);
  const tvOfP = (x) => ({ ch: x.c.id, num: x.c.num, name: x.c.name, s: x.p.s, e: x.p.e, on: x.p.s <= now, loop: false });
  const chan = (x) => ({ id: x.c.id, num: x.c.num, name: x.c.name, logo: !!x.c.logo, t: x.t, s: x.p.s, e: x.p.e, img: artFor(x.p), on: x.p.s <= now });
  const asCard = (x, kind) => (x.tm && x.tm.id && (x.tm.kind === 'tv') === (kind === 'tv')
    ? card(kind, { title: x.tm.title, year: x.tm.year || 0, poster: x.tm.poster || '', backdrop: x.tm.backdrop || '', imdb: x.tm.imdb || '', tmdb: x.tm.id }, { tv: tvOfP(x), live: true, desc: x.tm.overview || x.p.d || '', rating: x.tm.rating || 0 })
    : { chan: chan(x), title: x.t, kind: 'ch' });
  const when = (x) => (x.p.s <= now ? 'on now' : 'at ' + hhmm(x.p.s)), out = [];
  for (const x of films) {
    if (!x.tm || x.tm.kind !== 'movie') continue;                     // a film TMDB knows: there is artwork and a Nuvio link
    const r = x.tm.rating || 0;
    out.push({ why: 'filmtv', score: x.base * (r >= 7.5 ? 1.25 : r >= 6.5 ? 1 : r ? 0.7 : 0.6), x: asCard(x, 'movie'), reason: 'Film ' + when(x) });
  }
  for (const x of pops) {
    const r = x.tm && x.tm.kind === 'tv' ? x.tm.rating || 0 : 0;
    if (!x.known && r < 7) continue;                                  // something he follows, or well rated
    out.push({ why: 'poplive', score: x.base * (r >= 8 ? 1.2 : r >= 7 ? 1 : 0.8), x: asCard(x, 'tv'), reason: x.p.s <= now ? 'On now' : 'On at ' + hhmm(x.p.s), lead: !!x.known && x.p.s <= now && (now - x.p.s) / (x.p.e - x.p.s) <= 0.5 });
  }
  for (const x of lives) {
    out.push({ why: 'live', score: x.base, lead: !!x.his && x.p.s <= now && (now - x.p.s) / (x.p.e - x.p.s) <= 0.5, x: asCard(x, x.tm && x.tm.kind === 'movie' ? 'movie' : 'tv'),
      reason: x.strong ? ((w) => (/^[aeiou]/.test(w) ? 'An ' : 'A ') + w)((slot.day === 'weekday' ? 'weekday ' : slot.day === 'weekend' ? 'weekend ' : '') + partWord[slot.part] + ' regular') : x.seed ? 'Your ' + partWord[slot.part] + ' pick' : (x.p.s <= now ? 'On now' : 'On at ' + hhmm(x.p.s)) });
  }
  // Live sport: one pick per event. The household's sports list decides first (0.52.0): a favourite team, player,
  // competition or channel, or a sport set to always, is wanted on any channel and may lead; a sport set to never, or to
  // big events only when this is not one, is left out. A sport with no setting is scored as before ("big" is the same
  // event on two or more channels, on Sky Sports Main Event, or on a main channel) and does not lead.
  for (const o of sport.values()) {
    o.list.sort((a, b) => num(a.c) - num(b.c));
    const first = o.list[0], big = o.list.length >= 2 || o.list.some((y) => /main event/i.test(y.c.name) || mainNum(y.c));
    if (first.t) o.t = first.t;                                   // the wording of the channel that is kept (the lowest number)
    const v = sportVerdict(o.t, first.p.d, o.list.map((y) => y.c));
    if (!v) continue;
    const pref = FY_SPORT.some((s) => o.k.includes(s)) || affinity('t|' + o.k, slot).n >= 1.5 || o.list.some((y) => affinity('c|' + y.c.id, slot).n >= 1.5);
    const on = first.p.s <= now;
    out.push({ why: 'sport', score: v.wanted ? timing(first.p) * 1.6 * (v.by ? 1.5 : 1.2) * (v.major ? 1.15 : 1) : timing(first.p) * (big ? 1.25 : 0.8) * (pref ? 1.6 : 1),
      x: { chan: chan({ c: first.c, p: first.p, t: o.t }), title: o.t, kind: 'ch' },
      reason: v.by ? v.by + ', live ' + (on ? 'now' : 'at ' + hhmm(first.p.s)) : v.wanted ? (v.comp || 'Live ' + v.name.toLowerCase()) + ', live ' + (on ? 'now' : 'at ' + hhmm(first.p.s)) : 'Live sport ' + when(first),
      big, pref, wanted: v.wanted, lead: v.wanted && on, also: o.list.slice(1).map((y) => y.c.num) });
  }
  return out;
}
// Catch up: programmes shown in the days kept, on channels whose broadcaster has a catch-up app, best first. "Key" is:
// recent, prime time, on a main channel, a series he follows or has watched live, left part-way on a TV, well rated.
// It learns from use: a programme or a channel he has caught up on from this row before counts for more.
// First run only: a series TMDB knows must have had a new episode in the fortnight before the showing (so repeats of
// older series drop out); a programme TMDB does not know is kept only from a main channel. One left part-way on a TV stays.
const catchKept = { at: 0, list: [] };
async function catchUps(now, seenShow, tvPart, hide) {
  if (!HISTORY_DAYS) return [];
  const num = (c) => (typeof c.num === 'number' ? c.num : 1e9), best = new Map();
  const taps = view.taps.filter((x) => x.why === 'catch'), tapT = new Map(), tapC = new Map();
  for (const x of taps) { const k = norm(x.t); tapT.set(k, (tapT.get(k) || 0) + 1); tapC.set(x.k, (tapC.get(x.k) || 0) + 1); }
  const liveN = new Map(), full = new Set();          // watched live before (by title); watched nearly all of this very showing
  for (const p of view.plays) {
    if (!p.t) continue;
    const k = norm(p.t); liveN.set(k, (liveN.get(k) || 0) + 1);
    if (p.ps && p.pe && (p.min || 0) * 60000 >= 0.7 * (p.pe - p.ps)) full.add(p.ch + '|' + p.ps);
  }
  const part = new Set((tvPart || []).filter((x) => !x.chan.on).map((x) => x.chan.id + '|' + x.chan.s));
  for (const c of state.channels) {
    const b = BROADCASTERS.find((x) => x[0].test(c.name));
    if (!b || fySkip(c) || isLoop(c) || /timeshift/i.test(c.group || '')) continue;
    for (const p of progsFor(c)) {
      if (p.e > now) break;
      const mins = (p.e - p.s) / 60000, t = cleanTitle(p.t), k = norm(t), hour = new Date(p.s).getHours();
      if (mins < 25 || k.length < 2 || (hide && hide.has(k)) || /\b(news|weather|newsnight)\b/i.test(p.t) || isFilm(p, c) || dullRacing(t, c, p.d) || full.has(c.id + '|' + p.s)) continue;
      const mine = seenShow.has(k), lv = liveN.get(k) || 0, pw = part.has(c.id + '|' + p.s);
      if (hour < 18 && !mine && lv < 2 && !pw) continue;                       // daytime only when it is his
      const days = (now - p.e) / 86400000, main = num(c) >= 101 && num(c) <= 105;
      const score = (1 / (1 + days / 2)) * (main ? 1.25 : 1) * (hour >= 19 && hour <= 21 ? 1.2 : 1) * (mine ? 1.8 : 1) * (lv >= 2 ? 1.5 : 1) * (pw ? 2 : 1)
        * (1 + 0.4 * Math.min(3, tapT.get(k) || 0)) * (1 + 0.15 * Math.min(4, tapC.get('ch:' + c.id) || 0));
      const o = best.get(k);
      if (!o || score > o.score) best.set(k, { c, p, t, k, svc: b[1], score, pw, main, why: pw ? 'Part-watched on TV' : mine ? 'You watch this series' : lv >= 2 ? 'You watch this live' : (tapT.get(k) ? 'You caught up on this before' : '') });
    }
  }
  const top = [...best.values()].sort((a, b) => b.score - a.score).slice(0, 70);
  let looked = !TMDB_KEY;
  if (TMDB_KEY) await Promise.race([pool(top, 8, async (x) => {
    try { x.tm = await lookup(x.p, x.c); } catch (e) { x.tm = null; }
    if (x.tm && x.tm.kind === 'tv' && x.tm.id) { try { x.air = await showAir({ tmdb: x.tm.id, title: x.tm.title }); } catch (e) { x.air = null; } }
    x.done = true;
  }).then(() => { looked = true; }), new Promise((r) => setTimeout(r, 7000))]);
  if (!looked && catchKept.list.length && now - catchKept.at < 6 * 3600000) return catchKept.list;      // TMDB slow: the last good row, not a half-checked one
  const firstRun = (x) => {
    if (x.pw) return true;
    if (TMDB_KEY && !x.done) return false;                                   // not checked in time
    if (x.tm && x.tm.kind === 'tv') { const last = x.air && x.air.last; return !!(last && last.air >= dayStr(x.p.s - 14 * 86400000)); }
    if (x.tm && x.tm.kind === 'movie') return false;
    return x.main;
  };
  const fresh = top.filter(firstRun);
  for (const x of fresh) { const r = x.tm && x.tm.kind === 'tv' ? x.tm.rating || 0 : 0; x.score *= r >= 8 ? 1.25 : r >= 7 ? 1.1 : r ? 0.95 : 0.9; }
  const per = new Map(), out = [];
  for (const x of fresh.sort((a, b) => b.score - a.score)) {
    const n = per.get(x.c.id) || 0;
    if (n >= 4) continue;
    per.set(x.c.id, n + 1);
    out.push({ ch: x.c.id, num: x.c.num, name: x.c.name, logo: !!x.c.logo, s: x.p.s, e: x.p.e, t: x.t, img: artFor(x.p), wide: (x.tm && x.tm.backdrop) || '', svc: x.svc, why: x.why, score: Math.round(x.score * 100) / 100 });
    if (out.length >= 20) break;
  }
  // Which programmes make the row is by score, as above; their order in it is by time, the latest showing first
  // (0.53.1: Mark, 2 Jan 2027, "the most recent should be the first card, oldest the last card").
  out.sort((a, b) => b.s - a.s);
  if (looked) { catchKept.at = now; catchKept.list = out; }
  return out;
}
// ----- a title's sources from his AIOStreams add-on (0.44.0), for the app's own player. The add-on has already put them
// in his order, so the first that can be played from a plain address is "the top source". Kept in memory for ten minutes.
const aio = { cache: new Map(), state: AIO_URL ? 'not asked yet' : 'address not set', gate: Promise.resolve(), fix: FIX_URL ? 'not asked yet' : 'off', report: null };
// One question to the add-on at a time, with a pause after each: the public instance refuses bursts, and a refusal
// there stops Nuvio on the TVs for minutes as well.
const aioTurn = (fn) => { const run = aio.gate.then(fn, fn); aio.gate = run.then(() => {}, () => {}).then(() => new Promise((r) => setTimeout(r, AIO_GAP_MS))); return run; };
const AIO_GAP_MS = Number(process.env.AIO_GAP_MS) >= 0 && process.env.AIO_GAP_MS !== undefined ? Number(process.env.AIO_GAP_MS) : 1200;
// A source's words in plain letters: the add-on's own layout uses symbols and small capitals that a TV's font may not have.
const plainWords = (t) => String(t || '').split('\u00b7').map((x) => x.replace(/[^\x20-\x7e]/g, ' ').replace(/\s+/g, ' ').trim())
  .filter((x) => (x.match(/[A-Za-z0-9]/g) || []).length >= 2 && !/^s \(\)?$|^\(\)$/i.test(x)).join(' \u00b7 ');
async function aioAsk(base, key, wait) {
  const r = await fetch(base + '/stream/' + key + '.json', { headers: { Accept: 'application/json', 'User-Agent': UA }, signal: AbortSignal.timeout(wait) });
  if (!r.ok) throw new Error('answered ' + r.status);
  const j = await r.json(), one = (t) => String(t || '').replace(/\s*\n\s*/g, ' \u00b7 ').replace(/\s+/g, ' ').trim();
  return (j.streams || []).filter((x) => /^https?:\/\//.test(x.url || '')).map((x) => {
    const h = x.behaviorHints || {}, name = one(x.name), text = one(x.description || x.title), size = Number(h.videoSize) || 0;
    return { id: crypto.createHash('sha1').update(String(x.url)).digest('hex').slice(0, 12), url: x.url, name, text, size,
      plain: [plainWords(name), plainWords(text)].filter(Boolean).join(' \u00b7 ').slice(0, 220) };
  });
}
async function aioSources(kind, imdb, s, e) {
  if (!AIO_URL) return { ready: false, error: 'address not set', list: [], via: '' };
  if (!/^tt\d+$/.test(imdb || '')) return { ready: true, error: 'no IMDb number for this title', list: [], via: '' };
  const key = kind === 'tv' ? 'series/' + imdb + ':' + (Number(s) || 1) + ':' + (Number(e) || 1) : 'movie/' + imdb;
  const hit = aio.cache.get(key);
  if (hit && Date.now() - hit.at < 600000) return hit.v;
  if (hit && hit.job) return hit.job;                          // the same question is already on its way
  const job = aioTurn(async () => {
    let list = [], via = '';
    // a series: Series Fix first (a wrong address or the add-on being off only costs a moment)
    if (kind === 'tv' && FIX_URL) {
      try { list = await aioAsk(FIX_URL, key, 35000); aio.fix = 'connected'; if (list.length) via = 'Series Fix'; }
      catch (err) { aio.fix = 'could not be read'; list = []; }
    }
    if (!list.length) {
      try { list = await aioAsk(AIO_URL, key, 30000); via = 'AIOStreams'; aio.state = 'connected'; }
      catch (err) {
        aio.state = 'could not be read';
        log('aiostreams: could not be read:', String(err && err.name === 'TimeoutError' ? 'timed out' : (err && err.message) || err).replace(/https?:\/\/\S+/g, '(address)'));
        aio.cache.delete(key);                                  // a failure is not kept
        return { ready: true, error: 'the add-on could not be read', list: [], via: '' };
      }
    }
    const v = { ready: true, error: list.length ? '' : 'the add-on found nothing to play', list, via };
    aio.cache.set(key, { at: Date.now(), v });
    if (aio.cache.size > 60) aio.cache.delete(aio.cache.keys().next().value);
    return v;
  });
  aio.cache.set(key, { at: 0, job });
  return job;
}
// ---------- part-watched positions from the app's own player (0.49.0) ----------
// When a film or an episode is stopped part-way in the app, the app says where. Home TV keeps that here, on the NAS
// (POS_FILE), shows it in Continue watching, gives it back to any TV that plays the same thing, and saves it on the
// MDBList account as a paused playback, so Nuvio's Continue watching has it too (Mark, 1 Jan 2027: "it should appear in
// the continue. Are we not writing to mdb?", then "Yep"). Nothing is sent for live TV. MDBList's part-watched list stays
// the one list everything reads (me.playback); positions kept here are folded into it.
// ---------- Sports: what the household follows (0.52.0) ----------
// Mark, 2 Jan 2027: "I dont watch tennis unless a big tournament ... the darts was on a different channel, whilst a
// football match was on main event. I should have been offered both", and "it needs to be more detailed, teams, players,
// events, channels". One list for every screen, kept in SPORTS_FILE: a level for a whole sport (always, big events only,
// never) and favourites (a team, a player, a competition, a channel, or words as typed), each matched against the guide's
// own titles and descriptions. Names for the search come from Wikidata, which is open and already used here; no fixtures
// are fetched from anywhere: what is on is read from the guide.
const SPORTS_FILE = process.env.SPORTS_FILE || '/data/sports.json';
// Which sport a programme is, from its words (the first that fits; the narrow ones come before football).
const SPORT_KINDS = [
  ['games', 'Olympics and multi-sport games', /\b(olympics?|olympic games|paralympics?|paralympic games|commonwealth games)\b/],
  ['nfl', 'American football', /\b(nfl|super bowl|american football|ncaa football)\b/],
  ['darts', 'Darts', /\b(darts|pdc)\b/],
  ['snooker', 'Snooker', /\b(snooker|crucible)\b/],
  ['cricket', 'Cricket', /\b(cricket|odi|t20i?|ipl|bbl|big bash|the hundred|ashes|(1st|2nd|3rd|4th|5th|first|second|third|fourth|fifth) test|test (match|day|series)|county championship)\b/],
  ['tennis', 'Tennis', /\b(tennis|atp|wta|wimbledon|roland garros|davis cup|united cup|laver cup|billie jean king cup)\b/],
  ['golf', 'Golf', /\b(golf|pga|lpga|dp world tour|ryder cup|solheim cup|liv golf|the open championship)\b/],
  ['f1', 'Formula 1', /\b(f1|formula 1|formula one)\b/],
  ['motorsport', 'Motorsport', /\b(motogp|moto gp|indycar|nascar|formula e|wrc|rally|btcc|superbikes|formula 2|formula 3|f2|f3|le mans|grand prix)\b/],
  ['boxing', 'Boxing', /\b(boxing|fight night)\b/],
  ['mma', 'MMA', /\b(ufc|mma|cage warriors|pfl|bellator)\b/],
  ['rugbyleague', 'Rugby league', /\b(rugby league|super league|nrl|challenge cup)\b/],
  ['rugby', 'Rugby union', /\b(rugby|urc|six nations|champions cup|top 14|super rugby|premiership rugby|prem rugby|gallagher prem)\b/],
  ['cycling', 'Cycling', /\b(cycling|cyclo cross|tour de france|giro d italia|vuelta)\b/],
  ['basketball', 'Basketball', /\b(nba|wnba|basketball|euroleague)\b/],
  ['icehockey', 'Ice hockey', /\b(nhl|ice hockey|eihl)\b/],
  ['baseball', 'Baseball', /\b(mlb|baseball)\b/],
  ['winter', 'Winter sports', /\b(ski|skiing|biathlon|snowboard|bobsleigh|luge|curling|ski jumping|skispringen)\b/],
  ['athletics', 'Athletics', /\b(athletics|diamond league|marathon)\b/],
  ['netball', 'Netball', /\bnetball\b/],
  ['racing', 'Horse racing', /\b(horse racing|racing|cheltenham|grand national|royal ascot)\b/],
  ['football', 'Football', /\b(football|soccer|premier league|pl|epl|efl|spfl|fa cup|carabao cup|league cup|champions league|europa league|conference league|laliga|la liga|serie a|bundesliga|ligue 1|mls|wsl|snf|mnf|scottish premiership|league one|league two|world cup|euros|nations league|a league|fc)\b/],
];
const SPORT_NAME = Object.fromEntries(SPORT_KINDS.map((x) => [x[0], x[1]]));
const SPORT_CHANNEL = [['football', /football|premier league/i], ['cricket', /cricket/i], ['golf', /golf/i], ['f1', /\bf1\b/i], ['tennis', /tennis/i], ['racing', /racing/i], ['darts', /darts/i], ['nfl', /\bnfl\b/i]];
// The sport of a programme: its title's words, then its description's, then the channel's name (Sky Sports Golf).
function sportOf(title, desc, chName) {
  for (const text of [norm(title || ''), norm(desc || '')]) { if (!text) continue; const k = SPORT_KINDS.find((x) => x[2].test(text)); if (k) return k[0]; }
  const c = SPORT_CHANNEL.find((x) => x[1].test(chName || ''));
  return c ? c[0] : '';
}
// Competitions and events a guide names, per sport (0.53.0). Two uses: a competition can be followed by itself ("how do i
// select a league? I dont want every football game", Mark, 2 Jan 2027), and the ones marked big are what "big events only"
// means ("Big only should not mean BBC1 etc ... research which events are large and see if a match exists in the schedule").
// Big is drawn from the UK's listed events (the Olympics, the World Cup and Euros finals tournaments, Wimbledon, the Grand
// National and the Derby, the Ryder Cup, the Open, the Six Nations, the Rugby World Cup, the Challenge Cup final, Test
// cricket's Ashes, the Commonwealth Games, the World Athletics Championships) and each sport's own majors. Each entry:
// id, sport, name, the forms a guide uses for it (whole words, plain form; the narrower entry comes first), and big.
// A final of anything is big too. Matched on the title; on the description only by a full name, and never to call it big.
const COMPS = [
  ['games', 'olympics', 'Olympic Games', ['olympics', 'olympic games', 'olympic'], 1], ['games', 'paralympics', 'Paralympic Games', ['paralympics', 'paralympic games', 'paralympic'], 1],
  ['games', 'commonwealth', 'Commonwealth Games', ['commonwealth games'], 1],
  ['football', 'cwc', 'Club World Cup', ['club world cup'], 0], ['football', 'worldcup', 'World Cup', ['world cup'], 1],
  ['football', 'euros', 'European Championship', ['euros', 'european championship', 'uefa euro', 'euro 2028', 'euro 2032'], 1],
  ['football', 'ucl', 'Champions League', ['champions league', 'ucl'], 0], ['football', 'uel', 'Europa League', ['europa league', 'uel'], 0], ['football', 'uecl', 'Conference League', ['conference league', 'uecl'], 0],
  ['football', 'nations', 'Nations League', ['nations league'], 0], ['football', 'facup', 'FA Cup', ['fa cup'], 0], ['football', 'leaguecup', 'Carabao Cup', ['carabao cup', 'efl cup', 'league cup'], 0],
  ['football', 'shield', 'Community Shield', ['community shield'], 1],
  ['football', 'wsl', 'Women\'s Super League', ['wsl', 'womens super league', 'women s super league'], 0],
  ['football', 'spfl', 'Scottish Premiership', ['spfl', 'scottish premiership', 'scottish prem', 'scottish cup'], 0],
  ['football', 'pl', 'Premier League', ['premier league', 'pl', 'epl', 'snf', 'mnf', 'fnf', 'super sunday', 'saturday night football', 'monday night football', 'friday night football'], 0],
  ['football', 'efl', 'EFL', ['efl', 'championship', 'league one', 'league two', 'sky bet'], 0],
  ['football', 'laliga', 'LaLiga', ['laliga', 'la liga'], 0], ['football', 'seriea', 'Serie A', ['serie a'], 0], ['football', 'bundesliga', 'Bundesliga', ['bundesliga'], 0], ['football', 'ligue1', 'Ligue 1', ['ligue 1'], 0],
  ['football', 'mls', 'MLS', ['mls'], 0], ['football', 'aleague', 'A-League', ['a league'], 0], ['football', 'afcon', 'Africa Cup of Nations', ['africa cup of nations', 'afcon'], 0], ['football', 'copa', 'Copa América', ['copa america'], 0],
  ['football', 'england', 'England internationals', ['england'], 0],
  ['tennis', 'wimbledon', 'Wimbledon', ['wimbledon'], 1], ['tennis', 'ausopen', 'Australian Open', ['australian open'], 1], ['tennis', 'frenchopen', 'French Open', ['french open', 'roland garros'], 1], ['tennis', 'usopen', 'US Open', ['us open'], 1],
  ['tennis', 'atpfinals', 'ATP Finals', ['atp finals'], 1], ['tennis', 'daviscup', 'Davis Cup', ['davis cup'], 0], ['tennis', 'queens', 'Queen\'s Club', ['queens club', 'queen s club', 'queens'], 0],
  ['tennis', 'unitedcup', 'United Cup', ['united cup'], 0], ['tennis', 'lavercup', 'Laver Cup', ['laver cup'], 0], ['tennis', 'tour', 'ATP and WTA tours', ['atp', 'wta'], 0],
  ['golf', 'masters', 'The Masters', ['masters'], 1], ['golf', 'theopen', 'The Open', ['the open', 'open championship'], 1], ['golf', 'usopen', 'US Open', ['us open'], 1], ['golf', 'pgachamp', 'PGA Championship', ['pga championship', 'us pga'], 1],
  ['golf', 'ryder', 'Ryder Cup', ['ryder cup'], 1], ['golf', 'solheim', 'Solheim Cup', ['solheim cup'], 1], ['golf', 'pgatour', 'PGA Tour', ['pga tour'], 0], ['golf', 'dpworld', 'DP World Tour', ['dp world tour'], 0],
  ['golf', 'liv', 'LIV Golf', ['liv golf', 'liv'], 0], ['golf', 'lpga', 'LPGA Tour', ['lpga'], 0],
  ['cricket', 'ashes', 'The Ashes', ['ashes'], 1], ['cricket', 'worldcup', 'World Cup and T20 World Cup', ['world cup', 't20 wc', 'wc'], 1], ['cricket', 'champtrophy', 'Champions Trophy', ['champions trophy'], 1],
  ['cricket', 'hundred', 'The Hundred', ['the hundred', 'hundred'], 0], ['cricket', 'ipl', 'IPL', ['ipl'], 0], ['cricket', 'bbl', 'Big Bash', ['bbl', 'big bash'], 0],
  ['cricket', 'county', 'County cricket', ['county championship', 'vitality blast', 'one day cup'], 0], ['cricket', 'test', 'Test matches', ['test'], 0], ['cricket', 'odi', 'One-day internationals', ['odi'], 0], ['cricket', 't20', 'T20 internationals', ['t20i', 't20'], 0],
  ['darts', 'worlds', 'World Darts Championship', ['world darts championship', 'world championship'], 1], ['darts', 'premier', 'Premier League Darts', ['premier league'], 1], ['darts', 'matchplay', 'World Matchplay', ['matchplay'], 1],
  ['darts', 'grandslam', 'Grand Slam of Darts', ['grand slam'], 0], ['darts', 'ukopen', 'UK Open', ['uk open'], 0], ['darts', 'grandprix', 'World Grand Prix', ['grand prix'], 0], ['darts', 'masters', 'The Masters', ['masters'], 0], ['darts', 'worldcup', 'World Cup of Darts', ['world cup'], 0],
  ['snooker', 'worlds', 'World Snooker Championship', ['world championship', 'world snooker championship', 'crucible'], 1], ['snooker', 'masters', 'The Masters', ['masters'], 1], ['snooker', 'uk', 'UK Championship', ['uk championship'], 1],
  ['f1', 'race', 'Races', ['race', 'grand prix sunday'], 1], ['f1', 'sprint', 'Sprints', ['sprint'], 0], ['f1', 'quali', 'Qualifying', ['qualifying', 'quali'], 0], ['f1', 'practice', 'Practice', ['practice'], 0],
  ['rugby', 'sixnations', 'Six Nations', ['six nations'], 1], ['rugby', 'worldcup', 'Rugby World Cup', ['world cup'], 1], ['rugby', 'lions', 'British and Irish Lions', ['lions'], 1],
  ['rugby', 'autumn', 'Autumn internationals', ['autumn nations', 'autumn international', 'autumn internationals', 'nations series'], 0], ['rugby', 'champions', 'Champions Cup', ['champions cup'], 0],
  ['rugby', 'prem', 'Premiership Rugby', ['premiership rugby', 'gallagher prem', 'prem rugby', 'premiership', 'gallagher'], 0], ['rugby', 'urc', 'United Rugby Championship', ['urc', 'united rugby championship'], 0],
  ['rugby', 'rugbychamp', 'The Rugby Championship', ['rugby championship'], 0], ['rugby', 'top14', 'Top 14', ['top 14'], 0], ['rugby', 'super', 'Super Rugby', ['super rugby'], 0],
  ['rugbyleague', 'worldcup', 'Rugby League World Cup', ['world cup'], 1], ['rugbyleague', 'challenge', 'Challenge Cup', ['challenge cup'], 0], ['rugbyleague', 'superleague', 'Super League', ['super league'], 0],
  ['rugbyleague', 'origin', 'State of Origin', ['state of origin'], 0], ['rugbyleague', 'nrl', 'NRL', ['nrl'], 0],
  ['racing', 'national', 'Grand National', ['grand national'], 1], ['racing', 'cheltenham', 'Cheltenham Festival', ['cheltenham'], 1], ['racing', 'ascot', 'Royal Ascot', ['royal ascot'], 1], ['racing', 'derby', 'The Derby', ['derby'], 1],
  ['cycling', 'tdf', 'Tour de France', ['tour de france'], 1], ['cycling', 'giro', 'Giro d\'Italia', ['giro d italia', 'giro'], 0], ['cycling', 'vuelta', 'La Vuelta', ['vuelta'], 0],
  ['athletics', 'worlds', 'World Athletics Championships', ['world athletics championships', 'world championships'], 1], ['athletics', 'londonmarathon', 'London Marathon', ['london marathon'], 1], ['athletics', 'diamond', 'Diamond League', ['diamond league'], 0],
  ['nfl', 'superbowl', 'Super Bowl', ['super bowl'], 1], ['nfl', 'playoffs', 'Play-offs', ['playoffs', 'playoff', 'play offs', 'wild card', 'divisional', 'championship game'], 1], ['nfl', 'redzone', 'RedZone', ['redzone', 'red zone'], 0],
  ['basketball', 'nbafinals', 'NBA Finals', ['nba finals'], 1], ['basketball', 'nba', 'NBA', ['nba'], 0], ['icehockey', 'stanley', 'Stanley Cup', ['stanley cup'], 1], ['icehockey', 'nhl', 'NHL', ['nhl'], 0],
  ['baseball', 'worldseries', 'World Series', ['world series'], 1], ['baseball', 'mlb', 'MLB', ['mlb'], 0],
  ['motorsport', 'lemans', 'Le Mans 24 Hours', ['le mans'], 1], ['motorsport', 'indy500', 'Indianapolis 500', ['indy 500', 'indianapolis 500'], 1], ['motorsport', 'motogp', 'MotoGP', ['motogp', 'moto gp'], 0],
  ['motorsport', 'formulae', 'Formula E', ['formula e'], 0], ['motorsport', 'btcc', 'BTCC', ['btcc'], 0], ['motorsport', 'wrc', 'World Rally Championship', ['wrc', 'rally'], 0],
  ['boxing', 'title', 'World title fights', ['world title', 'undisputed', 'world heavyweight'], 1], ['mma', 'ufc', 'UFC', ['ufc'], 0],
  ['netball', 'worldcup', 'Netball World Cup', ['world cup'], 1], ['netball', 'superleague', 'Netball Super League', ['super league'], 0],
].map((x) => ({ sport: x[0], id: x[0] + '.' + x[1], name: x[2], words: x[3], big: !!x[4] }));
const COMP_BY = new Map(COMPS.map((c) => [c.id, c]));
// The competition a programme is part of, within its sport: { c, inTitle }, or null.
function compOf(sp, title, desc) {
  const list = COMPS.filter((c) => c.sport === sp);
  if (!list.length) return null;
  const T = ' ' + norm(title || '') + ' ', inT = list.find((c) => c.words.some((w) => T.includes(' ' + w + ' ')));
  if (inT) return { c: inT, inTitle: true };
  const D = ' ' + norm(desc || '') + ' ', inD = list.find((c) => c.words.some((w) => w.indexOf(' ') > 0 && D.includes(' ' + w + ' ')));
  return inD ? { c: inD, inTitle: false } : null;
}
// A big event: a competition marked big and named in the title, or a final of anything (read from the title alone: a
// description names majors in passing, "Wimbledon champion Linda Noskova makes her United Cup debut").
function bigSport(title, comp) {
  return !!(comp && comp.inTitle && comp.c.big) || /(?<!semi |quarter )\bfinals?\b/.test(norm(title || ''));
}
const sportsPrefs = { levels: {}, favs: [], comps: new Set() };     // levels: sport id -> always | big | never; comps: followed competitions (ids of COMPS); favs: [{ id, kind, name, sport, words, ch, level, at }]
const FAV_KINDS = ['team', 'player', 'competition', 'channel', 'words'];
const favWord = (w) => norm(String(w || '')).slice(0, 60);
function cleanFav(x, now) {
  if (!x || FAV_KINDS.indexOf(x.kind) < 0 || !/^(Q\d{1,12}|ch:[\w-]{1,40}|w:[a-z0-9 ]{2,60})$/.test(String(x.id || ''))) return null;
  const name = String(x.name || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const words = [...new Set((Array.isArray(x.words) ? x.words : []).map(favWord).filter((w) => w.length >= 2))].slice(0, 12);
  if (!name || (x.kind !== 'channel' && !words.length)) return null;
  return { id: String(x.id), kind: x.kind, name, sport: SPORT_NAME[x.sport] ? x.sport : '', words: x.kind === 'channel' ? [] : words, ch: x.kind === 'channel' ? String(x.id).slice(3) : undefined,
    level: x.level === 'big' ? 'big' : 'always', at: +x.at || now };
}
try { const j = JSON.parse(fs.readFileSync(SPORTS_FILE, 'utf8'));
  for (const [k, v] of Object.entries((j && j.levels) || {})) if (SPORT_NAME[k] && ['always', 'big', 'never'].indexOf(v) >= 0) sportsPrefs.levels[k] = v;
  for (const x of (j && j.favs) || []) { const f = cleanFav(x, 0); if (f && !sportsPrefs.favs.some((y) => y.id === f.id)) sportsPrefs.favs.push(f); }
  for (const id of (j && j.comps) || []) if (COMP_BY.has(id)) sportsPrefs.comps.add(id);
} catch (e) { /* none yet */ }
function saveSports() {
  try { fs.writeFileSync(SPORTS_FILE + '.tmp', JSON.stringify({ v: 1, levels: sportsPrefs.levels, comps: [...sportsPrefs.comps], favs: sportsPrefs.favs })); fs.renameSync(SPORTS_FILE + '.tmp', SPORTS_FILE); return true; }
  catch (e) { log('the sports list could not be kept:', e.message); return false; }
}
// The favourite a programme is about: one whose name (any of its words, as whole words) is in the title or the description,
// else a favourite channel it is on. A named favourite comes before a channel.
function favOf(title, desc, chIds) {
  if (!sportsPrefs.favs.length) return null;
  const hay = ' ' + norm(title || '') + ' ' + norm(desc || '') + ' ';
  return sportsPrefs.favs.find((f) => f.kind !== 'channel' && f.words.some((w) => hay.includes(' ' + w + ' ')))
    || sportsPrefs.favs.find((f) => f.kind === 'channel' && (chIds || []).some((id) => String(id) === f.ch)) || null;
}
// What the list says about one live event: null when it is not to be offered at all (a sport set to never, or to big
// events only and this is not one); else whether it is wanted, and why.
function sportVerdict(title, desc, chans) {
  const first = chans[0], sp = sportOf(title, desc, first && first.name), level = sportsPrefs.levels[sp] || '';
  const comp = compOf(sp, title, desc), major = bigSport(title, comp), follows = !!(comp && sportsPrefs.comps.has(comp.c.id));
  const fav0 = favOf(title, desc, chans.map((c) => c.id)), fav = fav0 && (fav0.level !== 'big' || major) ? fav0 : null;
  if (!fav && !follows && (level === 'never' || (level === 'big' && !major))) return null;
  return { sport: sp, name: SPORT_NAME[sp] || 'Sport', level, major, fav, comp: comp ? comp.c.name : '', follows,
    by: fav ? fav.name : follows ? comp.c.name : '', wanted: !!fav || follows || level === 'always' || (level === 'big' && major) };
}
const isLiveSport = (c, p, t) => { const mins = (p.e - p.s) / 60000, sporty = /sport/i.test(c.group || '');
  return mins >= 60 && /^live\b/i.test(t) && !/^live:?\s+sky sports\b/i.test(t) && (sporty || /sport/i.test(p.c || '') || (typeof c.num === 'number' && c.num >= 101 && c.num <= 105 && !!sportOf(t, '', ''))); };
// Your sport: wanted live events on now and in the next twelve hours, each once (its lowest channel number), on now first.
function sportsWanted(now) {
  if (!sportsPrefs.favs.length && !sportsPrefs.comps.size && !Object.values(sportsPrefs.levels).some((v) => v === 'always' || v === 'big')) return [];
  const num = (c) => (typeof c.num === 'number' ? c.num : 1e9), found = [];
  for (const c of state.channels) {
    if (c.empty || fySkip(c) || c.group === LIVE_GROUP || isLoop(c) || /timeshift|^plex\b/i.test(c.group || '')) continue;
    for (const p of progsFor(c)) {
      if (p.s > now + 12 * 3600000) break;
      if (p.e - now < 10 * 60000) continue;
      const t = cleanTitle(p.t);
      if (norm(t).length < 2 || !isLiveSport(c, p, t) || dullRacing(t, c, p.d)) continue;
      let o = found.find((y) => (norm(y.t) === norm(t) || sameEvent(y.t, t)) && overlaps(y.list[0].p, p));
      if (!o) { o = { t, list: [] }; found.push(o); }
      o.list.push({ c, p });
    }
  }
  const out = [];
  for (const o of found) {
    o.list.sort((a, b) => num(a.c) - num(b.c));
    const first = o.list[0], v = sportVerdict(o.t, first.p.d, o.list.map((y) => y.c));
    if (!v || !v.wanted) continue;
    const on = first.p.s <= now;
    out.push({ chan: { id: first.c.id, num: first.c.num, name: first.c.name, logo: !!first.c.logo, t: o.t, s: first.p.s, e: first.p.e, img: artFor(first.p), on, desc: first.p.d || '' }, title: o.t, kind: 'ch',
      sport: v.name, fav: v.by, comp: v.comp, big: v.major, reason: (v.by || v.comp || v.name) + (on ? ', live now' : ', live at ' + hhmm(first.p.s)), also: o.list.slice(1).map((y) => y.c.num) });
  }
  out.sort((a, b) => (b.chan.on - a.chan.on) || (a.chan.on ? (!!b.fav - !!a.fav) || a.chan.e - b.chan.e : a.chan.s - b.chan.s));
  // A favourite's own match channel: an event channel of the Live profile named for it ("UK: EPL LIVERPOOL"). The guide has
  // no fixtures for these, so it cannot be known when the club plays: the card is always there, after what is on now
  // (0.54.0; Mark, 2 Jan 2027: "Or do we simply monitor the liverpool channel"). Named favourites only: a followed
  // competition would bring every club's channel.
  const clubs = [];
  for (const c of state.channels) {
    if (c.group !== LIVE_GROUP || c.empty) continue;
    const hay = ' ' + norm(c.name) + ' ', f = sportsPrefs.favs.find((x) => x.kind !== 'channel' && x.words.some((w) => hay.includes(' ' + w + ' ')));
    if (f && !clubs.some((y) => y.fav === f.name)) clubs.push({ club: true, chan: { id: c.id, num: c.num, name: c.name, logo: !!c.logo, t: f.name, s: 0, e: 0, img: '', on: true, desc: '' }, title: f.name, kind: 'ch',
      sport: 'Match channel', fav: f.name, comp: '', reason: f.name + ', match channel' });
  }
  const live = out.filter((x) => x.chan.on).length;
  return out.slice(0, live).concat(clubs.slice(0, 4), out.slice(live)).slice(0, 18);
}
// How often each sport has been watched live (from the viewing log), for the settings page's hints.
function sportsSeen() {
  const n = {};
  for (const p of view.plays) { const c = state.byId.get(p.ch); if (!c || !/sport/i.test(c.group || '') || (p.min || 0) < 10) continue; const sp = sportOf(p.t, '', c.name); if (sp) n[sp] = (n[sp] || 0) + 1; }
  return n;
}
// A name looked up for the favourites search: teams, players and competitions from Wikidata (only entries that name a
// sport), and the household's own channels. Kept a day.
const FAV_GENERIC = new Set(['world cup', 'world championship', 'united', 'city', 'town', 'rovers', 'county', 'athletic', 'wanderers', 'albion', 'reds', 'blues', 'saints', 'premiership', 'championship', 'league', 'masters', 'open', 'the championships']);
function favWords(label, aliases) {
  const out = [];
  for (const raw of [label].concat(aliases || [])) {
    const w = norm(String(raw || '')).replace(/\b(a f c|f c|c f|s c|r f c|afc|fc|cf|sc|rfc|football club|rugby football club|cricket club)\b/g, ' ').replace(/^the /, '').replace(/\s+/g, ' ').trim();
    if (!w || out.indexOf(w) >= 0 || FAV_GENERIC.has(w) || /\b(19|20)\d\d\b/.test(w)) continue;
    if (w.indexOf(' ') < 0 && w.length < 5) continue;                  // a short single word says too little ("AFC", "Ars")
    out.push(w);
    // without its organiser in front, which a guide leaves out: "PDC World Darts Championship", "UEFA Champions League"
    const m = /^([A-Z]{2,6})\s+(\S+\s+\S.*)$/.exec(String(raw || '').trim()), rest = m ? norm(m[2]) : '';
    if (rest && out.indexOf(rest) < 0 && !FAV_GENERIC.has(rest)) out.push(rest);
    if (out.length >= 8) break;
  }
  return out;
}
async function sportsSearch(q) {
  const text = String(q || '').replace(/\s+/g, ' ').trim().slice(0, 60), k = norm(text);
  if (k.length < 2) return [];
  const own = state.channels.filter((c) => !c.empty && norm(c.name).includes(k)).sort((a, b) => (/sport/i.test(b.group || '') - /sport/i.test(a.group || ''))).slice(0, 4)
    .map((c) => ({ id: 'ch:' + c.id, kind: 'channel', name: (c.num == null ? '' : c.num + ' ') + c.name, sport: '', about: 'One of your channels: every live event on it', words: [] }));
  const wd = await cached('sps2|' + k, async () => {
    try {
      const found = await getJson(WIKIDATA_API + '?action=wbsearchentities&format=json&language=en&uselang=en&type=item&limit=14&search=' + encodeURIComponent(text));
      const ids = ((found && found.search) || []).map((x) => x.id).filter((x) => /^Q\d+$/.test(x));
      if (!ids.length) return [];
      const got = await getJson(WIKIDATA_API + '?action=wbgetentities&format=json&props=labels%7Cdescriptions%7Caliases%7Cclaims&languages=en&ids=' + ids.join('%7C'));
      const out = [];
      for (const id of ids) {
        const e = got && got.entities && got.entities[id];
        if (!e) continue;
        const ids2 = (pid) => ((e.claims && e.claims[pid]) || []).map((c) => c.mainsnak && c.mainsnak.datavalue && c.mainsnak.datavalue.value && c.mainsnak.datavalue.value.id).filter(Boolean);
        const inst = ids2('P31'), label = (e.labels && e.labels.en && e.labels.en.value) || '', about = (e.descriptions && e.descriptions.en && e.descriptions.en.value) || '';
        // only what names a sport; not a film, a game, a news article, or one season or edition of a competition
        if (!label || !ids2('P641').length || inst.some((x) => ['Q11424', 'Q7889', 'Q17633526', 'Q27020041', 'Q482994'].indexOf(x) >= 0) || /\b(19|20)\d\d\b/.test(label)) continue;
        const kind = inst.indexOf('Q5') >= 0 ? 'player' : /\b(club|team|franchise|side)\b/i.test(about) ? 'team' : 'competition';
        const words = favWords(label, ((e.aliases && e.aliases.en) || []).map((a) => a.value));
        if (!words.length) continue;
        out.push({ id, kind, name: label.slice(0, 80), sport: sportOf(label, about, ''), about: about.slice(0, 120), words });
        if (out.length >= 8) break;
      }
      return out;
    } catch (e) { log('the favourites search did not answer:', e.message); return undefined; }
  }, 86400000);
  return (wd || []).concat(own);
}
// Titles the household has taken out of a row on Discover (0.51.0; Mark, 2 Jan 2027: "an option to mark a card 'Ignore
// from row', which you log somewhere, meaning that show/film no longer appears in that particular row", e.g. Coronation
// Street in Catch up). Kept per row, by the title's plain form, in HIDE_FILE; a title hidden in one row still shows in
// the others. Set from the TV app (hold OK on a card); the same rows are left out on the phone and PC pages.
const HIDE_FILE = process.env.HIDE_FILE || '/data/hidden.json';
const HIDE_ROWS = { picks: 'Picks for now', live: 'Live now', sport: 'Your sport', continue: 'Continue watching', upnext: 'Up next', new: 'New on your services',
  films: 'Films on TV', catch: 'Catch up', soon: 'New episodes coming', recent: 'Watched lately', watchlist: 'Watchlist' };
const hidden = new Map();       // row id -> Map(plain title -> { t, at })
try { const j = JSON.parse(fs.readFileSync(HIDE_FILE, 'utf8'));
  for (const x of (j && j.list) || []) if (x && HIDE_ROWS[x.row] && norm(x.t)) { if (!hidden.has(x.row)) hidden.set(x.row, new Map()); hidden.get(x.row).set(norm(x.t), { t: String(x.t).slice(0, 200), at: +x.at || 0 }); }
} catch (e) { /* none yet */ }
const hiddenList = () => [...hidden.entries()].flatMap(([row, m]) => [...m.values()].map((x) => ({ row, name: HIDE_ROWS[row], t: x.t, at: x.at }))).sort((a, b) => b.at - a.at);
function saveHidden() {
  try { fs.writeFileSync(HIDE_FILE + '.tmp', JSON.stringify({ v: 1, list: hiddenList().map((x) => ({ row: x.row, t: x.t, at: x.at })) })); fs.renameSync(HIDE_FILE + '.tmp', HIDE_FILE); return true; }
  catch (e) { log('hidden titles could not be kept:', e.message); return false; }
}
const isHidden = (row, t) => { const m = hidden.get(row); return !!(m && m.size && m.has(norm(t || ''))); };
const POS_FILE = process.env.POS_FILE || '/data/positions.json';
const positions = new Map();    // 'movie:<tmdb>' or 'tv:<tmdb>:<s>:<e>' -> { kind, tmdb, imdb, title, year, poster, backdrop, s, e, epTitle, pos, dur, at, sent, listed }
const posKey = (kind, tmdb, sn, en) => (kind === 'tv' ? 'tv:' + tmdb + ':' + sn + ':' + en : 'movie:' + tmdb);
const posPct = (x) => Math.round(1000 * x.pos / Math.max(1, x.dur)) / 10;
let posReport = null;           // the last report, for /health
try { const j = JSON.parse(fs.readFileSync(POS_FILE, 'utf8')); for (const x of (j && j.list) || []) if (x && x.kind && x.tmdb > 0 && x.pos > 0 && x.dur > 0) positions.set(posKey(x.kind, x.tmdb, x.s, x.e), x); } catch (e) { /* none yet */ }
function savePositions() {
  const list = [...positions.values()].sort((a, b) => b.at - a.at).slice(0, 300);
  try { fs.writeFileSync(POS_FILE + '.tmp', JSON.stringify({ v: 1, list })); fs.renameSync(POS_FILE + '.tmp', POS_FILE); } catch (e) { log('positions could not be kept:', e.message); }
}
// Fold the positions kept here into the part-watched list. `read` is true when that list has just come from MDBList.
function mergePositions(read) {
  const now = Date.now();
  let changed = false;
  for (const [k, x] of [...positions]) {
    const same = (y) => y.kind === x.kind && ((y.tmdb && y.tmdb === x.tmdb) || (x.imdb && y.imdb === x.imdb)) && (x.kind !== 'tv' || (y.s === x.s && y.e === x.e));
    const sameTitleOnly = (y) => (y.tmdb && y.tmdb === x.tmdb) || (x.imdb && y.imdb === x.imdb);
    const i = me.playback.findIndex(same), cur = i >= 0 ? me.playback[i] : null;
    // watched since (here or anywhere), or too old to matter: the position is done with
    const seenAt = x.kind === 'movie' ? ((me.films.find(sameTitleOnly) || {}).at || 0) : ((((me.shows.find(sameTitleOnly) || {}).eps) || {})[x.s + ':' + x.e] || 0);
    if (seenAt > x.at || now - x.at > 120 * 86400000) { positions.delete(k); changed = true; if (cur && cur.local) me.playback.splice(i, 1); continue; }
    const entry = { imdb: x.imdb || '', tmdb: x.tmdb, title: x.title, year: x.year || 0, poster: x.poster || '', backdrop: x.backdrop || '', kind: x.kind, pct: posPct(x), at: x.at,
      s: x.kind === 'tv' ? x.s : null, e: x.kind === 'tv' ? x.e : null, epTitle: x.epTitle || '', runtime: Math.round(x.dur / 60000), local: true, pos: x.pos, dur: x.dur };
    if (cur && !cur.local) {
      // MDBList holds one for it. Later than ours and somewhere else in it: carried on in Nuvio, so theirs stands.
      if (cur.at > x.at + 60000 && Math.abs(cur.pct - posPct(x)) > 1) { positions.delete(k); changed = true; continue; }
      if (read && !x.listed) { x.listed = true; changed = true; }
      me.playback[i] = Object.assign({}, cur, { pct: entry.pct, at: Math.max(cur.at, x.at), runtime: cur.runtime || entry.runtime, pos: x.pos, dur: x.dur });
    } else if (!cur) {
      // It was on MDBList's list and is not now: finished or taken off in Nuvio. (Read well after we sent it.)
      if (read && x.listed && now - x.at > 30000) { positions.delete(k); changed = true; continue; }
      me.playback.push(entry);
    } else me.playback[i] = entry;
  }
  me.playback.sort((a, b) => b.at - a.at);
  if (changed) savePositions();
}
// The app stopped something part-way: keep where, and save it on MDBList as a paused playback.
async function keepPosition(kind, t, sn, en, epTitle, pos, dur) {
  const at = Date.now(), k = posKey(kind, t.tmdb, sn, en);
  const x = { kind, tmdb: t.tmdb, imdb: t.imdb || '', title: t.title, year: parseInt(t.year, 10) || 0, poster: t.poster ? TMDB_IMG + 'w342' + t.poster : '', backdrop: t.backdrop ? TMDB_IMG + 'w780' + t.backdrop : '',
    s: kind === 'tv' ? sn : 0, e: kind === 'tv' ? en : 0, epTitle: epTitle || '', pos, dur, at, sent: false, listed: false };
  // another episode of the same series kept here is behind this one now
  if (kind === 'tv') for (const [k2, y] of [...positions]) if (y.kind === 'tv' && y.tmdb === t.tmdb && k2 !== k) { positions.delete(k2); me.playback = me.playback.filter((z) => !(z.local && z.kind === 'tv' && z.tmdb === t.tmdb && z.s === y.s && z.e === y.e)); }
  positions.set(k, x);
  mergePositions(false); savePositions(); saveMe(); fy.at = 0;
  const out = { kept: true, pct: posPct(x), sent: false, error: '', answer: '' };
  if (!MDB_WRITE) out.error = MDB_KEY ? 'changes are switched off' : 'MDBList is not connected';
  else {
    const ids = {};
    if (t.imdb) ids.imdb = t.imdb;
    ids.tmdb = t.tmdb;
    const body = kind === 'tv' ? { show: { ids, season: { number: sn, episode: { number: en } } }, progress: out.pct } : { movie: { ids }, progress: out.pct };
    try {
      // "start" says what is playing and where; "pause" is what saves the place to resume from. Neither marks anything watched.
      try { await mdbPost('/scrobble/start', body); } catch (e) { if (/key rejected/.test(e.message)) throw e; }
      const r = await mdbPost('/scrobble/pause', body);
      out.sent = true; out.answer = shapeOf(r, 2); x.sent = true; savePositions();
      setTimeout(() => { refreshMe().catch(() => {}); }, 20000);   // then read the account again: is it on MDBList's list?
    } catch (e) { out.error = e.message || 'MDBList did not take it'; }
  }
  log('position kept for "' + t.title + '"' + (kind === 'tv' ? ' S' + sn + ' E' + en : '') + ': ' + out.pct + '%' + (out.sent ? ', saved on MDBList' : ', not on MDBList (' + out.error + ')'));
  return out;
}
function dropPosition(kind, tmdb, sn, en) {
  if (positions.delete(posKey(kind, tmdb, sn, en))) savePositions();
  me.playback = me.playback.filter((z) => !(z.local && z.kind === kind && z.tmdb === tmdb && (kind !== 'tv' || (z.s === sn && z.e === en))));
}
// An episode played to its end in the app is marked watched on the MDBList account (agreed 1 Jan 2027), as a film is.
// The body is the one the account's own watched list comes back in: the show, its season, the episode and when.
async function markEpisode(t, sn, en) {
  if (!MDB_WRITE) throw Object.assign(new Error(MDB_KEY ? 'changes are switched off' : 'MDBList is not connected'), { code: 409 });
  const ids = {}, at = Date.now();
  if (t.imdb) ids.imdb = t.imdb;
  ids.tmdb = t.id;
  const body = await mdbPost('/sync/watched', { shows: [{ ids, seasons: [{ number: sn, episodes: [{ number: en, watched_at: new Date(at).toISOString() }] }] }] }, { report_added: 'true' });
  const done = ['added', 'updated', 'existing'].reduce((n, k) => n + mdbCount(body, k, 'episodes') + mdbCount(body, k, 'shows'), 0);
  const m = { imdb: t.imdb || '', tmdb: t.id, title: t.title }, k = meKey(m);
  let sh = me.shows.find((x) => meKey(x) === k || (x.tmdb && x.tmdb === t.id));
  if (!sh) { sh = Object.assign({ year: parseInt(t.year, 10) || 0, poster: '', backdrop: '' }, m, { eps: {}, last: 0 }); me.shows.unshift(sh); }
  sh.eps[sn + ':' + en] = at; sh.last = at;
  me.playback = me.playback.filter((x) => !(x.kind === 'tv' && (x.tmdb === t.id || (x.imdb && x.imdb === t.imdb)) && x.s === sn && x.e === en));
  saveMe(); fy.at = 0;
  log('MDBList: watched on for "' + t.title + '" S' + sn + ' E' + en + (done ? '' : ' (sent; the answer did not count it)'));
  setTimeout(() => { refreshMe().catch(() => {}); }, 20000);
  return { confirmed: done > 0 };
}
// The episode after this one, if it has been shown: the next in the series, else the first of the next series.
async function episodeAfter(id, sn, en, now) {
  const today = new Date(now).toISOString().slice(0, 10);
  for (const [n, after] of [[sn, en], [sn + 1, 0]]) {
    let se = null;
    try { se = await season(id, n); } catch (e) { se = null; }
    const ep = se && (se.episodes || []).find((x) => x.n > after);
    if (ep) return ep.air && ep.air.slice(0, 10) <= today ? { s: n, e: ep.n, name: ep.name || '' } : null;
  }
  return null;
}
const gb = (n) => (n >= 1073741824 ? (n / 1073741824).toFixed(n >= 10737418240 ? 0 : 1) + ' GB' : n > 0 ? Math.round(n / 1048576) + ' MB' : '');

// ---------- Browse: his Nuvio collections and folders, with each folder's rows read from his Xperience add-on (0.48.0) ----------
// The layout (collections, folders, artwork, which catalogues each folder shows) is a copy of his Nuvio account's
// collections, handed over once and kept in BROWSE_FILE; it holds no address of the add-on. The add-on's own address
// (XPERIENCE_URL, private: it carries his keys) is only ever used here, to ask for catalogues; it is never logged, kept
// in a file or sent to a page or the app. One question to the add-on at a time, answers kept an hour, in memory only.
const XP_URL = (process.env.XPERIENCE_URL || '').trim().replace(/^stremio:\/\//, 'https://').replace(/\/manifest\.json.*$/, '').replace(/\/+$/, '');
const BROWSE_FILE = process.env.BROWSE_FILE || '/data/browse.json';
const browse = { layout: null, at: '', names: null, namesAt: 0, cache: new Map(), gate: Promise.resolve(), state: XP_URL ? 'not asked yet' : 'address not set' };
try { const j = JSON.parse(fs.readFileSync(BROWSE_FILE, 'utf8')); if (j && Array.isArray(j.collections)) { browse.layout = j.collections; browse.at = j.at || ''; } } catch (e) { /* no layout yet */ }
const xpTurn = (fn) => { const run = browse.gate.then(fn, fn); browse.gate = run.then(() => {}, () => {}).then(() => new Promise((r) => setTimeout(r, Number(process.env.XP_GAP_MS) || 250))); return run; };
const xpWhy = (e) => String(e && e.name === 'TimeoutError' ? 'timed out' : (e && e.message) || e).replace(/https?:\/\/\S+/g, '(address)');
async function xpGet(p) {
  const r = await fetch(XP_URL + p, { headers: { Accept: 'application/json', 'User-Agent': UA }, signal: AbortSignal.timeout(25000) });
  if (!r.ok) throw new Error('answered ' + r.status);
  return r.json();
}
// The catalogues' names, from the add-on's manifest; kept six hours.
async function xpNames() {
  if (browse.names && Date.now() - browse.namesAt < 6 * 3600000) return browse.names;
  if (!XP_URL) return new Map();
  try {
    const m = await xpTurn(() => xpGet('/manifest.json')), names = new Map();
    for (const c of m.catalogs || []) names.set(c.type + '|' + c.id, String(c.name || ''));
    browse.names = names; browse.namesAt = Date.now(); browse.state = 'connected';
  } catch (e) { browse.state = 'could not be read'; log('xperience: the list of catalogues could not be read:', xpWhy(e)); if (!browse.names) return new Map(); }
  return browse.names;
}
// One catalogue's titles; kept an hour. Null when the add-on could not be read (not kept, so the next ask tries again).
async function xpCatalog(type, id) {
  const key = type + '|' + id, hit = browse.cache.get(key);
  if (hit && hit.v && Date.now() - hit.at < 3600000) return hit.v;
  if (hit && hit.job) return hit.job;
  const job = xpTurn(async () => {
    try {
      const j = await xpGet('/catalog/' + encodeURIComponent(type) + '/' + encodeURIComponent(id) + '.json');
      const v = (j.metas || []).slice(0, 40).map((m) => {
        const imdb = /^tt\d+$/.test(m.imdb_id || '') ? m.imdb_id : /^tt\d+$/.test(m.id || '') ? m.id : '', tm = /^tmdb:(\d+)/.exec(String(m.id || ''));
        return { kind: (m.type || type) === 'series' ? 'tv' : 'movie', imdb, tmdb: tm ? Number(tm[1]) : 0, title: String(m.name || ''), poster: /^https:\/\//.test(m.poster || '') ? m.poster : '',
          back: /^https:\/\//.test(m.background || '') ? m.background : '', year: String(m.releaseInfo || '').slice(0, 4), rating: m.imdbRating ? String(m.imdbRating) : '',
          desc: String(m.description || '').slice(0, 320), genres: (m.genres || []).slice(0, 3).map(String) };
      }).filter((x) => x.title && (x.imdb || x.tmdb));
      browse.cache.set(key, { at: Date.now(), v }); browse.state = 'connected';
      if (browse.cache.size > 400) browse.cache.delete(browse.cache.keys().next().value);
      return v;
    } catch (e) { browse.cache.delete(key); browse.state = 'could not be read'; log('xperience: a catalogue could not be read:', xpWhy(e)); return null; }
  });
  browse.cache.set(key, { at: 0, job });
  return job;
}
// A copy of the Nuvio collections, as handed over: only what Browse draws is kept, and every picture must be an https address.
function browseLayoutFrom(b) {
  const pic = (u) => (typeof u === 'string' && /^https:\/\/[^\s"<>]+$/.test(u) && u.length < 600 ? u : ''), txt = (t, n) => String(t == null ? '' : t).slice(0, n);
  if (!b || !Array.isArray(b.collections)) return null;
  const out = b.collections.slice(0, 40).map((c) => ({ title: txt(c && c.title, 60), pin: !!(c && c.pin),
    folders: ((c && Array.isArray(c.folders)) ? c.folders : []).slice(0, 80).map((f) => ({ title: txt(f && f.title, 60), cover: pic(f && f.cover), hero: pic(f && f.hero), logo: pic(f && f.logo),
      sources: ((f && Array.isArray(f.sources)) ? f.sources : []).slice(0, 40).filter((x) => x && /^(movie|series)$/.test(x.type) && typeof x.id === 'string' && /^[\x21-\x7e]{1,160}$/.test(x.id)).map((x) => ({ type: x.type, id: x.id })) }))
      .filter((f) => f.title && f.sources.length) })).filter((c) => c.title && c.folders.length);
  return out.length ? out : null;
}
// A title in a catalogue as the app opens it: its TMDB number when the add-on gives one, else its IMDb number as a
// negative number (tt0162222 is -162222), which /api/discover/title turns back.
const browseNum = (x) => (x.tmdb ? x.tmdb : -Number(String(x.imdb).slice(2)));

// Programmes anywhere in the guide whose title contains the words asked for. One row per title: its next showing (or,
// when it has none left, its last), and how many showings there are. On now first, then coming, then shown.
function guideSearch(q, now) {
  const out = [];
  for (const [k, arr] of titles) {
    const at = k.indexOf(q);
    if (at < 0) continue;
    const up = arr.filter((x) => x.p.e > now).sort((a, b) => a.p.s - b.p.s);
    const gone = arr.length - up.length;      // showings in the days kept
    const f = up.length ? up[0] : arr.reduce((a, b) => (b.p.s > a.p.s ? b : a));
    out.push({ t: f.p.t, ch: f.c.id, num: f.c.num, name: f.c.name, s: f.p.s, e: f.p.e, n: up.length || gone, img: artFor(f.p),
      on: !!up.length && f.p.s <= now, past: !up.length, gone, rank: at === 0 ? 0 : k.indexOf(' ' + q) >= 0 ? 1 : 2 });
  }
  out.sort((a, b) => (b.on - a.on) || (a.past - b.past) || (a.rank - b.rank) || (a.past ? b.s - a.s : a.s - b.s));
  return out;
}
// One cast or crew member: what they have been in, best known first, marked with what he has seen, listed, or can see
// on TV. Null: TMDB does not know them; undefined: TMDB could not be reached.
async function personData(id, now, tvMarks) {
  const d = await cached('person2|' + id, async () => {
    const r = await tmdbGet('/person/' + id + '?language=en-GB&append_to_response=combined_credits');
    if (!r) return r;
    const acting = !/direct|writ|creat|produc/i.test(r.known_for_department || ''), cc = r.combined_credits || {}, by = new Map();
    const add = (x, role, w) => {
      if ((x.media_type !== 'movie' && x.media_type !== 'tv') || !(x.title || x.name)) return;
      if (x.media_type === 'tv' && ((x.genre_ids || []).some((g) => g === 10767 || g === 10763) || /^(self|himself|herself|themselves|host)\b/i.test(role || ''))) return;   // chat shows, news, appearing as themselves
      const k = x.media_type + '|' + x.id, votes = x.vote_count || 0;
      const score = Math.log10(1 + votes) * w * (x.media_type === 'tv' ? Math.min(1.6, 0.5 + (x.episode_count || 1) / 15) : 1);   // a series counts by how much of it they are in
      const o = by.get(k);
      if (!o || score > o.score) by.set(k, { kind: x.media_type, tmdb: x.id, title: String(x.title || x.name), year: Number(yearOf(x.release_date || x.first_air_date)) || 0, poster: x.poster_path || '',
        role: String(role || '').slice(0, 60), rating: votes > 20 ? Math.round(x.vote_average * 10) / 10 : 0, votes, eps: x.episode_count || 0, score });
    };
    for (const x of cc.cast || []) add(x, x.character, x.media_type === 'movie' ? (x.order == null ? 0.8 : x.order < 2 ? 1.6 : x.order < 4 ? 1.2 : x.order < 8 ? 0.8 : 0.5) : 1);   // a lead counts for much more than a small part in a big film
    for (const x of cc.crew || []) if (/^(Director|Screenplay|Writer|Creator|Novel|Story)$/.test(x.job || '')) add(x, x.job, acting ? 0.6 : 1.3);
    return { id: r.id, name: String(r.name || ''), photo: r.profile_path || '', known: String(r.known_for_department || ''), born: r.birthday || '', died: r.deathday || '', place: String(r.place_of_birth || ''),
      bio: String(r.biography || '').slice(0, 600), list: [...by.values()].sort((a, b) => b.score - a.score).slice(0, 80).map((x) => { delete x.score; return x; }) };
  }, 7 * 86400000);
  if (!d) return d;
  const seenF = new Set(me.films.map((x) => x.tmdb).filter(Boolean)), seenS = new Set(me.shows.map((x) => x.tmdb).filter(Boolean)), wl = new Set(me.watchlist.map((x) => x.kind + '|' + x.tmdb));
  const marks = await tvMarks(d.list);
  return Object.assign({ now, img: TMDB_IMG }, d, { list: d.list.map((x) => Object.assign({}, x, { seen: (x.kind === 'tv' ? seenS : seenF).has(x.tmdb), listed: wl.has(x.kind + '|' + x.tmdb),
    tv: marks.get(x.kind + '|' + x.tmdb) || null })) });
}
// The same as a page ready to draw, for the app's own cast page (0.46.0): the name, a line about them, the chips that
// narrow the list, and each title with its poster and the part they played.
function discoverPerson(d) {
  const U = (p, size) => (/^https?:\/\//.test(p || '') ? p : /^\//.test(p || '') ? TMDB_IMG + size + p : '');
  const n = d.list.length, seen = d.list.filter((x) => x.seen).length, films = d.list.filter((x) => x.kind === 'movie').length;
  const job = /act/i.test(d.known) ? 'Actor' : /direct/i.test(d.known) ? 'Director' : /writ/i.test(d.known) ? 'Writer' : d.known || '';
  return { id: d.id, name: d.name, photo: U(d.photo, 'w185'), line: [job, n ? 'you have seen ' + seen + ' of ' + n : ''].filter(Boolean).join(' \u00b7 '),
    chips: [{ id: 'all', name: 'All ' + n }, { id: 'unseen', name: 'Not seen ' + (n - seen) }, { id: 'seen', name: 'Seen ' + seen }, { id: 'movie', name: 'Films ' + films }, { id: 'tv', name: 'Series ' + (n - films) }].filter((c) => c.id === 'all' || !/ 0$/.test(c.name)),
    list: d.list.map((x) => ({ kind: x.kind === 'tv' ? 'tv' : 'movie', tmdb: x.tmdb, title: x.title, poster: U(x.poster, 'w342'), year: x.year ? String(x.year) : '',
      sub: x.role ? (/^(Director|Screenplay|Writer|Creator|Novel|Story)$/.test(x.role) ? x.role : 'as ' + x.role) : '', seen: !!x.seen, listed: !!x.listed })) };
}

// One film or series as a page ready to draw, for the app's own title page (0.44.0): the hero's words, the buttons in
// order (each says what OK does), the series' seasons, the cast and More like this. Same facts as the page's own title
// page (titlePage and fyHero in app.js).
function discoverTitle(d, now, origin, v) {
  const U = (p, size) => (/^https?:\/\//.test(p || '') ? p : /^\//.test(p || '') ? TMDB_IMG + size + p : '');
  const mins = d.runtime ? (d.runtime >= 60 ? Math.floor(d.runtime / 60) + ' h' + (d.runtime % 60 ? ' ' + (d.runtime % 60) + ' min' : '') : d.runtime + ' min') : '';
  const lab = (c) => (c.num == null ? '' : c.num + ' ') + c.name, tv = d.tv, mine = d.mine, nx = mine && mine.next;
  const day0 = (t) => { const x = new Date(t); return new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(); };
  const when = (t) => { const n = Math.round((day0(t) - day0(now)) / 86400000); return (n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : new Date(t).toLocaleDateString('en-GB', { weekday: 'long' })) + ' ' + hhmm(t); };
  const RATE = { imdb: ['IMDb', ''], tomatoes: ['Rotten Tomatoes', '%'], audience: ['Audience', '%'], metacritic: ['Metacritic', ''], letterboxd: ['Letterboxd', ''], trakt: ['Trakt', '%'] };
  const ratings = (d.ratings || []).filter((r) => RATE[r.src] && r.value).map((r) => ({ label: RATE[r.src][0], value: r.value + RATE[r.src][1] }));
  if (!ratings.length && d.rating) ratings.push({ label: 'TMDB', value: String(d.rating) });
  const seenText = d.seen ? (d.kind === 'tv' ? d.seen.episodes + ' episodes watched' : 'Watched') : '';
  const buttons = [];
  const resume = d.kind === 'tv' ? (nx && !nx.soon ? 'S' + nx.s + ' E' + nx.e : '') : (mine && mine.pct ? Math.round(mine.pct) + '%' : '');
  // Play, from his AIOStreams add-on in the app's own player, once the address is set. A film from build 4 of the app; a
  // series (the episode the viewer is on, else the first) and the Sources list from build 5, which says so with v=5.
  const first = ((d.seasonList || []).find((x) => x.n > 0) || (d.seasonList || [])[0] || {}).n || 1, ps = nx && !nx.soon ? { s: nx.s, e: nx.e } : { s: first, e: 1 };
  if (AIO_URL && d.kind === 'movie' && d.imdb) buttons.push({ id: 'play', label: mine && mine.pct ? 'Resume' : 'Play', type: 'play', primary: true });
  else if (AIO_URL && d.kind === 'tv' && d.imdb && v >= 5 && (d.seasonList || []).length) buttons.push({ id: 'play', label: 'Play S' + ps.s + ' E' + ps.e, type: 'play', primary: true, s: ps.s, e: ps.e });
  if (buttons.length && v >= 5) buttons.push({ id: 'sources', label: 'Sources', type: 'sources', s: d.kind === 'tv' ? ps.s : 0, e: d.kind === 'tv' ? ps.e : 0 });
  if (d.nuvio) buttons.push({ id: 'nuvio', label: buttons.length ? 'Open in Nuvio' : d.kind === 'tv' && resume ? 'Resume ' + resume + ' in Nuvio' : resume ? 'Resume in Nuvio' : 'Open in Nuvio', type: 'app', url: d.nuvio, primary: !buttons.length });
  if (tv && tv.on && !tv.loop) buttons.push({ id: 'live', label: 'Watch live, ' + lab(tv), type: 'channel', chId: String(tv.ch), chName: tv.name });
  else if (tv && tv.loop) buttons.push({ id: 'live', label: 'Always on, ' + lab(tv), type: 'channel', chId: String(tv.ch), chName: tv.name });
  else if (tv) buttons.push({ id: 'ontv', label: 'On ' + when(tv.s) + ', ' + lab(tv), type: 'page', hash: '#/prog/' + tv.ch + '/' + tv.s });
  ((d.watch && d.watch.list) || []).slice(0, 4).forEach((w, i) => buttons.push({ id: 'svc' + i, label: w.name, type: 'link', url: /^https?:\/\//.test(w.go || '') ? w.go : origin + (w.go || '') }));
  if (d.trailer) buttons.push({ id: 'trailer', label: 'Trailer', type: 'app', url: d.trailer });
  if (d.canMark) {
    buttons.push({ id: 'watchlist', label: d.listed ? 'On watchlist' : 'Watchlist', type: 'mark', what: 'watchlist', on: !!d.listed });
    if (d.kind === 'movie') buttons.push({ id: 'watched', label: d.seen ? 'Watched' : 'Mark watched', type: 'mark', what: 'watched', on: !!d.seen });
  }
  const out = {
    kind: d.kind, tmdb: d.tmdb, imdb: d.imdb || '', title: d.title,
    kicker: [d.kind === 'tv' ? 'Series' : 'Film', seenText, d.listed ? 'on your watchlist' : ''].filter(Boolean).join(' \u00b7 '),
    meta: [d.years || d.year || '', d.cert || '', mins, d.kind === 'tv' && d.seasons ? d.seasons + ' series' : '', (d.genres || []).slice(0, 3).join(', ')].filter(Boolean).map(String),
    ratings, desc: d.overview || '',
    by: (d.by || []).length ? (d.kind === 'tv' ? 'Created by ' : 'Directed by ') + d.by.slice(0, 3).join(', ') : '',
    next: nx ? (nx.soon ? 'Next: S' + nx.s + ' E' + nx.e + ', due ' + new Date(nx.soon + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : 'You are on S' + nx.s + ' E' + nx.e + (nx.name ? ', ' + nx.name : '')) : '',
    back: U(d.backdrop, 'w1280') || U(d.poster, 'w780'), poster: U(d.poster, 'w342'),
    buttons, plays: buttons.some((b) => b.id === 'play'),
    seasons: (d.seasonList || []).map((x) => ({ n: x.n, count: x.count || 0 })), season: nx ? nx.s : ((d.seasonList || [])[0] || {}).n || 0, episode: nx ? nx.e : 0,
    cast: (d.cast || []).slice(0, 20).map((x) => ({ name: x.n, role: x.r || '', pic: U(x.p, 'w185'), hash: x.id ? '#/person/' + x.id : '' })),
    more: (d.more || []).slice(0, 20).map((x) => ({ kind: x.kind === 'tv' ? 'tv' : 'movie', tmdb: x.tmdb, title: x.title, year: x.year ? String(x.year) : '', poster: U(x.poster, 'w342') })),
  };
  // Build 7 of the app (v=7, Mark's layout of 1 Jan 2027): three main buttons at most, Live (when it is on now), Play
  // (the best way to watch it on demand: the add-on in the app's player, else Nuvio, else the first service) and
  // Sources (one list: the add-on's sources, then the other apps). Trailer, Watchlist and Watched are round icons.
  // The services that have it are round logos, for information. When it is on later is a line of words.
  if (v >= 7) {
    const by = (id) => buttons.find((b) => b.id === id), live = by('live'), play = by('play'), src = by('sources'), nuv = by('nuvio'), ontv = by('ontv');
    const svc = buttons.filter((b) => /^svc\d/.test(b.id)), main = [], others = [];
    if (live) main.push(Object.assign({}, live, { label: 'Live \u00b7 ' + lab(tv), primary: !play }));
    if (play) main.push(play);
    else if (nuv) main.push(Object.assign({}, nuv, { id: 'play', label: d.kind === 'tv' && resume ? 'Play ' + resume + ' in Nuvio' : 'Play in Nuvio', primary: !live }));
    else if (svc.length) main.push(Object.assign({}, svc[0], { id: 'play', label: 'Play on ' + svc[0].label, primary: !live }));
    if (nuv && play) others.push({ label: 'Open in Nuvio', type: 'app', url: nuv.url });
    svc.forEach((b, i) => { if (play || nuv || i > 0) others.push({ label: b.label, type: 'link', url: b.url }); });
    if (src || others.length) main.push(src || { id: 'sources', label: 'Sources', type: 'sources', s: 0, e: 0 });
    Object.assign(out, { buttons: main, icons: buttons.filter((b) => b.id === 'trailer' || b.type === 'mark'), others, aio: !!src,
      also: ((d.watch && d.watch.list) || []).slice(0, 8).map((w) => ({ name: w.name, logo: U(w.logo, 'w92') })), later: ontv ? ontv.label.replace(/^On (Today|Tomorrow) /, (m, w) => 'On ' + w.toLowerCase() + ' ') : '', pk: d.kind, pt: d.tmdb });
  }
  return out;
}

// One programme of the guide as a page ready to draw, for the app's own programme page (0.46.0, build 7). When the
// programme is matched to a film or series it carries that title's ratings, cast, icons and ways to watch; the words at
// the top, the picture and the times are the showing's own. Live is this showing's channel. Play and Sources are for the
// episode the guide names (a series with no episode named has no Play here: its series page has). A broadcaster's own
// channel adds its catch-up app, as the first of the other apps and as Play when nothing else plays it.
// The broadcaster's own link for a programme that has been shown: the episode's where it is known, else the programme's.
async function catchLink(c, pr) {
  try {
    const t = await lookup(pr, c), ep = parseEp(pr.ep), b = BROADCASTERS.find((x) => x[0].test(c.name)), svc = b ? String(b[1]).toLowerCase() : '';
    let epName = '';
    if (t && t.kind === 'tv' && ep) { const se = await season(t.id, ep.s); epName = ((se && se.episodes || []).find((x) => x.n === ep.e) || {}).name || ''; }
    const ways = await waysFor(t, pr, [c.name], epName, null, ep), ok = (x) => /^https:\/\//.test(x.url || '') && x.name.toLowerCase() === svc;
    const hit = (ways.list || []).find((x) => x.ep && ok(x)) || (ways.list || []).find((x) => !x.ep && ok(x));
    return hit ? { url: hit.url, ep: !!hit.ep } : null;
  } catch (e) { log('catch-up link lookup failed:', e.message); return null; }
}
// A TEST, to be taken out again (Mark, 1 Jan 2027, "Yep"): on the TVs, iPlayer opens but not at the programme. Other
// projects open it with links of the app's own kinds. For a BBC programme that has been shown, the Sources list offers
// the same episode in each of those kinds, so he can say which one lands on it, on the Shield and on the Fire TV.
// The app reports for each press whether any app took the link.
const LINK_TEST = !/^(0|false|no)$/i.test(process.env.LINK_TEST || '');
function bbcLinkTests(hit) {
  const m = /^https:\/\/www\.bbc\.co\.uk\/iplayer\/(episode|episodes)\/([a-z0-9]{8,})/.exec((hit && hit.url) || '');
  if (!m) return [];
  const id = m[2], one = m[1] === 'episode', what = one ? 'this episode' : 'the programme';
  const list = [
    ['Test 1 \u00b7 iPlayer, "play" link, ' + what, 'bbciplayer://play/' + id],
    ['Test 2 \u00b7 iPlayer, web address in the app\'s form, ' + what, 'bbciplayer://www.bbc.co.uk/iplayer/' + m[1] + '/' + id],
    ['Test 3 \u00b7 iPlayer TV app, "playback" link, ' + what, 'bbc://iplayer/playback/' + (one ? 'episode' : 'episodes') + '/' + id],
    ['Test 4 \u00b7 iPlayer TV app, "playback" link, second form', 'bbc://iplayer/playback/' + id + '/' + id],
    ['Test 5 \u00b7 iPlayer TV app, "browse" link, ' + what, 'bbc://iplayer/browse/' + (one ? 'episode' : 'episodes') + '/' + id],
  ];
  return list.map((x) => ({ label: x[0], type: 'app', url: x[1] }));
}
async function discoverProg(c, pr, now, origin, v) {
  const lab = (x) => (x.num == null ? '' : x.num + ' ') + x.name;
  const day0 = (t) => { const x = new Date(t); return new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(); };
  const dayName = (t) => { const n = Math.round((day0(t) - day0(now)) / 86400000); return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n === -1 ? 'Yesterday' : new Date(t).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' }); };
  const low = (x) => (/^(Today|Tomorrow|Yesterday)$/.test(x) ? x.toLowerCase() : x);
  const on = pr.s <= now && pr.e > now, past = pr.e <= now, mins = Math.round((pr.e - pr.s) / 60000), ep = parseEp(pr.ep);
  let d = null;
  try { const t = await lookup(pr, c); d = t ? await titleById(t.kind, t.id, '', now) : null; } catch (e) { d = null; }
  const base = d ? discoverTitle(d, now, origin, Math.max(7, v)) : { imdb: '', ratings: [], next: '', poster: '', buttons: [], icons: [], others: [], also: [], later: '', aio: false, plays: false, cast: [], more: [], pk: '', pt: 0 };
  let main = base.buttons.filter((b) => b.id !== 'live'), others = base.others.slice(), aio = base.aio, plays = base.plays;
  if (d && d.kind === 'tv') {
    const pl = main.find((b) => b.id === 'play' && b.type === 'play'), sr = main.find((b) => b.id === 'sources');
    if (ep) { if (pl) Object.assign(pl, { label: 'Play S' + ep.s + ' E' + ep.e, s: ep.s, e: ep.e }); if (sr) Object.assign(sr, { s: ep.s, e: ep.e }); }
    else if (pl) { main = main.filter((b) => b !== pl); aio = false; plays = false; }
  }
  // A series whose episode the guide does not name: nothing can be played from here, so the series page is the main button
  // and the broadcaster's app is a choice under Sources ("Play is still the preferred option ... source apps are a choice").
  const tvNoPlay = !!d && d.kind === 'tv' && !main.some((x) => x.id === 'play');
  const b = BROADCASTERS.find((x) => x[0].test(c.name));
  if (b && (past || on)) {
    const link = { label: b[1], type: 'link', url: origin + '/go/catch?ch=' + encodeURIComponent(c.id) + '&s=' + pr.s };
    others = [Object.assign({}, link, { label: 'Catch up on ' + b[1] })].concat(others.filter((x) => x.label.toLowerCase() !== String(b[1]).toLowerCase()));
    if (LINK_TEST && past && /iplayer/i.test(b[1])) others.splice(1, 0, ...bbcLinkTests(await catchLink(c, pr)));
    if (!main.some((x) => x.id === 'play') && !tvNoPlay) main.unshift(Object.assign({}, link, { id: 'play', label: 'Play on ' + b[1], primary: !on }));
  }
  main = main.filter((x) => x.id !== 'sources');
  if (aio || others.length) main.push({ id: 'sources', label: 'Sources', type: 'sources', s: ep && d && d.kind === 'tv' ? ep.s : 0, e: ep && d && d.kind === 'tv' ? ep.e : 0 });
  if (on) { main.forEach((x) => { x.primary = false; }); main.unshift({ id: 'live', label: 'Live \u00b7 ' + lab(c), type: 'channel', chId: String(c.id), chName: c.name, primary: true }); }
  // A film's showing is the film's own page with the showing on it (no second page to go to: Mark, 1 Jan 2027, "what is
  // the difference"). An episode's showing is about that episode, so the series has its own page, one press away.
  const film = !!d && d.kind === 'movie';
  if (d && !film) { const det = { id: 'details', label: 'Series page', type: 'title', kind: d.kind, tmdb: d.tmdb };
    if (tvNoPlay && !on) main.unshift(Object.assign(det, { primary: true })); else main.push(det); }
  const same = titles.get(norm(pr.t)) || [], show = (x) => ({ label: dayName(x.p.s) + ' ' + hhmm(x.p.s) + ' \u00b7 ' + lab(x.c), sub: [x.p.ep || '', x.p.st || ''].filter(Boolean).join(' \u00b7 '), ch: String(x.c.id), s: x.p.s, on: x.p.s <= now && x.p.e > now });
  const coming = same.filter((x) => x.p.e > now && !(x.c === c && x.p === pr)).sort((x, y) => x.p.s - y.p.s).slice(0, 12).map(show);
  const dn = dayName(pr.s);
  return Object.assign(base, {
    // (a film found under another name keeps the guide's: "Zootropolis" here is "Zootopia" in TMDB)
    kind: 'prog', tmdb: 0, ch: String(c.id), s: pr.s, title: film ? (partNum(norm(d.title)) === partNum(norm(pr.t)) ? d.title : cleanTitle(pr.t)) : pr.t,
    kicker: [(on ? 'On now' : past ? 'Shown ' + low(dn) + ', ' + hhmm(pr.s) : dn + ', ' + hhmm(pr.s)) + ' \u00b7 ' + lab(c)].concat(film ? String(base.kicker || '').split(' \u00b7 ').slice(1) : []).join(' \u00b7 '),
    meta: film ? base.meta : [mins + ' min', ep ? 'S' + ep.s + ' E' + ep.e : (pr.ep || ''), pr.st || ''].concat(d ? [d.cert || '', (d.genres || []).slice(0, 2).join(', ')] : []).filter(Boolean).map(String),
    desc: film ? (d.overview || pr.d || '') : (pr.d || (d && d.overview) || ''),
    by: dn + ', ' + hhmm(pr.s) + ' to ' + hhmm(pr.e) + (past ? ', already shown' : on ? ', ' + Math.max(1, Math.round((pr.e - now) / 60000)) + ' min left' : ''),
    back: (film ? base.back || pr.i : pr.i || base.back) || artFor(pr) || '', buttons: main, others, aio, plays, seasons: [], season: 0, episode: 0, showings: coming,
  });
}

// The For you page as rows of cards ready to draw, for the native Discover screen in the TVphile-based app (0.43.0).
// Same content and order as the page's own rows (drawForYou in app.js), worked out here so the app only has to draw.
// Each card says what it shows (title, a line under it, a tag, a picture), what the hero says when it has the focus
// (kicker, facts, description, backdrop), and what OK does ("go"): play a channel in the app, open a page of Home TV,
// follow a link of Home TV's (catch-up), or open another app's link.
function discoverRows(j, now, origin, watching) {
  const U = (p, size) => (/^https?:\/\//.test(p || '') ? p : /^\//.test(p || '') ? j.img + size + p : '');
  const pic = (x, still) => U(still, 'w300') || U(x.backdrop, 'w780') || U(x.poster, 'w342');
  const lab = (c) => (c.num == null ? '' : c.num + ' ') + c.name;
  const day0 = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
  const dayName = (t) => { const n = Math.round((day0(t) - day0(now)) / 86400000);
    return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n === -1 ? 'Yesterday' : new Date(t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }); };
  const when = (t) => dayName(t) + ' ' + hhmm(t);
  const ago = (t) => { const d = Math.floor((now - t) / 86400000); return d <= 0 ? 'Today' : d === 1 ? 'Yesterday' : d < 7 ? d + ' days ago' : d < 60 ? Math.round(d / 7) + ' weeks ago' : Math.round(d / 30) + ' months ago'; };
  const ep = (x) => (x.s != null && x.e != null ? 'S' + x.s + ' E' + x.e : '');
  const kindYear = (x) => [x.kind === 'tv' ? 'Series' : 'Film', x.year || '', x.rating ? 'rated ' + x.rating : ''].filter(Boolean).join(' \u00b7 ');
  const date = (iso) => new Date(iso + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  // a channel with a programme on it
  const chItem = (key, c, reason, extra) => {
    const live = !!(c.s && c.e && c.s <= now && c.e > now);
    return Object.assign({ k: key, t: c.t || 'No information', sub: live ? 'Until ' + hhmm(c.e) : c.s ? when(c.s) : '', tag: live ? 'On now' : '', ch: lab(c),
      bar: live ? Math.max(0, Math.min(100, Math.round(100 * (now - c.s) / (c.e - c.s)))) : null, img: U(c.img, 'w780'), poster: '', logo: c.logo ? origin + '/logo/' + c.id : '', live,
      kicker: reason || (live ? 'On now' : ''), where: lab(c), meta: [c.s ? hhmm(c.s) + (c.e ? ' to ' + hhmm(c.e) : '') : '', live ? Math.max(1, Math.round((c.e - now) / 60000)) + ' min left' : ''].filter(Boolean),
      desc: c.desc || '', back: U(c.img, 'w1280'),
      go: live ? { type: 'channel', id: String(c.id), name: c.name, num: c.num == null ? -1 : c.num } : { type: 'page', hash: '#/prog/' + c.id + '/' + c.s } }, extra);
  };
  // a film or series
  const tItem = (row, x, reason, extra) => {
    const tv = x.tv, live = !!(x.live && tv && tv.on && !tv.loop);
    return Object.assign({ k: row + ':' + x.kind + ':' + (x.tmdb || x.imdb || x.title), t: x.title, sub: '', tag: live ? 'On now' : '', ch: tv ? lab(tv) : '', bar: null,
      img: pic(x), poster: U(x.poster, 'w342'), logo: '', live,
      kicker: reason || '', where: tv ? lab(tv) : (x.svc || ''), meta: [ep(x), x.kind === 'tv' ? 'Series' : 'Film', x.year ? String(x.year) : '', x.rating ? 'Rated ' + x.rating : ''].filter(Boolean),
      desc: x.desc || '', back: U(x.backdrop, 'w1280') || U(x.poster, 'w780'),
      go: live ? { type: 'channel', id: String(tv.ch), name: tv.name, num: tv.num == null ? -1 : tv.num }
        : x.tmdb ? { type: 'page', hash: '#/title/' + (x.kind === 'tv' ? 'tv' : 'movie') + '/' + x.tmdb } : x.nuvio ? { type: 'app', url: x.nuvio } : { type: 'page', hash: '#/search' } }, extra);
  };
  const on = !!(j.me && j.me.connected), rows = [];
  const row = (id, title, shape, items) => { const seen = new Set(), list = items.filter((x) => x && !seen.has(x.k) && seen.add(x.k)); if (list.length) rows.push({ id, title, shape, items: list }); };
  const pick = (x) => (x.chan ? chItem('pick:ch:' + x.chan.id + (x.watched != null ? ':' + x.chan.s : ''), x.chan, x.reason) : tItem('pick', x, x.reason, { sub: x.reason || '' }));
  row('picks', 'Picks for now', 'wide', (j.picks || []).filter((x) => on || ['fresh', 'filmtv', 'sport', 'poplive'].indexOf(x.why) >= 0).map(pick));
  row('live', 'Live now', 'wide', (j.liveNow || []).filter((x) => on || ['sport', 'poplive'].indexOf(x.why) >= 0).map((x) => (x.chan ? chItem('live:ch:' + x.chan.id, x.chan, x.reason)
    : x.tv ? tItem('live', x, x.reason, { tag: 'On now', sub: String(x.reason || '').replace(/, on now$/, '') }) : null)));
  // Your sport: live events of the household's favourites and chosen sports, on now and later today (0.52.0)
  row('sport', 'Your sport', 'wide', (j.sport || []).map((x) => x.club
    // a favourite's own match channel (an event channel named for a club): always there, plays when pressed
    ? chItem('sport:club:' + x.chan.id, x.chan, x.reason, { tag: 'Match channel', sub: lab(x.chan), live: false, bar: null, kicker: x.reason, meta: ['Shows ' + x.fav + '\u2019s matches when they play'],
      go: { type: 'channel', id: String(x.chan.id), name: x.chan.name, num: x.chan.num == null ? -1 : x.chan.num } })
    : chItem('sport:ch:' + x.chan.id + ':' + x.chan.s, x.chan, x.reason,
    { tag: x.chan.on ? 'On now' : x.sport, sub: x.chan.on ? 'Until ' + hhmm(x.chan.e) + ' \u00b7 ' + (x.fav || x.comp || x.sport) : when(x.chan.s) + ' \u00b7 ' + (x.fav || x.comp || x.sport) })));
  if (on) {
    // the latest first, whether it was live TV left part-way or a film or episode stopped part-way (0.49.1: the TV ones all came first)
    row('continue', 'Continue watching', 'wide', (j.tvPart || []).map((x) => { const c = x.chan, why = c.on ? 'Still on, ' + x.left + ' min left' : 'Part-watched on TV';
      return [x.at || c.e || 0, chItem('part:ch:' + c.id + ':' + c.s, c, why, { tag: 'TV', sub: c.on ? 'Still on, ' + x.left + ' min left' : 'Watched ' + x.watched + ' min, ' + dayName(c.s).toLowerCase(),
        bar: Math.min(100, Math.round(100 * x.watched / Math.max(1, (c.e - c.s) / 60000))) })]; })
      .concat((j.resume || []).map((x) => [x.at || 0, tItem('carry', x, 'Carry on' + (x.left ? ', ' + x.left + ' min left' : ''), { bar: Math.round(x.pct), sub: [ep(x), x.left ? x.left + ' min left' : Math.round(x.pct) + '% watched'].filter(Boolean).join(' \u00b7 ') })])).sort((a, b) => b[0] - a[0]).map((x) => x[1]));
    row('upnext', 'Up next', 'wide', (j.next || []).map((x) => tItem('next', x, 'Next episode', { img: pic(x, x.still), sub: [ep(x), x.epTitle || 'Next episode'].filter(Boolean).join(' \u00b7 ') }))
      .concat((j.nextFilm || []).map((x) => tItem('nextfilm', x, 'Next film, after ' + x.after, { sub: 'After ' + x.after }))));
  }
  // New on your services: every service's titles, each marked with its service, so the app can show them all mixed
  // ("All": the first four of each, turn about) or one service's own. The mixed ones come first, in their order.
  const svcs = j.services || [], mixed = [], rest = [];
  const nItem = (r, x, inAll) => tItem('new:' + r.id, x, 'New on ' + (x.svc || r.name), { tag: x.svc || r.name || '', sub: kindYear(x) + (x.seen ? ' \u00b7 seen some' : ''), group: String(r.id), mixed: inAll });
  for (let n = 0; n < 4; n++) svcs.forEach((r) => { if (r.items[n]) mixed.push(nItem(r, r.items[n], true)); });
  svcs.forEach((r) => r.items.slice(4).forEach((x) => rest.push(nItem(r, x, false))));
  row('new', 'New on your services', 'poster', mixed.concat(rest));
  { const nr = rows.find((x) => x.id === 'new'); if (nr && svcs.length > 1) nr.chips = [{ id: 'all', name: 'All' }].concat(svcs.filter((r) => r.items.length).map((r) => ({ id: String(r.id), name: r.name }))); }
  row('films', 'Films on TV, today and tomorrow', 'wide', (j.filmsTv || []).map((f) => chItem('film:ch:' + f.ch + ':' + f.s, { id: f.ch, num: f.num, name: f.name, logo: f.logo, img: f.wide ? j.img + 'w780' + f.wide : f.img, t: f.t, s: f.s, e: f.e, desc: f.desc || '' },
    f.on ? 'Film, on now' : 'Film on TV', Object.assign({ sub: (f.on ? 'Until ' + hhmm(f.e) : when(f.s)) + ' \u00b7 ' + lab(f) + (f.rating ? ' \u00b7 rated ' + f.rating : '') },
      !f.on && f.tmdb ? { go: { type: 'page', hash: '#/title/movie/' + f.tmdb } } : {}))));
  row('catch', 'Catch up', 'wide', (j.catchUp || []).map((m) => chItem('catch:ch:' + m.ch + ':' + m.s, { id: m.ch, num: m.num, name: m.name, logo: m.logo, img: m.wide ? j.img + 'w780' + m.wide : m.img, t: m.t, s: m.s, e: m.e },
    (on && m.why) || 'Shown ' + dayName(m.s).toLowerCase(), { tag: m.svc || '', sub: dayName(m.s) + ', ' + hhmm(m.s) + ' \u00b7 ' + lab(m), live: false, bar: null,
      // OK opens that showing's own page (Play first, the broadcaster's app under Sources): Mark, 1 Jan 2027, "I thought
      // they would jump to the series page first rather than straight to itvx". Until 0.48.2 it opened the app at once.
      go: { type: 'page', hash: '#/prog/' + m.ch + '/' + m.s } })));
  if (on) {
    row('soon', 'New episodes coming', 'wide', (j.soon || []).map((x) => { const tn = x.tonight, chn = tn ? (tn.num == null ? '' : tn.num + ' ') + tn.name : '';
      // due today: when and where it is on; once it has started, OK plays the channel
      return tn ? tItem('soon', x, tn.on ? 'New episode, on now' : 'New episode today at ' + hhmm(tn.s), Object.assign({ img: pic(x, x.still), where: chn, ch: chn, tag: tn.on ? 'On now' : 'Today', live: tn.on,
          sub: [ep(x), tn.on ? 'On now, until ' + hhmm(tn.e) : 'Today ' + hhmm(tn.s), chn].filter(Boolean).join(' \u00b7 ') }, tn.on ? { go: { type: 'channel', id: tn.id, name: tn.name, num: tn.num == null ? -1 : tn.num } } : {}))
        : tItem('soon', x, 'New episode on ' + date(x.soon), { img: pic(x, x.still), sub: [ep(x), date(x.soon)].filter(Boolean).join(' \u00b7 ') }); }));
    row('recent', 'Watched lately', 'wide', (j.recent || []).map((x) => tItem('recent', x, 'Watched ' + ago(x.at).toLowerCase(), { tag: x.tv ? 'On TV' : '', sub: ago(x.at) })));
    row('watchlist', 'Watchlist', 'poster', (j.watchlist || []).map((x) => tItem('wl', x, 'On your watchlist', { tag: x.seen ? 'Seen' : '', sub: kindYear(x) })));
  }
  // Now watching: the channel the TV app stopped when Discover opened, as the first card of Picks (0.54.0). OK goes back
  // to it. Any other card in Picks for the same channel, on now, gives way to it.
  if (watching) {
    const want = norm(watching), c = state.channels.find((x) => norm(x.name) === want);
    let card;
    if (c) { const p = nowNext(c, now).cur;
      card = chItem('now:ch:' + c.id, { id: c.id, num: c.num, name: c.name, logo: !!c.logo, img: p ? artFor(p) : '', t: p ? cleanTitle(p.t) : c.name, s: p ? p.s : 0, e: p ? p.e : 0, desc: (p && p.d) || '' }, 'Now watching',
        { tag: 'Watching', sub: 'Back to ' + lab(c), live: true, go: { type: 'channel', id: String(c.id), name: c.name, num: c.num == null ? -1 : c.num } }); }
    else card = { k: 'now:ch:' + want, t: String(watching).slice(0, 80), sub: 'Back to it', tag: 'Watching', ch: String(watching).slice(0, 80), bar: null, img: '', poster: '', logo: '', live: true, kicker: 'Now watching',
      where: String(watching).slice(0, 80), meta: [], desc: '', back: '', go: { type: 'channel', id: '', name: String(watching).slice(0, 80), num: -1 } };
    let pk = rows.find((r) => r.id === 'picks');
    if (!pk) { pk = { id: 'picks', title: 'Picks for now', shape: 'wide', items: [] }; rows.unshift(pk); }
    pk.items = [card].concat(pk.items.filter((x) => !(c && x.go && x.go.type === 'channel' && x.go.id === String(c.id))));
  }
  return { now, connected: on, status: (j.me && j.me.status) || '', hidden: j.hidden || 0, rows };
}

async function forYou(now, hol) {
  const fyKey = hol ? 'hol' : 'auto';
  if (fy.body && fy.key === fyKey && now - fy.at < 60000) return fy.body;
  await Promise.race([bankDays(now), new Promise((r) => setTimeout(r, 3000))]);
  const slot = slotOf(now, hol);
  buildHabits(now);
  // The shows his own Plex-built channels are for: kept out of every list on this page (series only, by title).
  const hideT = fySkipTitles(now), hid = (x) => x.kind !== 'movie' && hideT.has(norm(x.title || ''));
  // What is also on TV, worked out first for every title that will be on the page (most are not in the guide at all).
  const tvOf = new Map(), tvKey = (kind, m) => kind + '|' + meKey(m);
  const wanted = [];
  const want = (kind, m) => { const k = tvKey(kind, m); if (!tvOf.has(k) && titles.has(norm(m.title))) { tvOf.set(k, null); wanted.push([k, kind, m]); } };
  me.playback.slice(0, 40).forEach((x) => want(x.kind, x)); me.watchlist.slice(0, 120).forEach((x) => want(x.kind, x));
  me.films.slice(0, 30).forEach((x) => want('movie', x)); me.shows.slice(0, 40).forEach((x) => want('tv', x));
  let tvDone = false;
  await Promise.race([pool(wanted, 6, async (w) => { tvOf.set(w[0], await onTvFor(w[2], w[1], now, fySkip)); }).then(() => { tvDone = true; }), new Promise((r) => setTimeout(r, 6000))]);
  const card = (kind, m, extra) => Object.assign({ kind, title: m.title, year: m.year || 0, poster: m.poster || '', backdrop: m.backdrop || '', imdb: m.imdb, tmdb: m.tmdb,
    nuvio: nuvioLink(kind, m), tv: tvOf.get(tvKey(kind, m)) || null }, extra);
  const resume = me.playback.filter((x) => x.pct >= 1 && x.pct < 95 && !hid(x)).slice(0, 20)
    .map((x) => card(x.kind, x, { pct: x.pct, at: x.at, s: x.s, e: x.e, epTitle: x.epTitle, left: x.runtime ? Math.max(1, Math.round(x.runtime * (100 - x.pct) / 100)) : 0 }));
  const inPlay = new Set(me.playback.filter((x) => x.kind === 'tv').map(meKey));
  let films2 = [], filmsDone = !TMDB_KEY;
  if (TMDB_KEY) await Promise.race([nextFilms(now).then((r) => { films2 = r; filmsDone = true; }, () => { filmsDone = true; }), new Promise((r) => setTimeout(r, 6000))]);
  const nextFilm = films2.map((m) => card('movie', m, { desc: m.desc, after: m.after, series: m.series, last: m.last }));
  // Every series in the history is asked for its air dates (kept a day), so a series last watched long ago
  // still shows up when a new run is coming, or has just started.
  const airOf = new Map();
  let airDone = !TMDB_KEY;
  if (TMDB_KEY) await Promise.race([pool(me.shows.slice(0, 400), 10, async (sh) => { airOf.set(sh, await showAir(sh)); }).then(() => { airDone = true; }), new Promise((r) => setTimeout(r, 8000))]);
  const followed = (sh, ep) => { const top = topEpisode(sh); return !!(top && ep && top.s >= ep.s - 1 && (ep.s > top.s || (ep.s === top.s && ep.e > top.e))); };
  const backLately = me.shows.filter((sh) => { const a = airOf.get(sh); return a && a.last && a.last.air >= dayStr(now - 45 * 86400000) && followed(sh, a.last) && now - sh.last >= 200 * 86400000; });
  const recentShows = me.shows.filter((s) => now - s.last < 200 * 86400000).slice(0, 16).concat(backLately).filter((s) => !inPlay.has(meKey(s))).slice(0, 28);
  const next = [];
  let done = false;
  await Promise.race([Promise.all(recentShows.map(async (sh) => { try { sh._n = await nextEpisode(sh, now); } catch (e) { sh._n = null; } })).then(() => { done = true; }),
    new Promise((r) => setTimeout(r, 6000))]);
  for (const sh of recentShows) {
    const n = sh._n; delete sh._n;
    if (!n || hid(sh)) continue;
    next.push(card('tv', sh, { s: n.s, e: n.e, epTitle: n.name, still: n.still || '', soon: n.soon || '', last: sh.last, tmdb: sh.tmdb || n.tmdb }));
  }
  const seenFilm = new Set(me.films.map(meKey)), seenShow = new Set(me.shows.map(meKey));
  const wl = me.watchlist.slice(0, 120).filter((m) => !hid(m)).map((m) => card(m.kind, m, { desc: m.desc || '', seen: (m.kind === 'tv' ? seenShow : seenFilm).has(meKey(m)) }));
  const wlTv = wl.filter((x) => x.tv).sort((a, b) => (a.tv.loop - b.tv.loop) || a.tv.s - b.tv.s);
  const recent = me.films.slice(0, 30).map((m) => card('movie', m, { at: m.at }))
    .concat(me.shows.slice(0, 30).filter((s) => !hid(s)).map((s) => card('tv', s, { at: s.last }))).sort((a, b) => b.at - a.at).slice(0, 24);
  const wlRest = wl.filter((x) => !x.tv).slice(0, 60);
  let arted = !TMDB_KEY;
  if (TMDB_KEY) {
    const need = [...resume, ...next, ...wlTv, ...wlRest, ...recent].filter((x) => !/^\//.test(x.backdrop));
    await Promise.race([pool(need, 8, async (x) => { const a = await artById(x.kind, x); if (a) { x.backdrop = a.backdrop || x.backdrop; if (!x.poster) x.poster = a.poster; if (!x.tmdb) x.tmdb = a.id; } }).then(() => { arted = true; }),
      new Promise((r) => setTimeout(r, 6000))]);
  }
  // Series from the viewing history that are on TV in the next two days (not the always-on channels).
  const wlKeys = new Set(wlTv.map((x) => x.kind + '|' + meKey(x)));
  const yoursOnTv = me.shows.slice(0, 40).filter((s) => !hid(s)).map((sh) => card('tv', sh, { last: sh.last })).filter((x) => x.tv && !x.tv.loop && x.tv.s - now < 48 * 3600000 && !wlKeys.has('tv|' + meKey(x)))
    .sort((a, b) => a.tv.s - b.tv.s).slice(0, 12);
  // One "New on" row per service: films already seen are left out, series already started are marked.
  const seenTmdb = { movie: new Set(me.films.map((x) => x.tmdb).filter(Boolean)), tv: new Set(me.shows.map((x) => x.tmdb).filter(Boolean)) };
  const seenTitle = { movie: new Set(me.films.map((x) => norm(x.title) + '|' + x.year)), tv: new Set(me.shows.map((x) => norm(x.title))) };
  const services = [];
  let svcDone = !TMDB_KEY;
  if (TMDB_KEY) {
    await Promise.race([pool(FY_SERVICES.map((svc, i) => [svc, i]), 4, async ([svc, i]) => {
      const items = (await fyService(svc, now)) || [];
      const cards = items.map((m) => {
        const seen = seenTmdb[m.kind].has(m.tmdb) || seenTitle[m.kind].has(m.kind === 'tv' ? norm(m.title) : norm(m.title) + '|' + m.year);
        return (m.kind === 'movie' && seen) || hid(m) || isHidden('new', m.title) ? null : card(m.kind, m, { desc: m.desc, rating: m.rating, svc: svc.name, seen });
      }).filter(Boolean).slice(0, 14);
      if (cards.length) services[i] = { id: svc.id, name: svc.name, items: cards };
    }).then(() => { svcDone = true; }), new Promise((r) => setTimeout(r, 7000))]);
  }
  const svcRows = services.filter(Boolean);
  // The hero's picks for now: one of each kind first, then seconds. Each says why it is there.
  const whenShort = (t) => hhmm(t);
  const nextReady = next.filter((x) => !x.soon), tonight = wlTv.filter((x) => !x.tv.loop && x.tv.s - now < 24 * 3600000);
  const fresh = svcRows.map((r) => r.items.find((x) => !x.seen && x.backdrop)).filter(Boolean);
  const reason = {
    resume: (x) => 'Carry on' + (x.left ? ', ' + x.left + ' min left' : ''),
    next: () => 'Next episode',
    nextfilm: (x) => 'Next film, after ' + x.after,
    tonight: (x) => 'On your watchlist, ' + (x.tv.on ? 'on now' : 'on at ' + whenShort(x.tv.s)),
    fresh: (x) => 'New on ' + x.svc };
  // Every candidate is scored for this slot; the best lead, at most two of a kind, and one pick is always something different.
  const pr = Object.assign({}, PRIOR[slot.part]), od = odBoost(slot), lv = liveBoost(slot), cands = [];
  const tvPart = livePart(now).filter((x) => !hid(x));
  for (const x of tvPart) { const p = progsFor(state.byId.get(x.chan.id)).find((q) => q.s === x.chan.s); x.chan.img = p ? artFor(p) : ''; }
  // A programme left part-way on a TV is a pick while it is still on and for two hours after it ends; after that it is in
  // Continue watching only (0.51.0: Mark, 2 Jan 2027, "why is a 11am show on picks for you in the evening?").
  tvPart.filter((x) => x.chan.on || now - x.chan.e < 2 * 3600000).slice(0, 2).forEach((x, i) => cands.push({ why: 'tvpart', lead: x.chan.on, score: pr.resume * (x.chan.on ? 1.1 : 0.85) * Math.pow(0.9, i), x, reason: x.chan.on ? 'Still on, ' + x.left + ' min left' : 'Part-watched on TV' }));
  if (slot.day !== 'weekday') { pr.filmtv *= 1.15; pr.sport *= 1.15; if (slot.part === 'morning') pr.live *= 0.9; }
  const keyOf = (x) => (x.chan ? 'ch|' + x.chan.id : x.kind + '|' + meKey(x));
  const regular = (x, base) => { const a = affinity('t|' + norm(x.title), slot); return { f: a.f, reason: a.strong ? base + ', ' + (/^[aeiou]/.test(partWord[slot.part]) ? 'an ' : 'a ') + partWord[slot.part] + ' regular' : base }; };
  resume.slice(0, 6).forEach((x, i) => { const a = regular(x, reason.resume(x)); cands.push({ why: 'resume', score: pr.resume * od * a.f * Math.pow(0.92, i), x, reason: a.reason }); });
  nextReady.slice(0, 10).forEach((x, i) => { const a = regular(x, 'Next episode'), age = (now - (x.last || 0)) / 86400000;
    cands.push({ why: 'next', score: pr.next * od * a.f * (age <= 14 ? 1.2 : age > 60 ? 0.7 : 1) * Math.pow(0.95, i), x, reason: a.reason }); });
  nextFilm.slice(0, 3).forEach((x, i) => cands.push({ why: 'nextfilm', score: pr.nextfilm * od * Math.pow(0.9, i), x, reason: reason.nextfilm(x) }));
  tonight.slice(0, 6).forEach((x) => { const soon = x.tv.on || x.tv.s - now < 2 * 3600000;
    cands.push({ why: 'tonight', lead: !!x.tv.on && (now - x.tv.s) / Math.max(1, x.tv.e - x.tv.s) <= 0.5, score: pr.tonight * (x.tv.on ? 1.2 : soon ? 1 : 0.45), x: soon ? Object.assign({}, x, { live: true }) : x, reason: reason.tonight(x) }); });
  fresh.slice(0, 6).forEach((x, i) => cands.push({ why: 'fresh', score: pr.fresh * od * Math.pow(0.93, i), x, reason: reason.fresh(x) }));
  let liveDone = false, liveAll = [];
  await Promise.race([liveCands(now, slot, card, seenTitle.tv).then((l0) => { const l = l0.filter((c) => !hid(c.x)); liveAll = l; for (const c of l) { c.score *= pr[c.why] * lv; cands.push(c); } liveDone = true; }, (e) => { liveDone = true; log('live picks failed:', e && e.message); }), new Promise((r) => setTimeout(r, 7000))]);
  // a small shuffle that holds for the slot, so near-ties take turns from day to day
  for (const c of cands) c.score *= 1 + 0.1 * ((hash32(keyOf(c.x) + slot.ymd + slot.part) % 1000) / 1000 - 0.5);
  cands.sort((a, b) => b.score - a.score);
  const picks = [], took = new Set(), per = {};
  if (FY_ORDER === 'fixed') {          // the rule before 0.29.0: one of each kind in a set order, whatever the time
    const take = (why, x) => { const k = x && keyOf(x); if (x && !took.has(k) && picks.length < 7) { took.add(k); picks.push(Object.assign({}, x, { reason: reason[why](x), why })); } };
    for (let i = 0; i < 2; i++) { take('resume', resume[i]); take('next', nextReady[i]); if (i === 0) take('nextfilm', nextFilm[0]); take('tonight', tonight[i]); take('fresh', fresh[i]); }
  }
  const tookTitle = new Set();      // a programme once, whether it came as a title or as a channel
  // What is on now and is his leads, up to two: it will not wait, and a box set will (0.51.0: Mark, 2 Jan 2027, "It also led
  // with Not Going Out, a catchup show, when the live darts was near the end of the list"). "His": on his watchlist, a live
  // regular or a morning seed, a series he follows, a programme he left part-way that is still on, or live sport that is
  // both big and on a channel or of a kind he watches. A programme leads only in its first half; sport and one he left, while
  // they are on. Then the rest by score, as before. A title hidden from this row is left out.
  const take = (c, asLead) => {
    const k = keyOf(c.x), tk = norm(c.x.title || '');
    if (isHidden('picks', c.x.title)) return false;
    if (picks.length >= 6 || took.has(k) || (tk && tookTitle.has(tk)) || (per[c.why] || 0) >= FY_CAP[c.why] || (c.x.chan && picks.some((y) => y.chan && sameEvent(y.title || '', c.x.title || '') && overlaps(y.chan, c.x.chan)))) return false;
    took.add(k); tookTitle.add(tk); per[c.why] = (per[c.why] || 0) + 1;
    picks.push(Object.assign({}, c.x, { reason: c.reason, why: c.why, lead: asLead || undefined, score: Math.round(c.score * 100) / 100 }));
    return true;
  };
  if (FY_ORDER !== 'fixed') {
    let leads = 0;
    // (not when the same title scores higher as something to watch on demand: his next episode beats a repeat that happens to be on)
    const topOf = new Map();
    for (const c of cands) { const tk = norm(c.x.title || ''); if (tk && !topOf.has(tk)) topOf.set(tk, c); }
    if (FY_LEAD) for (const c of cands) { if (leads >= 2) break; const top = topOf.get(norm(c.x.title || '')); if (c.lead && (!top || top.lead) && take(c, true)) leads++; }
    for (const c of cands) take(c, false);
  }
  // Something different: not what the pattern would offer. Unseen titles further down the service rows and the watchlist,
  // one chosen per slot (the same one all morning, another in the afternoon).
  const diffPool = svcRows.flatMap((r) => r.items.slice(1, 8).filter((x) => !x.seen && x.backdrop)).concat(wlRest.filter((x) => !x.seen && x.backdrop).slice(0, 30)).filter((x) => !took.has(keyOf(x)) && !tookTitle.has(norm(x.title || '')) && !isHidden('picks', x.title));
  // A recent film on the watchlist may still be in cinemas only: those are not offered here.
  const thisYear = new Date(now).getFullYear();
  let relDone = !TMDB_KEY;
  if (TMDB_KEY) await Promise.race([pool(diffPool.filter((x) => x.kind === 'movie' && x.year >= thisYear - 1), 6, async (x) => { x.cinema = !(await filmOut(x.tmdb, '', now)); }).then(() => { relDone = true; }), new Promise((r) => setTimeout(r, 4000))]);
  const diffOk = diffPool.filter((x) => !x.cinema);
  if (diffOk.length && FY_ORDER !== 'fixed') {
    const x = diffOk[hash32('different' + slot.ymd + slot.part) % diffOk.length];
    picks.splice(Math.min(3, picks.length), 0, Object.assign({}, x, { reason: 'Something different', why: 'different', score: 0 }));
    // and a second one, of the other kind (a film if the first was a series) where there is one
    const rest = diffOk.filter((y) => y !== x && norm(y.title || '') !== norm(x.title || '')), other = rest.filter((y) => y.kind !== x.kind), from = other.length ? other : rest;
    if (from.length) picks.push(Object.assign({}, from[hash32('different2' + slot.ymd + slot.part) % from.length], { reason: 'Something different', why: 'different', score: 0 }));
  }
  // Live now: what is on at this moment that is his (watchlist, series he watches) or worth a look (the live picks). Films have their own row.
  const liveNow = [], lnSeen = new Set();
  const addLive = (x, why, why2) => { const k = norm(x.title || ''); if (!k || lnSeen.has(k) || isHidden('live', x.title) || liveNow.length >= 14 || liveNow.some((y) => sameEvent(y.title || '', x.title || ''))) return; lnSeen.add(k); liveNow.push(Object.assign({}, x, { reason: why, why: why2, live: true })); };
  wlTv.filter((x) => x.tv.on && !x.tv.loop).forEach((x) => addLive(x, 'On your watchlist, on now', 'tonight'));
  liveAll.filter((c) => c.why !== 'filmtv' && (c.x.chan ? c.x.chan.on : c.x.tv && c.x.tv.on)).sort((a, b) => b.score - a.score).slice(0, 10).forEach((c) => addLive(c.x, c.reason, c.why));
  yoursOnTv.filter((x) => x.tv.on).forEach((x) => addLive(x, 'You watch this series, on now', 'live'));
  // Films on TV, best first: how soon, how well rated, and how well placed in the lists that are kept.
  let filmsTv = [], catchUp = [];
  try {
    const th = await Promise.race([tvHome(now), new Promise((r) => setTimeout(() => r(null), 5000))]);
    if (LISTS_ON && lists.cat.size) { try { scoreLists(now); } catch (e) { /* no list standing */ } }
    const stand = lists.stand || new Map();
    filmsTv = ((th && th.films) || []).filter((f) => !fySkip(state.byId.get(f.ch))).map((f) => {
      const on = f.s <= now, gone = on ? (now - f.s) / Math.max(1, f.e - f.s) : 0, hrs = (f.s - now) / 3600000;
      const time = on ? (gone <= 0.35 ? 1 : gone <= 0.6 ? 0.55 : 0.3) : hrs <= 2 ? 0.9 : hrs <= 6 ? 0.7 : hrs <= 14 ? 0.5 : 0.35;
      const q = f.rating >= 7.5 ? 1.3 : f.rating >= 6.5 ? 1 : f.rating ? 0.7 : 0.6, v = f.tmdb ? stand.get('movie|' + f.tmdb) || 0 : 0, seen = !!f.tmdb && seenTmdb.movie.has(f.tmdb);
      return Object.assign({}, f, { seen, listed: v > 0, score: Math.round(100 * time * q * (1 + Math.min(1, v) * 0.5) * (seen ? 0.7 : 1)) / 100 });
    }).sort((a, b) => b.score - a.score || a.s - b.s);
    catchUp = await Promise.race([catchUps(now, seenTitle.tv, tvPart, hidden.get('catch') && hidden.get('catch').size ? new Set([...hideT, ...hidden.get('catch').keys()]) : hideT), new Promise((r) => setTimeout(() => r(catchKept.list), 9000))]);
    catchUp = (catchUp || []).filter((m) => !isHidden('catch', m.t));
  } catch (e) { log('films and catch-up rows failed:', e && e.message); }
  fy.debug = { slot, od: Math.round(od * 100) / 100, live: Math.round(lv * 100) / 100, different_pool: diffPool.length, cands: cands.slice(0, 30).map((c) => ({ why: c.why, title: c.x.title, score: Math.round(c.score * 100) / 100, reason: c.reason, lead: c.lead || undefined })) };
  // New episodes coming: the next episode of any series followed to its latest or previous run, due within 45 days.
  const soonKeys = new Set(), soonAll = [];
  const addSoon = (x) => { const k = meKey(x); if (!hid(x) && !soonKeys.has(k)) { soonKeys.add(k); soonAll.push(x); } };
  next.filter((x) => x.soon).forEach(addSoon);
  const today = dayStr(now);
  for (const sh of me.shows) {
    const a = airOf.get(sh);
    if (!a) continue;
    const epCard = (n) => card('tv', Object.assign({}, sh, { backdrop: sh.backdrop || a.backdrop, poster: sh.poster || a.poster }), { s: n.s, e: n.e, epTitle: n.name, still: n.still, soon: n.air, last: sh.last, tmdb: sh.tmdb || a.id });
    // Due today (0.49.1; until then it dropped out of this row on the day itself: Mark, 1 Jan 2027, The Traitors): it is
    // "coming" until its first showing today in the guide has ended, and after that it is the next episode to watch.
    // Not in the guide at all (a streaming release): it counts as out already.
    const due = [a.next, a.last].find((n) => n && n.air === today);
    if (due && followed(sh, due) && !hid(sh)) {
      const c = epCard(due);
      // Which of today's showings is the new episode: the one the guide numbers as it; else the first from five in the
      // evening (an earlier one is a repeat of an old episode: The Traitors, 1 Jan 2027); else the last of the day.
      const shown = (titles.get(norm(sh.title)) || []).filter((x) => !isLoop(x.c) && !fySkip(x.c) && !x.c.empty && dayStr(x.p.s) === today && !(isFilm(x.p, x.c) || guessKind(x.p, x.c) === 'movie')).sort((x, y) => x.p.s - y.p.s);
      const first = shown.find((x) => { const pe = parseEp(x.p.ep); return pe && pe.s === due.s && pe.e === due.e; }) || shown.find((x) => new Date(x.p.s).getHours() >= 17) || shown[shown.length - 1];
      if (first && first.p.e > now) { c.tonight = { s: first.p.s, e: first.p.e, on: first.p.s <= now, id: String(first.c.id), name: first.c.name, num: first.c.num == null ? null : first.c.num }; addSoon(c); }
      else { c.soon = ''; if (!nextReady.some((x) => meKey(x) === meKey(c))) nextReady.push(c); }
    }
    if (!a.next || a.next.air <= today || a.next.air > dayStr(now + 45 * 86400000) || !followed(sh, a.next)) continue;
    addSoon(epCard(a.next));
  }
  soonAll.sort((x, y) => (x.soon < y.soon ? -1 : x.soon > y.soon ? 1 : 0));
  const body = { now, slot: { part: slot.part, day: slot.day }, img: TMDB_IMG, me: { status: meStatus(), connected: !!me.at, user: me.user, read_at: me.at || null, counts: meCounts() },
    picks, liveNow, resume: resume.filter((x) => !isHidden('continue', x.title)), tvPart: tvPart.filter((x) => !isHidden('continue', x.title)),
    next: nextReady.filter((x) => !isHidden('upnext', x.title)), nextFilm: nextFilm.filter((x) => !isHidden('upnext', x.title)),
    filmsTv: filmsTv.filter((f) => !isHidden('films', f.t)), catchUp, soon: soonAll.filter((x) => !isHidden('soon', x.title)).slice(0, 30), watchlistOnTv: wlTv, yoursOnTv, services: svcRows,
    watchlist: wlRest.filter((x) => !isHidden('watchlist', x.title)), watchlistMore: Math.max(0, wl.filter((x) => !x.tv).length - wlRest.length), recent: recent.filter((x) => !isHidden('recent', x.title)),
    sport: sportsWanted(now).filter((x) => !isHidden('sport', x.title)), hidden: hiddenList().length };
  if (done && arted && tvDone && svcDone && airDone && filmsDone && liveDone && relDone) { fy.at = now; fy.body = body; fy.key = fyKey; }
  return body;
}

// ---------- the add-on ----------
// Home TV's channels and "on TV" rows for Nuvio, or any app that takes Stremio-style add-ons.
// Install address: http://<this server>/addon/manifest.json
// A channel is type "channel", which Nuvio treats as live TV. Its stream is Dispatcharr's own address, so the
// app's player gets picture and sound untouched: nothing here passes through this app's ffmpeg, and the
// waiting and TVs-come-first rules of the web pages do not apply to it.
const AD_PRE = 'hometv:';
const AD_PAGE = 50;
const AD_HOST = (process.env.ADDON_STREAM_HOST || '').trim();          // host name to put in stream addresses; default: the one the request came in on
const AD_NOW_SKIP = new Set((process.env.ADDON_NOW_SKIP === undefined ? 'Timeshift' : process.env.ADDON_NOW_SKIP).split(',').map((x) => x.trim().toLowerCase()).filter(Boolean));
const ad = { hits: 0, streams: 0, last: 0, lastStream: '', films: { at: 0, ttl: 0, body: [] }, shown: { at: 0, ttl: 0, body: [] } };
const hhmm = (ms) => new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
const dayWord = (ms, now) => {
  const d = Math.round((new Date(ms).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86400000);
  return d === 0 ? 'today' : d === 1 ? 'tomorrow' : d === -1 ? 'yesterday' : new Date(ms).toLocaleDateString('en-GB', { weekday: 'long' });
};
const adBase = (req) => 'http://' + (req.headers.host || 'localhost:' + PORT);
const chLabel = (c) => (typeof c.num === 'number' ? c.num + ' ' : '') + c.name;
// The address a player should use for a channel: Dispatcharr's, on the host name this request came in on,
// so it also works over Tailscale, where the NAS answers on another address.
function adStream(c, req) {
  try {
    const u = new URL(c.url, DISPATCHARR + '/'), d = new URL(DISPATCHARR);
    const host = AD_HOST || String(req.headers.host || '').replace(/:\d+$/, '');
    if (host && u.hostname === d.hostname) u.hostname = host;
    return u.href;
  } catch (e) { return ''; }
}
const adChannels = () => state.channels.filter((c) => !c.empty);
function adGroups() {
  const seen = new Map();
  for (const c of adChannels()) if (c.group && !seen.has(slug(c.group))) seen.set(slug(c.group), c.group);
  return seen;   // slug -> name, in line-up order
}
// One channel as a card. "now": titled by the programme, for a row of what is on. Otherwise titled by the channel.
function adCard(c, now, req, style) {
  const nn = nowNext(c, now), cur = nn.cur;
  const logo = c.logo ? adBase(req) + '/logo/' + c.id : '';
  const img = artFor(cur) || logo;
  const title = cur ? cleanTitle(cur.t) : '';
  const next = nn.next ? 'Next: ' + cleanTitle(nn.next.t) + ' at ' + hhmm(nn.next.s) + '.' : '';
  const out = { id: AD_PRE + c.id, type: 'channel', posterShape: 'landscape', genres: c.group ? [c.group] : [] };
  if (img) { out.poster = img; out.landscapePoster = img; out.background = img; }
  if (style === 'now' && cur) {
    out.name = title;
    out.releaseInfo = c.name;
    out.description = ['On ' + chLabel(c) + ' until ' + hhmm(cur.e) + '.', cur.d || '', next].filter(Boolean).join(' ');
  } else {
    out.name = chLabel(c);
    if (logo) out.logo = logo;
    out.releaseInfo = title;
    out.description = [cur ? 'Now: ' + title + ', until ' + hhmm(cur.e) + '.' : 'Nothing listed in the guide.', next].filter(Boolean).join(' ');
  }
  return out;
}
function adMeta(c, now, req) {
  const m = adCard(c, now, req, 'ch');
  const list = progsFor(c).filter((x) => x.e > now).slice(0, 6);
  m.name = c.name;
  m.releaseInfo = 'Live';
  m.description = list.length ? list.map((x, i) => (i === 0 && x.s <= now ? 'Now' : hhmm(x.s)) + '  ' + cleanTitle(x.t)).join('\n') : 'Nothing listed in the guide.';
  return m;
}
// Films on in the next 30 hours that TMDB knows, by their IMDb id, so the app opens its own page for the film.
async function adFilms(now) {
  if (ad.films.at && now - ad.films.at < ad.films.ttl) return ad.films.body;
  const cand = [], horizon = now + 30 * 3600000;
  for (const c of state.channels) for (const p of progsFor(c)) {
    if (p.e <= now || p.s > horizon) continue;
    if (p.e - now >= 20 * 60000 && isFilm(p, c)) cand.push({ c, p });
  }
  const num = (c) => (typeof c.num === 'number' ? c.num : 1e9);
  cand.sort((a, b) => (a.p.s <= now ? 0 : a.p.s) - (b.p.s <= now ? 0 : b.p.s) || num(a.c) - num(b.c));
  const seen = new Set(), pick = [];
  for (const x of cand) { const k = norm(x.p.t); if (seen.has(k)) continue; seen.add(k); pick.push(x); if (pick.length >= 60) break; }
  let done = false;
  await Promise.race([Promise.all(pick.map(async (x) => { try { x.t = await lookup(x.p, x.c); } catch (e) { x.t = null; } })).then(() => { done = true; }),
    new Promise((r) => setTimeout(r, 6000))]);
  const ids = new Set(), out = [];
  for (const x of pick) {
    const t = x.t;
    if (!t || t.kind !== 'movie' || !t.imdb || ids.has(t.imdb)) continue;
    ids.add(t.imdb);
    const on = x.p.s <= now;
    const m = { id: t.imdb, imdb_id: t.imdb, type: 'movie', name: t.title, posterShape: 'poster', genres: t.genres || [],
      description: (on ? 'On now on ' + chLabel(x.c) + ' until ' + hhmm(x.p.e) : 'On ' + chLabel(x.c) + ' ' + dayWord(x.p.s, now) + ' at ' + hhmm(x.p.s)) + '. ' + (t.overview || '') };
    if (t.poster) m.poster = TMDB_IMG + 'w500' + t.poster; else if (artFor(x.p)) m.poster = artFor(x.p);
    if (t.backdrop) m.background = TMDB_IMG + 'w1280' + t.backdrop;
    if (t.year) m.releaseInfo = String(t.year);
    if (t.runtime) m.runtime = t.runtime + ' min';
    out.push(m);
    if (out.length >= 40) break;
  }
  ad.films = { at: now, ttl: done ? 300000 : 20000, body: out };   // lookups cut short: ask again soon, they will be in the cache by then
  return out;
}
// Series shown in the evenings of the days kept, on a channel whose broadcaster has a catch-up app.
async function adShown(now) {
  if (!HISTORY_DAYS) return [];
  if (ad.shown.at && now - ad.shown.at < ad.shown.ttl) return ad.shown.body;
  const all = [], seen = new Set(), pick = [];
  const num = (c) => (typeof c.num === 'number' ? c.num : 1e9);
  for (const c of state.channels) {
    const b = BROADCASTERS.find((x) => x[0].test(c.name));
    if (!b) continue;
    for (const p of progsFor(c)) {
      if (p.e > now) break;
      if (new Date(p.s).getHours() < 18 || p.e - p.s < 25 * 60000 || /\b(news|weather|newsnight)\b/i.test(p.t)) continue;
      all.push({ c, p, svc: b[1] });
    }
  }
  all.sort((a, b) => b.p.s - a.p.s || num(a.c) - num(b.c));
  for (const x of all) { const k = norm(x.p.t); if (seen.has(k)) continue; seen.add(k); pick.push(x); if (pick.length >= 60) break; }
  let done = false;
  await Promise.race([Promise.all(pick.map(async (x) => { try { x.t = await lookup(x.p, x.c); } catch (e) { x.t = null; } })).then(() => { done = true; }),
    new Promise((r) => setTimeout(r, 6000))]);
  const ids = new Set(), out = [];
  for (const x of pick) {
    const t = x.t;
    if (!t || t.kind !== 'tv' || !t.imdb || ids.has(t.imdb)) continue;
    ids.add(t.imdb);
    const m = { id: t.imdb, imdb_id: t.imdb, type: 'series', name: t.title, posterShape: 'poster', genres: t.genres || [],
      description: 'Shown ' + dayWord(x.p.s, now) + ' at ' + hhmm(x.p.s) + ' on ' + chLabel(x.c) + '. Catch-up: ' + x.svc + '. ' + (t.overview || '') };
    if (t.poster) m.poster = TMDB_IMG + 'w500' + t.poster;
    if (t.backdrop) m.background = TMDB_IMG + 'w1280' + t.backdrop;
    if (t.years || t.year) m.releaseInfo = String(t.years || t.year);
    out.push(m);
    if (out.length >= 40) break;
  }
  ad.shown = { at: now, ttl: done ? 600000 : 20000, body: out };
  return out;
}
function adManifest(req) {
  const cats = [{ type: 'channel', id: 'hometv-now', name: 'On TV now', extra: [{ name: 'skip' }], showInHome: true }];
  if (TMDB_KEY) cats.push({ type: 'movie', id: 'hometv-films', name: 'Films on TV', extra: [{ name: 'skip' }], showInHome: true });
  if (TMDB_KEY && HISTORY_DAYS) cats.push({ type: 'series', id: 'hometv-shown', name: 'Shown this week', extra: [{ name: 'skip' }], showInHome: true });
  // one list per group, kept off the home screen: they are there to be put in a collection or opened from the add-on's own page
  for (const [k, g] of adGroups()) cats.push({ type: 'channel', id: 'hometv-g-' + k, name: 'Live TV: ' + g, extra: [{ name: 'skip' }], showInHome: false });
  cats.push({ type: 'channel', id: 'hometv-search', name: 'Live TV', extra: [{ name: 'search', isRequired: true }] });
  return { id: 'uk.hometv.addon', version: VERSION, name: 'Home TV', description: 'Live channels and what is on TV, from Home TV on the NAS.',
    types: ['channel', 'movie', 'series'], idPrefixes: [AD_PRE],
    resources: ['catalog', { name: 'meta', types: ['channel'], idPrefixes: [AD_PRE] }, { name: 'stream', types: ['channel'], idPrefixes: [AD_PRE] }],
    catalogs: cats, behaviorHints: { configurable: false, configurationRequired: false } };
}
async function adCatalog(type, id, extra, now, req) {
  const skip = Math.max(0, parseInt(extra.get('skip'), 10) || 0);
  if (type === 'movie' && id === 'hometv-films') return (await adFilms(now)).slice(skip, skip + AD_PAGE);
  if (type === 'series' && id === 'hometv-shown') return (await adShown(now)).slice(skip, skip + AD_PAGE);
  if (type !== 'channel') return [];
  if (id === 'hometv-now') {
    return adChannels().filter((c) => !AD_NOW_SKIP.has(c.group.toLowerCase()) && nowNext(c, now).cur)
      .slice(skip, skip + AD_PAGE).map((c) => adCard(c, now, req, 'now'));
  }
  if (id === 'hometv-search') {
    const q = norm(extra.get('search') || '');
    if (q.length < 2) return [];
    const byName = [], byProg = [];
    for (const c of adChannels()) {
      if (norm(c.name).includes(q) || String(c.num) === q) { byName.push(adCard(c, now, req, 'ch')); continue; }
      const cur = nowNext(c, now).cur;
      if (cur && norm(cur.t).includes(q)) byProg.push(adCard(c, now, req, 'now'));
    }
    return byName.concat(byProg).slice(skip, skip + 40);
  }
  const g = id.startsWith('hometv-g-') ? adGroups().get(id.slice(9)) : null;
  if (!g) return [];
  return adChannels().filter((c) => c.group === g).slice(skip, skip + AD_PAGE).map((c) => adCard(c, now, req, 'ch'));
}
async function adHandle(req, res, p, now) {
  const out = (obj, age) => send(res, 200, JSON.stringify(obj), 'application/json', { 'Cache-Control': age ? 'max-age=' + age : 'no-store' });
  ad.hits++; ad.last = now;
  if (p === '/addon/manifest.json') return out(adManifest(req), 60);
  let m = /^\/addon\/catalog\/([\w-]+)\/([\w-]+)(?:\/([^/]+))?\.json$/.exec(p);
  if (m) return out({ metas: await adCatalog(m[1], m[2], new URLSearchParams(m[3] || ''), now, req), cacheMaxAge: 60 }, 60);
  m = /^\/addon\/(meta|stream)\/([\w-]+)\/([^/]+)\.json$/.exec(p);
  if (m) {
    let id = '';
    try { id = decodeURIComponent(m[3]); } catch (e) { /* not ours */ }
    const c = m[2] === 'channel' && id.startsWith(AD_PRE) ? state.byId.get(id.slice(AD_PRE.length)) : null;
    if (m[1] === 'meta') return c ? out({ meta: adMeta(c, now, req), cacheMaxAge: 60 }, 60) : out({ meta: null });
    if (!c) return out({ streams: [] });
    const cur = nowNext(c, now).cur, url = adStream(c, req);
    ad.streams++; ad.lastStream = chLabel(c);
    log('add-on: stream asked for', chLabel(c));
    const line = chLabel(c) + '\n' + (cur ? cleanTitle(cur.t) + ', until ' + hhmm(cur.e) : 'Live');
    return out({ streams: url ? [{ name: 'Home TV', title: line, description: line, url, behaviorHints: { notWebReady: true } }] : [] });
  }
  return send(res, 404, 'not found', 'text/plain');
}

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
let appLog = [];
try { const l = JSON.parse(fs.readFileSync(path.join(process.env.APP_DIR || '/data/app', 'log.json'), 'utf8')); if (Array.isArray(l)) appLog = l.slice(0, 80); } catch (e) { /* none yet */ }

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

  // What the Android TV app reports about itself: which TV it is on, which apps are there to hand a link to, and what
  // happened each time a link was handed over. Kept in memory and beside the app file; read back at the same address.
  // This is how a hand-off that fails on a TV can be put right without anyone photographing the screen.
  if (p === '/api/app/log') {
    if (req.method === 'POST') {
      let raw = '';
      for await (const chunk of req) { raw += chunk; if (raw.length > 60000) return json(res, 413, { error: 'too long' }); }
      let b = null;
      try { b = JSON.parse(raw); } catch (e) { return json(res, 400, { error: 'bad request' }); }
      if (!b || typeof b !== 'object') return json(res, 400, { error: 'bad request' });
      appLog.unshift({ at: new Date(now).toISOString(), from: String(req.socket.remoteAddress || '').replace(/^::ffff:/, ''), note: b });
      appLog.length = Math.min(appLog.length, 80);
      try { fs.mkdirSync(process.env.APP_DIR || '/data/app', { recursive: true }); fs.writeFileSync(path.join(process.env.APP_DIR || '/data/app', 'log.json'), JSON.stringify(appLog)); } catch (e) { /* memory only */ }
      return json(res, 200, { ok: true });
    }
    return json(res, 200, { list: appLog });
  }
  // The Android TV app's install file, built on the NAS by the home-tv-build app into /data/app. /app is the short
  // address typed into the Downloader app on a TV; /api/app says which build is there. /app2 and /api/app2 are the
  // same for the second app the builder can make: TVphile's own code under our name ("Home TV base"), kept in its
  // own files so neither build touches the other's.
  if (p === '/app' || p === '/app.apk' || p === '/api/app' || p === '/app2' || p === '/app2.apk' || p === '/api/app2') {
    const dir = process.env.APP_DIR || '/data/app';
    const two = p.indexOf('app2') >= 0, api = p.startsWith('/api/');
    const F = two ? { apk: 'home-tv-base.apk', ver: 'version-base.json', st: 'build-status-base.json', log: 'build-last-base.txt', none: 'The Home TV base app has not been built yet.' }
      : { apk: 'home-tv.apk', ver: 'version.json', st: 'build-status.json', log: 'build-last.txt', none: 'The Home TV app has not been built yet.' };
    let info = null, size = 0;
    try { size = fs.statSync(path.join(dir, F.apk)).size; } catch (e) { /* no build yet */ }
    try { info = JSON.parse(fs.readFileSync(path.join(dir, F.ver), 'utf8')); } catch (e) { /* no note beside it */ }
    if (api) {
      // how the last build went, and the end of its log, left here by the builder
      let last = null, tail = '';
      try { last = JSON.parse(fs.readFileSync(path.join(dir, F.st), 'utf8')); } catch (e) { /* none yet */ }
      if (url.searchParams.get('log') === '1') { try { tail = fs.readFileSync(path.join(dir, F.log), 'utf8').slice(-16000); } catch (e) { /* none yet */ } }
      return json(res, 200, { ready: size > 0, version: (info && info.version) || '', at: (info && info.at) || '', size, upstream: (info && info.upstream) || undefined, last, log: tail || undefined });
    }
    if (!size) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }); return res.end(F.none + '\n'); }
    res.writeHead(200, { 'Content-Type': 'application/vnd.android.package-archive', 'Content-Length': size, 'Content-Disposition': 'attachment; filename="' + F.apk + '"', 'Cache-Control': 'no-store' });
    if (req.method === 'HEAD') return res.end();
    return fs.createReadStream(path.join(dir, F.apk)).on('error', () => res.destroy()).pipe(res);
  }
  if (p === '/health') {
    const ahead = state.horizon ? Math.round((state.horizon - now) / 360000) / 10 : null;
    return json(res, state.channels.length ? 200 : 503, { version: VERSION, channels: state.channels.length, profiles: PROFILES.length ? PROFILES : 'all',
      programmes: state.programmes, guide_hours_ahead: ahead, refreshed_at: state.refreshedAt,
      playing: sessions.size, player: ffmpegReady() ? 'ready' : 'setting up', boot: BOOT, error: state.error,
      history_days: HISTORY_DAYS, history_programmes: past.count, guide_from: state.from || null,
      tmdb: !TMDB_KEY ? 'key not set' : tmdbState.ok ? 'connected' : tmdbState.error || 'not checked yet',
      links_kept: Object.keys(links.titles).length, links_checked_by_you: Object.values(links.titles).reduce((n, r) => n + Object.values(r.s).filter((x) => x.src === 'you').length + Object.values(r.e).reduce((m, e) => m + Object.values(e).filter((x) => x.src === 'you').length, 0), 0),
      links_marked_wrong: Object.values(links.titles).reduce((n, r) => n + Object.keys(r.bad).length, 0),
      service_links: !STREAM_KEY ? 'key not set' : saState.error || (saState.ok ? 'connected' : 'not used yet'), service_links_today: saState.used,
      tv_priority: !tv.on ? 'off: ' + tv.error : tv.error ? 'error: ' + tv.error : tv.cursor ? 'on' : 'starting',
      tv_given: tv.yields, tv_last: tv.last,
      mdblist: meStatus(), mdblist_counts: MDB_KEY ? meCounts() : undefined, aiostreams: aio.state, series_fix: aio.fix, xperience: browse.state, hidden_titles: hiddenList().length, sports: { favourites: sportsPrefs.favs.length, levels: Object.keys(sportsPrefs.levels).length, competitions: sportsPrefs.comps.size }, listings: LISTINGS ? { asked: listState.asked, failed: listState.failed, last: listState.last || undefined } : 'off', positions: positions.size, position_report: posReport || undefined, browse_layout: browse.layout ? { collections: browse.layout.length, folders: browse.layout.reduce((n, c) => n + c.folders.length, 0), at: browse.at } : 'none', played_report: aio.report || undefined,
      viewing_log: { plays: view.plays.length, taps: view.taps.length, from_tvs: view.plays.filter((p) => p.src === 'tv').length },
      tv_watch: !tv.on ? 'off: sign-in details not set' : tvw.error ? 'error: ' + tvw.error : tvw.at ? { watching_now: tvw.views.size, read_at: tvw.at } : 'starting',
      addon: { requests: ad.hits, streams_asked: ad.streams, last_request: ad.last || null, last_stream: ad.lastStream || null },
      channels_noted: tracks.size, with_subtitles: [...tracks.values()].filter((t) => t.subs.length).length,
      with_two_sound_tracks: [...tracks.values()].filter((t) => t.audio.length > 1).length });
  }

  if (p === '/api/tv/home') return json(res, 200, await tvHome(now));

  if (p.startsWith('/addon/')) return adHandle(req, res, p, now);

  // FY_TEST=1 (tests only) lets a request say what time it is, to see another slot.
  const fyNow = process.env.FY_TEST === '1' && +url.searchParams.get('at') ? +url.searchParams.get('at') : now;
  if (p === '/api/foryou') return json(res, 200, await forYou(fyNow, url.searchParams.get('hol') === '1'));
  if (p === '/api/discover/title') {
    const kind = url.searchParams.get('kind') === 'tv' ? 'tv' : 'movie', num = Number(url.searchParams.get('tmdb')) || 0;
    // a negative number is an IMDb number (Browse: the add-on names most titles that way)
    const t = num < 0 ? await titleById(kind, '', 'tt' + String(-num).padStart(7, '0'), now) : await titleById(kind, url.searchParams.get('tmdb'), '', now);
    return t ? json(res, 200, discoverTitle(t, now, 'http://' + (req.headers.host || 'localhost'), Number(url.searchParams.get('v')) || 0)) : json(res, 404, { error: 'not found' });
  }
  if (p === '/api/discover/prog') {
    const c = state.byId.get(url.searchParams.get('ch')), start = parseInt(url.searchParams.get('s'), 10);
    const pr = c && progsFor(c).find((x) => x.s === start);
    if (!pr) return json(res, 404, { error: 'unknown programme' });
    return json(res, 200, await discoverProg(c, pr, now, 'http://' + (req.headers.host || 'localhost'), Number(url.searchParams.get('v')) || 0));
  }
  if (p === '/api/discover/season') {
    const id = parseInt(url.searchParams.get('tmdb'), 10), n = parseInt(url.searchParams.get('n'), 10);
    if (!id || isNaN(n)) return json(res, 404, { error: 'unknown season' });
    const [se, t] = await Promise.all([season(id, n), titleById('tv', id, '', now)]);
    if (!se) return json(res, 404, { error: 'unknown season' });
    const seen = new Set((t && t.mine && t.mine.seen) || []), nx = t && t.mine && t.mine.next, cur = nx && nx.s === n ? nx.e : 0;
    return json(res, 200, { n, episodes: (se.episodes || []).map((e) => ({ n: e.n, name: e.name || 'Episode ' + e.n, desc: e.o || '', still: e.still ? TMDB_IMG + 'w300' + e.still : '',
      foot: [e.rt ? e.rt + ' min' : '', e.air ? new Date(e.air).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : ''].filter(Boolean).join(' \u00b7 '),
      seen: seen.has(n + ':' + e.n), cur: cur === e.n })) });
  }
  // A film's or an episode's sources from the add-on, for the app's own player. Only the app asks (the header). The
  // list carries each source's words and a short name for it, never its address; Play gives the one address it is
  // about to play (the top source, or the one picked from the list by that short name).
  if (p === '/api/discover/sources' || p === '/api/discover/play') {
    if (req.headers['x-home-tv'] !== 'play') return json(res, 403, { error: 'not from Home TV' });
    const kind = url.searchParams.get('kind') === 'tv' ? 'tv' : 'movie';
    const t = await titleById(kind, url.searchParams.get('tmdb'), '', now);
    if (!t) return json(res, 404, { error: 'not found' });
    // a series with no episode named (build 4 of the app): the episode the viewer is on, else the first
    let sn = parseInt(url.searchParams.get('s'), 10), en = parseInt(url.searchParams.get('e'), 10);
    if (kind === 'tv' && !(sn >= 0 && en >= 1)) { const nx = t.mine && t.mine.next; sn = nx && !nx.soon ? nx.s : (((t.seasonList || []).find((x) => x.n > 0) || {}).n || 1); en = nx && !nx.soon ? nx.e : 1; }
    const v = await aioSources(kind, t.imdb, sn, en);
    if (p === '/api/discover/sources') return json(res, 200, { ready: v.ready, error: v.error, via: v.via, s: kind === 'tv' ? sn : 0, e: kind === 'tv' ? en : 0,
      list: v.list.map((x) => ({ id: x.id, text: [x.plain, gb(x.size)].filter(Boolean).join(' \u00b7 ') })) });
    const want = url.searchParams.get('id') || '', top = v.list.find((x) => x.id === want) || v.list[0];
    let name = '', still = '', rt = 0;
    if (kind === 'tv') { try { const se = await season(t.tmdb, sn), ep = se && (se.episodes || []).find((x) => x.n === en); if (ep) { name = ep.name || ''; still = ep.still || ''; rt = ep.rt || 0; } } catch (e) { /* the number is enough */ } }
    const pb = kind === 'tv' ? (t.mine && t.mine.next && t.mine.next.resume && t.mine.next.s === sn && t.mine.next.e === en ? t.mine.pct : 0) : ((t.mine && t.mine.pct) || 0);
    const pe = !pb ? null : me.playback.find((x) => x.kind === kind && ((x.tmdb && x.tmdb === t.tmdb) || (t.imdb && x.imdb === t.imdb)) && (kind !== 'tv' || (x.s === sn && x.e === en)) && x.pct >= 1 && x.pct < 95);
    return json(res, 200, { ready: v.ready, error: v.error, count: v.list.length, via: v.via,
      title: kind === 'tv' ? t.title + ' \u00b7 S' + sn + ' E' + en + (name ? ' \u00b7 ' + name : '') : t.title + (t.year ? ' (' + t.year + ')' : ''),
      poster: still ? TMDB_IMG + 'w300' + still : t.poster ? TMDB_IMG + 'w342' + t.poster : '', runtime: kind === 'tv' ? rt : (t.runtime || 0), pct: pb || 0,
      // where exactly it was stopped in the app's player on any TV (0: not known, use pct), and when that was noted
      pos: pe && pe.pos ? pe.pos : 0, at: pe ? pe.at : 0,
      s: kind === 'tv' ? sn : 0, e: kind === 'tv' ? en : 0, key: kind === 'tv' ? 'hometv:tv:' + t.tmdb + ':' + sn + ':' + en : 'hometv:movie:' + t.tmdb,
      top: top ? { url: top.url, name: top.name, text: [top.plain, gb(top.size)].filter(Boolean).join(' \u00b7 ').slice(0, 300), picked: !!want && top.id === want } : null });
  }
  // The app stopped a film or an episode part-way: where it stopped is kept here and saved on MDBList (agreed 1 Jan 2027).
  // Only the app says so (the header). Under a minute in, or all but finished, is not a place worth keeping.
  // The household's sports list (0.52.0): read it, search for a name to add, change it. Changes need a Home TV header.
  if (p === '/api/sports' && req.method === 'GET') {
    const seen = sportsSeen();
    return json(res, 200, { sports: SPORT_KINDS.map((x) => ({ id: x[0], name: x[1], level: sportsPrefs.levels[x[0]] || '', seen: seen[x[0]] || 0,
      comps: COMPS.filter((c) => c.sport === x[0]).map((c) => ({ id: c.id, name: c.name, big: c.big, on: sportsPrefs.comps.has(c.id) })) })), favs: sportsPrefs.favs });
  }
  // What the list makes of one title (and, optionally, its description and channel name): for tuning, and for the tests.
  if (p === '/api/sports/why') {
    const t = url.searchParams.get('t') || '', d = url.searchParams.get('d') || '', chn = url.searchParams.get('ch') || '', v = sportVerdict(t, d, [{ id: '', name: chn, num: null }]);
    const sp = sportOf(t, d, chn), comp = compOf(sp, t, d);
    return json(res, 200, { title: t, sport: sp, sport_name: SPORT_NAME[sp] || '', competition: comp ? comp.c.name : '', competition_id: comp ? comp.c.id : '', in_title: comp ? comp.inTitle : false,
      big: bigSport(t, comp), level: sportsPrefs.levels[sp] || '', offered: !!(v && v.wanted), left_out: !v, because: v ? v.by || (v.wanted ? (v.level === 'always' ? 'the sport is set to always' : 'a big event') : 'no setting') : 'the sport\'s level' });
  }
  if (p === '/api/sports/search') return json(res, 200, { q: url.searchParams.get('q') || '', list: await sportsSearch(url.searchParams.get('q')) });
  if (p === '/api/sports' && req.method === 'POST') {
    if (['sports', 'play'].indexOf(req.headers['x-home-tv']) < 0) return json(res, 403, { error: 'not from Home TV' });
    let raw = '';
    for await (const chunk of req) { raw += chunk; if (raw.length > 6000) return json(res, 413, { error: 'too long' }); }
    let b = {};
    try { b = JSON.parse(raw); } catch (e) { return json(res, 400, { error: 'bad request' }); }
    const at = sportsPrefs.favs.findIndex((f) => f.id === String((b.fav && b.fav.id) || b.id || ''));
    if (b.act === 'level') {
      if (!SPORT_NAME[b.sport] || ['always', 'big', 'never', ''].indexOf(b.level) < 0) return json(res, 400, { error: 'bad request' });
      if (b.level) sportsPrefs.levels[b.sport] = b.level; else delete sportsPrefs.levels[b.sport];
    } else if (b.act === 'comp') {                      // follow one competition of a sport, or stop
      if (!COMP_BY.has(String(b.id || ''))) return json(res, 400, { error: 'bad request' });
      if (b.on === false) sportsPrefs.comps.delete(String(b.id)); else sportsPrefs.comps.add(String(b.id));
    } else if (b.act === 'add') {
      const f = cleanFav(b.fav, now);
      if (!f) return json(res, 400, { error: 'bad request' });
      if (at < 0 && sportsPrefs.favs.length >= 200) return json(res, 400, { error: 'too many favourites' });
      if (at >= 0) sportsPrefs.favs[at] = f; else sportsPrefs.favs.unshift(f);
    } else if (b.act === 'remove') {
      if (at < 0) return json(res, 404, { error: 'not a favourite' });
      sportsPrefs.favs.splice(at, 1);
    } else if (b.act === 'set') {                       // its names, or always / big events only
      if (at < 0) return json(res, 404, { error: 'not a favourite' });
      const f = cleanFav(Object.assign({}, sportsPrefs.favs[at], b.words ? { words: b.words } : {}, b.level ? { level: b.level } : {}), now);
      if (!f) return json(res, 400, { error: 'a favourite needs at least one name' });
      sportsPrefs.favs[at] = f;
    } else return json(res, 400, { error: 'bad request' });
    const kept = saveSports();
    fy.at = 0;
    log('sports list changed: ' + b.act + ' ' + (b.sport || (b.fav && b.fav.name) || b.id || ''));
    return json(res, 200, { ok: true, kept, levels: sportsPrefs.levels, comps: [...sportsPrefs.comps], favs: sportsPrefs.favs });
  }
  // A title taken out of one row of Discover, or put back (0.51.0). Only the app says so (the header). Kept on the NAS.
  if (p === '/api/discover/hidden') return json(res, 200, { rows: HIDE_ROWS, list: hiddenList() });
  if (p === '/api/discover/hide' && req.method === 'POST') {
    if (req.headers['x-home-tv'] !== 'play') return json(res, 403, { error: 'not from Home TV' });
    let raw = '';
    for await (const chunk of req) { raw += chunk; if (raw.length > 2000) return json(res, 413, { error: 'too long' }); }
    let b = {};
    try { b = JSON.parse(raw); } catch (e) { return json(res, 400, { error: 'bad request' }); }
    const row = String(b.row || ''), t = String(b.t || '').replace(/\s+/g, ' ').trim().slice(0, 200), k = norm(t);
    if (!HIDE_ROWS[row] || k.length < 2) return json(res, 400, { error: 'bad request' });
    if (!hidden.has(row)) hidden.set(row, new Map());
    const m = hidden.get(row), was = m.has(k);
    if (b.hide === false) m.delete(k);
    else { if (!was && m.size >= 300) return json(res, 400, { error: 'too many hidden in this row' }); if (!was) m.set(k, { t, at: now }); }
    const kept = saveHidden();
    fy.at = 0;                                  // the rows are worked out again on the next ask
    log((b.hide === false ? 'put back in ' : 'hidden from ') + HIDE_ROWS[row] + ': ' + t);
    return json(res, 200, { ok: true, kept, row, name: HIDE_ROWS[row], t, hidden: m.has(k), count: hiddenList().length });
  }
  if (p === '/api/discover/progress' && req.method === 'POST') {
    if (req.headers['x-home-tv'] !== 'play') return json(res, 403, { error: 'not from Home TV' });
    let raw = '';
    for await (const chunk of req) { raw += chunk; if (raw.length > 2000) return json(res, 413, { error: 'too long' }); }
    let b = {};
    try { b = JSON.parse(raw); } catch (e) { return json(res, 400, { error: 'bad request' }); }
    const kind = b.kind === 'tv' ? 'tv' : 'movie', sn = Number(b.s), en = Number(b.e), pos = Math.round(Number(b.pos)), dur = Math.round(Number(b.dur));
    if (!(Number(b.tmdb) > 0) || (kind === 'tv' && !(sn >= 0 && en >= 1)) || !(pos >= 0) || !(dur > 0) || pos > dur) return json(res, 400, { error: 'bad request' });
    if (pos < 60000 || pos < dur * 0.01 || pos >= dur * 0.95) return json(res, 200, { ok: true, kept: false, sent: false, error: '' });
    const t = await titleById(kind, Number(b.tmdb), '', now);
    if (!t) return json(res, 404, { error: 'unknown title' });
    let name = '';
    if (kind === 'tv') { try { const se = await season(t.tmdb, sn), ep = se && (se.episodes || []).find((x) => x.n === en); if (ep) name = ep.name || ''; } catch (e) { /* the number is enough */ } }
    const r = await keepPosition(kind, t, sn, en, name, pos, dur);
    posReport = { at: now, what: t.title + (kind === 'tv' ? ' S' + sn + ' E' + en : ''), pct: r.pct, sent: r.sent, error: r.error, answer: r.answer };
    return json(res, 200, { ok: true, kept: true, pct: r.pct, sent: r.sent, error: r.error });
  }
  // The app played a film or an episode to its end: it is marked watched on the MDBList account (agreed 1 Jan 2027).
  // Only the app says so (the header); one already marked is not sent again. The answer names the episode that follows.
  if (p === '/api/discover/watched' && req.method === 'POST') {
    if (req.headers['x-home-tv'] !== 'play') return json(res, 403, { error: 'not from Home TV' });
    let raw = '';
    for await (const chunk of req) { raw += chunk; if (raw.length > 2000) return json(res, 413, { error: 'too long' }); }
    let b = {};
    try { b = JSON.parse(raw); } catch (e) { return json(res, 400, { error: 'bad request' }); }
    const kind = b.kind === 'tv' ? 'tv' : 'movie', sn = Number(b.s), en = Number(b.e);
    if (!(Number(b.tmdb) > 0) || (kind === 'tv' && !(sn >= 0 && en >= 1))) return json(res, 400, { error: 'bad request' });
    const t = await titleById(kind, Number(b.tmdb), '', now);
    if (!t) return json(res, 404, { error: 'unknown title' });
    const out = { ok: true, sent: false, confirmed: false, error: '', next: null };
    try {
      if (kind === 'movie') {
        if (!(t.mine && t.mine.at)) { const r = await markTitle('watched', true, 'movie', { id: t.tmdb, imdb: t.imdb, title: t.title, year: t.year, poster: t.poster, backdrop: t.backdrop, overview: t.overview, genres: t.genres }); out.sent = true; out.confirmed = !!r.confirmed; }
      } else if (!((t.mine && t.mine.seen) || []).includes(sn + ':' + en)) {
        const r = await markEpisode({ id: t.tmdb, imdb: t.imdb, title: t.title, year: t.year }, sn, en); out.sent = true; out.confirmed = !!r.confirmed;
      }
    } catch (e) { out.ok = false; out.error = e.message || 'could not be changed'; }
    if (out.ok) dropPosition(kind, t.tmdb, sn, en);
    if (kind === 'tv') out.next = await episodeAfter(t.tmdb, sn, en, now);
    aio.report = { at: now, what: t.title + (kind === 'tv' ? ' S' + sn + ' E' + en : ''), sent: out.sent, confirmed: out.confirmed, error: out.error };
    return json(res, 200, out);
  }
  if (p === '/api/discover') return json(res, 200, discoverRows(await forYou(fyNow, url.searchParams.get('hol') === '1'), fyNow, 'http://' + (req.headers.host || 'localhost'), (url.searchParams.get('watching') || '').slice(0, 120)));
  if (p === '/api/fy/tap' && req.method === 'POST') {
    let raw = '';
    for await (const chunk of req) { raw += chunk; if (raw.length > 2000) return json(res, 413, { error: 'too long' }); }
    let b = {};
    try { b = JSON.parse(raw); } catch (e) { return json(res, 400, { error: 'bad request' }); }
    logTap(b.k, b.t, b.why, now);
    return json(res, 200, { ok: true });
  }
  // A read-only look at what MDBList's API answers for its lists: used to learn the API, never to change anything.
  // Only list paths, only GET, only from Home TV's own pages (the header), and the answer is cut down to its outline.
  if (p === '/api/mdb/probe') {
    if (req.headers['x-home-tv'] !== 'probe') return json(res, 403, { error: 'not from Home TV' });
    if (!MDB_KEY) return json(res, 400, { error: 'key not set' });
    const pp = url.searchParams.get('path') || '';
    if (!/^\/(lists|franchises|franchise|justwatch|catalog)(\/[\w.@~-]+){0,5}\/?$/.test(pp) || /(^|\/)\.+(\/|$)/.test(pp)) return json(res, 400, { error: 'path not allowed' });
    const u = new URL(MDB + pp);
    for (const [k, v] of new URLSearchParams(url.searchParams.get('q') || '')) if (k.toLowerCase() !== 'apikey') u.searchParams.set(k, v);
    u.searchParams.set('apikey', MDB_KEY);
    let r, text = '';
    try { r = await fetch(u, { headers: { Accept: 'application/json', 'User-Agent': UA }, signal: AbortSignal.timeout(15000) }); text = await r.text(); }
    catch (e) { return json(res, 200, { status: 0, error: e.message }); }
    let body = null;
    try { body = JSON.parse(text); } catch (e) { /* not JSON */ }
    const depth = Math.min(4, +url.searchParams.get('depth') || 3), take = Math.min(60, +url.searchParams.get('take') || 3);
    const outline = (v, d) => {
      if (v === null || typeof v !== 'object') return typeof v === 'string' ? v.slice(0, 70) : v;
      if (Array.isArray(v)) return { _list: v.length, first: d > 0 ? v.slice(0, take).map((x) => outline(x, d - 1)) : undefined };
      if (d <= 0) return '{' + Object.keys(v).length + ' keys}';
      const o = {};
      for (const [k, x] of Object.entries(v).slice(0, 40)) o[k] = outline(x, d - 1);
      return o;
    };
    return json(res, 200, { status: r.status, bytes: text.length, body: body === null ? text.slice(0, 200) : outline(body, depth) });
  }
  if (p === '/api/lists/survey') {
    if (url.searchParams.get('refresh') === '1' && req.headers['x-home-tv'] === 'lists' && !lists.busy) refreshLists(url.searchParams.get('force') === '1');
    const state = { on: LISTS_ON && !!MDB_KEY, busy: lists.busy, step: lists.step, done: lists.done, total: lists.total, requests: lists.requests, slowed: lists.slowed, failed: lists.failed, first_failure: lists.firstFail || undefined, not_found: Object.keys(lists.missing).length, error: lists.error, read_at: lists.at || null, allowance: lists.quota };
    if (!lists.cat.size || lists.busy) return json(res, 200, { state });
    const r = scoreLists(now), part = url.searchParams.get('part');
    return json(res, 200, Object.assign({ state }, part ? { [part]: r[part], counts: r.counts } : r));
  }
  if (p === '/api/fy/debug') {
    if (fyNow !== now) fy.at = 0;
    await forYou(fyNow, url.searchParams.get('hol') === '1');
    const share = (key) => { const o = habit.by.get(key), out = {}; if (o && o.n) for (const part of Object.keys(PRIOR)) out[part] = Math.round(100 * (o.p[part] || 0) / o.n); return out; };
    const days = (key) => { const o = habit.by.get(key), out = {}; if (o && o.n) for (const [k, v] of Object.entries(o.pd)) { const d = k.split('|')[1]; out[d] = Math.round(((out[d] || 0) + 100 * v / o.n) * 10) / 10; } return out; };
    const q = url.searchParams, extra = {};
    if (process.env.FY_TEST === '1' && q.get('film')) extra.film_out = await filmOut(Number(q.get('film')) || 0, q.get('date') || '', fyNow);
    if (process.env.FY_TEST === '1' && q.get('same')) extra.same_event = sameEvent(q.get('same'), q.get('as') || '');
    if (process.env.FY_TEST === '1' && q.get('racing')) extra.racing_left_out = dullRacing(q.get('racing'), { name: q.get('chan') || '' }, q.get('desc') || '');
    return json(res, 200, Object.assign(extra, { habits: { events_used: habit.events, bulk_ignored: habit.bulk, on_demand_by_part_pct: share('*od'), live_by_part_pct: share('*live'), on_demand_by_day_pct: days('*od'), titles: habit.by.size },
      log: { plays: view.plays.length, taps: view.taps.length, first: view.plays.length ? view.plays[0].at : null }, aff: url.searchParams.get('title') ? affinity('t|' + norm(url.searchParams.get('title')), slotOf(fyNow, url.searchParams.get('hol') === '1')) : undefined, bank_holidays: bank.days.size, seeds: FY_SEEDS, sport: FY_SPORT }, fy.debug || {}));
  }
  if (p === '/go/catch') {
    const c = state.byId.get(url.searchParams.get('ch')), start = parseInt(url.searchParams.get('s'), 10);
    const pr = c && progsFor(c).find((x) => x.s === start), back = '/#/prog/' + encodeURIComponent(url.searchParams.get('ch') || '') + '/' + (start || 0);
    const hit = pr ? await catchLink(c, pr) : null;
    res.writeHead(302, { Location: (hit && hit.url) || back, 'Cache-Control': 'no-store' });
    return res.end();
  }
  if (p === '/go') {
    const kind = url.searchParams.get('kind') === 'tv' ? 'tv' : 'movie', svc = String(url.searchParams.get('svc') || '').toLowerCase();
    const id = Number(url.searchParams.get('tmdb')) || 0;
    const t = id ? await cached(kind + '|' + id + '|w4', async () => {
      const d = kind === 'movie'
        ? await tmdbGet('/movie/' + id + '?language=en-GB&append_to_response=credits,release_dates,watch/providers,external_ids')
        : await tmdbGet('/tv/' + id + '?language=en-GB&append_to_response=aggregate_credits,content_ratings,watch/providers,external_ids');
      if (!d) return d;
      return kind === 'movie' ? shapeMovie(d) : shapeTv(d);
    }) : null;
    if (!t) return json(res, 404, { error: 'not found' });
    let to = (t.watch && t.watch.link) || '';
    try {
      const ways = await waysFor(t, { t: t.title, s: 0, e: 0, st: '', d: '' }, [], '', null, null);
      const hit = (ways.list || []).find((x) => !x.ep && x.name.toLowerCase() === svc) || (ways.list || []).find((x) => !x.ep && x.name.toLowerCase().indexOf(svc) === 0);
      if (hit && /^https:\/\//.test(hit.url)) to = hit.url;
    } catch (e) { log('go: link lookup failed:', e.message); }
    if (!/^https:\/\//.test(to)) return json(res, 404, { error: 'no link' });
    res.writeHead(302, { Location: to, 'Cache-Control': 'no-store' });
    return res.end();
  }
  // "On TV" for a list of titles: each showing is checked against TMDB (a film of the same name is not it). Capped in time;
  // a title not checked in time gets no mark.
  const tvMarks = async (list) => {
    const out = new Map(), todo = list.filter((x) => showingsFor(x.title, x.kind, now).length);
    await Promise.race([pool(todo, 6, async (x) => { try { const tv = await onTvFor(x, x.kind, now); if (tv) out.set(x.kind + '|' + x.tmdb, tv); } catch (e) { /* no mark */ } }), new Promise((r) => setTimeout(r, 6000))]);
    return out;
  };
  if (p === '/api/find') {
    // Any film or series, on TV or not, from TMDB. The guide search stays at /api/search.
    const raw = String(url.searchParams.get('q') || '').trim().slice(0, 80), q = norm(raw);
    if (!TMDB_KEY || q.length < 2) return json(res, 200, { now, img: TMDB_IMG, off: !TMDB_KEY, list: [] });
    const found = await cached('findany|' + q, async () => {
      const d = await tmdbGet('/search/multi?language=en-GB&region=GB&include_adult=false&query=' + encodeURIComponent(raw));
      if (d === undefined) return undefined;
      return ((d && d.results) || []).filter((x) => x.media_type === 'movie' || x.media_type === 'tv').slice(0, 20).map((x) => ({ kind: x.media_type, tmdb: x.id, title: String(x.title || x.name || ''),
        year: Number(yearOf(x.release_date || x.first_air_date)) || 0, poster: x.poster_path || '', desc: String(x.overview || ''), rating: x.vote_count > 20 ? Math.round(x.vote_average * 10) / 10 : 0, votes: x.vote_count || 0 }));
    }, 86400000);
    const seenF = new Set(me.films.map((x) => x.tmdb).filter(Boolean)), seenS = new Set(me.shows.map((x) => x.tmdb).filter(Boolean)), wl = new Set(me.watchlist.map((x) => x.kind + '|' + x.tmdb));
    const marks = await tvMarks(found || []);
    return json(res, 200, { now, img: TMDB_IMG, list: (found || []).map((x) => Object.assign({}, x, { seen: (x.kind === 'tv' ? seenS : seenF).has(x.tmdb), listed: wl.has(x.kind + '|' + x.tmdb),
      tv: marks.get(x.kind + '|' + x.tmdb) || null })) });
  }
  if (p === '/api/person' || p === '/api/discover/person') {
    const id = Number(url.searchParams.get('id')) || 0;
    if (!TMDB_KEY || !id) return json(res, 404, { error: 'not found' });
    const d = await personData(id, now, tvMarks);
    if (!d) return json(res, d === null ? 404 : 502, { error: d === null ? 'not found' : 'TMDB could not be reached' });
    return json(res, 200, p === '/api/person' ? d : discoverPerson(d));
  }
  if (p === '/api/title') {
    const kind = url.searchParams.get('kind') === 'tv' ? 'tv' : 'movie';
    const t = await titleById(kind, url.searchParams.get('tmdb'), url.searchParams.get('imdb') || '', now);
    return t ? json(res, 200, Object.assign({ img: TMDB_IMG }, t)) : json(res, 404, { error: 'not found' });
  }
  if (p === '/api/me/mark' && req.method === 'POST') {
    // only from Home TV's own pages: another website cannot set this header
    if (req.headers['x-home-tv'] !== 'mark') return json(res, 403, { error: 'not from Home TV' });
    let raw = '';
    for await (const chunk of req) { raw += chunk; if (raw.length > 2000) return json(res, 413, { error: 'too long' }); }
    let b = {};
    try { b = JSON.parse(raw); } catch (e) { return json(res, 400, { error: 'bad request' }); }
    const what = b.what === 'watched' ? 'watched' : b.what === 'watchlist' ? 'watchlist' : '', mt = b.kind === 'tv' ? 'tv' : 'movie';
    if (!what || typeof b.on !== 'boolean' || !(Number(b.tmdb) > 0)) return json(res, 400, { error: 'bad request' });
    const t = await titleById(mt, Number(b.tmdb), '', now);
    if (!t) return json(res, 404, { error: 'unknown title' });
    try { return json(res, 200, await markTitle(what, b.on, mt, { id: t.tmdb, imdb: t.imdb, title: t.title, year: t.year, poster: t.poster, backdrop: t.backdrop, overview: t.overview, genres: t.genres })); }
    catch (e) { return json(res, e.code || 502, { error: e.message || 'could not be changed' }); }
  }
  if (p === '/api/me') {
    if (url.searchParams.get('refresh') === '1' && now - me.at > 20000) await refreshMe();
    return json(res, 200, { status: meStatus(), user: me.user, read_at: me.at || null, counts: meCounts(), lists: me.lists.map((x) => ({ name: x.name, count: x.count, kind: x.kind, dynamic: x.dynamic })),
      first_watched: Math.min(...me.films.map((f) => f.at || Infinity), ...me.shows.map((x) => Math.min(...Object.values(x.eps || {}), x.last || Infinity)), Infinity) === Infinity ? null
        : Math.min(...me.films.map((f) => f.at || Infinity), ...me.shows.map((x) => Math.min(...Object.values(x.eps || {}), x.last || Infinity))),
      last_watched: Math.max(0, ...me.films.map((f) => f.at || 0), ...me.shows.map((x) => x.last || 0)) || null,
      shape: url.searchParams.get('debug') === '1' ? me.shape : undefined });
  }

  if (p === '/api/channels') {
    return json(res, 200, { now, channels: state.channels.map((c) => {
      const nn = nowNext(c, now);
      return { id: c.id, num: c.num, name: c.name, group: c.group, sub: c.sub || '', empty: !!c.empty, logo: !!c.logo, img: artFor(nn.cur),
        now: brief(nn.cur), next: brief(nn.next) };
    }) });
  }

  if (p === '/api/guide') {
    const start = parseInt(url.searchParams.get('start'), 10) || now;
    const hours = Math.min(parseFloat(url.searchParams.get('hours')) || 6, 24);
    const end = start + hours * 3600000;
    const grp = url.searchParams.get('group');   // the TV guide asks for one group at a time
    return json(res, 200, { start, end, from: state.from || null, to: state.horizon || null, channels: state.channels.filter((c) => grp === null || c.group === grp).map((c) => ({ id: c.id,
      progs: progsFor(c).filter((x) => x.e > start && x.s < end).map(brief) })) });
  }

  let m = /^\/api\/channel\/([\w-]+)$/.exec(p);
  if (m) {
    const c = state.byId.get(m[1]);
    if (!c) return json(res, 404, { error: 'unknown channel' });
    const list = progsFor(c).filter((x) => x.e > now && x.s < now + 24 * 3600000);
    const want = parseInt(url.searchParams.get('s'), 10);   // one programme at any time, for the Guide's sheet (past, or more than a day ahead)
    return json(res, 200, { now, id: c.id, num: c.num, name: c.name, group: c.group, logo: !!c.logo, progs: list, prog: (want && progsFor(c).find((x) => x.s === want)) || null });
  }

  if (p === '/api/update' && req.method === 'GET') {
    const u = await latestVersion();
    return json(res, 200, { version: VERSION, latest: u.latest || null, newer: !!u.latest && newer(u.latest, VERSION), playing: sessions.size, boot: BOOT, error: u.error || '' });
  }
  if (p === '/api/update' && req.method === 'POST') {
    // only from Home TV's own pages: another website cannot set this header
    if (req.headers['x-home-tv'] !== 'update') return json(res, 403, { error: 'not from Home TV' });
    if (sessions.size && url.searchParams.get('force') !== '1') return json(res, 409, { error: 'playing', playing: sessions.size });
    log('restarting to update, asked from', req.socket.remoteAddress);
    json(res, 200, { ok: true, boot: BOOT });
    setTimeout(shutdown, 400);
    return;
  }
  if (p === '/api/link' && req.method === 'POST') {
    let raw = '';
    for await (const chunk of req) { raw += chunk; if (raw.length > 4000) return json(res, 413, { error: 'too long' }); }
    let body = {};
    try { body = JSON.parse(raw); } catch (e) { return json(res, 400, { error: 'bad request' }); }
    const c = state.byId.get(String(body.ch));
    const pr = c && progsFor(c).find((x) => x.s === +body.s);
    if (!pr) return json(res, 404, { error: 'unknown programme' });
    const r = saveVerdict(await lookup(pr, c), pr, parseEp(pr.ep), body || {});
    return json(res, r.error ? 400 : 200, r);
  }

  if (p === '/api/programme') {
    const c = state.byId.get(url.searchParams.get('ch'));
    const start = parseInt(url.searchParams.get('s'), 10);
    const pr = c && progsFor(c).find((x) => x.s === start);
    if (!pr) return json(res, 404, { error: 'unknown programme' });
    const t = await lookup(pr, c);
    const dbg = url.searchParams.get('debug') ? {} : null;   // how the links were found: counts and names only
    const ep = parseEp(pr.ep);
    const shows = (titles.get(norm(pr.t)) || []).filter((x) => x.p.e > now && !(x.c === c && x.p === pr))
      .sort((a, b) => a.p.s - b.p.s).slice(0, 40)
      .map((x) => ({ ch: x.c.id, num: x.c.num, name: x.c.name, s: x.p.s, e: x.p.e, ep: x.p.ep || '', st: x.p.st || '' }));
    const shown = (titles.get(norm(pr.t)) || []).filter((x) => x.p.e <= now && !(x.c === c && x.p === pr))
      .sort((a, b) => b.p.s - a.p.s).slice(0, 20)
      .map((x) => ({ ch: x.c.id, num: x.c.num, name: x.c.name, s: x.p.s, e: x.p.e, ep: x.p.ep || '', st: x.p.st || '' }));
    const mine = t ? await mineFor(t.kind, t, now) : null;
    let eps = null;      // the series of this showing; with no episode in the guide, the series the viewer is on
    if (t && t.kind === 'tv') eps = await season(t.id, ep ? ep.s : mine && mine.next ? mine.next.s : (t.seasons[0] || { n: 1 }).n);
    return json(res, 200, { now, img: TMDB_IMG, channel: { id: c.id, num: c.num, name: c.name }, prog: pr,
      ep, tmdb: t, mine, trailer: t ? await trailerFor(t.kind, t.id) : '', ways: await waysFor(t, pr, [c.name].concat(shows.map((x) => x.name)), eps && ep ? ((eps.episodes || []).find((x) => x.n === ep.e) || {}).name : '', dbg, ep), waysDebug: dbg || undefined, season: eps, showings: shows, shown, past: pr.e <= now, tmdbStatus: !TMDB_KEY ? 'key not set' : tmdbState.error || 'ok' });
  }

  // Programmes anywhere in the guide whose title contains the words asked for. One row per
  // title: its next showing, and how many showings there are in all.
  if (p === '/api/search') {
    const q = norm(url.searchParams.get('q') || '');
    if (q.length < 2) return json(res, 200, { now, total: 0, progs: [] });
    const out = guideSearch(q, now);
    return json(res, 200, { now, total: out.length, progs: out.slice(0, 40) });
  }
  // Browse (0.48.0, build 9). The layout is handed over by a request carrying Home TV's own header; nothing else writes it.
  if (p === '/api/browse/layout' && req.method === 'POST') {
    if (req.headers['x-home-tv'] !== 'browse') return json(res, 403, { error: 'not from Home TV' });
    let raw = '';
    for await (const chunk of req) { raw += chunk; if (raw.length > 600000) return json(res, 413, { error: 'too long' }); }
    let b = null;
    try { b = JSON.parse(raw); } catch (e) { return json(res, 400, { error: 'bad request' }); }
    const lay = browseLayoutFrom(b);
    if (!lay) return json(res, 400, { error: 'no collections in it' });
    browse.layout = lay; browse.at = new Date(now).toISOString();
    try { fs.writeFileSync(BROWSE_FILE + '.tmp', JSON.stringify({ v: 1, at: browse.at, collections: lay })); fs.renameSync(BROWSE_FILE + '.tmp', BROWSE_FILE); }
    catch (e) { return json(res, 500, { error: 'could not be kept: ' + e.message }); }
    log('browse: layout kept,', lay.length, 'collections,', lay.reduce((n, c) => n + c.folders.length, 0), 'folders');
    return json(res, 200, { ok: true, at: browse.at, collections: lay.length, folders: lay.reduce((n, c) => n + c.folders.length, 0), sources: lay.reduce((n, c) => n + c.folders.reduce((m, f) => m + f.sources.length, 0), 0) });
  }
  // The collections and their folders, ready to draw: each folder's name, its cover, and how many rows it has.
  if (p === '/api/discover/browse') {
    const lay = browse.layout || [];
    return json(res, 200, { ready: !!XP_URL, have: lay.length > 0, at: browse.at, state: browse.state,
      collections: lay.map((c, i) => ({ c: i, title: c.title, folders: c.folders.map((f, k) => ({ f: k, title: f.title, cover: f.cover, logo: f.logo, hero: f.hero, rows: f.sources.length })) })) });
  }
  // One folder: its name and pictures, and its rows by name. A row's name is the catalogue's own, without the folder's
  // name at its front; where a film row and a series row share a name, each says which it is.
  if (p === '/api/discover/folder') {
    const c = (browse.layout || [])[Number(url.searchParams.get('c'))], f = c && c.folders[Number(url.searchParams.get('f'))];
    if (!f) return json(res, 404, { error: 'unknown folder' });
    const names = await xpNames(), esc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const base = f.sources.map((x) => (names.get(x.type + '|' + x.id) || '').replace(new RegExp('^' + esc(f.title) + '\\s*[-:\u2013]\\s*', 'i'), '').trim() || f.title);
    return json(res, 200, { title: f.title, collection: c.title, hero: f.hero, logo: f.logo, ready: !!XP_URL,
      rows: f.sources.map((x, i) => ({ r: i, title: base[i] + (base.filter((n) => n === base[i]).length > 1 ? ' \u00b7 ' + (x.type === 'series' ? 'Series' : 'Films') : '') })) });
  }
  // One row of a folder: the catalogue's titles, each with what the hero says about it and the number the app opens it by.
  if (p === '/api/discover/row') {
    const c = (browse.layout || [])[Number(url.searchParams.get('c'))], f = c && c.folders[Number(url.searchParams.get('f'))], x = f && f.sources[Number(url.searchParams.get('r'))];
    if (!x) return json(res, 404, { error: 'unknown row' });
    if (!XP_URL) return json(res, 200, { ready: false, error: 'address not set', items: [] });
    const list = await xpCatalog(x.type, x.id);
    if (!list) return json(res, 200, { ready: true, error: 'the add-on could not be read', items: [] });
    const seenF = new Set(me.films.map((y) => y.imdb).filter(Boolean)), seenS = new Set(me.shows.map((y) => y.imdb).filter(Boolean));
    return json(res, 200, { ready: true, error: '', items: list.map((y) => ({ kind: y.kind, num: browseNum(y), title: y.title, poster: y.poster, back: y.back,
      meta: [y.kind === 'tv' ? 'Series' : 'Film', y.year, y.rating ? 'IMDb ' + y.rating : '', y.genres.join(', ')].filter(Boolean), desc: y.desc, seen: !!y.imdb && (y.kind === 'tv' ? seenS : seenF).has(y.imdb) })) });
  }
  // The app's own search (0.47.0, build 8): one answer ready to draw, in three parts. What is in the guide (on now
  // first, then coming, then shown in the days kept); any film or series, on TV or not; and people. From the guide and
  // one question to TMDB, kept for a day.
  if (p === '/api/discover/search') {
    const raw = String(url.searchParams.get('q') || '').trim().slice(0, 80), q = norm(raw);
    if (q.length < 2) return json(res, 200, { q: raw, tv: [], titles: [], people: [] });
    const lab = (x) => (x.num == null ? '' : x.num + ' ') + x.name;
    const day0 = (t) => { const x = new Date(t); return new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(); };
    const dayName = (t) => { const n = Math.round((day0(t) - day0(now)) / 86400000); return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n === -1 ? 'Yesterday' : new Date(t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }); };
    const tv = guideSearch(q, now).slice(0, 24).map((x) => ({ title: x.t, img: x.img || '', ch: String(x.ch), s: x.s, on: x.on,
      sub: (x.on ? 'On now' : x.past ? 'Shown ' + dayName(x.s).replace(/^(Today|Yesterday)$/, (w) => w.toLowerCase()) : dayName(x.s) + ' ' + hhmm(x.s)) + ' \u00b7 ' + lab(x) + (x.n > 1 ? ' \u00b7 ' + x.n + ' showings' : '') }));
    let found = null;
    if (TMDB_KEY) found = await cached('findall|' + q, async () => {
      const d = await tmdbGet('/search/multi?language=en-GB&region=GB&include_adult=false&query=' + encodeURIComponent(raw));
      if (d === undefined) return undefined;
      const r = (d && d.results) || [];
      return { titles: r.filter((x) => x.media_type === 'movie' || x.media_type === 'tv').slice(0, 20).map((x) => ({ kind: x.media_type, tmdb: x.id, title: String(x.title || x.name || ''),
          year: Number(yearOf(x.release_date || x.first_air_date)) || 0, poster: x.poster_path || '' })),
        people: r.filter((x) => x.media_type === 'person' && x.name).slice(0, 10).map((x) => ({ id: x.id, name: String(x.name), photo: x.profile_path || '', known: String(x.known_for_department || '') })) };
    }, 86400000);
    const seenF = new Set(me.films.map((x) => x.tmdb).filter(Boolean)), seenS = new Set(me.shows.map((x) => x.tmdb).filter(Boolean));
    return json(res, 200, { q: raw, tv,
      titles: ((found && found.titles) || []).map((x) => ({ kind: x.kind, tmdb: x.tmdb, title: x.title, poster: x.poster ? TMDB_IMG + 'w342' + x.poster : '',
        sub: [x.kind === 'tv' ? 'Series' : 'Film', x.year || ''].filter(Boolean).join(' \u00b7 '), seen: (x.kind === 'tv' ? seenS : seenF).has(x.tmdb) })),
      people: ((found && found.people) || []).map((x) => ({ id: x.id, name: x.name, photo: x.photo ? TMDB_IMG + 'w185' + x.photo : '', sub: /act/i.test(x.known) ? 'Actor' : /direct/i.test(x.known) ? 'Director' : /writ/i.test(x.known) ? 'Writer' : x.known })) });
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
    ended.delete(client);
    // One client watches one channel: joining a new one leaves the old one
    // straight away, so a quick channel change never holds two connections.
    for (const other of [...sessions.values()]) {
      if (other.ch !== c.id && other.viewers.delete(client) && !other.viewers.size) endSession(other, 'viewer changed channel');
    }
    let sess = sessions.get(c.id);
    if (!sess) {
      // A TV has just been given a connection: do not take it straight back.
      const prof = chanProfile.get(c.id);
      if (now < cool.until && (prof === undefined || cool.profiles.has(prof))) {
        return json(res, 503, { error: 'busy', why: 'tv', retry: Math.ceil((cool.until - now) / 1000) + 5 });
      }
      if (sessions.size >= MAX_SESSIONS) return json(res, 503, { error: 'busy', why: 'app', retry: 15, detail: 'too many channels playing through Home TV' });
      sess = startSession(c);
    }
    sess.viewers.set(client, { seen: now, state: 'ok', since: now });
    let r = await sess.ready;
    // refused for want of a connection just after we gave one up: it is about to come free
    for (let go = 0; go < 2 && r.error === 'busy' && r.why === 'limit' && Date.now() - letGoAt < SOON_MS; go++) {
      if (sessions.get(c.id) === sess) endSessionQuiet(sess);
      await new Promise((ok) => setTimeout(ok, AGAIN_MS));
      if (res.destroyed || sessions.has(c.id)) break;      // the viewer has gone, or someone else started it meanwhile
      log('asking again for', c.id, 'after a channel change');
      sess = startSession(c);
      sess.viewers.set(client, { seen: Date.now(), state: 'ok', since: Date.now() });
      r = await sess.ready;
    }
    ended.delete(client);     // the refused tries above are not the end of this viewer's stream
    if (sessions.has(c.id) && sessions.get(c.id) !== sess) {   // started by another viewer while we waited: join it
      sess = sessions.get(c.id); sess.viewers.set(client, { seen: Date.now(), state: 'ok', since: Date.now() }); r = await sess.ready;
    }
    if (r.error) {
      if (sessions.get(c.id) === sess) endSession(sess, r.error === 'busy' ? 'no free connection' : 'did not start');
      ended.delete(client);
      return json(res, 503, { error: r.error, why: r.why || '', retry: 10, detail: r.detail || '' });
    }
    const v = sess.viewers.get(client);
    if (!v) return json(res, 503, { error: 'unavailable', detail: 'stopped before it started' });
    v.seen = Date.now();
    return json(res, 200, { session: sess.sid, url: '/hls/' + sess.sid + '/' + client + '/index.m3u8' });
  }

  if (p === '/api/stop') {
    const sid = url.searchParams.get('s'), client = url.searchParams.get('c');
    for (const sess of [...sessions.values()]) {
      if (sess.sid !== sid) continue;
      sess.viewers.delete(client);
      if (!sess.viewers.size) endSession(sess, 'viewer left');
    }
    ended.delete(client);
    return json(res, 200, { ok: true });
  }

  // The page reports playing, paused, or away (paused and out of sight).
  if (p === '/api/state') {
    const sid = url.searchParams.get('s'), client = url.searchParams.get('c'), st = url.searchParams.get('st');
    const sess = [...sessions.values()].find((s) => s.sid === sid);
    const v = sess && sess.viewers.get(client);
    if (v && (st === 'ok' || st === 'paused' || st === 'away')) {
      // Going out of sight while already paused never buys more time than the pause had left.
      if (v.state !== st) { v.since = st === 'away' && v.state === 'paused' ? Math.min(now, v.since + (PAUSE_MS - AWAY_MS)) : now; v.state = st; }
      v.seen = now;
    }
    return json(res, 200, { ok: !!v });
  }

  // What each channel carried when it was last played here: sound and subtitle tracks.
  if (p === '/api/tracks') {
    return json(res, 200, { channels: [...tracks].map(([id, t]) => { const c = state.byId.get(id); return c && { num: c.num, name: c.name, group: c.group, at: t.at, video: t.video, audio: t.audio, subs: t.subs }; }).filter(Boolean).sort((a, b) => (a.num || 0) - (b.num || 0)) });
  }

  // Why did my stream stop? Also: is it still there?
  if (p === '/api/why') {
    const sid = url.searchParams.get('s'), client = url.searchParams.get('c');
    const sess = [...sessions.values()].find((s) => s.sid === sid);
    const e = ended.get(client);
    return json(res, 200, { alive: !!(sess && sess.viewers.has(client)), why: e ? e.why : null, ago: e ? Math.round((now - e.at) / 1000) : null });
  }

  m = /^\/hls\/([0-9a-f]{16})\/([\w-]{1,40})\/([\w.]+)$/.exec(p);
  if (m) {
    const sess = [...sessions.values()].find((s) => s.sid === m[1]);
    const v = sess && sess.viewers.get(m[2]);
    if (!v) return send(res, 404, 'session ended', 'text/plain');
    v.seen = now;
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

  // pages. /tv is the big-screen version: the same files, drawn for a television and a remote.
  const rel = p === '/' || p === '/tv' || p === '/tvw' ? 'index.html' : p.replace(/^\/+/, '');
  const file = path.join(PUBLIC, rel);
  if (!file.startsWith(PUBLIC + path.sep)) return send(res, 403, 'no', 'text/plain');
  sendFile(res, file);
}

fs.rmSync(WORK, { recursive: true, force: true });
fs.mkdirSync(WORK, { recursive: true });
loadCache();
loadTracks();
loadHistory();
loadMe();
mergePositions(false);
if (MDB_KEY) { refreshMe(); setInterval(refreshMe, ME_REFRESH_MS).unref(); }
if (TMDB_KEY) tmdbGet('/configuration').then(() => log('TMDB:', tmdbState.ok ? 'connected' : tmdbState.error));
refresh();
setInterval(refresh, REFRESH_MS).unref();
http.createServer((req, res) => {
  handle(req, res).catch((err) => { log('error', req.url, err); if (!res.headersSent) json(res, 500, { error: 'server error' }); });
}).listen(PORT, () => log('Home TV', VERSION, 'on port', PORT, 'reading', DISPATCHARR));
function shutdown() {
  for (const s of [...sessions.values()]) endSession(s, 'shutdown');
  if (links.dirty) try { fs.writeFileSync(LINKS_FILE, JSON.stringify({ v: 1, titles: links.titles })); } catch (e) { /* best effort */ }
  for (const v of tvw.views.values()) try { flushView(v, v.last, true); } catch (e) { /* best effort */ }
  saveView();
  if (state.channels.length) { archive(Date.now()); saveHistory(); }
  process.exit(0);
}
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, shutdown);
