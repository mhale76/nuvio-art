/* Home TV, stage 1 front end. No build step: plain JavaScript, one file. */
// Card pictures, used by the phone pages and the TV page.
// A poster-shaped picture is shown whole over a blurred copy of itself, not cropped to the wide card.
window.htvTall = function (im) {
  if (im.classList.contains('piclogo') || im.naturalHeight <= im.naturalWidth * 1.15) return;
  const a = im.parentNode; a.classList.add('pictall'); a.style.setProperty('--pic', 'url("' + im.src.replace(/["\\\n]/g, '') + '")');
};
// A picture that will not load gives way to the channel's logo, or to the plain card.
window.htvFail = function (im) {
  const id = im.dataset.logo;
  if (!id) { im.remove(); return; }
  delete im.dataset.logo; im.classList.add('piclogo'); im.src = '/logo/' + id;
};
window.htvPic = function (u, logoId, esc) {
  if (/^https?:\/\//.test(u || '')) return '<img src="' + esc(u) + '" alt="" loading="lazy" onload="htvTall(this)" onerror="htvFail(this)"' + (logoId ? ' data-logo="' + esc(logoId) + '"' : '') + '>';
  return logoId ? '<img class="piclogo" src="/logo/' + esc(logoId) + '" alt="" loading="lazy" onerror="this.remove()">' : '';
};
(function () {
  'use strict';
  // A TV that opens the normal address goes to the big-screen page. Settings can force it either way
  // on any device ("Big screen layout"), and the TV page's "Phone layout" button turns it off here.
  const TV_UA = /Android TV|GoogleTV|Google TV|SHIELD|BRAVIA|\bAFT[A-Z0-9]{1,6}\b|Smart-?TV|SMART-TV|Tizen|Web0S|webOS|HbbTV|CrKey|\bTV\b/;
  const tvMode = () => { try { const v = JSON.parse(localStorage.getItem('hometv.tvmode')); return v === 'on' || v === 'off' ? v : 'auto'; } catch (e) { return 'auto'; } };
  const wantsTv = () => tvMode() === 'on' || (tvMode() === 'auto' && TV_UA.test(navigator.userAgent));
  // Two big-screen versions for now. The new one is these same pages, driven by a remote (the TV layer further down).
  // The old one is the separate TV page at the end of this file. /tv shows whichever the TV has chosen in Settings
  // (the old one until then); /tvw always shows the new one.
  // A way back that needs no menu: /tv?old opens the old page and makes it this TV's choice again.
  if (location.pathname === '/tv' && /[?&]old\b/.test(location.search)) { try { localStorage.setItem('hometv.tvui', JSON.stringify('classic')); } catch (e) { /* private mode */ } }
  const TVW = location.pathname === '/tvw' || (location.pathname === '/tv' && (() => { try { return JSON.parse(localStorage.getItem('hometv.tvui')) === 'web'; } catch (e) { return false; } })());
  window.htvTvw = TVW;
  if (!TVW) {
    if (location.pathname !== '/tv' && wantsTv()) { location.replace('/tv'); return; }
    if (location.pathname === '/tv') return;   // the old big-screen page, at the end of this file, takes over
  }
  const view = document.getElementById('view');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = {
    get(k, d) { try { const v = localStorage.getItem('hometv.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('hometv.' + k, JSON.stringify(v)); } catch (e) { /* private mode */ } }
  };
  const hm = (t) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const pct = (p, now) => Math.max(0, Math.min(100, ((now - p.s) / (p.e - p.s)) * 100));
  const minsLeft = (p, now) => Math.max(1, Math.round((p.e - now) / 60000));
  const ICON = {
    back: '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M15 5l-7 7 7 7"/></svg>',
    star: '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M12 4l2.5 5.2 5.7.8-4.1 4 1 5.6L12 17l-5.1 2.6 1-5.6-4.1-4 5.7-.8z"/></svg>',
    play: '<svg aria-hidden="true" viewBox="0 0 24 24" class="solid"><path d="M7 4l14 8-14 8z"/></svg>',
    list: '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 6h16M4 12h10M4 18h13"/></svg>',
    full: '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>',
    prev: '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M6 8h12l-3-3M18 16H6l3 3"/></svg>',
    pip: '<svg aria-hidden="true" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="2"/><rect x="12" y="12" width="6" height="4" rx="0.5" fill="currentColor"/></svg>',
    more: '<svg aria-hidden="true" viewBox="0 0 24 24"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg>',
    lock: '<svg aria-hidden="true" viewBox="0 0 24 24"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/></svg>'
  };
  const ACCENTS = [
    { id: 'amber', label: 'Amber', hex: '#FFB703', dark: '#8F4B00' },
    { id: 'sky', label: 'Sky blue', hex: '#4CC9F0', dark: '#0B6384' },
    { id: 'mint', label: 'Mint', hex: '#5EE6A8', dark: '#0B6B45' },
    { id: 'coral', label: 'Coral', hex: '#FF7A70', dark: '#B02A20' },
    { id: 'lilac', label: 'Lilac', hex: '#B9A2FF', dark: '#5B3FC4' },
    { id: 'lime', label: 'Lime', hex: '#C6F24E', dark: '#4F6B00' }
  ];

  const S = { channels: [], all: [], sub: '', now: Date.now(), loaded: false, error: '', group: store.get('group', ''),
    favs: store.get('favs', []), last: store.get('last', ''), play: null };
  let cid = store.get('cid', '');
  if (!cid) { cid = Math.random().toString(36).slice(2, 12); store.set('cid', cid); }

  // ---------- look ----------
  function applyLook() {
    const theme = store.get('theme', TVW ? 'dark' : 'auto');
    const light = theme === 'light' || (theme === 'auto' && window.matchMedia('(prefers-color-scheme: light)').matches);
    const a = ACCENTS.find((x) => x.id === store.get('accent', 'amber')) || ACCENTS[0];
    const r = document.documentElement;
    r.dataset.theme = light ? 'light' : 'dark';
    r.style.setProperty('--acc', a.hex);
    r.style.setProperty('--acc-dark', a.dark);
    r.style.setProperty('--acc-tx', light ? a.dark : a.hex);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = light ? '#F4F5F7' : '#0C0F14';
  }
  window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', applyLook);

  // ---------- data ----------
  async function api(path) {
    const r = await fetch(path);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || 'failed'), { detail: j.detail || '', why: j.why || '', retry: j.retry || 0 });
    return j;
  }
  async function post(path, body) {
    const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'failed');
    return j;
  }
  async function loadChannels() {
    try {
      const j = await api('/api/channels');
      S.all = j.channels; applyHide(); S.now = j.now; S.loaded = true; S.error = '';
    } catch (e) { S.error = 'The channel list could not be loaded. Is the Home TV app running on the NAS?'; }
  }
  // Event channels with nothing on them are left out of every list unless Settings says to show them.
  // S.all is everything, S.channels is what the lists use.
  const hideEmpty = () => store.get('hideempty', '1') !== '0';
  function applyHide() { S.channels = hideEmpty() ? S.all.filter((c) => !c.empty) : S.all; }
  const byId = (id) => S.all.find((c) => c.id === id);
  const groups = () => [...new Set(S.channels.map((c) => c.group).filter(Boolean))];
  // the competitions inside a group (Live Sport), and the one picked, if it is still there
  const subsOf = (g) => (g ? [...new Set(S.channels.filter((c) => c.group === g && c.sub).map((c) => c.sub))] : []);
  const curSub = () => (S.sub && subsOf(S.group).includes(S.sub) ? S.sub : '');
  const shown = () => { const sub = curSub(); return S.group ? S.channels.filter((c) => c.group === S.group && (!sub || c.sub === sub)) : S.channels; };
  const isFav = (id) => S.favs.includes(id);
  function toggleFav(id) {
    S.favs = isFav(id) ? S.favs.filter((x) => x !== id) : S.favs.concat(id);
    store.set('favs', S.favs);
  }

  // ---------- shared pieces ----------
  function chips() {
    const all = '<button class="chip' + (S.group ? '' : ' on') + '" data-group="">All</button>';
    let h = '<div class="chips">' + all + groups().map((g) =>
      '<button class="chip' + (S.group === g ? ' on' : '') + '" data-group="' + esc(g) + '">' + esc(g) + '</button>').join('') + '</div>';
    const subs = subsOf(S.group), sub = curSub();
    if (subs.length > 1) h += '<div class="subs" role="group" aria-label="Competitions">' + '<button class="chip' + (sub ? '' : ' on') + '" data-sub="" aria-pressed="' + !sub + '">All</button>' +
      subs.map((x) => '<button class="chip' + (sub === x ? ' on' : '') + '" data-sub="' + esc(x) + '" aria-pressed="' + (sub === x) + '">' + esc(x) + '</button>').join('') + '</div>';
    // how many empty event channels this view has, and the way to show or hide them
    const pool = S.all.filter((c) => (!S.group || c.group === S.group) && (!sub || c.sub === sub)), empties = pool.filter((c) => c.empty).length;
    if (empties) {
      const ev = S.group && pool.every((c) => c.sub);     // an events group: count what is on
      h += '<div class="hidline">' + (hideEmpty()
        ? '<span>' + (ev ? (pool.length - empties) + ' with events' : empties + ' empty event channel' + (empties === 1 ? '' : 's') + ' hidden') + '</span><button data-empties="0">Show all' + (ev ? ' ' + pool.length : '') + '</button>'
        : '<span>' + (ev ? pool.length + ' channels' : empties + ' empty event channel' + (empties === 1 ? '' : 's') + ' shown') + '</span><button data-empties="1">Hide ' + (ev ? empties + ' empty' : 'them') + '</button>') + '</div>';
    }
    return h;
  }
  // The row of groups keeps its sideways place when the page is redrawn (choosing a group, Earlier
  // and Later, the minute refresh). It goes back to the start when a button on the menu bar is pressed.
  function putChips() { const el = view.querySelector('.chips:not(.dseasons)'); if (el && S.chipX) el.scrollLeft = S.chipX;
    const sb = view.querySelector('.subs'); if (sb && S.subX) sb.scrollLeft = S.subX; }
  function row(c) {
    const p = c.now;
    return '<a class="row" href="#/watch/' + c.id + '"><span class="num">' + esc(c.num == null ? '' : c.num) + '</span>' +
      '<span class="mid"><span class="l"><b>' + esc(c.name) + '</b><span>' + esc(p ? p.t : 'No information') + '</span></span>' +
      (p ? '<span class="bar"><i style="width:' + pct(p, S.now).toFixed(0) + '%"></i></span>' : '') + '</span>' +
      (p ? '<span class="left">' + minsLeft(p, S.now) + ' min left</span>' : '') + '</a>';
  }
  function emptyState() {
    if (S.error) return '<div class="msg">' + esc(S.error) + '</div>';
    if (!S.loaded) return '<div class="msg mu">Loading channels</div>';
    return '';
  }

  // ---------- home ----------
  // Three versions. "Discover" is the one shown. "For you" (built from what has been watched) and the
  // channel list version are chosen in Settings > Home page.
  const homeStyle = () => { const v = store.get('homestyle', TVW ? 'foryou' : 'discover'); return v === 'classic' || v === 'foryou' ? v : 'discover'; };   // a TV starts on For you
  function home() { const s = homeStyle(); if (s === 'classic') homeClassic(); else if (s === 'foryou') homeForYou(); else homeDiscover(); }

  const H = { j: null, at: 0, busy: false, x: {}, y: 0, moved: 0 };
  const TINTS = ['#2B3A67', '#3A2B5E', '#1F4A45', '#5A2E2E', '#4A3F1F', '#233B5C', '#3B2447', '#24384F'];
  const pic = (u, logoId) => window.htvPic(u, logoId, esc);
  const chLabel = (c) => (c.num == null ? '' : c.num + ' ') + c.name;
  function whenText(s) {
    const d = new Date(s), t = new Date(S.now), day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const n = Math.round((day(d) - day(t)) / 86400000);
    return (n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : d.toLocaleDateString('en-GB', { weekday: 'long' })) + ' ' + hm(s);
  }
  // One card. o: href, ext (opens outside the app), img, logo (channel id, used when there is no picture), tag, label, bar (per cent), title, sub.
  const ncard = (o, i) => '<a class="nhcard" href="' + esc(o.href) + '"' + (o.ext ? ' target="_blank" rel="noopener"' : '') + '><span class="nhart" style="background:' + TINTS[i % TINTS.length] + '">' + pic(o.img, o.logo) +
    (o.tag ? '<span class="nhtag">' + esc(o.tag) + '</span>' : '') + (o.label ? '<span class="nhlab">' + esc(o.label) + '</span>' : '') +
    (o.bar != null ? '<i style="width:' + o.bar + '%"></i>' : '') + '</span><b>' + esc(o.title) + '</b><span class="nhsub">' + esc(o.sub) + '</span></a>';
  const nrow = (id, title, cards) => (cards.length ? '<section class="nhrow"><h2>' + esc(title) + '</h2><div class="nhtrack" data-nrow="' + id + '">' + cards.join('') + '</div></section>' : '');
  async function loadDiscover() {
    if (H.busy) return;
    H.busy = true;
    try { H.j = await api('/api/tv/home'); H.at = Date.now(); } catch (e) { /* keep what we have */ }
    H.busy = false;
  }
  function drawDiscover() {
    const j = H.j, now = S.now;
    const date = new Date(now).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
    let h = '<div class="page nhp"><div class="top"><div><div class="mu" style="font-size:13px">' + esc(date) + ', ' + hm(now) + '</div><h1>Home</h1></div></div>';
    h += emptyState();
    if (!j && S.loaded) h += '<div class="msg mu">Finding what is on</div>';
    const chCard = (c, i) => ncard({ href: '#/watch/' + c.id, img: c.img || '', logo: c.logo ? c.id : '', label: chLabel(c), bar: c.now ? pct(c.now, now).toFixed(0) : null,
      title: c.now ? c.now.t : 'No information', sub: c.now ? 'Until ' + hm(c.now.e) : '' }, i);
    const sp = j && j.spot;
    if (sp) {
      const bg = sp.backdrop ? j.img + (window.innerWidth >= 900 ? 'w1280' : 'w780') + sp.backdrop : sp.img;
      h += '<section class="nhspot">' + (/^https?:\/\//.test(bg || '') ? '<img class="nhspotart" src="' + esc(bg) + '" alt="" onerror="this.remove()">' : '') +
        '<div class="nhshade"></div><div class="nhspottext"><div class="nhchips"><span class="nhlive"><i></i>On now</span><span>' + esc(chLabel(sp)) + '</span></div>' +
        '<h2 class="nht">' + esc(sp.t) + '</h2>' +
        '<div class="nhmeta">' + esc(sp.meta.concat(hm(sp.s) + ' to ' + hm(sp.e)).join(' \u00b7 ')) + '</div>' +
        '<div class="nhprog"><span class="nhbar"><i style="width:' + pct(sp, now).toFixed(0) + '%"></i></span><span>' + minsLeft(sp, now) + ' min left</span></div>' +
        (sp.d ? '<p>' + esc(sp.d) + '</p>' : '') +
        '<div class="nhbtns"><a class="nhbtn nhmain" href="#/watch/' + esc(sp.ch) + '">' + ICON.play + 'Watch</a>' +
        '<a class="nhbtn" href="#/prog/' + esc(sp.ch) + '/' + sp.s + '">Details</a></div></div></section>';
    }
    const favs = S.favs.map(byId).filter(Boolean);
    h += nrow('favs', 'Favourites', favs.map((c, i) => chCard(c, i + 1)));
    const recentIds = store.get('recent', []).length ? store.get('recent', []) : (S.last ? [S.last] : []);
    h += nrow('recent', 'Carry on watching', recentIds.map(byId).filter(Boolean).map((c, i) => chCard(c, i + 3)));
    if (j) {
      h += nrow('now', 'On now', j.onNow.map((c, i) => ncard({ href: '#/watch/' + c.id, img: c.img, logo: c.logo ? c.id : '', label: chLabel(c), bar: pct(c, now).toFixed(0), title: c.t, sub: 'Until ' + hm(c.e) }, i)));
      h += nrow('films', 'Films on TV, today and tomorrow', j.films.map((f, i) => ncard({ href: '#/prog/' + f.ch + '/' + f.s, img: f.wide ? j.img + 'w780' + f.wide : f.img, logo: f.logo ? f.ch : '', tag: f.on ? 'On now' : '',
        title: f.t, sub: (f.on ? 'Until ' + hm(f.e) : whenText(f.s)) + ' \u00b7 ' + chLabel(f) }, i + 5)));
      h += nrow('missed', 'Shown this week', (j.missed || []).map((m, i) => ncard({ href: '#/prog/' + m.ch + '/' + m.s, img: m.img, logo: m.logo ? m.ch : '', tag: m.svc,
        title: m.t, sub: dayLabel(m.s) + ', ' + hm(m.s) + ' \u00b7 ' + chLabel(m) }, i + 4)));
      h += nrow('catch', 'Catch up', j.catchup.map((x, i) => ncard({ href: x.url, ext: true, img: x.img, tag: x.name, title: x.t, sub: 'Opens ' + x.name }, i + 2)));
    }
    h += '</div>';
    const x = H.x, y = H.y;
    view.innerHTML = h;
    view.querySelectorAll('[data-nrow]').forEach((el) => { if (x[el.dataset.nrow]) el.scrollLeft = x[el.dataset.nrow]; });
    view.scrollTop = y;
  }
  function homeDiscover() {
    drawDiscover();
    if (Date.now() - H.at > 55000) loadDiscover().then(() => { if (S.page === 'home' && homeStyle() === 'discover') drawDiscover(); });
  }

  // ---------- home, "For you" ----------
  // The third home page. What has been watched comes from MDBList (Nuvio reports to it), read by the app on the NAS.
  // Cards open Nuvio; a title that is also on TV opens its programme page, which has Watch and Nuvio.
  const F = { j: null, at: 0, busy: false, cards: new Map(), picks: [], sel: '', det: new Map(), svc: store.get('fysvc', 'all'), io: null, user: false };
  const personal = () => store.get('personal', '1') !== '0';
  // Rows of the For you page, in order. Any of them can be hidden on this device (Settings, Layout).
  const FY_ROWS = [['live', 'Live now'], ['continue', 'Continue watching'], ['upnext', 'Up next'], ['new', 'New on your services'], ['films', 'Films on TV'], ['catch', 'Catch up'],
    ['soon', 'New episodes coming'], ['recent', 'Watched lately'], ['watchlist', 'Watchlist']];
  const fyOff = () => { const o = {}; store.get('fyoff', '').split(',').filter(Boolean).forEach((k) => { o[k] = 1; }); return o; };
  async function loadForYou() {
    if (F.busy) return;
    F.busy = true;
    try { F.j = await api('/api/foryou' + (store.get('hol', '0') === '1' ? '?hol=1' : '')); F.at = Date.now(); } catch (e) { /* keep what we have */ }
    F.busy = false;
  }
  function agoText(t, now) {
    const d = Math.floor((now - t) / 86400000);
    return d <= 0 ? 'Today' : d === 1 ? 'Yesterday' : d < 7 ? d + ' days ago' : d < 60 ? Math.round(d / 7) + ' weeks ago' : Math.round(d / 30) + ' months ago';
  }
  function fyPic(j, x, still) {
    const u = (p, size) => (/^https?:\/\//.test(p || '') ? p : /^\//.test(p || '') ? j.img + size + p : '');
    return u(still, 'w300') || u(x.backdrop, 'w780') || u(x.poster, 'w342');
  }
  const fyEp = (x) => (x.s != null && x.e != null ? 'S' + x.s + ' E' + x.e : '');
  // The page: a hero at the top, then rows. The hero steps through the picks for now, and shows whichever card
  // is tapped below. A title's main button is always Nuvio; a channel's is Watch live. A second tap on a card
  // follows its own link, which is that main action.
  const fyKey = (row, x) => row + ':' + x.kind + ':' + (x.tmdb || x.imdb || x.title);
  const fyIcon = { play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 4l14 8-14 8z"/></svg>',
    film: '<svg viewBox="0 0 24 24" aria-hidden="true" style="fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9l5 3-5 3z" style="fill:currentColor"/></svg>',
    info: '<svg viewBox="0 0 24 24" aria-hidden="true" style="fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/></svg>',
    prev: '<svg viewBox="0 0 24 24" aria-hidden="true" style="fill:none;stroke:currentColor;stroke-width:2.5;stroke-linecap:round;stroke-linejoin:round"><path d="M15 5l-7 7 7 7"/></svg>',
    next: '<svg viewBox="0 0 24 24" aria-hidden="true" style="fill:none;stroke:currentColor;stroke-width:2.5;stroke-linecap:round;stroke-linejoin:round"><path d="M9 5l7 7-7 7"/></svg>',
    list: '<svg viewBox="0 0 24 24" aria-hidden="true" style="fill:none;stroke:currentColor;stroke-width:2;stroke-linejoin:round"><path d="M7 4h10v16l-5-4-5 4z"/></svg>',
    tick: '<svg viewBox="0 0 24 24" aria-hidden="true" style="fill:none;stroke:currentColor;stroke-width:2.6;stroke-linecap:round;stroke-linejoin:round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
    eye: '<svg viewBox="0 0 24 24" aria-hidden="true" style="fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round"><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="2.8"/></svg>' };
  // What the rating sites say, as short labels: IMDb out of 10, Letterboxd out of 5, the rest out of 100.
  const RATE = { imdb: ['IMDb', ''], tomatoes: ['Tomatoes', '%'], audience: ['Audience', '%'], metacritic: ['Metacritic', ''], letterboxd: ['Letterboxd', ''], trakt: ['Trakt', '%'] };
  const fyRates = (d) => (d && (d.ratings || []).length ? '<div class="nhrate">' + d.ratings.filter((r) => RATE[r.src]).map((r) => '<span class="rt rt-' + r.src + '"><i>' + RATE[r.src][0] + '</i><b>' + r.value + RATE[r.src][1] + '</b></span>').join('') + '</div>' : '');
  // A short message at the foot of the screen, gone in a few seconds.
  function fySay(text) {
    let el = document.getElementById('fysay');
    if (!el) { el = document.createElement('div'); el.id = 'fysay'; el.setAttribute('role', 'status'); document.body.appendChild(el); }
    el.textContent = text; el.classList.add('on');
    clearTimeout(fySay.t); fySay.t = setTimeout(() => el.classList.remove('on'), 3200);
  }
  function fyTv(tv) { return tv.loop ? 'Always on, ' + tv.name : tv.on ? 'On now, ' + (tv.num == null ? '' : tv.num + ' ') + tv.name : whenText(tv.s) + ', ' + (tv.num == null ? '' : tv.num + ' ') + tv.name; }
  // The Nuvio button says what Nuvio itself will offer: its Resume button names the episode the viewer is on.
  function fyNuvioLabel(x, mine, reason) {
    if (x.pct) return fyEp(x) ? 'Resume ' + fyEp(x) : 'Resume in Nuvio';
    if (x.soon) return 'Open in Nuvio';
    if (/^Next episode/.test(reason || '') && fyEp(x)) return 'Resume ' + fyEp(x);
    if (mine && mine.pct) return mine.next && mine.next.resume ? 'Resume S' + mine.next.s + ' E' + mine.next.e : 'Resume in Nuvio';
    if (mine && mine.next && !mine.next.soon) return 'Resume S' + mine.next.s + ' E' + mine.next.e;
    return 'Play in Nuvio';
  }
  // What the hero shows for one registered card.
  function fyHero(o) {
    const j = F.j || { img: '' };
    if (o.ch) {
      const c = o.ch;
      const info = c.s ? { label: 'Programme details', href: '#/prog/' + c.id + '/' + c.s, icon: 'info', text: 'i' } : null;
      if (c.e && c.e <= S.now) return { img: c.img || '', reason: o.reason, where: chLabel(c), title: c.t || 'No information',
        meta: 'Shown ' + dayLabel(c.s).toLowerCase() + ', ' + hm(c.s) + (o.part ? ' \u00b7 you watched ' + o.part.watched + ' of ' + Math.round((c.e - c.s) / 60000) + ' min' : ''), desc: '',
        main: o.svc ? { label: 'Catch up on ' + o.svc.replace(/^BBC /, ''), href: '/go/catch?ch=' + encodeURIComponent(c.id) + '&s=' + c.s, ext: true } : { label: 'Catch up', href: info.href }, src: o.svc ? [info] : [], trailer: '', tap: 'ch:' + c.id };
      if (c.s && c.s > S.now) return { img: c.img || '', reason: o.reason, where: chLabel(c), title: c.t || 'No information', meta: 'Starts ' + hm(c.s) + (c.e ? ' \u00b7 until ' + hm(c.e) : ''), desc: '',
        main: { label: 'Details', href: info.href }, src: [{ label: 'Watch ' + chLabel(c) + ' now', href: '#/watch/' + c.id, img: '/logo/' + c.id, text: c.num == null ? 'TV' : String(c.num) }], trailer: '', tap: 'ch:' + c.id };
      return { img: c.img || '', reason: o.reason, where: chLabel(c), title: c.t || 'No information', meta: c.e ? 'Live \u00b7 until ' + hm(c.e) : 'Live', desc: '',
        main: { label: 'Watch live', href: '#/watch/' + c.id, cls: 'dlive' }, src: info ? [info] : [], trailer: '', tap: 'ch:' + c.id };
    }
    const x = o.x, d = F.det.get(x.kind + '|' + (x.tmdb || x.imdb)) || null, tv = x.tv || (d && d.tv) || null, base = j.img || (d && d.img) || '';
    const u = (p, size) => (/^https?:\/\//.test(p || '') ? p : /^\//.test(p || '') ? base + size + p : '');
    const mins = d && d.runtime ? (d.runtime >= 60 ? Math.floor(d.runtime / 60) + ' h ' + (d.runtime % 60 ? (d.runtime % 60) + ' min' : '') : d.runtime + ' min') : '';
    const seen = d && d.seen ? (x.kind === 'tv' ? d.seen.episodes + ' episodes watched' : 'Seen ' + agoText(d.seen.at, S.now).toLowerCase()) : (x.seen ? 'Seen' : '');
    const meta = [fyEp(x) + (fyEp(x) && x.epTitle ? ' ' + x.epTitle : ''), x.kind === 'tv' ? 'Series' : 'Film', (d && (d.years || d.year)) || x.year || '', d && d.cert, mins.trim(),
      d && (d.ratings || []).length ? (o.rates ? '' : 'IMDb ' + ((d.ratings.find((r) => r.src === 'imdb') || {}).value || d.rating)) : d && d.rating ? 'Rated ' + d.rating : (x.rating ? 'Rated ' + x.rating : ''), d && d.genres && d.genres.slice(0, 2).join(', '), seen].filter(Boolean).join(' \u00b7 ');
    const nuvio = (d && d.nuvio) || x.nuvio;
    // Other places to watch, as round buttons: the channel it is on, then the services that have it.
    const src = [];
    if (tv && tv.on) src.push({ label: 'Watch live on ' + (tv.num == null ? '' : tv.num + ' ') + tv.name, href: '#/watch/' + tv.ch, img: '/logo/' + tv.ch, text: tv.num == null ? 'TV' : String(tv.num), live: true });
    else if (tv) src.push({ label: (tv.loop ? 'Always on ' : 'On ') + (tv.num == null ? '' : tv.num + ' ') + tv.name + (tv.loop ? '' : ', ' + whenText(tv.s)), href: tv.loop ? '#/watch/' + tv.ch : '#/prog/' + tv.ch + '/' + tv.s,
      img: '/logo/' + tv.ch, text: tv.num == null ? 'TV' : String(tv.num) });
    if (d && d.watch) d.watch.list.slice(0, 4).forEach((w) => src.push({ label: 'Open on ' + w.name, href: w.go || d.watch.link, ext: true, img: w.logo ? base + 'w92' + w.logo : '', text: w.name.slice(0, 2) }));
    const out = { img: u((d && d.backdrop) || x.backdrop, 'w1280') || u(x.still, 'w780') || u(x.poster, 'w780'), reason: o.reason, where: tv ? (tv.num == null ? '' : tv.num + ' ') + tv.name : (x.svc || 'Nuvio'),
      title: x.title, meta, desc: (d && d.overview) || x.desc || '', src, trailer: (d && d.trailer) || '', tap: x.kind + '|' + (x.tmdb || x.imdb || x.title) };
    const nuLabel = nuvio ? fyNuvioLabel(x, d && d.mine, o.reason) : '';
    if (x.live && tv && !tv.loop) {
      const first = src.shift();     // the channel button becomes the main button
      out.main = tv.on ? { label: 'Watch live', href: '#/watch/' + tv.ch, cls: 'dlive' } : { label: 'On at ' + hm(tv.s), href: first.href };
      if (nuLabel) out.second = { label: /^Resume S\d/.test(nuLabel) ? 'Nuvio: ' + nuLabel.slice(7) : /^Resume/.test(nuLabel) ? 'Nuvio: resume' : 'Nuvio', href: nuvio, say: /^Resume S\d/.test(nuLabel) ? nuLabel + ' in Nuvio' : nuLabel };
      out.tap = 'ch:' + tv.ch;
      return out;
    }
    out.main = nuvio ? { label: nuLabel, href: nuvio, ext: true } : (src.length ? Object.assign({}, src.shift(), { label: 'Watch' }) : { label: 'Search', href: '#/search' });
    return out;
  }
  // One round source button: a logo when there is one, else two letters. The label is read out and shown on hover.
  const fySrc = (b) => '<a class="fysrc' + (b.live ? ' live' : '') + (b.cls ? ' ' + b.cls : '') + '" href="' + esc(b.href) + '"' + (b.ext ? ' target="_blank" rel="noopener"' : '') + ' aria-label="' + esc(b.label) + '" title="' + esc(b.label) + '">' +
    (b.icon ? fyIcon[b.icon] : (b.img ? '<img src="' + esc(b.img) + '" alt="" onerror="this.remove()">' : '') + '<span>' + esc(b.text || '') + '</span>') + '</a>';
  const fyLink = (b, cls, inner) => '<a class="' + cls + (b.cls ? ' ' + b.cls : '') + '" href="' + esc(b.href) + '"' + (b.ext && !/^nuvio:/.test(b.href) ? ' target="_blank" rel="noopener"' : '') + '>' + inner + '</a>';
  // nav: the For you hero, with its heading, arrows and dots. Without it: one title's own page, with a Back button.
  function fyHeroBody(o, nav) {
    const m = fyHero(o), n = F.picks.length, at = F.picks.indexOf(F.sel);
    const wide = window.innerWidth >= 600;
    const date = new Date(S.now).toLocaleDateString('en-GB', { weekday: wide ? 'long' : 'short', day: 'numeric', month: wide ? 'long' : 'short' });
    const page = nav && o.x && o.x.tmdb ? '#/title/' + o.x.kind + '/' + o.x.tmdb : '';
    const det = !nav && o.x ? F.det.get(o.x.kind + '|' + (o.x.tmdb || o.x.imdb)) || null : null;   // a title's own page: its ratings, and the two things that can be changed
    return (m.img ? '<img class="nhspotart" src="' + esc(m.img) + '" alt="" onerror="this.remove()">' : '') + '<div class="nhshade"></div>' +
      (nav ? '<div class="fytop"><span>' + esc(date) + ', ' + hm(S.now) + '</span><b>For you</b></div>'
        : '<button class="fyarr fyback" data-fyback aria-label="Back">' + fyIcon.prev + '</button>') +
      '<div class="fyctl">' + (m.trailer ? '<a class="fyarr fytr" href="' + esc(m.trailer) + '" target="_blank" rel="noopener" aria-label="Play trailer" title="Trailer">' + fyIcon.film + '</a>' : '') +
      (det && det.canMark ? '<button class="fyarr fymark fywl' + (det.listed ? ' on' : '') + '" data-mark="watchlist" data-kind="' + det.kind + '" data-id="' + det.tmdb + '" aria-pressed="' + !!det.listed + '" aria-label="' + (det.listed ? 'On your watchlist. Take it off' : 'Add to watchlist') + '" title="' + (det.listed ? 'On your watchlist' : 'Add to watchlist') + '">' + fyIcon.list + '</button>' +
        (det.kind === 'movie' ? '<button class="fyarr fymark fyseen' + (det.seen ? ' on' : '') + '" data-mark="watched" data-kind="movie" data-id="' + det.tmdb + '" aria-pressed="' + !!det.seen + '" aria-label="' + (det.seen ? 'Watched. Mark as not watched' : 'Mark as watched') + '" title="' + (det.seen ? 'Watched' : 'Mark as watched') + '">' + (det.seen ? fyIcon.tick : fyIcon.eye) + '</button>' : '') : '') +
      (page ? '<a class="fyarr fyinfo" href="' + page + '" aria-label="Full details" title="Full details">' + fyIcon.info + '</a>' : '') +
      (nav && n > 1 ? '<button class="fyarr fyprev" data-fystep="-1" aria-label="Previous pick">' + fyIcon.prev + '</button><button class="fyarr fynext" data-fystep="1" aria-label="Next pick">' + fyIcon.next + '</button>' : '') + '</div>' +
      '<div class="nhspottext"><div class="nhchips"><span class="fyreason">' + esc(m.reason) + '</span><span>' + esc(m.where) + '</span></div>' +
      '<h2 class="nht">' + (page ? '<a href="' + page + '">' + esc(m.title) + '</a>' : esc(m.title)) + '</h2>' + (m.meta ? '<div class="nhmeta">' + esc(m.meta) + '</div>' : '') + (o.rates ? fyRates(det) : '') + (m.desc ? '<p>' + esc(m.desc) + '</p>' : '') + (o.extra ? '<div class="nhextra">' + esc(o.extra) + '</div>' : '') +
      '<div class="nhbtns' + (m.second ? ' two' + (m.second.label.length > 6 ? ' long' : '') : '') + '" data-fytap="' + esc(m.tap || '') + '" data-fytitle="' + esc(m.title) + '" data-fywhy="' + esc((o.x && o.x.why) || o.why || (o.ch ? 'ch' : '')) + '">' +
        fyLink(m.main, 'nhbtn nhmain', fyIcon.play + esc(m.main.label)) +
        (m.second ? '<a class="nhbtn dnuvio" href="' + esc(m.second.href) + '" aria-label="' + esc(m.second.say) + '" title="' + esc(m.second.say) + '">' + esc(m.second.label) + '</a>' : '') +
        m.src.map(fySrc).join('') + '</div>' +
      (nav && n > 1 ? '<div class="fydots">' + F.picks.map((k) => '<i class="' + (k === F.sel ? 'on' : '') + '"></i>').join('') + '<span>' + (at < 0 ? 'Selected below' : 'Pick ' + (at + 1) + ' of ' + n) + '</span></div>' : '') + '</div>';
  }
  function fyHeroHtml() { const o = F.cards.get(F.sel); return o ? fyHeroBody(o, true) : ''; }
  // One film or series on its own page: reached from Search, or from the title in the hero.
  // A cast member's picture opens their own page (Nuvio has no link for a person): what they have been in, with marks
  // for seen, on the watchlist and on TV. Each title opens its own page, where Nuvio is the main button.
  const castCard = (x, inner) => (x.id ? '<a class="cm" href="#/person/' + x.id + '" aria-label="' + esc(x.n) + ', what else they are in">' + inner + '</a>' : '<div class="cm">' + inner + '</div>');
  const P1 = { id: 0, j: null, f: 'all', failed: false };
  async function personPage(id) {
    id = String(id || '');
    const draw = () => {
      if (S.page !== 'person') return;
      const j = P1.id === id ? P1.j : null;
      const back = '<button class="fyarr fyback pback" data-fyback aria-label="Back">' + fyIcon.prev + '</button>';
      if (!j) { view.innerHTML = '<div class="page pers">' + back + '<div class="msg mu">' + (P1.failed ? 'Not found' : 'Finding them') + '</div></div>'; return; }
      const ini = j.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase(), yr = (d) => Number(String(d || '').slice(0, 4)) || 0;
      const age = j.born ? (j.died ? yr(j.born) + ' to ' + yr(j.died) : 'Born ' + yr(j.born)) : '';
      const all = j.list, seen = all.filter((x) => x.seen).length;
      const tabs = [['all', 'All', all.length], ['new', 'Not seen', all.length - seen], ['seen', 'Seen', seen], ['movie', 'Films', all.filter((x) => x.kind === 'movie').length], ['tv', 'Series', all.filter((x) => x.kind === 'tv').length],
        ['ontv', 'On TV', all.filter((x) => x.tv).length]].filter((t) => t[0] === 'all' || t[2]);
      const pick = tabs.some((t) => t[0] === P1.f) ? P1.f : 'all';
      // On All, what he has seen is a short strip at the top and the list below is the rest.
      const strip = pick === 'all' ? all.filter((x) => x.seen) : [];
      const list = all.filter((x) => (pick === 'all' ? !x.seen || !strip.length : pick === 'new' ? !x.seen : pick === 'seen' ? x.seen : pick === 'ontv' ? !!x.tv : x.kind === pick));
      view.innerHTML = '<div class="page pers">' + back + '<div class="phead">' + (j.photo ? '<img src="' + esc(j.img + 'w185' + j.photo) + '" alt="">' : '<span class="ini" aria-hidden="true">' + esc(ini) + '</span>') +
        '<div><h1>' + esc(j.name) + '</h1><div class="mu">' + esc([j.known === 'Acting' ? 'Actor' : j.known, age, seen ? 'you have seen ' + seen + ' of ' + all.length : ''].filter(Boolean).join(' \u00b7 ')) + '</div></div></div>' +
        '<div class="chips ptabs">' + tabs.map((t) => '<button class="chip' + (t[0] === pick ? ' on' : '') + '" data-pf="' + t[0] + '">' + t[1] + ' ' + t[2] + '</button>').join('') + '</div>' +
        (strip.length ? '<h2 class="dh pseenh">You\u2019ve seen</h2><div class="pseen">' + strip.map((x) => '<a class="pcard" href="#/title/' + x.kind + '/' + x.tmdb + '">' +
          (x.poster ? '<img src="' + esc(j.img + 'w185' + x.poster) + '" alt="" loading="lazy">' : '<span class="pno" aria-hidden="true"></span>') + '<b>' + esc(x.title) + '</b><span>' + esc(x.role ? 'as ' + x.role : (x.kind === 'tv' ? 'Series' : 'Film')) + '</span></a>').join('') +
          '</div><h2 class="dh pseenh">Not seen</h2>' : '') +
        '<div class="shows hits">' + list.map((x) => '<a class="showrow prow" href="#/title/' + x.kind + '/' + x.tmdb + '">' +
          (x.poster ? '<img src="' + esc(j.img + 'w92' + x.poster) + '" alt="" loading="lazy">' : '<span class="pno" aria-hidden="true"></span>') +
          '<span class="mid"><b>' + esc(x.title) + '</b><span>' + esc([x.kind === 'tv' ? 'Series' : 'Film', x.year || '', x.rating ? 'rated ' + x.rating : '', x.kind === 'tv' && x.eps ? x.eps + ' episodes' : ''].filter(Boolean).join(' \u00b7 ')) + '</span>' +
          '<span>' + esc([x.role ? 'as ' + x.role : '', x.seen ? 'seen' : '', x.listed ? 'on your watchlist' : ''].filter(Boolean).join(' \u00b7 ').replace(/^as (Director|Screenplay|Writer|Creator|Novel|Story)\b/, '$1')) + '</span></span>' +
          (x.tv ? '<span class="live">' + (x.tv.on ? 'On now' : 'On TV') + '</span>' : '') + '</a>').join('') + '</div>' +
        (list.length ? '' : '<div class="msg mu">Nothing here</div>') + '</div>';
    };
    if (P1.id !== id) { P1.id = id; P1.j = null; P1.f = 'all'; P1.failed = false; }
    P1.draw = draw;
    draw();
    if (!P1.j) { try { P1.j = await api('/api/person?id=' + encodeURIComponent(id)); } catch (e) { P1.failed = true; } if (P1.id === id) draw(); }
  }
  view.addEventListener('click', (ev) => { const b = ev.target.closest('[data-pf]'); if (b && S.page === 'person') { P1.f = b.dataset.pf; const y = view.scrollTop; if (P1.draw) P1.draw(); view.scrollTop = y; } });
  async function titlePage(kind, id) {
    kind = kind === 'tv' ? 'tv' : 'movie';
    const key = kind + '|' + id;
    const draw = () => {
      if (S.page !== 'title') return;
      const d = F.det.get(key);
      if (!d) { view.innerHTML = '<div class="page nhp fyp"><section class="nhspot fyhero"><button class="fyarr fyback" data-fyback aria-label="Back">' + fyIcon.prev + '</button><div class="nhspottext"><div class="nhmeta">' + (d === null && T1.failed === key ? 'Not found' : 'Finding it') + '</div></div></section></div>'; return; }
      const x = { kind: d.kind, tmdb: d.tmdb, imdb: d.imdb, title: d.title, year: d.year, backdrop: d.backdrop, poster: d.poster, nuvio: d.nuvio, tv: d.tv, desc: d.overview };
      const o = { x, rates: true, reason: d.seen ? (kind === 'tv' ? 'You watch this' : 'Seen') : (kind === 'tv' ? 'Series' : 'Film') };
      // On a TV the first screen carries what matters and nothing is said twice: who made it sits under the buttons, and
      // the About text, the "you are on" card and the table of facts (all of it already in the hero) are left out.
      if (TVW) o.extra = [(d.by || []).length ? (kind === 'tv' ? 'Creator: ' : 'Director: ') + d.by.slice(0, 3).join(', ') : '',
        d.mine && kind === 'tv' && d.mine.next && d.mine.next.soon ? 'Next: S' + d.mine.next.s + ' E' + d.mine.next.e + ', due ' + new Date(d.mine.next.soon + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : ''].filter(Boolean).join(' \u00b7 ');
      const rows = [['Genres', (d.genres || []).join(', ')], [kind === 'tv' ? 'Created by' : 'Directed by', (d.by || []).join(', ')], [kind === 'tv' ? 'Series' : '', kind === 'tv' && d.seasons ? String(d.seasons) : ''],
        ['Seen', d.seen ? (kind === 'tv' ? d.seen.episodes + ' episodes, last ' + agoText(d.seen.at, S.now).toLowerCase() : agoText(d.seen.at, S.now)) : ''],
        ['On TV', d.tv ? fyTv(d.tv) : ''], ['Also on', d.watch ? d.watch.list.map((w) => w.name).join(', ') : '']].filter((r) => r[0] && r[1]);
      view.innerHTML = '<div class="page nhp fyp"><section class="nhspot fyhero" id="fyhero">' + fyHeroBody(o, false) + '</section>' +
        (d.overview && !TVW ? '<div class="sec"><h2>About</h2></div><p class="fyabout">' + esc(d.overview) + '</p>' : '') +
        (d.mine && kind === 'tv' && d.mine.next && !TVW ? '<div class="card dmine">' + (d.mine.next.soon ? 'Next: S' + d.mine.next.s + ' E' + d.mine.next.e + ', due ' + new Date(d.mine.next.soon + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + '.'
          : 'You are on <b>S' + d.mine.next.s + ' E' + d.mine.next.e + '</b>' + (d.mine.next.name ? ' ' + esc(d.mine.next.name) : '') + '.') + '</div>' : '') +
        (rows.length && !TVW ? '<div class="card">' + rows.map((r) => '<div class="kv"><span>' + r[0] + '</span><span class="mu">' + esc(r[1]) + '</span></div>').join('') + '</div>' : '') +
        (kind === 'tv' && (d.seasonList || []).length ? (TVW ? '' : '<h2 class="dh">Episodes</h2>') + '<div class="chips dseasons">' + d.seasonList.map((x) =>
          '<button class="chip' + (T1.n === x.n ? ' on' : '') + '" data-tseason="' + x.n + '">Series ' + x.n + '</button>').join('') + '</div><div id="teps">' + tEpisodes(d) + '</div>' : '') +
        ((d.cast || []).length ? '<h2 class="dh">Cast</h2><div class="cast">' + d.cast.map((x) => {
          const ini = x.n.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
          return castCard(x, (x.p ? '<img src="' + esc(d.img + 'w185' + x.p) + '" alt="" loading="lazy">' : '<span class="ini" aria-hidden="true">' + esc(ini) + '</span>') + '<b>' + esc(x.n) + '</b><span>' + esc(x.r) + '</span>');
        }).join('') + '</div>' : '') +
        ((d.more || []).length ? '<h2 class="dh">More like this</h2><div class="nhtrack morelike">' + d.more.map((x, i) =>
          ncard({ href: '#/title/' + x.kind + '/' + x.tmdb, img: x.backdrop ? d.img + 'w780' + x.backdrop : d.img + 'w342' + x.poster, title: x.title, sub: x.year ? String(x.year) : '' }, i)).join('') + '</div>' : '') + '</div>';
      chipsShow();
      if (!keepScroll) view.scrollTop = 0;
      keepScroll = false;
    };
    let keepScroll = false;
    T1.redraw = () => { const y = view.scrollTop; keepScroll = true; draw(); view.scrollTop = y; };
    // The episode list opens on the series the viewer is on, else the first.
    const loadSeason = async (n) => {
      T1.key = key; T1.n = n; T1.season = null; T1.redraw();
      try { T1.season = (await api('/api/season?id=' + encodeURIComponent(id) + '&n=' + n)).season; } catch (e) { T1.season = null; }
      if (T1.key === key && S.page === 'title') T1.redraw();
    };
    T1.load = loadSeason;
    const firstSeason = () => { const d = F.det.get(key); if (!d || kind !== 'tv' || !(d.seasonList || []).length) return; const nx = d.mine && d.mine.next; T1.open = nx ? nx.e : 0; loadSeason(nx ? nx.s : d.seasonList[0].n); };
    if (T1.key !== key) { T1.key = key; T1.n = 0; T1.season = null; T1.open = 0; }
    draw();
    if (!F.det.get(key) || !F.det.get(key).seasonList) {      // details kept from the hero may be an older, shorter answer
      try { F.det.set(key, await api('/api/title?kind=' + kind + '&tmdb=' + encodeURIComponent(id))); } catch (e) { F.det.set(key, null); T1.failed = key; }
      if (location.hash.indexOf('#/title/' + kind + '/' + id) === 0) draw();
    }
    if (location.hash.indexOf('#/title/' + kind + '/' + id) === 0 && !T1.n) firstSeason();
  }
  const T1 = { failed: '', key: '', n: 0, season: null, open: 0, redraw: null, load: null };
  // A row of chips that runs off the side opens on the chosen chip (the page itself does not move).
  function chipsShow() {
    view.querySelectorAll('.dseasons').forEach((c) => { const on = c.querySelector('.chip.on'); if (!on) return;
      const a = c.getBoundingClientRect(), b = on.getBoundingClientRect(); c.scrollLeft = Math.max(0, c.scrollLeft + (b.left - a.left) - (a.width - b.width) / 2); });
  }
  function tEpisodes(d) {
    const se = T1.season;
    if (!se) return '<div class="msg mu">' + (T1.n ? 'Loading episodes' : '') + '</div>';
    const seen = new Set((d.mine && d.mine.seen) || []);
    if (TVW) {
      // One card per episode: its picture, number, name, what happens, how long and when. OK opens the series in Nuvio
      // (a Nuvio link cannot name an episode; Nuvio opens on his own place in the series).
      const cur = d.mine && d.mine.next && d.mine.next.s === se.n ? d.mine.next.e : 0;
      return '<div class="nhtrack epcards">' + se.episodes.map((e) => {
        const inner = (e.still ? '<img src="' + esc(d.img + 'w300' + e.still) + '" alt="" loading="lazy" onerror="this.remove()">' : '') + '<span class="epshade"></span>' +
          (seen.has(se.n + ':' + e.n) ? '<span class="eptick" aria-label="Watched" title="Watched">' + EPTICK + '</span>' : '') +
          '<span class="eptext"><em>Episode ' + e.n + (cur === e.n ? ' \u00b7 you are here' : '') + '</em><b>' + esc(e.name || 'Episode ' + e.n) + '</b>' + (e.o ? '<span class="epo">' + esc(e.o) + '</span>' : '') +
          '<span class="epfoot"><span>' + (e.rt ? e.rt + ' min' : '') + '</span><span>' + (e.air ? new Date(e.air).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '') + '</span></span></span>';
        return d.nuvio ? '<a class="epcard' + (cur === e.n ? ' cur' : '') + '" data-ep="' + e.n + '" href="' + esc(d.nuvio) + '" aria-label="' + esc(epCode({ s: se.n, e: e.n }) + ' ' + (e.name || '') + ', open the series in Nuvio') + '">' + inner + '</a>'
          : '<div class="epcard" data-ep="' + e.n + '" tabindex="0">' + inner + '</div>';
      }).join('') + '</div>';
    }
    return se.episodes.map((e) => {
      const open = T1.open === e.n;
      let x = '<div class="eprow' + (open ? ' open' : '') + '"><button class="ephead" data-tep="' + e.n + '" aria-expanded="' + open + '"><span class="num">' + e.n + '</span><b>' + esc(e.name || 'Episode ' + e.n) + '</b>' +
        (seen.has(se.n + ':' + e.n) ? '<span class="eptick" aria-label="Watched" title="Watched">' + EPTICK + '</span>' : '') + '</button>';
      if (open) x += '<div class="epbody"><div class="eptop">' + (e.still ? '<img src="' + esc(d.img + 'w300' + e.still) + '" alt="" loading="lazy">' : '') +
        '<div class="mu"><b>' + epCode({ s: se.n, e: e.n }) + '</b>' + (e.air ? '<span>First shown ' + new Date(e.air).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) + '</span>' : '') + (e.rt ? '<span>' + e.rt + ' min</span>' : '') + '</div></div>' +
        (e.o ? '<p>' + esc(e.o) + '</p>' : '') + (d.nuvio ? '<a class="btn plain epnuvio" href="' + esc(d.nuvio) + '">Open series in Nuvio</a>' : '') + '</div>';
      return x + '</div>';
    }).join('');
  }
  function fyBarHtml() {
    const o = F.cards.get(F.sel);
    if (!o) return '';
    const m = fyHero(o);
    return (m.img ? '<img src="' + esc(m.img) + '" alt="" onerror="this.remove()">' : '') + '<span class="fybartext"><b>' + esc(m.title) + '</b><span>' + esc(m.reason) + '</span></span>' +
      fyLink(m.main, 'nhbtn nhmain', fyIcon.play + esc(m.main.label));
  }
  function fyPaint(same) {
    const hero = document.getElementById('fyhero'), bar = document.getElementById('fybar');
    if (hero && TVW && !same) {      // on a TV the hero only shows: it fades out, changes, and fades back in
      hero.classList.add('swap'); clearTimeout(F.swapT);
      F.swapT = setTimeout(() => { const h = document.getElementById('fyhero'); if (!h) return; h.innerHTML = fyHeroHtml(); requestAnimationFrame(() => requestAnimationFrame(() => h.classList.remove('swap'))); }, 170);
    }
    else if (hero) { hero.innerHTML = fyHeroHtml(); if (TVW && !F.swapT) hero.classList.remove('swap'); }
    if (bar) bar.innerHTML = fyBarHtml();
    view.querySelectorAll('a[data-fy]').forEach((a) => a.classList.toggle('fysel', a.dataset.fy === F.sel));
  }
  async function fyDetails(o) {
    if (!o || !o.x || !(o.x.tmdb || o.x.imdb)) return;
    const k = o.x.kind + '|' + (o.x.tmdb || o.x.imdb);
    if (F.det.has(k)) return;
    F.det.set(k, null);
    try { F.det.set(k, await api('/api/title?kind=' + o.x.kind + '&tmdb=' + (o.x.tmdb || '') + '&imdb=' + encodeURIComponent(o.x.imdb || ''))); } catch (e) { return; }
    if (S.page === 'home' && homeStyle() === 'foryou' && F.cards.get(F.sel) === o) fyPaint(true);
  }
  // The page a card opens: a film's or a series' own page, or the programme's page for something on a channel.
  function fyPage(o) {
    if (!o) return '';
    if (o.x) return o.x.tmdb ? '#/title/' + o.x.kind + '/' + o.x.tmdb : (o.x.tv && o.x.tv.s ? '#/prog/' + o.x.tv.ch + '/' + o.x.tv.s : '');
    return o.ch ? (o.ch.s ? '#/prog/' + o.ch.id + '/' + o.ch.s : '#/watch/' + o.ch.id) : '';
  }
  function fySelect(key) {
    if (!F.cards.has(key)) return;
    F.sel = key; F.user = true;
    fyPaint();
    fyDetails(F.cards.get(key));
  }
  function fyStep(d) {
    const n = F.picks.length;
    if (!n) return;
    const at = F.picks.indexOf(F.sel);
    fySelect(F.picks[((at < 0 ? (d > 0 ? -1 : 0) : at) + d + n) % n]);
  }
  function drawForYou() {
    const j = F.j, d = H.j, now = S.now, on = personal() && j && j.me.connected;
    F.cards = new Map(); F.picks = [];
    const reg = (key, o) => { F.cards.set(key, o); return key; };
    const card = (key, o, i) => ncard(o, i).replace('<a class="nhcard"', '<a data-fy="' + esc(key) + '" class="nhcard' + (F.sel === key ? ' fysel' : '') + '"');
    const tcard = (row, x, reason, o, i) => card(reg(fyKey(row, x), { x, reason }), Object.assign({ href: x.nuvio || '#/search', img: fyPic(j, x) }, o), i);
    const flat = (c) => (c.now ? { id: c.id, num: c.num, name: c.name, logo: c.logo, img: c.img, t: c.now.t, s: c.now.s, e: c.now.e } : c);
    const chcard = (row, c0, reason, i) => { const c = flat(c0); return card(reg(row + ':ch:' + c.id, { ch: c, reason }), { href: '#/watch/' + c.id, img: c.img || '', logo: c.logo ? c.id : '', tag: 'On now', label: chLabel(c),
      bar: c.s && c.e ? pct(c, now).toFixed(0) : null, title: c.t || 'No information', sub: c.e ? 'Until ' + hm(c.e) : '' }, i); };
    const kindYear = (x) => [x.kind === 'tv' ? 'Series' : 'Film', x.year || '', x.rating ? 'rated ' + x.rating : ''].filter(Boolean).join(' \u00b7 ');
    let rows = '';
    if (!personal()) rows += '<div class="msg mu">Your own rows are switched off on this device. Settings, Layout, turns them back on.</div>';
    else if (!j) rows += '<div class="msg mu">Finding what you have been watching</div>';
    else if (!j.me.connected) rows += '<div class="msg mu">' + esc(j.me.status === 'key not set' ? 'MDBList is not connected yet, so there is nothing of your own to show.' : 'MDBList could not be read (' + j.me.status + '). The rows below still work.') + '</div>';
    const off = fyOff(), show = (id) => !off[id];
    // Live now: favourite channels with something on, then what is on at this moment that is his or worth a look.
    const favs = d ? S.favs.map(byId).filter((c) => c && c.now) : [];
    if (show('live')) {
      const favIds = new Set(favs.map((c) => c.id)), liveCards = favs.map((c, i) => chcard('tv', c, 'On now, favourite channel', i + 1));
      ((j && j.liveNow) || []).filter((x) => on || ['sport', 'poplive'].indexOf(x.why) >= 0).forEach((x, i) => {
        if (x.chan) { if (!favIds.has(x.chan.id)) liveCards.push(chcard('live', x.chan, x.reason, i + 3)); }
        else if (x.tv && !favIds.has(x.tv.ch)) liveCards.push(tcard('live', x, x.reason, { tag: 'On now', label: (x.tv.num == null ? '' : x.tv.num + ' ') + x.tv.name, title: x.title, sub: x.reason.replace(/, on now$/, '') }, i + 3));
      });
      rows += nrow('fylive', 'Live now', liveCards);
      // Your sport: live events of the favourites and chosen sports (Settings, Sports), on now and later today
      if (j && j.sport && j.sport.length) rows += nrow('fysport', 'Your sport', j.sport.map((x, i) => { const c = x.chan;
        if (x.club) return card(reg('sport:club:' + c.id, { ch: c, reason: x.reason }), { href: '#/watch/' + c.id, img: '', logo: c.logo ? c.id : '', tag: 'Match channel', label: chLabel(c), bar: null, title: x.fav, sub: 'Match channel' }, i + 2);
        return card(reg('sport:ch:' + c.id + ':' + c.s, { ch: c, reason: x.reason }), { href: c.on ? '#/watch/' + c.id : '#/prog/' + c.id + '/' + c.s, img: c.img || '', logo: c.logo ? c.id : '', tag: c.on ? 'On now' : x.sport, label: chLabel(c),
          bar: c.on ? pct(c, now).toFixed(0) : null, title: c.t, sub: (c.on ? 'Until ' + hm(c.e) : dayLabel(c.s) + ', ' + hm(c.s)) + ' \u00b7 ' + (x.fav || x.sport) }, i + 2); }));
    }
    if (on && show('continue')) {
      const partCards = (j.tvPart || []).map((x, i) => { const c = x.chan, why = c.on ? 'Still on, ' + x.left + ' min left' : 'Part-watched on TV';
        return card(reg('part:ch:' + c.id + ':' + c.s, { ch: c, reason: why, part: x }), { href: c.on ? '#/watch/' + c.id : '#/prog/' + c.id + '/' + c.s, img: c.img || '', logo: c.logo ? c.id : '', tag: 'TV', label: chLabel(c),
          bar: Math.min(100, Math.round(100 * x.watched / Math.max(1, (c.e - c.s) / 60000))), title: c.t, sub: c.on ? 'Still on, ' + x.left + ' min left' : 'Watched ' + x.watched + ' min, ' + dayLabel(c.s).toLowerCase() }, i); });
      rows += nrow('fycarry', 'Continue watching', partCards.concat(j.resume.map((x, i) => tcard('carry', x, 'Carry on' + (x.left ? ', ' + x.left + ' min left' : ''), { tag: 'Nuvio', label: x.left ? x.left + ' min left' : Math.round(x.pct) + '% watched', bar: Math.round(x.pct),
        title: x.title, sub: [fyEp(x), 'part-watched'].filter(Boolean).join(', ') }, i))));
    }
    if (on && show('upnext')) rows += nrow('fynext', 'Up next', j.next.map((x, i) => tcard('next', x, 'Next episode', { img: fyPic(j, x, x.still), tag: 'Nuvio', label: fyEp(x), title: x.title, sub: x.epTitle || 'Next episode' }, i + 2))
      .concat((j.nextFilm || []).map((x, i) => tcard('nextfilm', x, 'Next film, after ' + x.after, { tag: 'Nuvio', label: 'Next film', title: x.title, sub: 'After ' + x.after }, i + 5))));
    const svcs = (j && j.services) || [];
    if (svcs.length && show('new')) {
      const cur = svcs.find((r) => r.id === F.svc) || null;
      let items = [];
      if (cur) items = cur.items; else for (let n = 0; n < 4; n++) svcs.forEach((r) => { if (r.items[n]) items.push(r.items[n]); });
      const chips = '<div class="fychips">' + [{ id: 'all', name: 'All' }].concat(svcs).map((r) => '<button class="chip' + ((cur ? cur.id : 'all') === r.id ? ' on' : '') + '" data-fysvc="' + esc(r.id) + '">' + esc(r.name) + '</button>').join('') + '</div>';
      rows += nrow('fynew', 'New on' + (cur ? ' ' + cur.name : ' your services'), items.map((x, i) => tcard('new', x, 'New on ' + x.svc, { tag: x.svc, title: x.title, sub: kindYear(x) + (x.seen ? ' \u00b7 seen some' : '') }, i + 3)))
        .replace('<div class="nhtrack"', chips + '<div class="nhtrack"');
    }
    // Films on TV: the NAS's order (how soon, how well rated, how well placed in the lists), or the guide's order until that arrives.
    const filmList = (j && j.filmsTv && j.filmsTv.length ? j.filmsTv : d ? d.films : []), fimg = (j && j.img) || (d && d.img) || '';
    // On a TV every card shows in the hero, so a film on TV is a card of that kind too.
    const fcard = (f, o, i) => (TVW ? card(reg('film:ch:' + f.ch + ':' + f.s, { ch: { id: f.ch, num: f.num, name: f.name, logo: f.logo, img: o.img, t: f.t, s: f.s, e: f.e, desc: f.desc || '' }, reason: f.on ? 'Film, on now' : 'Film on TV' }), o, i) : ncard(o, i));
    if (show('films')) rows += nrow('fyfilms', 'Films on TV, today and tomorrow', filmList.map((f, i) => fcard(f, { href: '#/prog/' + f.ch + '/' + f.s, img: f.wide ? fimg + 'w780' + f.wide : f.img, logo: f.logo ? f.ch : '', tag: f.on ? 'On now' : '',
      title: f.t, sub: (f.on ? 'Until ' + hm(f.e) : whenText(f.s)) + ' \u00b7 ' + chLabel(f) + (f.rating ? ' \u00b7 rated ' + f.rating : '') + (f.seen && on ? ' \u00b7 seen' : '') }, i + 5)));
    // Catch up: key programmes shown lately. A card shows in the hero; its button goes straight to the broadcaster's app.
    if (show('catch')) {
      const list = j && j.catchUp && j.catchUp.length ? j.catchUp : d ? (d.missed || []) : [];
      rows += nrow('fycatch', 'Catch up', list.map((m, i) => card(reg('catch:ch:' + m.ch + ':' + m.s, { ch: { id: m.ch, num: m.num, name: m.name, logo: m.logo, img: m.wide ? fimg + 'w780' + m.wide : m.img, t: m.t, s: m.s, e: m.e },
        reason: (on && m.why) || 'Shown ' + dayLabel(m.s).toLowerCase(), why: 'catch', svc: m.svc }),
        { href: '/go/catch?ch=' + encodeURIComponent(m.ch) + '&s=' + m.s, ext: true, img: m.wide ? fimg + 'w780' + m.wide : m.img, logo: m.logo ? m.ch : '', tag: m.svc, title: m.t, sub: dayLabel(m.s) + ', ' + hm(m.s) + ' \u00b7 ' + chLabel(m) }, i + 4)));
    }
    if (on && show('soon')) rows += nrow('fysoon', 'New episodes coming', (j.soon || []).map((x, i) => tcard('soon', x, 'New episode on ' + new Date(x.soon + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }),
      { img: fyPic(j, x, x.still), label: fyEp(x), title: x.title, sub: new Date(x.soon + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) }, i + 6)));
    if (on && show('recent')) rows += nrow('fyrecent', 'Watched lately', j.recent.map((x, i) => tcard('recent', x, 'Watched ' + agoText(x.at, now).toLowerCase(), { tag: x.tv ? 'On TV' : '', title: x.title, sub: agoText(x.at, now) }, i + 3)));
    if (on && show('watchlist')) rows += nrow('fywl', 'Watchlist', j.watchlist.map((x, i) => tcard('wl', x, 'On your watchlist', { tag: x.seen ? 'Seen' : 'Nuvio', title: x.title, sub: kindYear(x) }, i + 1)));
    // The hero's picks: the server's (each with its reason), then channels on now if there are fewer than three.
    const regPick = (x) => F.picks.push(x.chan ? reg('pick:ch:' + x.chan.id + (x.watched != null ? ':' + x.chan.s : ''), { ch: x.chan, reason: x.reason, why: x.why, part: x.watched != null ? x : null }) : reg(fyKey('pick', x), { x, reason: x.reason }));
    if (j && personal()) (j.picks || []).forEach(regPick);
    else if (j) (j.picks || []).filter((x) => ['fresh', 'filmtv', 'sport', 'poplive'].indexOf(x.why) >= 0).forEach(regPick);
    if (F.picks.length < 3) favs.concat(d ? d.onNow : []).slice(0, 3 - F.picks.length).forEach((c0) => { const c = flat(c0), k = 'pick:ch:' + c.id; if (!F.cards.has(k)) F.picks.push(reg(k, { ch: c, reason: 'On now' })); });
    if (!F.user || !F.cards.has(F.sel)) { F.sel = F.picks[0] || ''; F.user = false; }      // until a card is chosen, the hero shows the first pick
    // On a TV the hero has no buttons and no arrows, so the picks are the first row of cards.
    if (TVW && F.picks.length) rows = nrow('fypicks', 'Picks for now', F.picks.map((k, i) => { const o = F.cards.get(k);
      if (o.ch) { const c = o.ch; return card(k, { href: fyPage(o), img: c.img || '', logo: c.logo ? c.id : '', tag: c.s && c.s <= now && (!c.e || c.e > now) ? 'On now' : '', label: chLabel(c), bar: c.s && c.e && c.s <= now && c.e > now ? pct(c, now).toFixed(0) : null, title: c.t || 'No information', sub: o.reason }, i); }
      return card(k, { href: o.x.nuvio || '#/search', img: fyPic(j, o.x), tag: o.x.svc || '', title: o.x.title, sub: o.reason }, i); })) + rows;
    const x = H.x, y = H.y;
    view.innerHTML = '<div class="page nhp fyp"><section class="nhspot fyhero" id="fyhero">' + fyHeroHtml() + '</section><div class="fypin"><div class="fybar" id="fybar">' + fyBarHtml() + '</div></div>' +
      emptyState() + rows + '</div>';
    view.querySelectorAll('a[data-fy]').forEach((a) => a.classList.toggle('fysel', a.dataset.fy === F.sel));
    view.querySelectorAll('[data-nrow]').forEach((el) => { if (x[el.dataset.nrow]) el.scrollLeft = x[el.dataset.nrow]; });
    view.scrollTop = y;
    // The slim bar shows only while the hero is out of sight.
    if (F.io) F.io.disconnect();
    const hero = document.getElementById('fyhero'), bar = document.getElementById('fybar');
    if (hero && bar && window.IntersectionObserver) {
      F.io = new IntersectionObserver((es) => { bar.classList.toggle('on', !es[0].isIntersecting && !!F.sel); }, { root: view, threshold: 0.05 });
      F.io.observe(hero);
    }
    fyDetails(F.cards.get(F.sel));
  }
  function homeForYou() {
    drawForYou();
    const redraw = () => { if (S.page === 'home' && homeStyle() === 'foryou') drawForYou(); };
    if (Date.now() - F.at > 55000) loadForYou().then(redraw);
    if (Date.now() - H.at > 55000) loadDiscover().then(redraw);
  }
  view.addEventListener('click', (ev) => {
    if (S.page !== 'title') return;
    const se = ev.target.closest('[data-tseason]'), ep = ev.target.closest('[data-tep]');
    if (se && T1.load) { T1.open = 0; T1.load(+se.dataset.tseason); }
    else if (ep && T1.redraw) { T1.open = T1.open === +ep.dataset.tep ? 0 : +ep.dataset.tep; T1.redraw(); }
  });
  // The two things Home TV may change on the MDBList account, from a title's own page: the watchlist, and a film's
  // watched mark. Taking the watched mark off asks for a second press, as it removes the film from the history.
  const M1 = { ask: '', t: 0, busy: false };
  view.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-mark]');
    if (!b) return;
    ev.preventDefault();
    const kind = b.dataset.kind === 'tv' ? 'tv' : 'movie', key = kind + '|' + b.dataset.id, d = F.det.get(key), what = b.dataset.mark;
    if (!d || M1.busy) return;
    const on = what === 'watchlist' ? !d.listed : !d.seen;
    if (what === 'watched' && !on && M1.ask !== key) { M1.ask = key; clearTimeout(M1.t); M1.t = setTimeout(() => { M1.ask = ''; }, 5000); fySay('Press again to mark as not watched'); return; }
    M1.ask = ''; M1.busy = true;
    try {
      const r = await fetch('/api/me/mark', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Home-TV': 'mark' }, body: JSON.stringify({ what, on, kind, tmdb: d.tmdb }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'it could not be reached');
      d.listed = !!j.listed;
      if (kind === 'movie') d.seen = j.seen ? (d.seen || { at: Date.now() }) : null;
      F.at = 0;   // For you is read again, so its Watchlist row follows
      fySay(what === 'watchlist' ? (on ? 'Added to your watchlist' : 'Taken off your watchlist') : (on ? 'Marked as watched' : 'Marked as not watched'));
    } catch (e) { fySay('Not changed: ' + e.message); }
    M1.busy = false;
    if (S.page === 'title' && T1.key === key && T1.redraw) T1.redraw();
  });
  view.addEventListener('click', (ev) => { if (ev.target.closest('[data-fyback]')) { ev.preventDefault(); if (history.length > 1) history.back(); else location.hash = '#/home'; } });
  // Taps and swipes on the For you page.
  view.addEventListener('click', (ev) => {
    if (S.page !== 'home' || homeStyle() !== 'foryou') return;
    // A press on one of the hero's buttons is noted, so a watch the hero suggested counts for less when it learns.
    const hb = ev.target.closest('#fyhero .nhbtns a, #fybar a'), row = hb && (hb.closest('[data-fytap]') || document.querySelector('#fyhero [data-fytap]'));
    if (hb && row && row.dataset.fytap) try { navigator.sendBeacon('/api/fy/tap', JSON.stringify({ k: row.dataset.fytap, t: row.dataset.fytitle || '', why: row.dataset.fywhy || '' })); } catch (e) { /* best effort */ }
    const st = ev.target.closest('[data-fystep]');
    if (st) { ev.preventDefault(); fyStep(+st.dataset.fystep); return; }
    const chip = ev.target.closest('[data-fysvc]');
    if (chip) { F.svc = chip.dataset.fysvc; store.set('fysvc', F.svc); H.y = view.scrollTop; drawForYou(); return; }
    const a = ev.target.closest('a[data-fy]');
    if (a && a.dataset.fy === F.sel) { const o = F.cards.get(F.sel); if (o && o.why === 'catch' && o.ch) try { navigator.sendBeacon('/api/fy/tap', JSON.stringify({ k: 'ch:' + o.ch.id, t: o.ch.t || '', why: 'catch' })); } catch (e) { /* best effort */ } }
    if (!a || a.dataset.fy === F.sel) return;      // a second tap follows the card's own link
    ev.preventDefault();
    fySelect(a.dataset.fy);
  });
  let fyTouch = null;
  view.addEventListener('touchstart', (ev) => { fyTouch = ev.target.closest && ev.target.closest('#fyhero') ? { x: ev.touches[0].clientX, y: ev.touches[0].clientY } : null; }, { passive: true });
  view.addEventListener('touchend', (ev) => {
    if (!fyTouch) return;
    const dx = ev.changedTouches[0].clientX - fyTouch.x, dy = ev.changedTouches[0].clientY - fyTouch.y;
    fyTouch = null;
    if (Math.abs(dx) > 48 && Math.abs(dx) > 2 * Math.abs(dy)) fyStep(dx < 0 ? 1 : -1);
  }, { passive: true });

  function homeClassic() {
    const last = byId(S.last);
    const favs = S.favs.map(byId).filter(Boolean);
    const date = new Date(S.now).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
    let h = '<div class="page homep"><div class="top"><div><div class="mu" style="font-size:13px">' + esc(date) + ', ' + hm(S.now) + '</div><h1>On now</h1></div></div>';
    h += emptyState();
    h += '<div class="hometop">';
    if (last) {
      const p = last.now;
      h += '<a class="hero" href="#/watch/' + last.id + '"><span class="mu" style="font-size:12px">Carry on watching: ' + esc((last.num == null ? '' : last.num + ' ') + last.name) + '</span>' +
        '<div class="t">' + esc(p ? p.t : last.name) + '</div>' +
        (p ? '<div class="span"><span>' + hm(p.s) + '</span><span class="bar"><i style="width:' + pct(p, S.now).toFixed(0) + '%"></i></span><span>' + hm(p.e) + '</span></div>' : '') + '</a>';
    }
    if (favs.length) {
      h += '<div class="favblock"><div class="sec"><h2>Favourites</h2></div><div class="favs">' + favs.map((c) =>
        '<a class="fav" href="#/watch/' + c.id + '"><b>' + esc(c.num == null ? '' : c.num) + '</b><span>' + esc(c.name) + '</span></a>').join('') + '</div></div>';
    }
    h += '</div>';
    h += '<div class="sec"><h2>Channels</h2><span class="mu" style="font-size:13px">' + shown().length + '</span></div>' + chips();
    h += '<div class="rows">' + shown().map(row).join('') + '</div></div>';
    view.innerHTML = h;
    putChips();
  }

  // ---------- search ----------
  // Channels are matched here; programmes are matched by the server across the whole guide.
  const Q = { s: '', seq: 0, timer: 0 };
  function search() {
    view.innerHTML = '<div class="page searchp"><div class="top"><h1>Search</h1></div>' +
      '<label class="mu" for="q" style="display:block;margin-bottom:8px;font-size:13px">A channel, a programme in the guide, or any film or series</label>' +
      '<input class="find" id="q" type="search" autocomplete="off"><div id="hits"></div></div>';
    const q = document.getElementById('q'), hits = document.getElementById('hits');
    const hit = (x, now) => '<a class="showrow" href="#/prog/' + x.ch + '/' + x.s + '"><span class="mid"><b>' + esc(x.t) + '</b><span>' +
      (x.on ? 'Until ' + hm(x.e) : (x.past ? 'Shown ' : '') + dayLabel(x.s) + ', ' + hm(x.s)) + ' &middot; ' + esc((x.num == null ? '' : x.num + ' ') + x.name) +
      (x.n > 1 ? ' &middot; ' + (x.n - 1) + ' more showing' + (x.n > 2 ? 's' : '') : '') +
      (!x.past && x.gone ? ' &middot; shown ' + (x.gone === 1 ? 'once' : x.gone + ' times') + ' this week' : '') + '</span></span>' + (x.on ? '<span class="live">On now</span>' : '') + '</a>';
    const run = () => {
      const text = Q.s = q.value.trim(), low = text.toLowerCase();
      clearTimeout(Q.timer);
      const my = ++Q.seq;
      if (text.length < 2) { hits.innerHTML = ''; return; }
      const chans = S.channels.filter((c) => c.name.toLowerCase().includes(low) || String(c.num) === low).slice(0, 24);
      const draw = (j) => {
        if (my !== Q.seq || !document.getElementById('hits')) return;
        let h = chans.length ? '<div class="sec"><h2>Channels</h2><span class="mu" style="font-size:13px">' + chans.length + '</span></div><div class="rows">' + chans.map(row).join('') + '</div>' : '';
        if (j === null) h += '<div class="msg mu">Searching the guide</div>';
        else if (j.progs.length) h += '<div class="sec"><h2>Programmes</h2><span class="mu" style="font-size:13px">' + (j.total > j.progs.length ? 'first ' + j.progs.length + ' of ' + j.total : j.total) + '</span></div><div class="shows hits">' + j.progs.map((x) => hit(x, j.now)).join('') + '</div>';
        else if (!chans.length) h += '<div class="msg mu">Nothing in the guide</div>';
        const keep = document.getElementById('any');
        hits.innerHTML = h + '<div id="any">' + (keep ? keep.innerHTML : '') + '</div>';
      };
      // Any film or series, on TV or not. Each opens its own page, with Nuvio first.
      const anyRow = (x) => '<a class="showrow" href="#/title/' + x.kind + '/' + x.tmdb + '"><span class="mid"><b>' + esc(x.title) + '</b><span>' +
        esc([x.kind === 'tv' ? 'Series' : 'Film', x.year || '', x.rating ? 'rated ' + x.rating : '', x.seen ? 'seen' : '', x.listed ? 'on your watchlist' : ''].filter(Boolean).join(' \u00b7 ')) + '</span></span>' +
        (x.tv ? '<span class="live">' + (x.tv.on ? 'On now' : 'On TV') + '</span>' : '') + '</a>';
      const drawAny = (a) => {
        const el = document.getElementById('any');
        if (my !== Q.seq || !el) return;
        el.innerHTML = a && a.list.length ? '<div class="sec"><h2>Films and series</h2><span class="mu" style="font-size:13px">' + a.list.length + '</span></div><div class="shows hits">' + a.list.map(anyRow).join('') + '</div>' : '';
      };
      draw(null);
      Q.timer = setTimeout(() => {
        api('/api/search?q=' + encodeURIComponent(text)).then(draw).catch(() => draw({ progs: [], total: 0 }));
        api('/api/find?q=' + encodeURIComponent(text)).then(drawAny).catch(() => drawAny(null));
      }, 250);
    };
    q.addEventListener('input', run);
    if (Q.s) { q.value = Q.s; run(); }   // coming back from a details page: the search is still there
    q.focus();
  }

  // ---------- guide ----------
  const G = { start: 0, hours: 6, pxm: 3.4, pick: null, from: 0 };
  const dayStart = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); };
  async function guide() {
    const wide = window.innerWidth >= 900;
    const chw = wide ? 160 : 84;
    if (!G.start) G.start = Math.floor(Date.now() / 1800000) * 1800000;
    view.innerHTML = '<div class="gpage"><div class="ghead"><div class="top"><h1>Guide</h1>' +
      '<div style="display:flex;gap:8px"><button class="chip" data-shift="-3">Earlier</button><button class="chip" data-shift="0">Now</button><button class="chip" data-shift="3">Later</button></div></div>' +
      chips() + '<div class="gdays" id="gdays"></div></div><div class="grid" id="grid"><div class="msg mu" style="margin:20px">Loading guide</div></div><div id="sheet"></div></div>';
    putChips();
    let j;
    try { j = await api('/api/guide?start=' + G.start + '&hours=' + G.hours); } catch (e) {
      document.getElementById('grid').innerHTML = '<div class="msg" style="margin:20px">The guide could not be loaded.</div>'; return;
    }
    if (!location.hash.startsWith('#/guide')) return;
    const progs = new Map(j.channels.map((c) => [c.id, c.progs]));
    const now = Date.now(), width = G.hours * 60 * G.pxm;
    // the days the guide holds, back and forward, as on a TV guide
    G.from = j.from || 0;
    const days = document.getElementById('gdays');
    if (days && j.from && j.to) {
      const sel = dayStart(G.start), today = dayStart(now);
      let dh = '';
      for (let d = dayStart(j.from), n = 0; d <= j.to && n < 21; d = dayStart(d + 30 * 3600000), n++) {
        dh += '<button class="gday' + (d === sel ? ' on' : '') + '" data-day="' + d + '" aria-pressed="' + (d === sel) + '">' +
          (d === today ? 'Today' : new Date(d).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' })) + '</button>';
      }
      days.innerHTML = dh;
      const on = days.querySelector('.gday.on');
      if (on) days.scrollLeft = on.offsetLeft - (days.clientWidth - on.offsetWidth) / 2;
    }
    const x = (t) => chw + ((t - G.start) / 60000) * G.pxm;
    let h = '<div class="gin" style="width:' + (chw + width) + 'px;--chw:' + chw + 'px"><div class="ruler">';
    for (let t = G.start; t < j.end; t += 1800000) h += '<span style="left:' + x(t) + 'px">' + hm(t) + '</span>';
    h += '</div>';
    for (const c of shown()) {
      h += '<div class="grow"><a class="gch" href="#/watch/' + c.id + '"><span>' + esc(c.num == null ? '' : c.num) + '</span><b>' + esc(c.name) + '</b></a>';
      for (const p of progs.get(c.id) || []) {
        const l = Math.max(x(p.s), chw), r = Math.min(x(p.e), chw + width);
        if (r - l < 6) continue;
        h += '<button class="pg' + (p.s <= now && p.e > now ? ' on' : p.e <= now ? ' pgpast' : '') + '" style="left:' + (l + 2) + 'px;width:' + (r - l - 4) + 'px" data-ch="' + c.id + '" data-s="' + p.s + '"><b>' + esc(p.t) + '</b><span>' + hm(p.s) + '</span></button>';
      }
      h += '</div>';
    }
    if (now >= G.start && now < j.end) h += '<div class="nowline" style="left:' + x(now) + 'px"></div><div class="nowtag" style="left:' + x(now) + 'px">' + hm(now) + '</div>';
    h += '</div>';
    const grid = document.getElementById('grid');
    grid.innerHTML = h;
    if (now >= G.start && now < j.end) grid.scrollLeft = Math.max(0, x(now) - chw - 40);
  }
  // Keep the mini player clear of the Guide's quick sheet.
  function lift(px) { document.getElementById('player').style.setProperty('--lift', (window.innerWidth >= 1100 ? 0 : px || 0) + 'px'); }   // on wide screens the sheet is a side panel
  async function pick(chId, s) {
    const c = byId(chId), sheet = document.getElementById('sheet');
    if (!c || !sheet) return;
    let p = null;
    try { const j = await api('/api/channel/' + chId + '?s=' + s); p = j.prog || j.progs.find((q) => q.s === s) || null; } catch (e) { /* brief only */ }
    const now = Date.now(), on = p && p.s <= now && p.e > now, gone = p && p.e <= now;
    const title = p ? p.t : 'Programme';
    sheet.innerHTML = '<div class="sheet">' + (on ? '<span class="live">On now</span> ' : '') +
      '<span class="mu" style="font-size:12px">' + (gone ? 'Shown ' + dayLabel(p.s) + ' on ' : '') + esc((c.num == null ? '' : c.num + ' ') + c.name) + (p ? ', ' + hm(p.s) + ' to ' + hm(p.e) : '') + '</span>' +
      '<div class="t">' + esc(title) + '</div>' +
      (p && (p.st || p.ep) ? '<div class="mu" style="font-size:12px">' + esc([p.ep, p.st].filter(Boolean).join(' ')) + '</div>' : '') +
      (p && p.d ? '<p>' + esc(p.d) + '</p>' : '') +
      '<div class="acts">' + (gone ? '<a class="btn" href="#/prog/' + c.id + '/' + p.s + '">Catch up</a><a class="btn plain" href="#/watch/' + c.id + '">Go to channel</a>'
        : '<a class="btn" href="#/watch/' + c.id + '">' + (on ? 'Watch' : 'Go to channel') + '</a>' + (p ? '<a class="btn plain" href="#/prog/' + c.id + '/' + p.s + '">More details</a>' : '')) +
      '<button class="btn plain icon" data-close aria-label="Close details">&times;</button></div></div>';
    lift(sheet.offsetHeight);
  }

  // ---------- watch ----------
  // The player page is built once and then re-tuned in place, so changing
  // channel does not drop out of full screen.
  const W = { group: '', open: false, hide: 0, bannerT: 0, touch: null, mode: 'off', pauseT: 0, lastId: '', from: '', cur: null, byRotate: false,
    prev: store.get('prev', ''), opts: false, locked: false, sleepAt: 0, sleepMin: 0, sleepT: 0, lockT: 0, holdT: 0, stripAt: 0, stripId: '' };
  const PAUSE_LIMIT_MS = 120000;   // a paused stream still holds a connection, so let it go
  // ----- the TV app's own player (app 0.1.6 on). The picture is decoded by the app and shown behind the page, which goes
  // see-through where the video was; the controls, the channel list and the messages stay the page's own. Where the app
  // has no player, or it is switched off in Settings, or it fails before a picture, the page's player is used as before.
  const NP = { app: () => { try { return TVW && !!(window.HomeTVApp && typeof window.HomeTVApp.playerLoad === 'function'); } catch (e) { return false; } },
    on: () => NP.app() && store.get('tvplayer', 'app') !== 'page',
    call: (name, a, b) => { try { const f = window.HomeTVApp[name]; if (typeof f !== 'function') return false; if (b !== undefined) window.HomeTVApp[name](a, b); else if (a !== undefined) window.HomeTVApp[name](a); else window.HomeTVApp[name](); return true; } catch (e) { return false; } },
    note: (o) => { try { fetch('/api/app/log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ kind: 'player' }, o)) }).catch(() => {}); } catch (e) { /* best effort */ } } };
  window.hometvPlayer = (ev) => {
    const p = S.play;
    if (!p || !p.native || !ev) return;
    if (ev.state === 'playing') { if (!p.shown) { p.shown = true; if (p.onShown) p.onShown(); } }
    else if (ev.state === 'format') { if (!p.noted) { p.noted = true; NP.note({ what: 'format', ch: p.id, video: ev.video || '', size: ev.size || '', fps: ev.fps || 0, hdr: ev.hdr || '', audio: ev.audio || '', decoder: ev.decoder || '' }); } }
    else if (ev.state === 'error') { NP.note({ what: 'error', ch: p.id, code: ev.code || '', shown: !!p.shown }); if (p.shown) { if (p.stopped) p.stopped(); } else if (p.onFail) p.onFail(ev.code || ''); }
    else if (ev.state === 'ended') { if (p.stopped) p.stopped(); }
  };
  // ----- inside the TVphile-based app ("Home TV base", from 0.42.0). There the app's own guide and player show live TV
  // and this page is its Discover screen. A live card asks the app for the channel and this page stays where it is;
  // the menu gains the app's Live TV, guide, Sports and Radar, and Nuvio. The app says so by offering playChannel.
  const BASE = TVW && (() => { try { return !!(window.HomeTVApp && typeof window.HomeTVApp.playChannel === 'function'); } catch (e) { return false; } })();
  const baseCall = (name, arg) => { try { window.HomeTVApp[name](arg); return true; } catch (e) { return false; } };
  const basePlay = (id) => { const c = byId(id); return baseCall('playChannel', JSON.stringify({ id: String(id), name: c ? c.name : '', num: c && c.num != null ? c.num : null })); };
  if (BASE) {
    document.documentElement.classList.add('base');
    const menu = document.querySelector('nav.tabs'), g = menu && menu.querySelector('a[data-tab="guide"]');
    const item = (what, label, d) => '<a href="#/home" data-base="' + what + '"><svg aria-hidden="true" viewBox="0 0 24 24">' + d + '</svg>' + label + '</a>';
    if (g) {
      g.removeAttribute('data-tab'); g.dataset.base = 'guide'; g.setAttribute('href', '#/home'); g.lastChild.textContent = 'TV guide';
      g.insertAdjacentHTML('beforebegin', item('player', 'Live TV', '<rect x="3" y="5" width="18" height="12" rx="2"/><path d="M8 21h8"/>'));
      g.insertAdjacentHTML('afterend', item('sports', 'Sports', '<circle cx="12" cy="12" r="8"/><path d="M12 4v16M4 12h16"/>') +
        item('radar', 'Radar', '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 12l6-6"/>') +
        item('nuvio', 'Nuvio', '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M10 9l5 3-5 3z"/>'));
    }
    // Before anything else sees the press: a live card or one of the app's menu entries never changes this page.
    document.addEventListener('click', (ev) => {
      const a = ev.target && ev.target.closest ? ev.target.closest('a[data-base], a[href^="#/watch/"]') : null;
      if (!a) return;
      ev.preventDefault();
      if (a.dataset.base) baseCall(a.dataset.base === 'nuvio' ? 'openApp' : 'openScreen', a.dataset.base);
      else basePlay(a.getAttribute('href').slice(8));
    }, true);
  }
  function endSession() {
    const p = S.play; S.play = null;
    clearTimeout(W.pauseT);
    if (!p) return;
    clearInterval(p.timer); clearTimeout(p.retryT);
    if (p.hls) { try { p.hls.destroy(); } catch (e) { /* gone */ } }
    if (p.native) { NP.call('playerStop'); document.documentElement.classList.remove('nplay'); }
    if (p.session) navigator.sendBeacon('/api/stop?s=' + p.session + '&c=' + cid);
  }
  function stopPlay() { endSession(); clearTimeout(W.hide); clearTimeout(W.bannerT); clearTimeout(W.zapT); W.zapping = false; setMode('off'); }
  // full: the player page. mini: a small floating player on every other page. off: nothing playing.
  function setMode(mode) {
    const host = document.getElementById('player'), v = document.getElementById('v');
    W.mode = mode;
    host.className = 'player ' + mode;
    document.getElementById('content').classList.toggle('watching', mode === 'full');
    if (!v) return;
    if (mode !== 'full') { setLock(false); setOpts(false); }
    v.controls = mode === 'full' && !W.locked && !TVW;
    pauseInfo();
    if (mode !== 'full') {
      if (W.open) setList(false);
      if (inFull()) document.exitFullscreen().catch(() => {});
    }
  }
  // Stop the stream and say why, with a button to carry on.
  function halt(title, detail) {
    endSession();
    if (W.mode !== 'full') return setMode('off');
    setLock(false); setOpts(false);
    const over = document.getElementById('over');
    over.hidden = false;
    pauseInfo(false);
    over.innerHTML = '<b>' + esc(title) + '</b><span style="font-size:13px">' + esc(detail) + '</span><button class="btn" data-retry>Carry on watching</button>';
  }
  function autoStop() {
    const v = document.getElementById('v');
    if (!v || !v.paused || !S.play || !S.play.session) return;
    halt('Stopped after a long pause', 'This frees the connection for the TVs.');
  }
  // ---------- player extras: picture size, sleep timer, screen lock, last channel ----------
  function applyFit() { const v = document.getElementById('v'); if (v) v.style.objectFit = store.get('fit', 'contain'); if (S.play && S.play.native) NP.call('playerFit', store.get('fit', 'contain')); }
  function renderOpts() {
    const box = document.getElementById('opts'); if (!box) return;
    const fit = store.get('fit', 'contain');
    box.innerHTML = '<div class="ol">Picture size</div><div class="oseg" role="group" aria-label="Picture size">' +
      [['contain', 'Fit'], ['cover', 'Fill'], ['fill', 'Stretch']].map((f) => '<button data-fit="' + f[0] + '" class="' + (fit === f[0] ? 'on' : '') + '" aria-pressed="' + (fit === f[0]) + '">' + f[1] + '</button>').join('') + '</div>' +
      '<div class="ol">Sleep timer' + (W.sleepAt ? '<span>stops at ' + hm(W.sleepAt) + '</span>' : '<span>minutes</span>') + '</div><div class="oseg" role="group" aria-label="Sleep timer, minutes">' +
      [0, 15, 30, 60, 90].map((m) => '<button data-sleep="' + m + '" class="' + (W.sleepMin === m ? 'on' : '') + '" aria-pressed="' + (W.sleepMin === m) + '">' + (m || 'Off') + '</button>').join('') + '</div>' +
      '<button class="obtn" data-lock>' + ICON.lock + 'Lock the screen</button>';
  }
  function setOpts(open) {
    const box = document.getElementById('opts'), st = document.getElementById('stage'); if (!box) return;
    W.opts = open; box.hidden = !open; st.classList.toggle('optsopen', open);
    const btn = st.querySelector('[data-more]'); if (btn) btn.setAttribute('aria-expanded', String(open));
    if (open) { renderOpts(); poke(); }
  }
  function setSleep(min) {
    clearTimeout(W.sleepT);
    W.sleepMin = min; W.sleepAt = min ? Date.now() + min * 60000 : 0;
    if (min) W.sleepT = setTimeout(() => { W.sleepAt = 0; W.sleepMin = 0; if (S.play) halt('Sleep timer ended', 'Playback has stopped.'); }, min * 60000);
    renderOpts();
  }
  // Locked: the picture ignores touches. Tap shows the unlock button; hold it to unlock.
  function setLock(on) {
    const lk = document.getElementById('lock'), st = document.getElementById('stage'), v = document.getElementById('v'); if (!lk) return;
    W.locked = on; lk.hidden = !on; st.classList.toggle('locked', on);
    v.controls = !on && W.mode === 'full';
    if (on) { setOpts(false); if (W.open) setList(false); flashLock(); }
  }
  function flashLock() {
    const lk = document.getElementById('lock'); if (!lk) return;
    lk.classList.add('peek'); clearTimeout(W.lockT);
    W.lockT = setTimeout(() => { const el = document.getElementById('lock'); if (el) el.classList.remove('peek'); }, 3000);
  }
  function showPrev() {
    const b = document.getElementById('prevbtn'); if (!b) return;
    const c = W.prev && W.prev !== curId() ? byId(W.prev) : null;
    b.hidden = !c;
    if (c) b.setAttribute('aria-label', 'Last channel: ' + c.name);
  }
  // Pop out: the picture in a small window that stays on top of other apps (the browser's picture-in-picture).
  // The stream carries on while this tab is in the background. Shown only where the browser can do it.
  const pipOk = () => !!document.pictureInPictureEnabled && typeof HTMLVideoElement !== 'undefined' && 'requestPictureInPicture' in HTMLVideoElement.prototype;
  const inPip = () => !!document.pictureInPictureElement;
  function togglePip() {
    const v = document.getElementById('v'); if (!v || !pipOk()) return;
    if (inPip()) document.exitPictureInPicture().catch(() => {});
    else v.requestPictureInPicture().catch(() => { toastPip(); });   // refused while nothing has loaded yet
  }
  function toastPip() { const b = document.getElementById('pipbtn'); if (!b) return; b.classList.add('nope'); setTimeout(() => b.classList.remove('nope'), 600); }
  function showPip() {
    const on = inPip();
    document.querySelectorAll('[data-pip]').forEach((b) => {
      b.hidden = !pipOk(); b.setAttribute('aria-pressed', on);
      b.setAttribute('aria-label', on ? 'Back to this page' : 'Pop out: a small window over other apps'); b.title = on ? 'Back to this page' : 'Pop out: a small window that stays on top';
      const l = b.querySelector('.lbl'); if (l) l.textContent = on ? 'Back to page' : 'Pop out';
    });
    const st = document.getElementById('stage'); if (st) st.classList.toggle('popped', on);
  }
  // What the small window and the keyboard's media keys show and do: the programme, and channel down and up.
  function mediaInfo(c) {
    if (!('mediaSession' in navigator) || typeof MediaMetadata === 'undefined') return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({ title: c.now ? c.now.t : c.name, artist: chLabel(c), album: 'Home TV' });
      navigator.mediaSession.setActionHandler('previoustrack', () => zap(-1));
      navigator.mediaSession.setActionHandler('nexttrack', () => zap(1));
    } catch (e) { /* not supported here */ }
  }
  // The server decides when a paused or out-of-sight stream is let go, because a locked phone
  // cannot be trusted to keep time. This tells it which state we are in.
  function report() {
    const p = S.play, v = document.getElementById('v');
    if (!p || !p.session || !v) return;
    const unseen = document.hidden && !document.pictureInPictureElement;
    const st = p.native ? 'ok' : v.paused ? (unseen ? 'away' : 'paused') : 'ok';
    if (st === p.st) return;
    p.st = st;
    navigator.sendBeacon('/api/state?s=' + p.session + '&c=' + cid + '&st=' + st);
  }
  const curId = () => { const m = /^#\/watch\/([\w-]+)/.exec(location.hash); return m ? m[1] : (S.play ? S.play.id : ''); };
  const inFull = () => !!document.fullscreenElement && document.fullscreenElement.id === 'stage';
  function poke() {
    const st = document.getElementById('stage'); if (!st) return;
    if (W.locked) return;
    st.classList.add('show'); clearTimeout(W.hide);
    W.hide = setTimeout(() => { const el = document.getElementById('stage'); if (el && !W.open && !W.opts) el.classList.remove('show'); }, 4000);
    const c = S.play && byId(S.play.id);
    if (c && (W.stripId !== c.id || Date.now() - W.stripAt > 20000)) strip(c);
  }
  function listChannels() {
    if (W.group === '__fav') return S.favs.map(byId).filter(Boolean);
    return S.channels.filter((c) => c.group === W.group);
  }
  function renderList() {
    const box = document.getElementById('chlist'); if (!box) return;
    const cur = curId();
    const tabs = groups().map((g) => [g, g]).concat(S.favs.length ? [['__fav', 'Favourites']] : []);
    box.innerHTML = '<div class="clhead"><h2>Channels</h2><button class="rb" data-listclose aria-label="Close channel list">&times;</button></div>' +
      '<div class="cltabs">' + tabs.map((t) => '<button class="chip' + (W.group === t[0] ? ' on' : '') + '" data-lg="' + esc(t[0]) + '">' + esc(t[1]) + '</button>').join('') + '</div>' +
      '<div class="clrows">' + (listChannels().map((c) =>
        '<button class="clrow' + (c.id === cur ? ' on' : '') + '" data-tune="' + c.id + '"' + (c.id === cur ? ' aria-current="true"' : '') + '>' +
        '<span class="num">' + esc(c.num == null ? '' : c.num) + '</span><span class="mid"><b>' + esc(c.name) + '</b>' +
        '<span>' + esc(c.now ? c.now.t : 'No information') + '</span>' +
        (c.next ? '<span class="nx">' + hm(c.next.s) + ' ' + esc(c.next.t) + '</span>' : '') + '</span></button>').join('') ||
        '<div class="clempty">No channels here yet.</div>') + '</div>';
    const on = box.querySelector('.clrow.on'); if (on) on.scrollIntoView({ block: 'center' });
    const tab = box.querySelector('.cltabs .on'); if (tab) tab.scrollIntoView({ inline: 'center', block: 'nearest' });
  }
  function setList(open) {
    const box = document.getElementById('chlist'), scrim = document.getElementById('scrim');
    if (!box) return;
    W.open = open;
    if (open) {
      const c = byId(curId());
      if (c && !listChannels().some((x) => x.id === c.id)) W.group = c.group;
      renderList();
    }
    box.classList.toggle('open', open); box.setAttribute('aria-hidden', String(!open));
    const st = document.getElementById('stage'); if (st) st.classList.toggle('listopen', open);
    if (scrim) scrim.hidden = !open;
    poke();
  }
  function go(id) { if (id && id !== curId()) location.replace('#/watch/' + id); }
  function zap(dir) {
    const c = byId(curId()); if (!c) return;
    if (!listChannels().some((x) => x.id === c.id)) W.group = c.group;
    const list = listChannels(); const i = list.findIndex((x) => x.id === c.id);
    if (list.length > 1) go(list[(i + dir + list.length) % list.length].id);
  }
  // Now and next for the channel on screen. Shown with the controls: on a tap, and when a channel starts.
  function strip(c) {
    const b = document.getElementById('banner'); if (!b || !c) return;
    const w = W.cur && W.cur.id === c.id ? W.cur : null, now = Date.now() + (w ? w.off : 0);
    const cur = w ? (w.cur && w.cur.e > now ? w.cur : null) : c.now, next = w ? w.next : c.next;
    W.stripId = c.id; W.stripAt = Date.now();
    b.innerHTML = '<span class="num">' + esc(c.num == null ? '' : c.num) + '</span><span class="bi"><b>' + esc(c.name) + '</b>' +
      (cur ? '<span class="bl">' + esc(cur.t) + '</span><span class="bx bbar"><i style="width:' + pct(cur, now).toFixed(0) + '%"></i></span>' : '') +
      (cur ? '<span class="bx bl">Until ' + hm(cur.e) + '</span>' : '') +
      (next ? '<span class="bx bl">Next ' + hm(next.s) + ' &middot; ' + esc(next.t) + '</span>' : '') + '</span>';
  }
  function banner(c) { strip(c); poke(); }
  // Programme details over the picture while paused. Always dark, whatever the theme,
  // because it sits on the picture. Kept to the left so it clears the play button.
  function pauseInfo(force) {
    const box = document.getElementById('pinfo'), st = document.getElementById('stage'), v = document.getElementById('v'), over = document.getElementById('over');
    if (!box) return;
    const c = S.play && byId(S.play.id);
    const on = force !== false && !!(c && S.play.session && !S.play.failed && W.mode === 'full' && v.paused && v.readyState >= 2 && over.hidden);
    box.hidden = !on; st.classList.toggle('paused', on);
    if (!on) return;
    const w = W.cur && W.cur.id === c.id ? W.cur : null;
    const now = Date.now() + (w ? w.off : 0), cur = w && w.cur && w.cur.e > now ? w.cur : null, next = w && w.next;
    let h = '<div class="pch">' + esc((c.num == null ? '' : c.num + ' ') + c.name) + '</div>';
    if (cur) {
      h += '<a class="pt" href="#/prog/' + c.id + '/' + cur.s + '">' + esc(cur.t) + '<span aria-hidden="true"> &rsaquo;</span></a>';
      if (cur.ep || cur.st) h += '<div class="pep">' + esc([cur.ep, cur.st].filter(Boolean).join(' ')) + '</div>';
      h += '<div class="ptime"><span>' + hm(cur.s) + '</span><span class="pbar"><i style="width:' + pct(cur, now).toFixed(0) + '%"></i></span><span>' + hm(cur.e) + '</span></div>';
      if (cur.d) h += '<p class="pd">' + esc(cur.d) + '</p>';
    } else h += '<div class="pt">' + esc(c.name) + '</div>';
    if (next) h += '<div class="pnext">Next ' + hm(next.s) + ' &middot; ' + esc(next.t) + '</div>';
    box.innerHTML = '<div class="pin">' + h + '</div>';
  }
  // The video's own full-screen button is switched off (controlslist): it fills the screen with the
  // video alone, where Back, Channels and the paused details cannot show. The app's button fills
  // the screen with the whole stage instead.
  function ensureStage() {
    if (document.getElementById('stage')) return;
    document.getElementById('player').innerHTML = '<div class="stage show" id="stage"><video id="v" playsinline controls controlslist="nofullscreen" poster="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"></video>' +
      '<div class="over" id="over"></div><div class="pinfo" id="pinfo" hidden></div>' +
      '<div class="hud"><button class="rb wide" data-leave>' + ICON.back + '<span class="lbl">Back</span></button>' +
      '<button class="rb wide" data-list aria-label="Channels">' + ICON.list + '<span class="lbl">Channels</span></button><span style="flex:1"></span>' +
      '<button class="rb" data-prev id="prevbtn" hidden aria-label="Last channel">' + ICON.prev + '</button>' +
      '<button class="rb" data-more aria-label="More options" aria-expanded="false">' + ICON.more + '</button>' +
      '<button class="rb" data-pip id="pipbtn" hidden aria-pressed="false">' + ICON.pip + '</button>' +
      '<button class="rb" data-full aria-label="Full screen">' + ICON.full + '</button></div>' +
      '<div class="opts" id="opts" hidden></div>' +
      '<div class="banner" id="banner"></div><div class="scrim" id="scrim" data-listclose hidden></div>' +
      '<aside class="chlist" id="chlist" aria-label="Channels" aria-hidden="true"></aside>' +
      '<div class="lock" id="lock" hidden><button class="rb wide unlock" id="unlock">' + ICON.lock + 'Hold to unlock</button></div></div>' +
      '<div class="minibar"><span id="minilabel"></span><button data-ministop aria-label="Stop playing">&times;</button></div>';
    const st = document.getElementById('stage'), v = document.getElementById('v');
    W.open = false; W.group = ''; W.opts = false; W.locked = false;
    applyFit();
    v.addEventListener('enterpictureinpicture', () => { showPip(); report(); });
    v.addEventListener('leavepictureinpicture', () => { showPip(); report(); });
    showPip();
    // A mouse moving over the picture shows the controls. A tap on the picture toggles them:
    // it shows them, and a second tap puts them away at once instead of waiting four seconds.
    st.addEventListener('pointermove', (ev) => { if (ev.pointerType !== 'touch') poke(); }, { passive: true });
    st.addEventListener('pointerdown', (ev) => {
      const onPicture = ev.pointerType !== 'mouse' && !ev.target.closest('.hud,.opts,.chlist,.pinfo,.lock,.banner,.over,.scrim');
      if (onPicture && st.classList.contains('show') && !W.open && !W.opts && !W.locked) { clearTimeout(W.hide); st.classList.remove('show'); return; }
      poke();
    }, { passive: true });
    // Screen lock: a tap shows the unlock button, holding it for most of a second unlocks.
    const lk = document.getElementById('lock'), un = document.getElementById('unlock');
    lk.addEventListener('pointerdown', (ev) => { ev.stopPropagation(); flashLock(); });
    lk.addEventListener('click', (ev) => { ev.stopPropagation(); ev.preventDefault(); });
    const letGo = () => { clearTimeout(W.holdT); un.classList.remove('holding'); };
    un.addEventListener('pointerdown', () => { un.classList.add('holding'); clearTimeout(W.holdT); W.holdT = setTimeout(() => { letGo(); setLock(false); poke(); }, 800); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((t) => un.addEventListener(t, letGo));
    st.addEventListener('touchstart', (ev) => {
      const t = ev.touches[0];
      W.touch = ev.touches.length === 1 && !W.locked && !ev.target.closest('.chlist,.hud,.opts') ? { x: t.clientX, y: t.clientY } : null;
    }, { passive: true });
    st.addEventListener('touchend', (ev) => {
      if (!W.touch || !inFull()) { W.touch = null; return; }
      const t = ev.changedTouches[0], dx = t.clientX - W.touch.x, dy = t.clientY - W.touch.y; W.touch = null;
      if (Math.abs(dy) > 70 && Math.abs(dy) > 2 * Math.abs(dx)) zap(dy < 0 ? 1 : -1);
      else if (dx > 70 && Math.abs(dx) > 2 * Math.abs(dy)) setList(true);
    }, { passive: true });
    st.addEventListener('fullscreenchange', () => {
      // Opened with the button: hold the screen sideways. Opened by turning the phone: leave it
      // free, so turning the phone upright again can close full screen.
      if (!inFull()) { W.byRotate = false; if (W.locked) setLock(false); }
      else if (!W.byRotate && screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {});
      poke();
    });
    // Phones only: turning the phone sideways on the player page opens the app's full screen,
    // and turning it upright closes it again. Browsers allow full screen from a turn of the phone.
    const so = screen.orientation;
    if (so && so.addEventListener) so.addEventListener('change', () => {
      const land = String(so.type).indexOf('landscape') === 0;
      if (Math.min(screen.width, screen.height) >= 600) return;
      if (land && W.mode === 'full' && S.play && !S.play.failed && !document.fullscreenElement && st.requestFullscreen) {
        W.byRotate = true; st.requestFullscreen().catch(() => { W.byRotate = false; });
      } else if (!land && inFull() && W.byRotate) document.exitFullscreen().catch(() => {});
    });
    v.addEventListener('pause', () => {
      clearTimeout(W.pauseT); W.pauseT = setTimeout(autoStop, PAUSE_LIMIT_MS);
      pauseInfo(); report();
      const c = S.play && byId(S.play.id); if (c && !document.getElementById('pinfo').hidden) info(c);   // bring the details up to date
    });
    ['play', 'playing'].forEach((t) => v.addEventListener(t, () => { if (t === 'playing') clearTimeout(W.pauseT); pauseInfo(); report(); }));
    poke();
  }
  async function tune(id, again) {
    endSession();
    const over = document.getElementById('over'), v = document.getElementById('v');
    const c = byId(id);
    over.hidden = false;
    if (!c) { over.textContent = S.loaded ? 'That channel is not in the line-up.' : 'Loading channels'; return; }
    if (S.last && S.last !== id && byId(S.last)) { W.prev = S.last; store.set('prev', W.prev); }   // for the last-channel button
    S.last = id; store.set('last', id); W.lastId = id;
    store.set('recent', [id].concat(store.get('recent', []).filter((x) => x !== id)).slice(0, 12));
    showPrev();
    if (!W.group) W.group = c.group;
    document.getElementById('minilabel').textContent = (c.num == null ? '' : c.num + ' ') + c.name;
    mediaInfo(c);
    const play = S.play = { id, session: '', hls: null, timer: 0, retryT: 0, waiting: !!again, st: '', stopped: null };
    if (!again) over.textContent = 'Starting ' + c.name;   // while waiting, the waiting message stays up between tries
    pauseInfo(false);
    try { v.pause(); v.removeAttribute('src'); v.load(); } catch (e) { /* nothing loaded */ }
    const fail = (title, detail, button) => { if (S.play === play) { play.failed = true; if (W.mode === 'mini') return stopPlay(); over.hidden = false; over.innerHTML = '<b>' + esc(title) + '</b><span style="font-size:13px">' + esc(detail) + '</span><button class="btn" data-retry>' + (button || 'Try again') + '</button>'; } };
    // No free connection: wait, and try again by itself. The TVs come first.
    const wait = (title, detail, secs) => {
      if (S.play !== play) return;
      play.waiting = true;
      over.hidden = false;
      over.innerHTML = '<b>' + esc(title) + '</b><span style="font-size:13px">' + esc(detail) + '</span><button class="btn plain" data-stopwait>Stop waiting</button>';
      const next = () => {
        if (S.play !== play) return;
        if (document.hidden && !inPip()) { play.retryT = setTimeout(next, 5000); return; }   // nobody is looking: do not take a connection
        tune(id, true);
      };
      play.retryT = setTimeout(next, Math.max(5, secs || 10) * 1000);
    };
    // The stream stopped under us: ask the server why, and say so.
    const stopped = play.stopped = async () => {
      if (S.play !== play || play.failed || play.waiting) return;
      let y = {};
      try { y = await api('/api/why?c=' + cid + '&s=' + play.session); } catch (e) { /* say the plain thing */ }
      if (S.play !== play || play.failed || play.waiting) return;
      const free = 'This frees the connection for the TVs.';
      if (!y.alive && y.why === 'tv') {
        if (play.hls) { try { play.hls.destroy(); } catch (e) { /* gone */ } play.hls = null; }
        play.session = '';
        return wait('A TV needed the connection', 'The TVs come first. This starts again by itself when a connection is free.', 25);
      }
      if (!y.alive && (y.why === 'away' || y.why === 'gone')) return fail('Stopped while you were away', free, 'Carry on watching');
      if (!y.alive && y.why === 'paused') return fail('Stopped after a long pause', free, 'Carry on watching');
      fail('Playback stopped', 'The stream ended.');
    };
    info(c); if (W.open) renderList();
    play.timer = setInterval(() => { if (S.play === play) info(c); }, 60000);
    let j;
    try { j = await api('/api/play/' + id + '?c=' + cid); } catch (e) {
      if (e.message === 'busy') return wait(e.why === 'tv' ? 'A TV has just taken the connection' : 'Waiting for a free connection',
        e.why === 'app' ? 'Too many channels are playing through Home TV. This starts by itself when one stops.' : 'The TVs come first. This starts by itself when a connection is free.', e.retry);
      if (e.why === 'setup') return fail('The player is still starting up', e.detail || 'Try again in a minute.');
      return fail('This channel did not start', 'The stream may be down. ' + (e.detail || ''));
    }
    if (S.play !== play) { navigator.sendBeacon('/api/stop?s=' + j.session + '&c=' + cid); return; }
    play.session = j.session; play.waiting = false;
    const start = () => { if (S.play !== play) return; v.play().then(() => { over.hidden = true; banner(c); }).catch(() => {
      over.hidden = false; over.innerHTML = '<button class="btn" data-tap>Tap to play</button>'; report();
    }); };
    const inPage = () => {
      if (window.Hls && window.Hls.isSupported()) {
        play.hls = new window.Hls({ liveSyncDurationCount: 3, lowLatencyMode: false });
        play.hls.on(window.Hls.Events.ERROR, (ev, d) => { if (d.fatal) stopped(); });
        play.hls.loadSource(j.url); play.hls.attachMedia(v);
        play.hls.on(window.Hls.Events.MANIFEST_PARSED, start);
      } else if (v.canPlayType('application/vnd.apple.mpegurl')) {
        v.src = j.url; v.addEventListener('loadedmetadata', start, { once: true });
        v.addEventListener('error', () => stopped(), { once: true });
      } else fail('This browser cannot play the stream', 'Try Chrome, Edge or Safari.');
    };
    if (NP.on() && W.mode === 'full') {
      // the TV app plays it; the page shows through to the picture behind it
      play.native = true;
      play.onShown = () => { if (S.play !== play) return; clearTimeout(play.nt); over.hidden = true; banner(c); };
      const back = (why) => {   // no picture from the app's player: the page's own player takes the same stream
        if (S.play !== play || !play.native) return;
        clearTimeout(play.nt); play.native = false; NP.call('playerStop'); document.documentElement.classList.remove('nplay');
        NP.note({ what: 'fell back', ch: id, why }); inPage();
      };
      play.onFail = back;
      play.nt = setTimeout(() => { if (S.play === play && play.native && !play.shown) back('no picture in 20 s'); }, 20000);
      document.documentElement.classList.add('nplay');
      if (!NP.call('playerLoad', location.origin + j.url, store.get('fit', 'contain'))) back('the app refused');
    } else inPage();
  }
  async function info(c) {
    const box = document.getElementById('info');
    if (!box) return;
    let j = { progs: [], now: Date.now() };
    try { j = await api('/api/channel/' + c.id); } catch (e) { /* show the channel alone */ }
    if (!document.getElementById('info')) return;
    const now = j.now, cur = j.progs.find((p) => p.s <= now && p.e > now), next = j.progs.filter((p) => p.s > now).slice(0, 4);
    W.cur = { id: c.id, cur, next: next[0], off: now - Date.now() };
    if (!document.getElementById('pinfo').hidden) pauseInfo();
    let h = '<div class="mu" style="font-size:13px">' + esc((c.num == null ? '' : c.num + ' ') + c.name) + '</div>' +
      (cur ? '<h1><a class="tlink" href="#/prog/' + c.id + '/' + cur.s + '">' + esc(cur.t) + '<span aria-hidden="true"> &rsaquo;</span></a></h1>' : '<h1>' + esc(c.name) + '</h1>');
    if (cur) {
      if (cur.ep || cur.st) h += '<div class="mu" style="font-size:13px;margin-top:2px">' + esc([cur.ep, cur.st].filter(Boolean).join(' ')) + '</div>';
      h += '<div class="span" style="margin-top:12px"><span>' + hm(cur.s) + '</span><span class="bar"><i style="width:' + pct(cur, now).toFixed(0) + '%"></i></span><span>' + hm(cur.e) + '</span></div>';
      if (cur.d) h += '<p>' + esc(cur.d) + '</p>';
    }
    h += '<div class="acts"><button class="btn plain star' + (isFav(c.id) ? ' on' : '') + '" data-fav="' + c.id + '">' + ICON.star + (isFav(c.id) ? 'Favourite' : 'Add favourite') + '</button>' +
      (pipOk() ? '<button class="btn plain" data-pip aria-pressed="' + inPip() + '" title="A small window that stays on top of other apps">' + ICON.pip + '<span class="lbl">' + (inPip() ? 'Back to page' : 'Pop out') + '</span></button>' : '') +
      '<button class="btn plain" data-full>' + ICON.full + 'Full screen</button></div>';
    if (next.length) h += '<div class="sec"><h2>Up next on this channel</h2></div>' + next.map((p) =>
      '<a class="next" href="#/prog/' + c.id + '/' + p.s + '"><span class="num">' + hm(p.s) + '</span><span>' + esc(p.t) + '</span><span class="mu" style="font-size:12px">' + Math.round((p.e - p.s) / 60000) + ' min</span></a>').join('');
    box.innerHTML = h;
  }

  // ---------- programme details ----------
  const D = { j: null, open: 0, season: null, key: '', ask: null, paste: false, said: '' };
  const dayLabel = (t) => {
    const d = new Date(t), n = new Date(); const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diff = Math.round((day(d) - day(n)) / 86400000);
    return diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow' : diff === -1 ? 'Yesterday' : d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  };
  const epCode = (e) => (e ? 'Series ' + e.s + ', episode ' + e.e : '');
  const parseEp = (ep) => { const m = /S\s*(\d+)\s*[ ,.:-]*\s*E(?:p)?\s*(\d+)/i.exec(ep || ''); return m ? { s: +m[1], e: +m[2] } : null; };
  async function prog(chId, start) {
    const key = chId + '/' + start;
    if (D.key !== key) { D.key = key; D.j = null; D.open = 0; D.season = null; D.ask = null; D.paste = false; D.said = '';
      view.innerHTML = '<div class="page"><div class="msg mu">Loading details</div></div>'; }
    let j;
    try { j = await api('/api/programme?ch=' + chId + '&s=' + start); } catch (e) {
      view.innerHTML = '<div class="page"><div class="top"><h1>Details</h1></div><div class="msg">That programme is no longer in the guide.</div><a class="btn plain" href="#/guide">Back to the guide</a></div>'; return;
    }
    if (D.key !== key || !location.hash.startsWith('#/prog/')) return;
    D.j = j; D.season = j.season; D.open = j.ep ? j.ep.e : (j.mine && j.mine.next && j.season && j.mine.next.s === j.season.n ? j.mine.next.e : 0);
    renderDetail();
  }
  // Under the buttons: a question after a tap ("was that the right place?"), and a box to paste a link into.
  // Where a link lands, in a couple of words: shown first on its button.
  const goes = (note, episodic) => ({ 'its own page': episodic ? 'Programme page' : 'Film page', 'all episodes': 'All episodes', search: 'Search',
    'via TMDB': 'Via TMDB', 'open and search': 'Open and search' }[note] || (note ? note.charAt(0).toUpperCase() + note.slice(1) : ''));
  function askBar() {
    const w = D.j && D.j.ways; if (!w) return '';
    let h = '';
    if (D.ask) {
      const a = D.ask;
      h += '<div class="wbar" role="group" aria-label="About the link you opened">' + (a.ask === 'remove'
        ? '<span>' + esc(a.name) + ': a link you added.</span><span class="wbtns"><button class="btn plain" data-verdict="0">Remove it</button><button class="btn plain" data-askclose>Keep it</button></span>'
        : '<span>' + (a.ep ? 'Did ' + esc(a.name) + ' open the right episode?'
            : 'Did ' + esc(a.name) + ' open ' + esc(D.j.tmdb ? D.j.tmdb.title : D.j.prog.t) + '?' + (w.episodic ? '<small>This link goes to the programme, not to one episode, so any episode counts.</small>' : '')) +
          '</span><span class="wbtns"><button class="btn" data-verdict="1">Right place</button><button class="btn plain" data-verdict="0">Wrong</button><button class="btn plain" data-askclose aria-label="Not now">Not now</button></span>') + '</div>';
    }
    if (D.said) h += '<div class="wsaid" role="status">' + esc(D.said) + '</div>';
    h += D.paste
      ? '<div class="wpaste"><label for="wlink">Paste a link from iPlayer, ITVX or another app</label><input id="wlink" class="find" type="url" inputmode="url" autocomplete="off" placeholder="https://">' +
        '<span class="wbtns"><button class="btn" data-savelink="programme">Save for the programme</button>' + (w.episodic ? '<button class="btn plain" data-savelink="episode">Save for this episode only</button>' : '') + '<button class="btn plain" data-paste>Cancel</button></span></div>'
      : '<button class="wadd" data-paste>Paste a link</button>';
    return h;
  }
  function drawAsk() { const el = document.getElementById('wask'); if (el) el.innerHTML = askBar(); }
  async function sendLink(body, done) {
    const key = D.key, parts = key.split('/');
    try {
      const r = await post('/api/link', Object.assign({ ch: parts[0], s: +parts[1] }, body));
      if (D.key !== key) return;
      D.said = done(r); D.ask = null; D.paste = false;
      D.j = await api('/api/programme?ch=' + parts[0] + '&s=' + parts[1]);
      if (D.key !== key) return;
      const y = view.scrollTop; renderDetail(); view.scrollTop = y;
    } catch (e) {
      if (D.key !== key) return;
      D.said = e.message === 'no link' ? 'That does not look like a link. It needs to start with https.' : 'That could not be saved. Try again.';
      drawAsk();
    }
  }
  function renderDetail() {
    const j = D.j; if (!j) return;
    const p = j.prog, t = j.tmdb, c = j.channel, now = Date.now(), on = p.s <= now && p.e > now;
    const img = (path, size) => (path ? j.img + size + path : '');
    const hero = t && t.backdrop ? img(t.backdrop, 'w780') : (p.i || (t && t.poster ? img(t.poster, 'w500') : ''));
    const meta = [];
    if (t) {
      if (t.kind === 'tv' ? t.years : t.year) meta.push(esc(t.kind === 'tv' ? t.years : t.year));
      if (t.cert) meta.push('<span class="cert">' + esc(t.cert) + '</span>');
      if (t.kind === 'movie' && t.runtime) meta.push(Math.floor(t.runtime / 60) + 'h ' + (t.runtime % 60) + 'm');
      if (t.kind === 'tv' && t.seasons.length) meta.push(t.seasons.length + ' series');
      if (t.genres.length) meta.push(esc(t.genres.join(', ')));
      if (t.rating) meta.push('<span class="score">&#9733; ' + t.rating + '</span>');
    } else {
      if (p.y) meta.push(esc(p.y));
      if (p.c) meta.push(esc(p.c));
      meta.push(Math.round((p.e - p.s) / 60000) + ' min');
    }
    // The top is the same hero as For you: Nuvio first when the title is known, the channel and the services as round buttons.
    const w = j.ways, mine = j.mine, chLab = (c.num == null ? '' : c.num + ' ') + c.name;
    const plain = meta.map((m) => m.replace(/<[^>]+>/g, '').replace('&#9733; ', 'Rated '));
    const heroImg = t && t.backdrop ? img(t.backdrop, 'w1280') : hero;
    const chBtn = p.e > now ? { label: (on ? 'Watch live on ' : 'Go to ') + chLab, href: '#/watch/' + c.id, img: '/logo/' + c.id, text: c.num == null ? 'TV' : String(c.num), live: on, cls: 'dwatch' } : null;
    const svc = (w ? w.list : []).filter((x) => !x.ep).slice(0, 4).map((x) => ({ label: 'Open on ' + x.name, href: x.url, ext: true, img: x.logo ? img(x.logo, 'w92') : '', text: x.name.slice(0, 2) }));
    // On now: the page was opened on a live programme, so Watch live leads (in the live red) and Nuvio is the labelled
    // second button. Not on now: Nuvio leads and the channel is a round button.
    const nuLabel = w && w.nuvio ? fyNuvioLabel({}, mine, '') : '';
    let main, second = null, src;
    if (on && chBtn) {
      main = { label: 'Watch live', href: chBtn.href, cls: 'dwatch dlive' };
      if (nuLabel) second = { label: /^Resume S\d/.test(nuLabel) ? 'Nuvio: ' + nuLabel.slice(7) : /^Resume/.test(nuLabel) ? 'Nuvio: resume' : 'Nuvio', href: w.nuvio,
        say: /^Resume S\d/.test(nuLabel) ? nuLabel + ' in Nuvio' : nuLabel };
      src = svc;
    } else {
      main = nuLabel ? { label: nuLabel, href: w.nuvio } : chBtn ? { label: 'Go to channel', href: chBtn.href, cls: 'dwatch' } : null;
      src = (nuLabel && chBtn ? [chBtn] : []).concat(svc);
    }
    let h = '<div class="detail"><section class="nhspot fyhero dtop">' + (heroImg ? '<img class="nhspotart" src="' + esc(heroImg) + '" alt="" onerror="this.remove()">' : '') + '<div class="nhshade"></div>' +
      '<button class="fyarr fyback" data-back aria-label="Back">' + fyIcon.prev + '</button>' +
      '<div class="fyctl">' + (j.trailer ? '<a class="fyarr fytr" href="' + esc(j.trailer) + '" target="_blank" rel="noopener" aria-label="Play trailer" title="Trailer">' + fyIcon.film + '</a>' : '') +
      '<button class="fyarr star' + (isFav(c.id) ? ' on' : '') + '" data-dfav="' + c.id + '" aria-label="Favourite channel" aria-pressed="' + isFav(c.id) + '">' + ICON.star + '</button></div>' +
      '<div class="nhspottext"><div class="nhchips"><span class="fyreason">' + (on ? 'On now' : (p.e <= now ? 'Shown ' : '') + esc(dayLabel(p.s)) + ', ' + hm(p.s)) + '</span><span>' + esc(chLab) + '</span></div>' +
      '<h1 class="nht">' + esc(t ? t.title : p.t) + '</h1>' + (plain.length ? '<div class="nhmeta dmeta">' + plain.join(' \u00b7 ') + '</div>' : '') +
      '<div class="dnow">' + (on ? '<span class="span"><span>' + hm(p.s) + '</span><span class="bar"><i style="width:' + pct(p, now).toFixed(0) + '%"></i></span><span>' + hm(p.e) + '</span></span><span>' + minsLeft(p, now) + ' min left</span>'
        : '<span>' + dayLabel(p.s) + ', ' + hm(p.s) + ' to ' + hm(p.e) + (p.e <= now ? ', already shown' : '') + '</span>') + '</div>' +
      (main || src.length ? '<div class="nhbtns' + (second ? ' two' + (second.label.length > 6 ? ' long' : '') : '') + '">' + (main ? fyLink(main, 'nhbtn nhmain', fyIcon.play + esc(main.label)) : '') +
        (second ? '<a class="nhbtn dnuvio" href="' + esc(second.href) + '" aria-label="' + esc(second.say) + '" title="' + esc(second.say) + '">' + esc(second.label) + '</a>' : '') +
        src.map(fySrc).join('') + '</div>' : '') + '</div></section>' +
      '<div class="page dbody"><div class="dmain">';
    // What the viewing history says: seen or not, and the episode Nuvio will offer.
    if (mine) {
      const here = j.ep && mine.seen && mine.seen.indexOf(j.ep.s + ':' + j.ep.e) >= 0;
      const nx = mine.next;
      h += '<div class="card dmine">' + (t.kind === 'movie' ? (mine.at ? 'You watched this ' + agoText(mine.at, now).toLowerCase() + '.' : 'You are part-way through this.')
        : (mine.episodes ? 'You have watched ' + mine.episodes + ' episode' + (mine.episodes === 1 ? '' : 's') + '.' : 'You have started this.') +
          (here ? ' <b>You have seen this episode.</b>' : j.ep && mine.episodes ? ' You have not seen this episode.' : '') +
          (nx ? ' ' + (nx.soon ? 'Next: S' + nx.s + ' E' + nx.e + ', due ' + new Date(nx.soon + 'T12:00:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + '.'
            : 'You are on <b>S' + nx.s + ' E' + nx.e + '</b>' + (nx.name ? ' ' + esc(nx.name) : '') + '.') : '')) + '</div>';
    }
    const epLine = [epCode(j.ep) || p.ep, p.st].filter(Boolean).join(': ');
    if (epLine) h += '<div class="dep">' + esc(epLine) + '</div>';
    else if (t && t.kind === 'tv') h += '<div class="dep mu">The guide does not say which episode this is.</div>';
    if (p.d) h += '<p class="dsyn">' + esc(p.d) + '</p>';
    if (t && t.overview && t.overview !== p.d) h += (p.d ? '<h2 class="dh">About the ' + (t.kind === 'tv' ? 'series' : 'film') + '</h2>' : '') + '<p class="dsyn' + (p.d ? ' mu' : '') + '">' + esc(t.overview) + '</p>';
    if (t && t.by.length) h += '<div class="mu dby">' + (t.kind === 'tv' ? 'Created by ' : 'Directed by ') + esc(t.by.join(' and ')) + '</div>';
    // Other ways to watch: hand over to Nuvio, to the broadcaster's own app, or to a streaming service.
    // A direct link carries what it is, so a tap can be followed by "was that the right place?".
    if (w) {
      h += '<h2 class="dh">' + (p.e <= now ? 'Catch up' : (t ? t.kind === 'movie' : /movie|film/i.test(p.c || '')) ? 'Watch any time' : 'Watch other episodes') + '</h2><div class="ways">' +
        (w.nuvio ? '<a class="way" href="' + esc(w.nuvio) + '"><span class="wlogo nv" aria-hidden="true">N</span><span class="wt"><b>Nuvio</b><span>Opens it in the app</span></span></a>' : '') +
        w.list.map((x) => '<a class="way' + (x.mark ? ' ' + x.mark : '') + '" href="' + esc(x.url) + '" target="_blank" rel="noopener"' +
          (x.ask ? ' data-ask="' + x.ask + '" data-wname="' + esc(x.name) + '" data-wurl="' + esc(x.url) + '" data-wep="' + (x.ep ? 1 : 0) + '"' : '') + '>' +
          (x.logo ? '<img class="wlogo" src="' + esc(img(x.logo, 'w92')) + '" alt="" loading="lazy">' : '<span class="wlogo" aria-hidden="true">' + esc(x.name[0]) + '</span>') +
          '<span class="wt"><b>' + esc(x.name) + '</b><span>' + (x.mark === 'you' ? (x.ep ? 'This episode, checked by you' : 'Checked by you') : x.mark === 'guess' ? 'Best guess' : x.ep ? esc(x.kind) : (goes(x.note, w.episodic) ? esc(goes(x.note, w.episodic)) + ' &middot; ' : '') + esc(x.kind)) + '</span></span></a>').join('') +
        (w.more && w.link ? '<a class="way" href="' + esc(w.link) + '" target="_blank" rel="noopener"><span class="wlogo" aria-hidden="true">&pound;</span><span class="wt"><b>Rent or buy</b><span>Options on TMDB</span></span></a>' : '') + '</div>' +
        (w.list.length || w.nuvio ? '' : '<div class="mu" style="font-size:12px;margin-top:8px">No links for this yet.</div>') +
        '<div id="wask">' + askBar() + '</div>';
    }
    if (t && t.cast.length) {
      h += '<h2 class="dh">Cast</h2><div class="cast">' + t.cast.map((x) => {
        const ini = x.n.split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
        return castCard(x, (x.p ? '<img src="' + esc(img(x.p, 'w185')) + '" alt="" loading="lazy">' : '<span class="ini" aria-hidden="true">' + esc(ini) + '</span>') +
          '<b>' + esc(x.n) + '</b><span>' + esc(x.r) + '</span>');
      }).join('') + '</div>';
    }
    h += '</div>';
    let side = '';
    if (t && t.kind === 'tv' && t.seasons.length) side += '<h2 class="dh">Episodes</h2><div class="chips dseasons">' + t.seasons.map((x) =>
      '<button class="chip' + (D.season && D.season.n === x.n ? ' on' : '') + '" data-season="' + x.n + '">Series ' + x.n + '</button>').join('') + '</div><div id="eps">' + episodes() + '</div>';
    const shows = j.showings.slice(0, 8);
    if (shows.length) side += '<h2 class="dh">' + (t && t.kind === 'movie' ? 'Showing again' : 'Other showings') + '</h2><div class="shows">' + shows.map((x) =>
      '<a class="showrow" href="#/prog/' + x.ch + '/' + x.s + '"><span class="mid"><b>' + dayLabel(x.s) + ', ' + hm(x.s) + '</b><span>' +
      esc((x.num == null ? '' : x.num + ' ') + x.name) + (x.ep || x.st ? ' &middot; ' + esc([x.ep, x.st].filter(Boolean).join(' ')) : '') + '</span></span>' +
      (x.s <= now ? '<span class="live">On now</span>' : '') + '</a>').join('') + '</div>';
    const gone = (j.shown || []).slice(0, 8);
    if (gone.length) side += '<h2 class="dh">Shown this week</h2><div class="shows">' + gone.map((x) =>
      '<a class="showrow" href="#/prog/' + x.ch + '/' + x.s + '"><span class="mid"><b>' + dayLabel(x.s) + ', ' + hm(x.s) + '</b><span>' +
      esc((x.num == null ? '' : x.num + ' ') + x.name) + (x.ep || x.st ? ' &middot; ' + esc([x.ep, x.st].filter(Boolean).join(' ')) : '') + '</span></span></a>').join('') + '</div>';
    if (side) h += '<div class="dside">' + side + '</div>';
    h += '<div class="credit">' + (t ? 'Details and artwork come from TMDB, and where-to-watch details from JustWatch. This app uses the TMDB API but is not endorsed or certified by TMDB.' +
        (w && w.credit ? ' Links into each service come from the Streaming Availability API by Movie of the Night.' : '')
      : j.tmdbStatus === 'key not set' ? 'Guide details only. Add a TMDB key to the app for cast and artwork.'
      : j.tmdbStatus !== 'ok' ? 'Guide details only. TMDB: ' + esc(j.tmdbStatus) + '.' : 'Guide details only. No match was found on TMDB.') + '</div></div></div>';
    view.innerHTML = h;
    if (!side) view.querySelector('.dbody').classList.add('solo');
    chipsShow();
  }
  const EPTICK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
  function episodes() {
    const j = D.j, se = D.season, now = Date.now();
    if (!se) return '<div class="msg mu">The episode list could not be loaded.</div>';
    const cur = j.ep && j.ep.s === se.n ? j.ep.e : 0;
    const onNow = j.prog.s <= now && j.prog.e > now;
    const next = {};   // episode number -> next showing found in the guide
    const seenEps = new Set((j.mine && j.mine.seen) || []);
    j.showings.forEach((x) => { const e = parseEp(x.ep); if (e && e.s === se.n && !next[e.e]) next[e.e] = x; });
    return se.episodes.map((e) => {
      const open = D.open === e.n, live = cur === e.n && onNow, sh = next[e.n];
      const when = live ? '<span class="live">On now</span>' : sh ? '<span class="mu">' + dayLabel(sh.s) + ' ' + hm(sh.s) + '</span>' : cur === e.n ? '<span class="mu">This showing</span>' : '';
      const done = seenEps.has(se.n + ':' + e.n);
      let x = '<div class="eprow' + (open ? ' open' : '') + '"><button class="ephead" data-ep="' + e.n + '" aria-expanded="' + open + '"><span class="num">' + e.n + '</span><b>' + esc(e.name || 'Episode ' + e.n) + '</b>' +
        (done ? '<span class="eptick" aria-label="Watched" title="Watched">' + EPTICK + '</span>' : '') + when + '</button>';
      if (open) {
        x += '<div class="epbody"><div class="eptop">' + (e.still ? '<img src="' + esc(j.img + 'w300' + e.still) + '" alt="" loading="lazy">' : '') +
          '<div class="mu"><b>' + epCode({ s: se.n, e: e.n }) + '</b>' + (e.air ? '<span>First shown ' + new Date(e.air).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) + '</span>' : '') + (e.rt ? '<span>' + e.rt + ' min</span>' : '') + '</div></div>' +
          (e.o ? '<p>' + esc(e.o) + '</p>' : '') +
          (live ? '<a class="btn" href="#/watch/' + j.channel.id + '">' + ICON.play + 'Watch live</a>'
            : sh ? '<a class="btn plain" href="#/prog/' + sh.ch + '/' + sh.s + '">' + dayLabel(sh.s) + ' ' + hm(sh.s) + ' on ' + esc(sh.name) + '</a>' : '') +
          (j.ways && j.ways.nuvio ? '<a class="btn plain epnuvio" href="' + esc(j.ways.nuvio) + '">Open series in Nuvio</a>' : '') + '</div>';
      }
      return x + '</div>';
    }).join('');
  }

  // ---------- settings ----------
  // Update: Home TV fetches its latest code each time it starts, so an update is a restart. Asked for here.
  const U = { st: 'idle', latest: '', ver: '', err: '' };
  function updHtml() {
    const b = (act, label, main) => '<button class="btn' + (main ? '' : ' plain') + '" data-upd="' + act + '">' + label + '</button>';
    const line = { idle: 'Home TV fetches its latest version when it restarts. A restart takes about 10 seconds.', checking: 'Checking\u2026',
      latest: 'This is the latest version' + (U.ver ? ' (' + esc(U.ver) + ')' : '') + '.', ready: 'Version ' + esc(U.latest) + ' is ready. This one is ' + esc(U.ver) + '.',
      playing: 'Someone is watching through Home TV. An update stops it for about 10 seconds.', restarting: 'Restarting. This takes about 10 seconds\u2026',
      slow: 'Still restarting. If this page does not come back in a few minutes, restart home-tv on the NAS.', failed: 'That did not work' + (U.err ? ': ' + esc(U.err) : '') + '.' }[U.st];
    const btns = { idle: b('check', 'Check for update', true), latest: b('go', 'Restart anyway'), ready: b('go', 'Update now', true),
      playing: b('force', 'Update anyway', true) + b('cancel', 'Not now'), failed: b('check', 'Try again', true) }[U.st] || '';
    return '<div class="updline" role="status">' + line + '</div>' + (btns ? '<div class="wbtns" style="margin-top:12px">' + btns + '</div>' : '');
  }
  function drawUpd() { const el = document.getElementById('updcard'); if (el) el.innerHTML = updHtml(); }
  async function updCheck() {
    U.st = 'checking'; drawUpd();
    try {
      const j = await api('/api/update');
      U.ver = j.version; U.latest = j.latest || ''; U.err = j.error || '';
      U.st = j.error && !j.latest ? 'failed' : j.newer ? 'ready' : 'latest';
    } catch (e) { U.st = 'failed'; U.err = 'no answer from Home TV'; }
    drawUpd();
  }
  async function updGo(force) {
    let boot = 0;
    try {
      const r = await fetch('/api/update' + (force ? '?force=1' : ''), { method: 'POST', headers: { 'X-Home-TV': 'update' } });
      const j = await r.json().catch(() => ({}));
      if (r.status === 409) { U.st = 'playing'; drawUpd(); return; }
      if (!r.ok) throw new Error(j.error || 'refused');
      boot = j.boot;
    } catch (e) { U.st = 'failed'; U.err = String(e.message || e); drawUpd(); return; }
    U.st = 'restarting'; drawUpd();
    const t0 = Date.now();
    const again = async () => {
      let j = null;
      try { j = await fetch('/health', { cache: 'no-store' }).then((r) => r.json()); } catch (e) { /* not back yet */ }
      if (j && j.boot && j.boot !== boot) { location.reload(); return; }
      if (Date.now() - t0 > 90000 && U.st !== 'slow') { U.st = 'slow'; drawUpd(); }
      setTimeout(again, 2000);
    };
    setTimeout(again, 2500);
  }
  async function settings() {
    const theme = store.get('theme', TVW ? 'dark' : 'auto'), accent = store.get('accent', 'amber');
    const a = ACCENTS.find((x) => x.id === accent) || ACCENTS[0];
    // On a TV, the two choices that are about this TV come first, where the remote lands.
    const tvCard = !TVW ? '' : '<div class="sec" style="margin-top:0"><h2>This TV</h2></div><div class="card">' +
        '<div class="mu" style="font-size:13px;margin-bottom:8px">Text size on this TV</div><div class="seg" role="group" aria-label="Text size on this TV">' +
        [['normal', 'Normal'], ['large', 'Large'], ['larger', 'Extra large']].map((t) => '<button data-tvsize="' + t[0] + '" aria-pressed="' + (store.get('tvwsize', 'large') === t[0]) + '" class="' + (store.get('tvwsize', 'large') === t[0] ? 'on' : '') + '">' + t[1] + '</button>').join('') + '</div>' +
        '<div class="mu" style="font-size:13px;margin:16px 0 8px">On select</div><div class="seg" role="group" aria-label="On select">' +
        [['details', 'Open details'], ['play', 'Play']].map((t) => '<button data-tvsel="' + t[0] + '" aria-pressed="' + (store.get('tvsel', 'details') === t[0]) + '" class="' + (store.get('tvsel', 'details') === t[0] ? 'on' : '') + '">' + t[1] + '</button>').join('') + '</div>' +
        '<div class="mu" style="font-size:12px;margin-top:8px">What OK does on a card on the home page. Open details shows the title\'s page with every way to watch. Play starts it: Nuvio for a film or a series, the channel for live TV.</div>' +
        (NP.app() ? '<div class="mu" style="font-size:13px;margin:16px 0 8px">Player for live TV</div><div class="seg" role="group" aria-label="Player for live TV">' +
          [['app', 'This app\'s player'], ['page', 'The page\'s player']].map((t) => '<button data-tvplayer="' + t[0] + '" aria-pressed="' + (store.get('tvplayer', 'app') === t[0]) + '" class="' + (store.get('tvplayer', 'app') === t[0] ? 'on' : '') + '">' + t[1] + '</button>').join('') + '</div>' +
          '<div class="mu" style="font-size:12px;margin-top:8px">This app\'s player uses the TV\'s own video decoder, for a better picture. If a channel will not start with it, the page\'s player takes over by itself.</div>' : '') +
        '<div class="mu" style="font-size:13px;margin:16px 0 8px">Big screen version</div><div class="seg" role="group" aria-label="Big screen version">' +
        '<button aria-pressed="true" class="on">New</button><button data-tvold="1" aria-pressed="false">Old TV page</button></div>' +
        '<div class="mu" style="font-size:12px;margin-top:8px">New is these pages, the same as on a phone or a PC, driven by the remote. Old TV page is the separate one from before, kept until this one does everything it did.</div>' + '</div>';
    let h = '<div class="page"><div class="top"><h1>Settings</h1></div>' + tvCard + '<div class="sec"' + (TVW ? '' : ' style="margin-top:0"') + '><h2>Appearance</h2></div><div class="card">' +
      '<div class="mu" style="font-size:13px;margin-bottom:8px">Theme</div><div class="seg" role="group" aria-label="Theme">' +
      [['dark', 'Dark'], ['light', 'Light'], ['auto', 'Match device']].map((t) => '<button data-th="' + t[0] + '" aria-pressed="' + (theme === t[0]) + '" class="' + (theme === t[0] ? 'on' : '') + '">' + t[1] + '</button>').join('') + '</div>' +
      '<div style="display:flex;justify-content:space-between;margin:16px 0 10px;font-size:13px"><span class="mu">Highlight colour</span><b>' + a.label + '</b></div><div class="sw">' +
      ACCENTS.map((x) => '<button data-accent="' + x.id + '" aria-label="' + x.label + '" aria-pressed="' + (x.id === accent) + '" class="' + (x.id === accent ? 'on' : '') + '" style="background:' + x.hex + '"></button>').join('') + '</div></div>' +
      '<div class="sec"><h2>Layout</h2></div><div class="card">' +
      '<div class="mu" style="font-size:13px;margin-bottom:8px">Home page</div><div class="seg" role="group" aria-label="Home page">' +
      [['foryou', 'For you'], ['discover', 'Discover'], ['classic', 'Channel list']].map((t) => '<button data-hs="' + t[0] + '" aria-pressed="' + (homeStyle() === t[0]) + '" class="' + (homeStyle() === t[0] ? 'on' : '') + '">' + t[1] + '</button>').join('') + '</div>' +
      '<div class="mu" style="font-size:12px;margin-top:8px">For you is the new page, built from what you watch. Discover and Channel list are as they were.</div>' +
      '<div class="mu" style="font-size:13px;margin:16px 0 8px">Your own rows on this device</div><div class="seg" role="group" aria-label="Your own rows on this device">' +
      [['1', 'Show'], ['0', 'Hide']].map((t) => '<button data-pers="' + t[0] + '" aria-pressed="' + ((personal() ? '1' : '0') === t[0]) + '" class="' + ((personal() ? '1' : '0') === t[0] ? 'on' : '') + '">' + t[1] + '</button>').join('') + '</div>' +
      '<div class="mu" style="font-size:12px;margin-top:8px">Continue watching, Up next and Watchlist on the For you page. Hide them on a shared device.</div>' +
      '<div class="mu" style="font-size:13px;margin:16px 0 8px">Rows on the For you page</div><div class="fyrows" role="group" aria-label="Rows on the For you page">' +
      FY_ROWS.map((r) => '<button class="chip' + (fyOff()[r[0]] ? '' : ' on') + '" data-fyrow="' + r[0] + '" aria-pressed="' + !fyOff()[r[0]] + '">' + r[1] + '</button>').join('') + '</div>' +
      '<div class="mu" style="font-size:12px;margin-top:8px">Tap a row to hide it on this device, and again to bring it back.</div>' +
      (TVW ? ''
      : '<div class="mu" style="font-size:13px;margin:16px 0 8px">Big screen layout</div><div class="seg" role="group" aria-label="Big screen layout">' +
      [['auto', 'Auto'], ['on', 'On'], ['off', 'Off']].map((t) => '<button data-tvm="' + t[0] + '" aria-pressed="' + (tvMode() === t[0]) + '" class="' + (tvMode() === t[0] ? 'on' : '') + '">' + t[1] + '</button>').join('') + '</div>' +
      '<div class="mu" style="font-size:12px;margin-top:8px">Auto uses the big screen layout on TVs only. On opens it on this device, for use with a remote or the arrow keys.</div>') +
      '<div class="mu" style="font-size:13px;margin:16px 0 8px">Empty event channels</div><div class="seg" role="group" aria-label="Empty event channels">' +
      [['1', 'Hide'], ['0', 'Show']].map((t) => '<button data-he="' + t[0] + '" aria-pressed="' + ((hideEmpty() ? '1' : '0') === t[0]) + '" class="' + ((hideEmpty() ? '1' : '0') === t[0] ? 'on' : '') + '">' + t[1] + '</button>').join('') + '</div>' +
      '<div class="mu" style="font-size:12px;margin-top:8px">Live Sport channels with no event on them, going by their name.</div></div>' +
      '<div class="sec"><h2>Sports</h2></div><div class="card"><div class="updline">The sports, teams, players, competitions and channels you follow. They are offered first in Picks, Live now and Your sport, on every screen.</div>' +
      '<div style="margin-top:12px"><a class="btn plain" href="#/sports">Sports and favourites</a></div></div>' +
      '<div class="sec"><h2>About</h2></div><div class="card" id="about"><div class="kv"><span>Home TV</span><span class="mu">checking</span></div></div>' +
      '<div class="sec"><h2>Update</h2></div><div class="card" id="updcard">' + updHtml() + '</div>' +
      '<div class="sec"><h2>Your viewing</h2></div><div class="card"><div class="updline">Read from MDBList, which Nuvio reports to. Home TV only reads it, and never changes it.</div>' +
      '<div id="mestat"><div class="kv"><span>MDBList</span><span class="mu">checking</span></div></div>' +
      '<div class="mu" style="font-size:13px;margin:16px 0 8px">Today counts as</div><div class="seg" role="group" aria-label="Today counts as">' +
      [['0', 'Auto'], ['1', 'Holiday']].map((t) => '<button data-hol="' + t[0] + '" aria-pressed="' + (store.get('hol', '0') === t[0]) + '" class="' + (store.get('hol', '0') === t[0] ? 'on' : '') + '">' + t[1] + '</button>').join('') + '</div>' +
      '<div class="mu" style="font-size:12px;margin-top:8px">The top of For you changes with the time of day, and by weekday, weekend or holiday. Auto knows weekends, bank holidays and Christmas week. Choose Holiday on a day off.</div></div>' +
      '<div class="sec"><h2>Nuvio add-on</h2></div><div class="card"><div class="updline">Puts the live channels, and rows of what is on TV, inside Nuvio. In Nuvio, add an add-on and give it this address. Channels play in Nuvio\u2019s own player.</div>' +
      '<div class="adrow"><input id="adurl" class="adurl" readonly value="' + esc(location.origin + '/addon/manifest.json') + '" aria-label="Add-on address"><button class="btn plain" data-adcopy="1">Copy</button></div>' +
      '<div class="mu" id="adstat" style="font-size:12px;margin-top:8px"></div></div></div>';
    view.innerHTML = h;
    try {
      const j = await fetch('/health').then((r) => r.json());
      const el = document.getElementById('about');
      if (el) el.innerHTML = [['Version', j.version], ['Channels', j.channels], ['Programmes in guide', j.programmes],
        ['Guide runs ahead', j.guide_hours_ahead == null ? 'unknown' : Math.round(j.guide_hours_ahead) + ' hours'],
        ['Playing now through Home TV', j.playing], ['TMDB', j.tmdb || 'unknown'],
        ['Links kept', (j.links_kept || 0) + ' programmes. ' + (j.links_checked_by_you || 0) + ' checked by you, ' + (j.links_marked_wrong || 0) + ' marked wrong'],
        ['Links into services', j.service_links === 'key not set' ? 'Off. Needs a key in the app settings on the NAS' : j.service_links === 'connected' ? 'On. ' + (j.service_links_today || 0) + ' looked up today' : j.service_links === 'not used yet' ? 'On. Not used yet' : j.service_links || 'unknown'],
        ['TVs come first', j.tv_priority === 'on' ? 'On' : /^off/.test(j.tv_priority || '') ? 'Off. Needs the Dispatcharr sign-in in the app settings on the NAS' : j.tv_priority || 'unknown'],
        ['Connections given to a TV', j.tv_given == null ? 'unknown' : j.tv_given]].map((r) => '<div class="kv"><span>' + r[0] + '</span><span class="mu">' + esc(r[1]) + '</span></div>').join('') +
        (j.error ? '<div class="kv"><span>Last refresh problem</span><span class="mu">' + esc(j.error) + '</span></div>' : '');
      const ms = document.getElementById('mestat'), mc = j.mdblist_counts;
      if (ms) ms.innerHTML = [['MDBList', j.mdblist === 'connected' ? 'Connected' : j.mdblist === 'key not set' ? 'Off. Needs a key in the app settings on the NAS' : j.mdblist === 'key rejected' ? 'The key was not accepted' : j.mdblist || 'unknown']]
        .concat(mc && j.mdblist !== 'key not set' ? [['Watched', mc.films + ' films, ' + mc.episodes + ' episodes of ' + mc.series + ' series'], ['Part-watched', mc.part_watched], ['Watchlist', mc.watchlist], ['Your lists', mc.lists]] : [])
        .concat(j.viewing_log ? [['Watched through Home TV', (j.viewing_log.plays - (j.viewing_log.from_tvs || 0)) + ' logged']] : [])
        .concat(j.tv_watch ? [['Watched on the TVs', typeof j.tv_watch === 'string' ? (/^off/.test(j.tv_watch) ? 'Off. Needs the Dispatcharr sign-in in the app settings on the NAS' : /^error/.test(j.tv_watch) ? 'Could not read Dispatcharr' : 'Starting')
          : (j.viewing_log ? j.viewing_log.from_tvs || 0 : 0) + ' logged, ' + j.tv_watch.watching_now + ' on now']] : [])
        .map((r) => '<div class="kv"><span>' + r[0] + '</span><span class="mu">' + esc(r[1]) + '</span></div>').join('');
      const as = document.getElementById('adstat');
      if (as && j.addon) as.textContent = j.addon.requests ? 'Asked ' + j.addon.requests + ' times since the last restart' + (j.addon.last_stream ? '. Last channel asked for: ' + j.addon.last_stream : '') + '.' : 'Not asked by any app since the last restart.';
    } catch (e) { /* leave as is */ }
  }

  // ---------- Sports and favourites ----------
  // One list for every screen, kept on the NAS (/api/sports): a level for each sport (always, big events only, never) and
  // favourites: a team, a player, a competition, a channel, or words as typed. Picks, Live now and Your sport read it.
  const SP = { data: null, hits: null, q: '', open: '', exp: '', err: '', seq: 0, timer: 0 };
  const spKind = { team: 'Team', player: 'Player', competition: 'Competition', channel: 'Channel', words: 'As typed' };
  const spPlain = (t) => String(t || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
  const spSport = (id) => { const x = SP.data && SP.data.sports.find((y) => y.id === id); return x ? x.name : ''; };
  function spHits() {
    const q = SP.q.trim();
    if (q.length < 2) return '';
    const have = new Set(((SP.data && SP.data.favs) || []).map((f) => f.id));
    const typed = { id: 'w:' + spPlain(q).slice(0, 60), kind: 'words', name: q.slice(0, 80), sport: '', about: 'Any live event with these words in its title or description', words: [q] };
    const list = (SP.hits || []).concat(spPlain(q).length >= 2 ? [typed] : []);
    return (SP.hits === null ? '<div class="mu sphint">Looking</div>' : '') + list.map((x, i) => '<div class="sprow"><div class="spname"><b>' + esc(x.name) + '</b><span class="mu">' +
      esc([spKind[x.kind], spSport(x.sport), x.about].filter(Boolean).join(' \u00b7 ')) + '</span></div>' +
      (have.has(x.id) ? '<span class="mu spadded">Added</span>' : '<button class="btn spx" data-spadd="' + i + '">Add</button>') + '</div>').join('');
  }
  function spDraw() {
    if (S.page !== 'sports') return;
    const d = SP.data;
    const seg = (attr, id, cur, opts) => '<div class="seg spseg" role="group">' + opts.map((o) => '<button ' + attr + '="' + esc(id) + '" data-lv="' + o[0] + '" aria-pressed="' + (cur === o[0]) + '" class="' + (cur === o[0] ? 'on' : '') + '">' + o[1] + '</button>').join('') + '</div>';
    let h = '<div class="page"><div class="top"><h1>Sports</h1><a class="btn plain" href="#/settings">Done</a></div>' +
      '<div class="updline">What you follow is offered first in Picks, Live now and Your sport, on the TVs, the phone and the PC. The list is kept on the NAS.</div>' +
      (SP.err ? '<div class="msg">' + esc(SP.err) + '</div>' : '');
    if (!d) { view.innerHTML = h + '<div class="msg mu">Reading the list</div></div>'; return; }
    h += '<div class="sec"><h2>Favourites</h2></div><div class="card">' +
      '<input class="find spfind" id="spq" type="search" autocomplete="off" spellcheck="false" placeholder="A team, a player, a competition or a channel" value="' + esc(SP.q) + '">' +
      '<div id="sphits">' + spHits() + '</div></div>' +
      '<div class="card spcard">' + (d.favs.length ? d.favs.map((f) => '<div class="sprow"><div class="spname"><b>' + esc(f.name) + '</b><span class="mu">' + esc([spKind[f.kind], spSport(f.sport)].filter(Boolean).join(' \u00b7 ')) + '</span></div>' +
        seg('data-spfav', f.id, f.level, [['always', 'Always'], ['big', 'Big only']]) + '<button class="btn plain spx" data-sprm="' + esc(f.id) + '">Remove</button>' +
        (f.kind === 'channel' ? '' : SP.open === f.id
          ? '<div class="spnames"><input class="adurl" id="spwords" autocomplete="off" spellcheck="false" value="' + esc(f.words.join(', ')) + '" aria-label="Names to look for"><button class="btn spx" data-spsave="' + esc(f.id) + '">Save</button></div>' +
            '<div class="spnames">Names the guide may use, with commas between. A short form helps: PL, Man Utd, Littler.</div>'
          : '<div class="spnames"><span>Looks for: ' + esc(f.words.join(', ')) + '</span><button class="splink" data-spedit="' + esc(f.id) + '">Change</button></div>') + '</div>').join('')
        : '<div class="mu sphint">No favourites yet. Search above and add what you follow.</div>') + '</div>' +
      '<div class="sec"><h2>Sports</h2></div><div class="card"><div class="updline">Always: every live event of the sport, on any channel. Big only: its big events (marked with a dot under Competitions) and any final. Never: not offered. Press the chosen one again to clear it. ' +
      'To follow some of a sport and not all of it, leave its level clear and choose its competitions.</div>' +
      d.sports.slice().sort((a, b) => ((!!b.level || (b.comps || []).some((c) => c.on)) - (!!a.level || (a.comps || []).some((c) => c.on))) || (b.seen - a.seen) || a.name.localeCompare(b.name)).map((x) => { const cs = x.comps || [], on = cs.filter((c) => c.on);
        return '<div class="sprow"><div class="spname"><b>' + esc(x.name) + '</b>' +
        (x.seen ? '<span class="mu">Watched live ' + x.seen + (x.seen === 1 ? ' time' : ' times') + '</span>' : '') + '</div>' +
        seg('data-splv', x.id, x.level, [['always', 'Always'], ['big', 'Big only'], ['never', 'Never']]) +
        (!cs.length ? '' : SP.exp === x.id
          ? '<div class="spcomps">' + cs.slice().sort((a, b) => a.name.localeCompare(b.name)).map((c) => '<button class="chip spchip' + (c.on ? ' on' : '') + (c.big ? ' big' : '') + '" data-spcomp="' + esc(c.id) + '" aria-pressed="' + c.on + '">' + esc(c.name) + '</button>').join('') + '</div>' +
            '<div class="spnames"><span>Press one to follow it whatever the level above. A dot marks a big event.</span><button class="splink" data-spexp="">Close</button></div>'
          : '<div class="spnames"><span>' + (on.length ? 'Following: ' + esc(on.map((c) => c.name).join(', ')) : x.level === 'big' ? 'Big: ' + esc(cs.filter((c) => c.big).map((c) => c.name).join(', ') || 'finals') : 'Competitions') + '</span><button class="splink" data-spexp="' + esc(x.id) + '">' + (on.length || x.level === 'big' ? 'Change' : 'Choose') + '</button></div>') + '</div>'; }).join('') + '</div></div>';
    view.innerHTML = h;
  }
  async function spPost(body) {
    SP.err = '';
    try {
      const r = await fetch('/api/sports', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Home-TV': 'sports' }, body: JSON.stringify(body) });
      const j = await r.json();
      if (r.ok && j.ok && SP.data) { F.at = 0; SP.data.favs = j.favs; const on = new Set(j.comps || []); SP.data.sports.forEach((x) => { x.level = j.levels[x.id] || ''; (x.comps || []).forEach((c) => { c.on = on.has(c.id); }); }); if (!j.kept) SP.err = 'Changed, but it could not be written to the NAS.'; }
      else SP.err = j.error === 'not from Home TV' ? 'Home TV would not take the change.' : 'It could not be saved' + (j.error ? ': ' + j.error : '') + '.';
    } catch (e) { SP.err = 'Home TV did not answer.'; }
    spDraw();
  }
  async function sportsPage() {
    SP.err = ''; SP.open = '';
    spDraw();
    try { SP.data = await fetch('/api/sports', { cache: 'no-store' }).then((r) => r.json()); } catch (e) { SP.err = 'Home TV did not answer.'; }
    spDraw();
  }
  view.addEventListener('input', (ev) => {
    if (S.page !== 'sports' || ev.target.id !== 'spq') return;
    SP.q = ev.target.value; SP.hits = SP.q.trim().length >= 2 ? null : [];
    const box = document.getElementById('sphits'), n = ++SP.seq;
    if (box) box.innerHTML = spHits();
    clearTimeout(SP.timer);
    if (SP.q.trim().length < 2) return;
    SP.timer = setTimeout(async () => {
      let list = [];
      try { list = (await fetch('/api/sports/search?q=' + encodeURIComponent(SP.q.trim()), { cache: 'no-store' }).then((r) => r.json())).list || []; } catch (e) { list = []; }
      if (n !== SP.seq) return;
      SP.hits = list;
      const b = document.getElementById('sphits'); if (b) b.innerHTML = spHits();
    }, 450);
  });
  view.addEventListener('click', (ev) => {
    if (S.page !== 'sports') return;
    const t = ev.target.closest('[data-spadd],[data-sprm],[data-spfav],[data-splv],[data-spedit],[data-spsave],[data-spexp],[data-spcomp]');
    if (!t || !SP.data) return;
    const d = t.dataset;
    if ('spadd' in d) {
      const q = SP.q.trim(), typed = { id: 'w:' + spPlain(q).slice(0, 60), kind: 'words', name: q.slice(0, 80), sport: '', words: [q] };
      const x = (SP.hits || []).concat([typed])[+d.spadd];
      if (x) { SP.q = ''; SP.hits = []; spPost({ act: 'add', fav: { id: x.id, kind: x.kind, name: x.name, sport: x.sport, words: x.words, level: 'always' } }); }
    }
    else if ('sprm' in d) spPost({ act: 'remove', id: d.sprm });
    else if ('spfav' in d) spPost({ act: 'set', id: d.spfav, level: d.lv });
    else if ('splv' in d) { const x = SP.data.sports.find((y) => y.id === d.splv); spPost({ act: 'level', sport: d.splv, level: x && x.level === d.lv ? '' : d.lv }); }
    else if ('spexp' in d) { SP.exp = d.spexp; spDraw(); }
    else if ('spcomp' in d) spPost({ act: 'comp', id: d.spcomp, on: t.getAttribute('aria-pressed') !== 'true' });
    else if ('spedit' in d) { SP.open = d.spedit; spDraw(); const el = document.getElementById('spwords'); if (el) el.focus(); }
    else if ('spsave' in d) { const el = document.getElementById('spwords'); SP.open = ''; spPost({ act: 'set', id: d.spsave, words: (el ? el.value : '').split(',').map((w) => w.trim()).filter(Boolean) }); }
  });

  // ---------- routing and events ----------
  function route() {
    const parts = location.hash.replace(/^#\/?/, '').split('/');
    const name = parts[0] || 'home';
    // In the TVphile-based app a channel plays in the app, not on this page: ask for it and stay on the page we were on.
    if (BASE && name === 'watch') { basePlay(parts[1]); if (history.length > 1) history.back(); else location.replace('#/home'); return; }
    S.page = name;
    if (name !== 'watch') { W.from = location.hash; if (S.play && !S.play.failed && document.getElementById('stage')) setMode('mini'); else stopPlay(); }
    document.querySelectorAll('.tabs a').forEach((a) => a.classList.toggle('on', a.dataset.tab === name));
    lift(0);
    if (name !== 'prog') D.key = '';
    if (name === 'guide') guide();
    else if (name === 'watch') {
      ensureStage(); setMode('full');
      view.innerHTML = '<div class="page winfo" id="info"></div>';
      // On a TV, a change of channel inside the player waits a moment before it starts: a run of presses on the remote
      // then starts one stream, not one per channel passed (each start takes a provider connection, and the TVs share two).
      if (TVW && (W.zapping || (S.play && S.play.id !== parts[1] && !S.play.failed))) {
        const id = parts[1], c = byId(id), over = document.getElementById('over');
        endSession(); W.zapping = true;                    // the channel being left is stopped at once
        if (c && over) { over.hidden = false; over.textContent = (c.num == null ? '' : c.num + ' ') + c.name; }
        if (c) info(c);
        clearTimeout(W.zapT);
        W.zapT = setTimeout(() => { W.zapping = false; if (location.hash === '#/watch/' + id && W.mode === 'full') tune(id); }, 600);
      }
      else if (!S.play || S.play.id !== parts[1] || S.play.failed) tune(parts[1]); else { const c = byId(parts[1]); if (c) info(c); }
    }
    else if (name === 'prog') prog(parts[1], parseInt(parts[2], 10));
    else if (name === 'settings') settings();
    else if (name === 'sports') sportsPage();
    else if (name === 'search') search();
    else if (name === 'title') titlePage(parts[1], parts[2]);
    else if (name === 'person') personPage(parts[1]);
    else home();
    if (name !== 'watch') view.scrollTop = name === 'home' && homeStyle() !== 'classic' ? H.y : 0;   // Home keeps its place, so Back from a film returns to the same row
  }
  // Everything on the pages that a press lands on, by its marker. The TV layer uses the same list to know what the
  // remote's focus may rest on.
  const CLICK = '[data-back],[data-leave],[data-prev],[data-more],[data-fit],[data-sleep],[data-lock],[data-dfav],[data-season],[data-ep],[data-list],[data-listclose],[data-tune],[data-lg],[data-group],[data-sub],[data-empties],[data-he],[data-shift],[data-ch],[data-close],[data-retry],[data-stopwait],[data-tap],[data-fav],[data-pip],[data-upd],[data-adcopy],[data-pers],[data-fyrow],[data-hol],[data-full],[data-hs],[data-tvm],[data-day],[data-th],[data-accent],[data-ask],[data-verdict],[data-askclose],[data-paste],[data-savelink],[data-tvsize],[data-tvsel],[data-tvplayer],[data-tvold]';
  document.getElementById('content').addEventListener('click', (ev) => {
    if (W.mode === 'mini' && ev.target.closest('#player')) {
      if (ev.target.closest('[data-ministop]')) stopPlay();
      else if (S.play) location.hash = '#/watch/' + S.play.id;
      ev.preventDefault(); return;
    }
    if (W.opts && !ev.target.closest('#opts,[data-more]')) setOpts(false);   // a tap anywhere else closes the options
    const t = ev.target.closest(CLICK);
    if (!t) return;
    const d = t.dataset;
    if ('back' in d) { if (history.length > 1) history.back(); else location.hash = '#/guide'; }
    else if ('leave' in d) location.hash = W.from || '#/home';   // back to the page the player was opened from; the stream carries on in the mini player
    else if ('prev' in d) go(W.prev);
    else if ('more' in d) setOpts(!W.opts);
    else if ('fit' in d) { store.set('fit', d.fit); applyFit(); renderOpts(); }
    else if ('sleep' in d) setSleep(+d.sleep);
    else if ('lock' in d) setLock(true);
    else if ('dfav' in d) { toggleFav(d.dfav); renderDetail(); }
    else if ('season' in d) {
      const n = +d.season, j = D.j, key = D.key;
      api('/api/season?id=' + j.tmdb.id + '&n=' + n).then((r) => { if (D.key !== key) return; D.season = r.season; D.open = j.ep && j.ep.s === n ? j.ep.e : 0;
        const y = view.scrollTop; renderDetail(); view.scrollTop = y; }).catch(() => {});
    }
    else if ('ep' in d) { D.open = D.open === +d.ep ? 0 : +d.ep; const el = document.getElementById('eps'); if (el) el.innerHTML = episodes(); }
    else if ('list' in d) setList(!W.open);
    else if ('listclose' in d) setList(false);
    else if ('tune' in d) { setList(false); go(d.tune); }
    else if ('lg' in d) { W.group = d.lg; renderList(); }
    else if ('group' in d) { S.group = d.group; store.set('group', S.group); S.sub = ''; S.subX = 0; route(); }
    else if ('sub' in d) { S.sub = d.sub; route(); }
    else if ('empties' in d) { store.set('hideempty', d.empties); applyHide(); route(); }
    else if ('he' in d) { store.set('hideempty', d.he); applyHide(); settings(); }
    else if ('shift' in d) { G.start = +d.shift ? Math.max(G.start + d.shift * 3600000, G.from ? Math.floor(G.from / 1800000) * 1800000 : 0) : 0; guide(); }
    else if ('day' in d) { const day = +d.day; G.start = day === dayStart(Date.now()) ? 0 : Math.max(day + (G.start - dayStart(G.start)), G.from ? Math.floor(G.from / 1800000) * 1800000 : 0); guide(); }
    else if ('ch' in d) pick(d.ch, +d.s);
    else if ('close' in d) { document.getElementById('sheet').innerHTML = ''; lift(0); }
    else if ('stopwait' in d) { stopPlay(); if (/^#\/watch\//.test(location.hash)) location.hash = W.from || '#/home'; }
    else if ('retry' in d) { const id = (S.play && S.play.id) || W.lastId; if (id) tune(id); }
    else if ('tap' in d) { const v = document.getElementById('v'); v.play().then(() => { document.getElementById('over').hidden = true; }).catch(() => {}); }
    else if ('fav' in d) { toggleFav(d.fav); const c = byId(d.fav); if (c) info(c); }
    else if ('pip' in d) togglePip();
    else if ('adcopy' in d) { const el = document.getElementById('adurl'); if (el) { el.focus(); el.select(); let ok = false; try { ok = document.execCommand('copy'); } catch (e) { /* select is enough */ } const st = document.getElementById('adstat'); if (st) st.textContent = ok ? 'Address copied.' : 'Address selected. Copy it from here.'; } }
    else if ('upd' in d) { if (d.upd === 'check') updCheck(); else if (d.upd === 'cancel') { U.st = 'idle'; drawUpd(); } else updGo(d.upd === 'force'); }
    else if ('full' in d) { const st = document.getElementById('stage'); const v = document.getElementById('v'); if (inFull()) document.exitFullscreen(); else if (st.requestFullscreen) st.requestFullscreen().catch(() => {}); else if (v.webkitEnterFullscreen) v.webkitEnterFullscreen(); }
    else if ('ask' in d) { D.ask = { ask: d.ask, name: d.wname, url: d.wurl, ep: d.wep === '1' }; D.said = ''; drawAsk(); }   // the link itself still opens
    else if ('verdict' in d) { const a = D.ask; if (a) sendLink({ url: a.url, name: a.name, scope: a.ep ? 'episode' : 'programme', ok: d.verdict === '1' },
      () => d.verdict === '1' ? a.name + ': kept as checked by you.' : a.ask === 'remove' ? a.name + ': your link was removed.' : a.name + ': that link will not be offered again.'); }
    else if ('askclose' in d) { D.ask = null; drawAsk(); }
    else if ('paste' in d) { D.paste = !D.paste; D.said = ''; drawAsk(); const el = document.getElementById('wlink'); if (el) el.focus(); }
    else if ('savelink' in d) { const el = document.getElementById('wlink'); sendLink({ text: el ? el.value : '', scope: d.savelink },
      (r) => 'Saved: ' + r.name + (r.scope === 'episode' ? ', for this episode.' : ', for the programme.')); }
    else if ('pers' in d) { store.set('personal', d.pers); settings(); }
    else if ('fyrow' in d) { const o = fyOff(); if (o[d.fyrow]) delete o[d.fyrow]; else o[d.fyrow] = 1; store.set('fyoff', Object.keys(o).join(',')); settings(); }
    else if ('hol' in d) { store.set('hol', d.hol); F.at = 0; settings(); }
    else if ('hs' in d) { store.set('homestyle', d.hs); H.x = {}; H.y = 0; settings(); }
    else if ('tvm' in d) { store.set('tvmode', d.tvm); if (wantsTv()) location.href = '/tv'; else settings(); }
    else if ('tvsize' in d) { store.set('tvwsize', d.tvsize); if (window.htvFit) window.htvFit(); settings(); }
    else if ('tvsel' in d) { store.set('tvsel', d.tvsel); settings(); }
    else if ('tvplayer' in d) { store.set('tvplayer', d.tvplayer); settings(); }
    else if ('tvold' in d) { store.set('tvui', 'classic'); location.href = '/tv'; }
    else if ('th' in d) { store.set('theme', d.th); applyLook(); settings(); }
    else if ('accent' in d) { store.set('accent', d.accent); applyLook(); settings(); }
  });
  window.addEventListener('keydown', (ev) => {
    if (W.mode !== 'full' || W.locked || ev.target.closest('input')) return;
    if (ev.key === 'c' || ev.key === 'C') setList(!W.open);
    else if (ev.key === 'p' || ev.key === 'P') togglePip();
    else if (ev.key === 'Escape' && W.open && !inFull()) setList(false);
    else if (ev.key === 'PageUp') zap(-1);
    else if (ev.key === 'PageDown') zap(1);
  });
  // Remember where the row of groups has been scrolled to (scroll events do not bubble: capture).
  view.addEventListener('scroll', (ev) => {
    const el = ev.target;
    if (el.classList && el.classList.contains('chips') && !el.classList.contains('dseasons')) S.chipX = el.scrollLeft;
    else if (el.classList && el.classList.contains('subs')) S.subX = el.scrollLeft;
    else if (el.dataset && el.dataset.nrow) { H.x[el.dataset.nrow] = el.scrollLeft; H.moved = Date.now(); }
    else if (el === view && S.page === 'home' && view.querySelector('.nhp')) { H.y = view.scrollTop; H.moved = Date.now(); }
  }, true);
  const tabsNav = document.querySelector('nav.tabs');
  if (tabsNav) tabsNav.addEventListener('click', (ev) => {
    if (!ev.target.closest('a')) return;
    S.chipX = 0; const el = view.querySelector('.chips:not(.dseasons)'); if (el) el.scrollLeft = 0;
    H.x = {}; H.y = 0; view.querySelectorAll('[data-nrow]').forEach((r) => { r.scrollLeft = 0; });
  });
  window.addEventListener('hashchange', route);
  window.addEventListener('pagehide', () => endSession());
  // Phone locked or another app in front: tell the server. Back again: check the stream is still ours.
  document.addEventListener('visibilitychange', () => {
    report();
    const p = S.play;
    if (document.hidden || !p || !p.session || !p.stopped) return;
    api('/api/why?c=' + cid + '&s=' + p.session).then((y) => { if (!y.alive && S.play === p) p.stopped(); }).catch(() => {});
  });
  setInterval(async () => {
    await loadChannels();
    const name = location.hash.replace(/^#\/?/, '').split('/')[0] || 'home';
    if (name === 'home' && homeStyle() !== 'classic') { if (Date.now() - H.moved > 4000) home(); }   // not while a finger is moving it
    else if (name === 'home' && view.scrollTop < 40) home();
    if (name === 'watch' && W.open) renderList();
  }, 60000);


  // ---------- on a TV: the same pages, driven by a remote ----------
  // Nothing here draws a page. It lets a remote do what a finger or a mouse does on the pages above: the arrows move
  // a focus ring over whatever is on the screen, OK presses it, Back goes back. And it sizes the pages for a sofa.
  // So a change to any page above is a change on the TV as well.
  if (TVW) (() => {
    const root = document.documentElement;
    root.classList.add('tvw');
    const T = { from: '', mem: new Map(), last: null, edit: null };

    // ----- size. The page is drawn as if the screen were WIDTH wide and shrunk to fit: a narrower layout is bigger text.
    // The browser's own view stays the device's width at scale 1 and is not allowed to zoom. (0.36 to 0.40 asked the
    // TV app's browser for a wider view instead; on the Shield it then zoomed in by itself and cut both sides off.)
    const WIDTH = { normal: 1280, large: 1120, larger: 960 };
    const PIN = 'width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, user-scalable=no';
    function fit() {
      const want = WIDTH[store.get('tvwsize', 'large')] || WIDTH.large;
      const m = document.querySelector('meta[name="viewport"]');
      if (m && m.getAttribute('content') !== PIN) m.setAttribute('content', PIN);
      const z = Math.abs(window.innerWidth - want) > 8 ? window.innerWidth / want : 1;
      root.style.zoom = z === 1 ? '' : String(z);
      root.style.setProperty('--tvh', Math.round(window.innerHeight / z) + 'px');
      root.classList.toggle('tvshort', window.innerHeight / z < 600);       // Extra large text leaves a short page: the hero drops its second line of text
    }
    window.htvFit = fit;
    fit(); window.addEventListener('resize', fit);
    // The page itself never scrolls on a TV (the lists inside it do). If the browser moves it anyway, put it back.
    window.addEventListener('scroll', () => { if (window.scrollX || window.scrollY) window.scrollTo(0, 0); }, { passive: true });
    setTimeout(() => { try { fetch('/api/app/log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'screen', ui: 'web', w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio, zoom: root.style.zoom || '1', size: store.get('tvwsize', 'large'), vv: window.visualViewport ? [Math.round(visualViewport.width), Math.round(visualViewport.height), Math.round(visualViewport.scale * 1000) / 1000, Math.round(visualViewport.offsetLeft)] : null, doc: [document.documentElement.scrollWidth, document.documentElement.clientWidth], ua: navigator.userAgent }) }).catch(() => {}); } catch (e) { /* best effort */ } }, 3000);

    // ----- what the focus may rest on: links, buttons, boxes, and anything a press lands on (the CLICK list)
    const NATIVE = 'a[href], button, input, select, textarea';
    const EXTRA = CLICK + ',[data-pf],[data-tseason],[data-tep],[data-fystep],[data-fysvc],[data-fyback],[data-ministop]';
    function tag(scope) {   // press targets that are not links or buttons get a place in the focus order
      scope.querySelectorAll(EXTRA).forEach((el) => { if (!el.matches(NATIVE) && !el.hasAttribute('tabindex')) { el.tabIndex = 0; el.setAttribute('role', 'button'); } });
    }
    const usable = (el) => {
      if (el.disabled || el.tabIndex < 0 || el.type === 'hidden') return false;
      if (el.closest('[hidden], [aria-hidden="true"], [inert]')) return false;
      if (!el.getClientRects().length) return false;
      const cs = getComputedStyle(el);
      return cs.visibility !== 'hidden' && cs.pointerEvents !== 'none';
    };
    const focusables = (scope) => [...scope.querySelectorAll(NATIVE + ', [tabindex]')].filter(usable);
    // Where the remote is working: the channel list or the options when open, the player when it fills the screen,
    // the programme sheet when one is up, otherwise the whole page.
    function scope() {
      const st = document.getElementById('stage');
      if (W.mode === 'full' && st) return W.open ? document.getElementById('chlist') : W.opts ? document.getElementById('opts') : st;
      const sheet = document.getElementById('sheet');
      if (sheet && sheet.firstElementChild) return sheet;
      return document.querySelector('.app');
    }
    const onForYou = () => S.page === 'home' && !!document.getElementById('fybar');           // the For you home page, whose hero is pinned
    const zone = (el) => (el.closest('nav.tabs') ? 'rail' : onForYou() && el.closest('#fyhero') ? 'hero' : 'body');
    // A name for a thing on the page that survives the page being drawn again (so not its classes, which change with state).
    const sig = (el) => { if (el.dataset.fy) return 'fy:' + el.dataset.fy; if (el.id) return '#' + el.id;
      const d = Object.keys(el.dataset).filter((k) => !/^tv/.test(k) || k === 'tvsize' || k === 'tvold').sort().map((k) => k + '=' + el.dataset[k]).join('&'), h = el.getAttribute('href') || '';
      const kind = String(el.className).split(' ').filter((c) => c && !/^(on|tvf|fysel|pgpast|open|sel|now)$/.test(c))[0] || '';   // two links to the same place (a title and its info button) differ by what they are
      return el.tagName + '.' + kind + '|' + h + '|' + d + (h || d ? '' : '|' + (el.textContent || '').trim().slice(0, 30)); };
    const bySig = (s, sc) => (s ? focusables(sc || scope()).find((e) => sig(e) === s) : null) || null;

    function focus(el, soft) {        // soft: a default landing place, not somewhere the remote was moved to, so not remembered
      if (!el) return false;
      T.mine = !soft;
      try { el.focus({ preventScroll: true }); } finally { T.mine = false; }
      reveal(el);
      return true;
    }
    // Bringing the thing in focus into view, the way Nuvio does. In a row that slides, the card in focus comes to the
    // row's left edge and the row slides under it. On For you, the row in focus always comes to the same place, just
    // under the hero, so one whole row shows with the next one peeking. Everything moves smoothly, never jumps.
    const zoomNow = () => parseFloat(root.style.zoom) || 1;
    // Every move of the page is a glide: started fast, eased to a stop, over about a third of a second. Done here and
    // not left to the browser, so it is the same on every TV (a TV with its animations switched off would jump).
    const gliding = new WeakMap();
    function glide(node, prop, to, ms) {
      const max = prop === 'scrollTop' ? node.scrollHeight - node.clientHeight : node.scrollWidth - node.clientWidth;
      to = Math.max(0, Math.min(Math.max(0, max), Math.round(to)));
      const g = gliding.get(node) || {}; gliding.set(node, g);
      if (g[prop]) cancelAnimationFrame(g[prop]);
      const from = node[prop], t0 = performance.now(), dur = ms || 320;
      if (Math.abs(to - from) < 2) { node[prop] = to; g[prop] = 0; return; }
      const step = (now) => {
        const p = Math.min(1, (now - t0) / dur), e = 1 - Math.pow(1 - p, 3);
        node[prop] = from + (to - from) * e;
        g[prop] = p < 1 ? requestAnimationFrame(step) : 0;
      };
      g[prop] = requestAnimationFrame(step);
    }
    function reveal(el) {
      if (el.closest('nav.tabs')) return;
      if (!view.contains(el) || el.closest('.grid')) { el.scrollIntoView({ block: 'nearest', inline: 'nearest' }); return; }   // the guide's grid and the panels keep the browser's own way
      const z = zoomNow();
      const track = el.closest('.nhtrack, .fychips, .cast, .chips, .pseen, .subs, .gdays');
      if (track && track.scrollWidth > track.clientWidth + 2) {
        const t = track.getBoundingClientRect(), e = el.getBoundingClientRect(), pad = parseFloat(getComputedStyle(track).paddingLeft) || 0;
        glide(track, 'scrollLeft', track.scrollLeft + (e.left - t.left) / z - pad);
      }
      const v = view.getBoundingClientRect(), e = el.getBoundingClientRect();
      if (onForYou()) {
        const row = el.closest('.nhrow') || el, hero = document.getElementById('fyhero'), r = row.getBoundingClientRect();
        const under = (hero ? (hero.getBoundingClientRect().bottom - v.top) / z : 0) + (parseFloat(getComputedStyle(row).marginTop) || 0);   // where a row's heading sits: the first row's own place
        let top = view.scrollTop + (r.top - v.top) / z - under;
        const over = (e.bottom - r.top) / z + under + 8 - view.clientHeight;                     // a tall row: its card still has to fit
        if (over > 0) top += over;
        glide(view, 'scrollTop', top);
        return;
      }
      // A title's or a programme's page. Its top buttons belong to the first screen, so the page returns to the top for
      // them. Further down, the line in focus (with its heading or its chips above it) settles in the middle.
      if (el.closest('.fyhero')) { glide(view, 'scrollTop', 0, 380); return; }
      if (root.classList.contains('tvdetail') || track) {
        const h = Math.min(e.height, v.height * 0.8) / z;
        glide(view, 'scrollTop', view.scrollTop + (e.top - v.top) / z + h / 2 - view.clientHeight / 2, 380);
        return;
      }
      // Other pages (Settings, Search): only as far as needed to bring it clear of the edges.
      const up = (e.top - v.top) / z - 70, down = (e.bottom - v.bottom) / z + 40;
      if (up < 0) glide(view, 'scrollTop', view.scrollTop + up);
      else if (down > 0) glide(view, 'scrollTop', view.scrollTop + down);
    }
    // Where to start on a page: where the remote was last time on this page, else its main button, else the first thing.
    function land() {
      const sc = scope();
      if (W.mode === 'full') return;                       // the player takes keys with nothing in focus
      const all = focusables(sc), inView = all.filter((e) => view.contains(e) || (sc !== document.querySelector('.app')));
      const rem = bySig(T.mem.get(location.hash), sc);
      const el = rem || inView.find((e) => e.matches('.nhmain, .dwatch')) || inView.find((e) => e.matches('.pg.on')) || inView.find((e) => !e.matches('[data-back],[data-fyback]')) || inView[0] || all[0];
      if (el) { focus(el, !rem); T.soft = rem ? null : el; }   // a default landing place: bettered when the page has more to offer (below)
    }

    // ----- moving. Within the part of the page the focus is in first (the side menu, the hero, the rows); only when
    // there is nothing that way does it cross to another part.
    function nearest(cands, cur, dir) {
      const a = cur.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
      let best = null, score = Infinity;
      if (dir === 'left' || dir === 'right') {
        for (const e of cands) {
          const b = e.getBoundingClientRect(), over = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (over < Math.min(a.height, b.height) * 0.5) continue;              // not on this line
          const d = dir === 'right' ? b.left + b.width / 2 - ax : ax - (b.left + b.width / 2);
          if (d > 2 && d < score) { score = d; best = e; }
        }
        return best;
      }
      const c = [];
      for (const e of cands) {
        const b = e.getBoundingClientRect(), by = b.top + b.height / 2, d = dir === 'down' ? by - ay : ay - by;
        if (d <= Math.min(a.height, b.height) * 0.5) continue;                  // not above or below
        c.push({ e, d, dx: ax < b.left ? b.left - ax : ax > b.right ? ax - b.right : 0 });
      }
      if (!c.length) return null;
      const near = Math.min(...c.map((x) => x.d));
      for (const x of c) if (x.d <= near + 24 && x.dx < score) { score = x.dx; best = x.e; }   // the nearest line, then the nearest thing on it
      return best;
    }
    function heroMain() { const h = document.getElementById('fyhero'); return h && (h.querySelector('.nhbtns a') || h.querySelector('a, button')); }
    function move(dir) {
      T.arrive = 0;
      const sc = scope(), all = focusables(sc), cur = document.activeElement;
      if (!cur || !sc.contains(cur) || !all.includes(cur)) { land(); return; }
      const z = zone(cur), same = all.filter((e) => e !== cur && zone(e) === z);
      let best = nearest(same, cur, dir);
      if (!best && sc === document.querySelector('.app')) {
        const side = dir === 'left' || dir === 'right';
        if (z === 'rail') { if (dir === 'right') best = (T.last && document.contains(T.last) && usable(T.last) ? T.last : null) || (land(), null); }
        else if (dir === 'left') { const r = document.querySelector('nav.tabs a.on') || document.querySelector('nav.tabs a'); best = r && usable(r) ? r : null; }
      }
      // Reading: where the next thing is a long way off, or there is nothing more to land on, Up and Down move the
      // page itself, so text with no buttons in it (a description, a list of facts) can still be read.
      if ((dir === 'up' || dir === 'down') && sc === document.querySelector('.app') && z !== 'rail' && !onForYou()) {
        const v = view.getBoundingClientRect(), b = best && view.contains(best) ? best.getBoundingClientRect() : null;
        const far = b ? (dir === 'down' ? b.top - v.bottom : v.top - b.bottom) > v.height * 0.25 : !best;
        if (far) { const was = view.scrollTop, to = Math.max(0, Math.min(view.scrollHeight - view.clientHeight, was + (dir === 'down' ? 1 : -1) * view.clientHeight * 0.5)); if (Math.abs(to - was) > 1) { glide(view, 'scrollTop', to, 380); return; } }
      }
      // Coming up or down into a line of choices, land on the one in use, not whichever is nearest: the season being
      // shown (which may be far along the line), the episode he is on, the setting chosen.
      if (best && (dir === 'up' || dir === 'down')) {
        const line = best.closest('.chips, .fychips, .seg, .epcards'), from = cur.closest('.chips, .fychips, .seg, .epcards');
        if (line && line !== from) { const pick = line.querySelector('.chip.on, button.on, .epcard.cur'); if (pick && usable(pick)) best = pick; }
      }
      if (best) focus(best);
    }

    // ----- typing. A box takes typing only after OK is pressed on it, so the TV's keyboard does not come up just
    // because the focus landed there. Enter (the keyboard's search key), Back, Up or Down end the typing.
    const isBox = (el) => !!el && el.matches && el.matches('input[type="search"], input[type="text"], input:not([type]), textarea') && !el.dataset.tvfixed;
    function edit(el, on) {
      if (!el) return;
      const had = document.activeElement === el;
      el.blur(); el.readOnly = !on; T.edit = on ? el : null;
      if (on || had) el.focus({ preventScroll: true });
      try { if (window.HomeTVApp && HomeTVApp.keyboard) HomeTVApp.keyboard(!!on); } catch (e) { /* not in the TV app */ }
    }
    document.addEventListener('focusin', (ev) => {
      const el = ev.target;
      if (!el || !el.classList) return;
      el.classList.add('tvf');
      if (el.matches('input, textarea')) { if (el.readOnly && T.edit !== el && !el.dataset.tvseen) el.dataset.tvfixed = '1'; el.dataset.tvseen = '1'; if (isBox(el) && T.edit !== el) el.readOnly = true; }
      // Remember where the remote was moved to on this page. Only moves made here count: a page that puts the focus in its
      // own box as it draws (Search) must not wipe the place the remote is about to be returned to.
      if (T.mine && view.contains(el) && !el.closest('#sheet')) { T.last = el; T.lastSig = sig(el); T.mem.set(location.hash, T.lastSig); }
      // The hero shows the card the focus is on, once the focus has rested there (Nuvio waits 450 ms, 400 when moving fast),
      // so running along a row does not redraw it for every card passed.
      if (el.dataset.fy && onForYou()) {
        const key = el.dataset.fy, fast = Date.now() - (T.heroAt || 0) < 130; T.heroAt = Date.now();
        clearTimeout(T.heroT);
        if (F.sel !== key) T.heroT = setTimeout(() => { const a = document.activeElement; if (a && a.dataset && a.dataset.fy === key && onForYou() && F.sel !== key) fySelect(key); }, fast ? 400 : 350);
      }
      H.moved = Date.now();
    });
    document.addEventListener('focusout', (ev) => { const el = ev.target; if (el && el.classList) el.classList.remove('tvf'); if (isBox(el) && T.edit === el) { el.readOnly = true; T.edit = null; } });
    document.addEventListener('keyup', (ev) => {
      if (ev.key !== 'Enter' || !T.arm) return;
      const el = T.arm; T.arm = null;
      if (document.activeElement === el && isBox(el) && T.edit !== el) { T.editAt = Date.now(); edit(el, true); }
    }, true);

    // ----- Back. True when it did something; false at the top of Home, where the TV app then offers to leave.
    function goBack() {
      if (tr.box) { closeTrailer(); return true; }
      if (T.edit) { edit(T.edit, false); return true; }
      if (W.mode === 'full') {
        if (W.open) { setList(false); return true; }
        if (W.opts) { setOpts(false); return true; }
        stopPlay();                                           // on a TV, leaving the player stops the stream: no small player left running
        if (history.length > 1) history.back(); else location.replace('#/home');
        return true;
      }
      const sheet = document.getElementById('sheet');
      if (sheet && sheet.firstElementChild) { sheet.innerHTML = ''; lift(0); focus(bySig(T.lastSig, document.querySelector('.app'))) || land(); return true; }   // the programme sheet: back to the programme it came from
      const cur = document.activeElement;
      if (S.page === 'home') {
        // Back opens the side menu (as in Nuvio); Back again there is for the TV app, which asks before leaving.
        if (cur && cur.closest && cur.closest('nav.tabs')) return false;
        const r = document.querySelector('nav.tabs a.on') || document.querySelector('nav.tabs a');
        if (r && usable(r)) { focus(r); return true; }
        return false;
      }
      if (S.page === 'guide' || S.page === 'search' || S.page === 'settings') location.hash = '#/home';   // the four main pages: Back is Home
      else if (history.length > 1) history.back(); else location.hash = '#/home';
      return true;
    }
    function openCard(el) {
      const o = F.cards.get(el.dataset.fy), play = store.get('tvsel', 'details') === 'play', m = play && o ? fyHero(o) : null;
      const b = m && m.main && m.main.href ? m.main : { href: fyPage(o) || el.getAttribute('href') || '', ext: el.target === '_blank' };
      if (!b.href) return;
      if (b.href.charAt(0) === '#') { location.hash = b.href; return; }
      const a = document.createElement('a'); a.href = b.href; if (b.ext && !/^nuvio:/.test(b.href)) { a.target = '_blank'; a.rel = 'noopener'; }
      a.style.display = 'none'; document.body.appendChild(a); a.click(); a.remove();
    }
    // ----- a trailer plays here, over the page, and not in the YouTube app. OK pauses, Left and Right skip ten seconds,
    // Back closes it; it closes itself at the end.
    const tr = { box: null, playing: true, t: 0, from: null };
    const trailerKey = (href) => { const m = /[?&]v=([\w-]{6,20})/.exec(href || '') || /youtu\.be\/([\w-]{6,20})/.exec(href || ''); return m ? m[1] : ''; };
    function trCmd(func, args) { const f = tr.box && tr.box.querySelector('iframe'); if (f) try { f.contentWindow.postMessage(JSON.stringify({ event: 'command', func, args: args || [] }), '*'); } catch (e) { /* frame not ready */ } }
    function closeTrailer() {
      if (!tr.box) return false;
      tr.box.remove(); tr.box = null;
      if (tr.from && document.contains(tr.from)) focus(tr.from, true);
      return true;
    }
    function openTrailer(key) {
      closeTrailer();
      tr.from = document.activeElement; tr.playing = true; tr.t = 0;
      const b = document.createElement('div'); b.id = 'tvtrailer';
      b.innerHTML = '<iframe title="Trailer" allow="autoplay; encrypted-media; fullscreen" referrerpolicy="strict-origin-when-cross-origin" src="https://www.youtube-nocookie.com/embed/' + key +
        '?autoplay=1&playsinline=1&rel=0&modestbranding=1&iv_load_policy=3&enablejsapi=1&origin=' + encodeURIComponent(location.origin) + '"></iframe><div class="tvtrhint">OK pauses \u00b7 Left and Right skip \u00b7 Back closes</div>';
      document.querySelector('.app').appendChild(b); tr.box = b;
      const f = b.querySelector('iframe');
      f.addEventListener('load', () => { try { f.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' }), '*'); } catch (e) { /* not ready */ } });
      if (tr.from && tr.from.blur) tr.from.blur();
      setTimeout(() => { if (tr.box === b) b.classList.add('quiet'); }, 5000);
    }
    window.addEventListener('message', (ev) => {
      if (!tr.box || !/youtube/.test(ev.origin || '')) return;
      let d = null; try { d = typeof ev.data === 'string' ? JSON.parse(ev.data) : ev.data; } catch (e) { return; }
      const i = d && d.info; if (!i) return;
      if (typeof i.currentTime === 'number') tr.t = i.currentTime;
      if (typeof i.playerState === 'number') { tr.playing = i.playerState === 1 || i.playerState === 3; if (i.playerState === 0) closeTrailer(); }
    });
    window.hometvBack = goBack;
    // For the TV app, which opens a title's page from its own Discover: true when nothing is open over the page (a trailer,
    // a box being typed in, the programme sheet), so Back there can leave the page instead of closing something.
    window.hometvPlain = () => { const sh = document.getElementById('sheet'); return !(tr.box || T.edit || (sh && sh.firstElementChild)); };
    window.hometvStop = () => { closeTrailer(); if (!S.play) return false; stopPlay(); if (S.page === 'watch') { if (history.length > 1) history.back(); else location.replace('#/home'); } return true; };

    // ----- keys
    const BACK = ['Escape', 'GoBack', 'BrowserBack'];
    const DIR = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
    window.addEventListener('keydown', (ev) => {
      T.soft = null;                                         // the remote has been touched: where the focus is now is where it is meant to be
      const k = ev.key, el = document.activeElement;
      if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
      if (tr.box) {                                           // a trailer is playing over the page: the keys are its own
        ev.preventDefault(); ev.stopImmediatePropagation();
        if (BACK.includes(k)) closeTrailer();
        else if (k === 'Enter' || k === ' ' || /^MediaPlay|^MediaPause/.test(k)) { trCmd(tr.playing ? 'pauseVideo' : 'playVideo'); tr.playing = !tr.playing; }
        else if (k === 'ArrowRight') trCmd('seekTo', [tr.t + 10, true]);
        else if (k === 'ArrowLeft') trCmd('seekTo', [Math.max(0, tr.t - 10), true]);
        return;
      }
      // typing in a box
      if (isBox(el)) {
        const typing = T.edit === el;
        // OK starts the typing when the key is let go, not when it goes down: the TV's keyboard opens on top of the page,
        // and a key still held as it opens is taken by that keyboard as its own "done", which shut it again at once.
        if (k === 'Enter') { ev.preventDefault(); if (ev.repeat) return; if (typing) { if (Date.now() - (T.editAt || 0) > 700) { edit(el, false); move('down'); } } else T.arm = el; return; }
        if (typing && (k === 'ArrowDown' || k === 'ArrowUp')) { ev.preventDefault(); edit(el, false); move(DIR[k]); return; }
        if (typing && BACK.includes(k)) { ev.preventDefault(); edit(el, false); return; }
        if (typing) return;                                                       // letters, Backspace, Left and Right belong to the box
        if (k.length === 1) { el.readOnly = false; T.edit = el; return; }          // a real keyboard: just start typing
      }
      // the player, filling the screen
      if (W.mode === 'full' && !W.open && !W.opts) {
        const st = document.getElementById('stage'), hud = !!st && st.classList.contains('show') && !!el && st.contains(el) && el.matches('button, a');
        if (k === 'ChannelUp' || k === 'PageUp') { ev.preventDefault(); ev.stopImmediatePropagation(); zap(1); return; }
        if (k === 'ChannelDown' || k === 'PageDown') { ev.preventDefault(); ev.stopImmediatePropagation(); zap(-1); return; }
        if (k === 'MediaPlayPause' || k === 'MediaPlay' || k === 'MediaPause') { const v = document.getElementById('v'); if (v) { ev.preventDefault(); if (v.paused) v.play().catch(() => {}); else v.pause(); } return; }
        if (!hud) {
          if (el && st && st.contains(el)) el.blur();
          if (k === 'ArrowUp') { ev.preventDefault(); zap(1); return; }
          if (k === 'ArrowDown') { ev.preventDefault(); zap(-1); return; }
          if (k === 'Enter' || k === ' ' || k === 'ArrowLeft' || k === 'ArrowRight') { ev.preventDefault(); poke(); const b = st && ([...st.querySelectorAll('.over button, .over a')].find(usable) || st.querySelector('.hud [data-list]') || st.querySelector('.hud button')); if (b) b.focus({ preventScroll: true }); return; }   // a stopped stream's Try again first, else the controls
        } else {
          poke();                                                                 // the controls stay while they are in use
          if (k === 'ArrowDown') { ev.preventDefault(); clearTimeout(W.hide); st.classList.remove('show'); el.blur(); return; }   // Down puts them away
        }
      }
      if (DIR[k]) {
        ev.preventDefault();
        if (ev.repeat) { const n = Date.now(); if (n - (T.rep || 0) < 110) return; T.rep = n; }      // a held arrow steps at a steady pace
        move(DIR[k]); return;
      }
      if (BACK.includes(k)) { ev.preventDefault(); ev.stopImmediatePropagation(); goBack(); return; }
      if (k === 'Enter' || k === ' ') {
        if (!el || el === document.body) { ev.preventDefault(); land(); return; }
        if (view.contains(el) && !el.closest('#sheet')) { T.last = el; T.lastSig = sig(el); T.mem.set(location.hash, T.lastSig); }   // the thing that was pressed is where to come back to
        if (el.matches('a.fytr') && trailerKey(el.getAttribute('href'))) { ev.preventDefault(); openTrailer(trailerKey(el.getAttribute('href'))); return; }   // the trailer plays here
        // On For you, OK on a card opens its page (Settings, On select: or plays it). The hero only shows.
        if (el.dataset.fy && onForYou()) { ev.preventDefault(); openCard(el); return; }
        if (!el.matches(NATIVE) || (k === ' ' && el.matches('a[href]'))) { ev.preventDefault(); el.click(); }   // not a link or a button, so OK does not press it by itself
      }
    }, true);

    // ----- after anything is drawn: give press targets a place in the focus order, and put the focus back if the
    // thing that had it has been redrawn (the pages redraw themselves every minute).
    // A title's or a programme's page: its picture fills the screen behind the page, strongest on the right, and fades
    // right down once the page is scrolled, so the seasons, episodes and cast are read on a dark page.
    const bg = document.createElement('div'); bg.id = 'tvbg'; bg.innerHTML = '<img alt="">';
    document.querySelector('.content').insertBefore(bg, document.querySelector('.content').firstChild);
    function backdrop() {
      const hero = !onForYou() && W.mode !== 'full' ? view.querySelector('.fyhero') : null, art = hero && hero.querySelector('.nhspotart'), img = bg.firstChild;
      root.classList.toggle('tvdetail', !!hero);
      if (hero) { const ctl = hero.querySelector('.fyctl'), btns = hero.querySelector('.nhbtns'); if (ctl && btns && ctl.parentElement !== btns) btns.appendChild(ctl); }   // one line of buttons, as in Nuvio
      const src = art ? art.getAttribute('src') : '';
      if ((img.getAttribute('src') || '') !== src) { if (src) img.setAttribute('src', src); else img.removeAttribute('src'); }
      bg.classList.toggle('none', !src);
      bg.classList.toggle('dim', view.scrollTop > 40);
    }
    view.addEventListener('scroll', () => bg.classList.toggle('dim', view.scrollTop > 40), { passive: true });
    let due = 0;
    const settle = () => {
      due = 0;
      if (tr.box) return;                                    // a trailer is up: the page under it is left alone
      root.classList.toggle('tvfy', onForYou());
      backdrop();
      tag(document.querySelector('.app'));
      const el = document.activeElement, sc = scope();
      if (W.mode === 'full') { if (W.open && !sc.contains(el)) focus(sc.querySelector('.clrow.on') || sc.querySelector('.cltabs .on') || focusables(sc)[0]); else if (W.opts && !sc.contains(el)) focus(focusables(sc)[0]); return; }
      // Arriving on a page (Back from a details page, say): return to where the remote was last time there. The page
      // may still be filling in (search results, the guide), so keep looking for a few seconds.
      if (T.arrive) { const back = Date.now() < T.arrive ? bySig(T.mem.get(location.hash), sc) : null; if (back) { T.arrive = 0; if (back !== el) focus(back); return; } if (Date.now() >= T.arrive) T.arrive = 0; }
      // The focus is somewhere sound. If it only landed there by default and the remote has not been touched since, look
      // again: the page may have drawn its main button by now (For you arrives a few seconds after the side menu).
      if (el && el !== document.body && document.contains(el) && sc.contains(el) && usable(el)) { if (T.soft === el) land(); return; }
      land();
    };
    new MutationObserver(() => { if (!due) due = setTimeout(settle, 60); }).observe(document.querySelector('.app'), { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'hidden', 'aria-hidden'] });
    window.addEventListener('hashchange', () => { T.from = ''; T.arrive = T.mem.has(location.hash) ? Date.now() + 4000 : 0; if (!due) due = setTimeout(settle, 60); });
    if (!due) due = setTimeout(settle, 60);
  })();

  applyLook();
  route();
  loadChannels().then(() => { if (!S.play) route(); });
})();

/* ---------- Home TV on the big screen (/tv) ----------
   Drawn on a 1920 by 1080 stage and scaled to fit the screen. Driven by a remote: the arrows
   move the focus, OK chooses, Back goes back. A mouse or a finger works too. */
(function () {
  'use strict';
  if (location.pathname !== '/tv' || window.htvTvw) return;
  document.documentElement.classList.add('tv');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hm = (t) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  const ls = {
    get(k, d) { try { const v = localStorage.getItem('hometv.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem('hometv.' + k, JSON.stringify(v)); } catch (e) { /* private mode */ } }
  };
  let cid = ls.get('cid', '');
  if (!cid) { cid = Math.random().toString(36).slice(2, 12); ls.set('cid', cid); }
  async function api(path) {
    const r = await fetch(path);
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(new Error(j.error || 'failed'), { why: j.why || '', retry: j.retry || 0 });
    return j;
  }
  const TINTS = ['#2B3A67', '#3A2B5E', '#1F4A45', '#5A2E2E', '#4A3F1F', '#233B5C', '#3B2447', '#24384F'];
  // Home, Guide, Search, Settings: the same four as the phone and PC pages. (The Live TV page of channel cards went on
  // 30 Dec: the Guide shows the same channels, and OK on a channel's name there plays it.)
  const MENU = [{ id: 'home', label: 'Home' }, { id: 'guide', label: 'Guide' }, { id: 'search', label: 'Search' }, { id: 'settings', label: 'Settings' }];
  const PPM = 8, ROWH = 88, GHOURS = 12;   // the guide: px per minute, row height, hours loaded. Its visible width is gw()
  const PLAY = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><path d="M7 4l13 8-13 8z"/></svg>';
  const T = { W: 1920, H: 1080, page: 'home', home: null, chans: [], all: [], sub: '', byId: new Map(), off: 0, group: null, y: 0, play: null, backEl: null, zap: [], stripT: 0, depth: 0,
    u: { st: 'idle', latest: '', ver: '', err: '' },
    g: { group: null, rows: null, start: 0, end: 0, total: 0, gs: 0, gy: 0, at: 0, busy: null, error: false },
    q: { s: '', res: null, seq: 0, timer: 0 },
    fy: null, fyCards: new Map(), fyDet: new Map(), fyKey: '', fyPick: 0, fyPicks: 0, fySvc: '', qAny: null };

  const root = document.createElement('div');
  root.id = 'tv';
  root.innerHTML = '<div class="tvstage" id="tvstage"><header class="tvmenu" id="tvmenu"></header><div class="tvbody"><section class="f tvspot tvfyhero" id="tvhero" tabindex="0" data-k="hero" hidden></section><div class="tvscroll" id="tvscroll"></div></div>' +
    '<div class="tvpanel" id="tvpanel" hidden></div>' +
    '<div class="tvplayer" id="tvplayer" hidden><video id="tvv" playsinline poster="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"></video><div class="tvstrip" id="tvstrip"></div><div class="tvmsg" id="tvmsg" hidden></div></div></div>';
  document.body.appendChild(root);
  const stage = document.getElementById('tvstage'), menu = document.getElementById('tvmenu'), scroll = document.getElementById('tvscroll'),
    panel = document.getElementById('tvpanel'), player = document.getElementById('tvplayer'), video = document.getElementById('tvv');
  // The stage is as wide as the screen and takes the screen's shape, so nothing is left empty at the sides
  // when a browser's own bar eats some height. Text size is a zoom: a narrower stage on the same screen
  // makes everything on it bigger. A real TV starts on Large.
  const ISTV = /Android TV|GoogleTV|Google TV|SHIELD|BRAVIA|\bAFT[A-Z0-9]{1,6}\b|Smart-?TV|SMART-TV|Tizen|Web0S|webOS|HbbTV|CrKey|\bTV\b/.test(navigator.userAgent);
  const SIZES = [['normal', 'Normal', 1], ['large', 'Large', 1.25], ['larger', 'Extra large', 1.5]];
  const textSize = () => { const v = ls.get('tvtext', ''); return SIZES.some((z) => z[0] === v) ? v : (ISTV ? 'large' : 'normal'); };
  const gw = () => T.W - 420;      // the guide's visible timeline: the stage less its margins and the channel column
  function fit() {
    const vw = window.innerWidth || 1920, vh = window.innerHeight || 1080, z = SIZES.find((x) => x[0] === textSize())[2];
    const W = Math.round(1920 / z), H = Math.round(Math.max(W * 0.42, Math.min(W * 0.75, W * vh / vw)));   // between 2.4:1 and 4:3
    const changed = W !== T.W || H !== T.H;
    T.W = W; T.H = H;
    stage.style.width = W + 'px'; stage.style.height = H + 'px';
    stage.style.setProperty('--tw', W + 'px'); stage.style.setProperty('--th', H + 'px');
    stage.style.transform = 'translate(-50%, -50%) scale(' + Math.min(vw / W, vh / H) + ')';
    return changed;
  }
  { const m = document.querySelector('meta[name="viewport"]'); if (m) m.setAttribute('content', 'width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, user-scalable=no'); }   // a TV's browser may not zoom by itself
  window.addEventListener('resize', () => { if (fit() && T.chans.length && !T.play) draw(true); }); fit();
  // Tell the server what size of screen this is (once per load): used to size the pages for the TVs.
  setTimeout(() => { try { fetch('/api/app/log', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'screen', ui: 'classic', w: window.innerWidth, h: window.innerHeight, dpr: window.devicePixelRatio, size: textSize(), ua: navigator.userAgent }) }).catch(() => {}); } catch (e) { /* best effort */ } }, 3000);
  // Full screen hides a browser's own bar where the browser allows it. Tried once, on the first press of a key
  // (a browser only allows it from a press). Settings can switch it on and off.
  const fsOn = () => ls.get('tvfs', ISTV ? 'on' : 'off') === 'on';
  const inFs = () => !!(document.fullscreenElement || document.webkitFullscreenElement);
  let fsTried = false;
  function goFull() {
    const el = document.documentElement, rq = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!rq || inFs()) return;
    try { const p = rq.call(el); if (p && p.catch) p.catch(() => {}); } catch (e) { /* not allowed here */ }
  }
  function leaveFull() { const x = document.exitFullscreen || document.webkitExitFullscreen; if (x && inFs()) { try { const p = x.call(document); if (p && p.catch) p.catch(() => {}); } catch (e) { /* nothing to leave */ } } }
  ['fullscreenchange', 'webkitfullscreenchange'].forEach((n) => document.addEventListener(n, () => { fit(); if (T.page === 'settings' && !T.play) draw(true); }));

  // ----- pieces
  const now = () => Date.now() + T.off;
  const pct = (p) => Math.max(0, Math.min(100, ((now() - p.s) / (p.e - p.s)) * 100)).toFixed(0);
  const chName = (c) => (c.num == null ? '' : c.num + ' ') + c.name;
  const pic = (u, logoId) => window.htvPic(u, logoId, esc);
  function when(s) {
    const d = new Date(s), t = new Date(now()), day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const n = Math.round((day(d) - day(t)) / 86400000);
    return (n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n === -1 ? 'Yesterday' : d.toLocaleDateString('en-GB', { weekday: 'long' })) + ' ' + hm(s);
  }
  // One card. o: key, data (attributes), img, tint, tag, label, bar (per cent), title, sub.
  const card = (o, i) => '<button class="f tvcard" data-k="' + esc(o.key) + '" ' + o.data + '><span class="tvart" style="background:' + TINTS[i % TINTS.length] + '">' + pic(o.img, o.logo) +
    (o.tag ? '<span class="tvtag">' + esc(o.tag) + '</span>' : '') + (o.label ? '<span class="tvlab">' + esc(o.label) + '</span>' : '') +
    (o.bar != null ? '<i style="width:' + o.bar + '%"></i>' : '') + '</span><b>' + esc(o.title) + '</b><span class="tvsub">' + esc(o.sub) + '</span></button>';
  const row = (id, title, cards) => (cards.length ? '<section class="tvrow" data-row="' + id + '"><h2>' + esc(title) + '</h2><div class="tvview"><div class="tvtrack">' + cards.join('') + '</div></div></section>' : '');
  const chCard = (c, i, key) => card({ key: key + ':' + c.id, data: 'data-play="' + esc(c.id) + '"', img: c.img || '', logo: c.logo ? c.id : '', label: chName(c),
    bar: c.now ? pct(c.now) : null, title: c.now ? c.now.t : 'No information', sub: c.now ? 'Until ' + hm(c.now.e) : '' }, i);

  function drawMenu() {
    menu.className = 'tvmenu' + (T.page === 'home' && (T.y === 0 || fyOn()) ? ' seethru' : '');
    menu.innerHTML = '<span class="tvlogo">Home TV</span>' + MENU.map((m) =>
      '<button class="f tvmi' + (T.page === m.id ? ' on' : '') + '" data-k="menu:' + m.id + '" data-page="' + m.id + '"' + (T.page === m.id ? ' aria-current="page"' : '') + '>' + m.label + '</button>').join('') +
      '<span class="tvright"><span class="tvclock" id="tvclock">' + hm(now()) + '</span></span>';   // Phone layout now lives in Settings
  }
  // ----- For you on the big screen: the same rows as the phone page, and a hero pinned at the top that shows
  // whichever card has the focus. OK on a channel that is on plays it; OK on anything else opens its ways to watch.
  const tvHomeStyle = () => (ls.get('tvhome', 'foryou') === 'classic' ? 'classic' : 'foryou');
  const fyOn = () => T.page === 'home' && tvHomeStyle() === 'foryou' && !!T.fy && !!T.home;
  const heroH = () => (T.H < 780 ? Math.max(300, Math.round(T.H * 0.44)) : Math.min(490, Math.round(T.H * 0.5)));   // a short stage (Extra large text): a shorter hero, so a row with chips still fits under it
  const fyU = (p, size) => (/^https?:\/\//.test(p || '') ? p : /^\//.test(p || '') ? T.fy.img + size + p : '');
  const fyEp = (x) => (x.s != null && x.e != null ? 'S' + x.s + ' E' + x.e : '');
  function fyHome() {
    const j = T.fy, h = T.home, n = now();
    T.fyCards = new Map();
    const personal = ls.get('personal', '1') !== '0' && j.me && j.me.connected, off = String(ls.get('fyoff', '')).split(','), show = (id) => off.indexOf(id) < 0;
    const reg = (key, o) => { T.fyCards.set(key, o); return key; };
    const tcard = (rw, x, reason, o, i) => card(Object.assign({ key: reg(rw + ':' + x.kind + ':' + (x.tmdb || x.imdb || x.title), { x, reason }),
      data: 'data-title="' + esc(x.kind) + '" data-tmdb="' + esc(x.tmdb || '') + '" data-imdb="' + esc(x.imdb || '') + '"', img: fyU(x.backdrop, 'w780') || fyU(x.poster, 'w342'), title: x.title, sub: reason }, o), i);
    const ccard = (rw, c, reason, o, i) => { const on = c.s <= n && c.e > n;
      return card(Object.assign({ key: reg(rw + ':ch:' + c.id + ':' + c.s, { ch: c, reason, ways: !on || !!(o && o.ways) }), data: on && !(o && o.ways) ? 'data-play="' + esc(c.id) + '"' : 'data-more="' + esc(c.id) + '" data-s="' + c.s + '"',
        img: c.img || '', logo: c.logo ? c.id : '', label: chName(c), bar: on ? pct(c) : null, title: c.t || 'No information', sub: reason }, o), i); };
    const any = (rw, x, i) => (x.chan ? ccard(rw, x.chan, x.reason, { tag: x.chan.s <= n && x.chan.e > n ? 'On now' : '' }, i)
      : tcard(rw, x, x.reason, { tag: x.live ? 'On now' : '', label: x.live && x.tv ? chName(x.tv) : '' }, i));
    let s = '';
    // The picks live in the hero: Left and Right on it step through them (keys pick:0, pick:1 ...)
    const picks = personal ? j.picks : j.picks.filter((x) => ['fresh', 'filmtv', 'sport', 'poplive'].indexOf(x.why) >= 0);
    picks.forEach((x, i) => reg('pick:' + i, x.chan ? { ch: x.chan, reason: x.reason, ways: false } : { x, reason: x.reason }));
    T.fyPicks = picks.length; if (T.fyPick >= picks.length) T.fyPick = 0;
    if (show('live')) s += row('fylive', 'Live now', (j.liveNow || []).filter((x) => personal || ['sport', 'poplive'].indexOf(x.why) >= 0).map((x, i) => any('live', x, i + 1)));
    if (personal && show('continue')) s += row('fycarry', 'Continue watching', (j.tvPart || []).map((x, i) => ccard('part', x.chan, x.chan.on ? 'Still on, ' + x.left + ' min left' : 'Part-watched on TV', { tag: 'TV' }, i))
      .concat((j.resume || []).map((x, i) => tcard('carry', x, 'Carry on' + (x.left ? ', ' + x.left + ' min left' : ''), { tag: 'Nuvio', label: x.left ? x.left + ' min left' : Math.round(x.pct) + '% watched', bar: Math.round(x.pct),
        sub: [fyEp(x), 'part-watched'].filter(Boolean).join(', ') }, i + 2))));
    if (personal && show('upnext')) s += row('fynext', 'Up next', (j.next || []).map((x, i) => tcard('next', x, 'Next episode', { img: fyU(x.still, 'w300') || fyU(x.backdrop, 'w780') || fyU(x.poster, 'w342'), tag: 'Nuvio', label: fyEp(x), sub: x.epTitle || 'Next episode' }, i + 2))
      .concat((j.nextFilm || []).map((x, i) => tcard('nextfilm', x, 'Next film, after ' + x.after, { tag: 'Nuvio', label: 'Next film', sub: 'After ' + x.after }, i + 5))));
    if (show('new')) {   // one service at a time, or a mix of all: the chips choose
      const svcs = (j.services || []).filter((r) => r.items.length), cur = svcs.find((r) => r.id === T.fySvc) || null;
      if (!cur) T.fySvc = '';
      let items = [];
      if (cur) items = cur.items; else for (let k = 0; k < 4; k++) svcs.forEach((r) => { if (r.items[k]) items.push(r.items[k]); });
      const chip = (id, name) => '<button class="f tvchip' + (T.fySvc === id ? ' on' : '') + '" data-k="svc:' + esc(id) + '" data-svc="' + esc(id) + '">' + esc(name) + '</button>';
      if (items.length) s += '<section class="tvrow" data-row="fynew"><h2>New on your services</h2><div class="tvchiprow tvfychips">' + chip('', 'All') + svcs.map((r) => chip(r.id, r.name)).join('') + '</div>' +
        '<div class="tvview"><div class="tvtrack">' + items.map((x, i) => tcard('new', x, 'New on ' + x.svc, { tag: cur ? '' : x.svc, sub: [x.kind === 'tv' ? 'Series' : 'Film', x.year || '', x.rating ? 'rated ' + x.rating : ''].filter(Boolean).join(' \u00b7 ') }, i + 3)).join('') + '</div></div></section>';
    }
    const asCh = (f) => ({ id: f.ch, num: f.num, name: f.name, logo: f.logo, t: f.t, s: f.s, e: f.e, img: f.wide ? j.img + 'w780' + f.wide : f.img });
    if (show('films')) s += row('fyfilms', 'Films on TV, today and tomorrow', (j.filmsTv && j.filmsTv.length ? j.filmsTv : h.films).map((f, i) => ccard('film', asCh(f), f.on ? 'Film on now' : 'Film, ' + when(f.s), { ways: true, tag: f.on ? 'On now' : '',
      sub: (f.on ? 'Until ' + hm(f.e) : when(f.s)) + (f.rating ? ' \u00b7 rated ' + f.rating : '') }, i + 5)));
    if (show('catch')) s += row('fycatch', 'Catch up', (j.catchUp && j.catchUp.length ? j.catchUp : h.missed || []).map((m, i) => ccard('catch', asCh(m), (personal && m.why) || 'Shown ' + when(m.s), { ways: true, tag: m.svc, sub: when(m.s) }, i + 4)));
    if (personal && show('soon')) s += row('fysoon', 'New episodes coming', (j.soon || []).map((x, i) => { const day = new Date(x.soon + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
      return tcard('soon', x, 'New episode on ' + day, { img: fyU(x.still, 'w300') || fyU(x.backdrop, 'w780') || fyU(x.poster, 'w342'), label: fyEp(x), sub: day }, i + 6); }));
    if (personal && show('recent')) s += row('fyrecent', 'Watched lately', (j.recent || []).map((x, i) => tcard('recent', x, 'Watched lately', { tag: x.tv ? 'On TV' : '', sub: x.kind === 'tv' ? 'Series' : 'Film' }, i + 3)));
    if (personal && show('watchlist')) s += row('fywl', 'Watchlist', (j.watchlist || []).map((x, i) => tcard('wl', x, 'On your watchlist', { tag: x.seen ? 'Seen' : '', sub: [x.kind === 'tv' ? 'Series' : 'Film', x.year || ''].filter(Boolean).join(' \u00b7 ') }, i + 1)));
    scroll.innerHTML = s || '<div class="tvpage"><p class="tvmu">Nothing to show yet.</p></div>';
  }
  // The hero: what the card in focus is, and why it is offered. Details of a title arrive a moment after it is focused.
  function fyHero(key) {
    const el = document.getElementById('tvhero'), o = T.fyCards.get(key);
    if (!el || !o) return;
    T.fyKey = key;
    const n = now(), pick = /^pick:/.test(key) ? +key.slice(5) : -1;
    let img = '', where = '', title = '', meta = '', desc = '', hint = '';
    ['play', 'more', 's', 'title', 'tmdb', 'imdb'].forEach((a) => el.removeAttribute('data-' + a));
    if (o.ch) {
      const c = o.ch, on = c.s <= n && c.e > n;
      img = c.img || ''; where = chName(c); title = c.t || 'No information';
      meta = on ? 'Live \u00b7 until ' + hm(c.e) + ' \u00b7 ' + Math.max(1, Math.round((c.e - n) / 60000)) + ' min left' : (c.e <= n ? 'Shown ' : '') + when(c.s) + (c.e > n ? ' to ' + hm(c.e) : '');
      hint = on && !o.ways ? 'OK to watch live' : 'OK for ways to watch';
      if (pick >= 0) { if (on) el.dataset.play = c.id; else { el.dataset.more = c.id; el.dataset.s = c.s; } }
    } else {
      const x = o.x, d = T.fyDet.get(x.kind + '|' + (x.tmdb || x.imdb)) || null;
      if (pick >= 0) { el.dataset.title = x.kind; el.dataset.tmdb = x.tmdb || ''; el.dataset.imdb = x.imdb || ''; }
      img = fyU((d && d.backdrop) || x.backdrop, 'w1280') || fyU(x.poster, 'w780');
      where = x.live && x.tv ? chName(x.tv) : x.svc || 'Nuvio'; title = x.title;
      const mins = d && d.runtime ? (d.runtime >= 60 ? Math.floor(d.runtime / 60) + ' h ' + (d.runtime % 60 ? (d.runtime % 60) + ' min' : '') : d.runtime + ' min').trim() : '';
      meta = [fyEp(x) + (fyEp(x) && x.epTitle ? ' ' + x.epTitle : ''), x.kind === 'tv' ? 'Series' : 'Film', (d && (d.years || d.year)) || x.year || '', d && d.cert, mins,
        (d && d.rating) || x.rating ? 'Rated ' + ((d && d.rating) || x.rating) : '', d && d.genres && d.genres.slice(0, 2).join(', ')].filter(Boolean).join(' \u00b7 ');
      desc = (d && d.overview) || x.desc || '';
      hint = 'OK for ways to watch';
    }
    el.innerHTML = (/^https?:\/\//.test(img) ? '<img class="tvspotart" src="' + esc(img) + '" alt="">' : '<div class="tvspotart plain"></div>') +
      '<div class="tvspotshade"></div><div class="tvspottext"><div class="tvchips"><span class="tvfyreason">' + esc(o.reason || '') + '</span><span>' + esc(where) + '</span></div>' +
      '<h1' + (title.length > 22 ? ' class="long"' : '') + '>' + esc(title) + '</h1>' + (meta ? '<div class="tvmeta">' + esc(meta) + '</div>' : '') + (desc ? '<p>' + esc(desc) + '</p>' : '') +
      '<div class="tvfyhint">' + hint + (pick >= 0 && T.fyPicks > 1 ? ' \u00b7 Left and Right for more picks' : '') + '</div></div>' +
      (pick >= 0 && T.fyPicks > 1 ? '<div class="tvfynav"><b>\u2039</b><span class="tvfydots">' + Array.from({ length: T.fyPicks }, (_, i) => '<i' + (i === pick ? ' class="on"' : '') + '></i>').join('') + '</span><b>\u203a</b></div>' : '');
    const im = el.querySelector('img'); if (im) im.addEventListener('error', () => { const p = document.createElement('div'); p.className = 'tvspotart plain'; im.replaceWith(p); }, { once: true });
  }
  let fyTimer = 0;
  function fyDetails(key) {
    clearTimeout(fyTimer);
    const o = T.fyCards.get(key), x = o && o.x;
    if (!x || (!x.tmdb && !x.imdb) || T.fyDet.has(x.kind + '|' + (x.tmdb || x.imdb))) return;
    fyTimer = setTimeout(async () => {
      const k = x.kind + '|' + (x.tmdb || x.imdb);
      try { T.fyDet.set(k, await api('/api/title?kind=' + x.kind + (x.tmdb ? '&tmdb=' + x.tmdb : '') + (x.imdb ? '&imdb=' + encodeURIComponent(x.imdb) : ''))); } catch (e) { T.fyDet.set(k, null); }
      if (T.fyKey === key && fyOn() && panel.hidden && !T.play) fyHero(key);
    }, 450);
  }
  stage.addEventListener('focusin', (ev) => {
    if (!fyOn() || !ev.target || !ev.target.dataset) return;
    const k = ev.target.id === 'tvhero' ? 'pick:' + T.fyPick : ev.target.dataset.k;   // on the hero itself: the picks. On a card: that card
    if (k && T.fyCards.has(k) && k !== T.fyKey) { fyHero(k); fyDetails(k); }
  });
  function fyStep(d) { if (T.fyPicks < 2) return; T.fyPick = (T.fyPick + d + T.fyPicks) % T.fyPicks; fyHero('pick:' + T.fyPick); fyDetails('pick:' + T.fyPick); }
  // A title's ways to watch: live first when it is on now, then Nuvio, then the services that have it.
  async function titlePanel(kind, tmdb, imdb, from) {
    T.backEl = from; T.backKey = from && from.dataset.k;
    push();
    panel.hidden = false;
    panel.innerHTML = '<div class="tvpbox"><div class="tvpmain"><p class="tvmu">Loading</p><div class="tvbtns"><button class="f tvbtn" data-close>Back</button></div></div></div>';
    focus(panel.querySelector('.f'));
    let d;
    try { d = await api('/api/title?kind=' + (kind === 'tv' ? 'tv' : 'movie') + (tmdb ? '&tmdb=' + tmdb : '') + (imdb ? '&imdb=' + encodeURIComponent(imdb) : '')); } catch (e) {
      if (panel.hidden) return;
      panel.querySelector('.tvmu').textContent = 'That title could not be found.'; return;
    }
    if (panel.hidden) return;
    const tv = d.tv, on = !!(tv && tv.on), mine = d.mine, art = d.poster || d.backdrop ? d.img + 'w780' + (d.poster || d.backdrop) : '';
    const meta = [d.years || d.year, d.cert, d.runtime ? Math.floor(d.runtime / 60) + ' h ' + (d.runtime % 60) + ' min' : '', d.rating ? 'Rated ' + d.rating : '', (d.genres || []).slice(0, 2).join(', ')].filter(Boolean);
    const nuvioLabel = mine && mine.next && !mine.next.soon ? 'Nuvio: S' + mine.next.s + ' E' + mine.next.e : mine && mine.pct ? 'Nuvio: resume' : 'Play in Nuvio';
    const yours = d.seen ? (d.kind === 'tv' ? 'You have watched ' + d.seen.episodes + ' episodes' + (mine && mine.next && !mine.next.soon ? ', and are on S' + mine.next.s + ' E' + mine.next.e : '') : 'You have seen this') : '';
    panel.innerHTML = '<div class="tvpbox"><div class="tvpart">' + pic(art) + '</div><div class="tvpmain">' +
      '<h2>' + esc(d.title) + '</h2>' + (meta.length ? '<div class="tvmeta">' + esc(meta.join(' \u00b7 ')) + '</div>' : '') +
      (tv ? '<div class="tvpwhen">' + esc((on ? 'On now' : when(tv.s)) + ' on ' + chName(tv)) + '</div>' : yours ? '<div class="tvpwhen">' + esc(yours) + '</div>' : '') +
      '<p>' + esc(d.overview || 'No description.') + '</p>' +
      '<div class="tvbtns">' + (on ? '<button class="f tvbtn main" data-play="' + esc(tv.ch) + '">' + PLAY + 'Watch live</button>' : '') +
      (d.nuvio ? '<a class="f tvbtn' + (on ? '' : ' main') + '" href="' + esc(d.nuvio) + '"><span>' + esc(nuvioLabel) + '<small>Opens it in the app</small></span></a>' : '') +
      (tv && !on ? '<button class="f tvbtn" data-more="' + esc(tv.ch) + '" data-s="' + tv.s + '"><span>On TV<small>' + esc(when(tv.s)) + '</small></span></button>' : '') +
      ((d.watch && d.watch.list) || []).slice(0, 4).map((w) => '<a class="f tvbtn" href="' + esc(w.go) + '" target="_blank" rel="noopener"><span>' + esc(w.name) + '<small>' + esc(w.kind || 'Opens the service') + '</small></span></a>').join('') +
      (d.trailer ? '<a class="f tvbtn" href="' + esc(d.trailer) + '" target="_blank" rel="noopener"><span>Trailer<small>YouTube</small></span></a>' : '') +
      '<button class="f tvbtn" data-close>Back</button></div></div></div>';
    panel.querySelectorAll('img').forEach((im) => im.addEventListener('error', () => im.remove(), { once: true }));
    focus(panel.querySelector('.f'));
  }
  async function loadFy() {
    try { T.fy = await api('/api/foryou' + (ls.get('hol', '0') === '1' ? '?hol=1' : '')); } catch (e) { return; }
    if (T.page === 'home' && panel.hidden && !T.play && T.home) draw(true);
  }
  function home() {
    if (fyOn()) return fyHome();
    const h = T.home;
    if (!h) { scroll.innerHTML = '<div class="tvpage"><p class="tvmu">' + (T.error ? 'The channel list could not be loaded. It will be tried again.' : 'Loading') + '</p></div>'; return; }
    let s = '';
    const sp = h.spot;
    if (sp) {
      const bg = sp.backdrop ? h.img + 'w1280' + sp.backdrop : sp.img;
      s += '<section class="tvspot">' + (/^https?:\/\//.test(bg || '') ? '<img class="tvspotart" src="' + esc(bg) + '" alt="">' : '<div class="tvspotart plain"></div>') +
        '<div class="tvspotshade"></div><div class="tvspottext"><div class="tvchips"><span class="tvlive"><i></i>On now</span><span>' + esc(chName(sp)) + '</span></div>' +
        '<h1' + (sp.t.length > 20 ? ' class="long"' : '') + '>' + esc(sp.t) + '</h1>' +
        '<div class="tvmeta">' + esc(sp.meta.concat(hm(sp.s) + ' to ' + hm(sp.e)).join(' \u00b7 ')) + '</div>' +
        '<div class="tvprog"><span class="tvbar"><i style="width:' + pct(sp) + '%"></i></span><span>' + Math.max(1, Math.round((sp.e - now()) / 60000)) + ' min left</span></div>' +
        (sp.d ? '<p>' + esc(sp.d) + '</p>' : '') +
        '<div class="tvbtns"><button class="f tvbtn main" data-k="spot:play" data-play="' + esc(sp.ch) + '">' + PLAY + 'Watch live</button>' +
        '<button class="f tvbtn" data-k="spot:more" data-more="' + esc(sp.ch) + '" data-s="' + sp.s + '">More ways to watch</button></div></div></section>';
    }
    s += row('now', 'On now', h.onNow.map((c, i) => card({ key: 'now:' + c.id, data: 'data-play="' + esc(c.id) + '"', img: c.img, logo: c.logo ? c.id : '', label: chName(c), bar: pct(c), title: c.t, sub: 'Until ' + hm(c.e) }, i)));
    const recent = ls.get('tvrecent', []).map((id) => T.byId.get(id)).filter(Boolean).slice(0, 12);
    s += row('recent', 'Carry on watching', recent.map((c, i) => chCard(c, i + 3, 'recent')));
    s += row('films', 'Films on TV, today and tomorrow', h.films.map((f, i) => card({ key: 'film:' + f.ch + ':' + f.s, data: 'data-more="' + esc(f.ch) + '" data-s="' + f.s + '"', img: f.wide ? h.img + 'w780' + f.wide : f.img, logo: f.logo ? f.ch : '',
      tag: f.on ? 'On now' : '', title: f.t, sub: (f.on ? 'Until ' + hm(f.e) : when(f.s)) + ' \u00b7 ' + chName(f) }, i + 5)));
    s += row('missed', 'Shown this week', (h.missed || []).map((m, i) => card({ key: 'missed:' + m.ch + ':' + m.s, data: 'data-more="' + esc(m.ch) + '" data-s="' + m.s + '"', img: m.img, logo: m.logo ? m.ch : '',
      tag: m.svc, title: m.t, sub: when(m.s) + ' \u00b7 ' + chName(m) }, i + 4)));
    s += row('catch', 'Catch up', h.catchup.map((x, i) => card({ key: 'catch:' + x.url, data: 'data-open="' + esc(x.url) + '"', img: x.img, tag: x.name, title: x.t, sub: 'Opens ' + x.name }, i + 2)));
    scroll.innerHTML = s;
  }
  // Empty event channels are left out unless asked for (the same switch as the phone pages). T.all is
  // everything, T.chans is what the pages list. Inside a group that has competitions, one can be picked.
  const tvHide = () => ls.get('hideempty', '1') !== '0';
  function tvApplyHide() { T.chans = tvHide() ? T.all.filter((c) => !c.empty) : T.all; }
  const tvSubs = (g) => (g ? [...new Set(T.chans.filter((c) => c.group === g && c.sub).map((c) => c.sub))] : []);
  const tvSub = (g) => (T.sub && tvSubs(g).includes(T.sub) ? T.sub : '');
  const tvIn = (c, g) => { const sub = tvSub(g); return (!g || c.group === g) && (!sub || c.sub === sub); };
  // the second line under the groups: competitions, then the way to show or hide the empty ones
  function subRow(g) {
    const subs = tvSubs(g), sub = tvSub(g), pool = T.all.filter((c) => (!g || c.group === g) && (!sub || c.sub === sub)), empties = pool.filter((c) => c.empty).length;
    let h = '';
    if (subs.length > 1) h += '<button class="f tvchip tvcomp' + (sub ? '' : ' on') + '" data-k="sub:" data-sub="">All</button>' +
      subs.map((x) => '<button class="f tvchip tvcomp' + (sub === x ? ' on' : '') + '" data-k="sub:' + esc(x) + '" data-sub="' + esc(x) + '">' + esc(x) + '</button>').join('');
    if (empties) h += '<button class="f tvchip tvtog" data-k="empties" data-empties="' + (tvHide() ? '0' : '1') + '">' +
      (tvHide() ? 'Show all ' + pool.length + ' (' + empties + ' empty)' : 'Hide ' + empties + ' empty') + '</button>';
    return h ? '<div class="tvchiprow tvsubrow">' + h + '</div>' : '';
  }
  function live() {
    const groups = [...new Set(T.chans.map((c) => c.group).filter(Boolean))];
    if (T.group === null) T.group = groups[0] || '';
    const list = T.chans.filter((c) => tvIn(c, T.group));
    T.liveList = list.map((c) => c.id);
    scroll.innerHTML = '<div class="tvpage"><h1>Live TV</h1><div class="tvchiprow">' +
      groups.map((g) => '<button class="f tvchip' + (T.group === g ? ' on' : '') + '" data-k="group:' + esc(g) + '" data-group="' + esc(g) + '">' + esc(g) + '</button>').join('') +
      '<button class="f tvchip' + (T.group ? '' : ' on') + '" data-k="group:" data-group="">All channels</button></div>' + subRow(T.group) +
      '<div class="tvgrid">' + list.map((c, i) => chCard(c, i, 'live')).join('') + '</div></div>';
  }
  // ----- the guide: one group at a time, twelve hours from the last half hour
  const groupsOf = () => [...new Set(T.chans.map((c) => c.group).filter(Boolean))];
  const dayOf = (t) => { const d = new Date(t), n = new Date(now()), day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), k = Math.round((day(d) - day(n)) / 86400000);
    return k === 0 ? 'Today' : k === 1 ? 'Tomorrow' : d.toLocaleDateString('en-GB', { weekday: 'long' }); };
  async function loadGuide(group) {
    const G = T.g;
    if (G.busy === group) return;
    G.busy = group;
    const start = Math.floor(now() / 1800000) * 1800000;
    try {
      const j = await api('/api/guide?start=' + start + '&hours=' + GHOURS + '&group=' + encodeURIComponent(group));
      const by = new Map(j.channels.map((x) => [x.id, x.progs]));
      G.rows = T.all.filter((c) => c.group === group).map((c) => ({ c, progs: by.get(c.id) || [] }));   // the whole group; guideRows() picks what is drawn
      G.start = j.start; G.end = j.end; G.total = Math.round((j.end - j.start) / 60000 * PPM); G.error = false;
      if (G.group !== group) { G.gs = 0; G.gy = 0; G.at = now(); }
    } catch (e) { if (G.group !== group) G.rows = []; G.error = true; }
    G.group = group; G.busy = null;
    if (T.page !== 'guide' || !panel.hidden || T.play) return;
    const inGrid = document.activeElement && document.activeElement.closest && document.activeElement.closest('.tvgbody');
    draw(true);
    if (inGrid && !(document.activeElement.closest && document.activeElement.closest('.tvgbody'))) {   // the programme in focus has gone: stay in the grid
      const r = scroll.querySelector('.tvgrow'); const t = r && guideAt(r); if (t) focus(t);
    }
  }
  const guideRows = () => { const G = T.g, hide = tvHide(); return (G.rows || []).filter((r) => tvIn(r.c, G.group) && !(hide && r.c.empty)); };
  // the programme in a row that covers the time being looked at
  function guideAt(r) {
    const at = T.g.at, ps = [...r.querySelectorAll('.tvgp')];
    return ps.find((p) => +p.dataset.s <= at && +p.dataset.e > at) || ps.find((p) => +p.dataset.e > at) || ps[ps.length - 1] || r.querySelector('.tvgch');
  }
  function guide() {
    const groups = groupsOf(), G = T.g, group = groups.includes(T.group) ? T.group : groups[0] || '';
    let h = '<div class="tvpage tvgpage"><div class="tvghead"><h1>Guide</h1><div class="tvginfo" id="tvginfo"></div></div><div class="tvchiprow">' +
      groups.map((g) => '<button class="f tvchip' + (group === g ? ' on' : '') + '" data-k="group:' + esc(g) + '" data-group="' + esc(g) + '">' + esc(g) + '</button>').join('') + '</div>' + subRow(group);
    if (G.group !== group || !G.rows) {
      scroll.innerHTML = h + '<p class="tvmu">' + (T.chans.length ? 'Loading the guide' : 'Loading') + '</p></div>';
      if (T.chans.length) loadGuide(group);
      return;
    }
    if (now() - G.start > 2700000) loadGuide(group);   // the window has slid on: fetch a fresh one, keep showing this
    const t0 = G.start, x = (t) => Math.round((t - t0) / 60000 * PPM), n = now();
    let ticks = '';
    for (let t = t0; t < G.end; t += 1800000) ticks += '<span class="tvgtick" style="left:' + x(t) + 'px">' + hm(t) + '</span>';
    const rows = guideRows().map((r) => '<div class="tvgrow"><button class="f tvgch" data-k="gch:' + esc(r.c.id) + '" data-play="' + esc(r.c.id) + '"><b>' + esc(r.c.num == null ? '' : r.c.num) + '</b><span>' + esc(r.c.name) + '</span></button>' +
      '<div class="tvgline"><div class="tvgx" style="width:' + G.total + 'px">' + r.progs.map((p) => {
        const l = x(Math.max(p.s, t0)), w = Math.max(24, x(Math.min(p.e, G.end)) - l - 4);
        return '<button class="f tvgp" data-k="gp:' + esc(r.c.id) + ':' + p.s + '" data-more="' + esc(r.c.id) + '" data-s="' + p.s + '" data-e="' + p.e + '" data-x="' + l + '" data-w="' + w + '"' + (p.s <= n && p.e > n ? ' data-live' : '') +
          ' style="left:' + l + 'px;width:' + w + 'px;--x:' + l + 'px"><span>' + esc(p.t) + '</span></button>';
      }).join('') + '</div></div></div>').join('');
    h += '<div class="tvguide" id="tvguide" style="--gs:' + G.gs + 'px;--nowx:' + x(n) + 'px"><div class="tvgtimes"><span class="tvgcorner" id="tvgday">' + dayOf(t0 + G.gs / PPM * 60000) + '</span>' +
      '<div class="tvgline"><div class="tvgx" style="width:' + G.total + 'px">' + ticks + '</div></div></div>' +
      '<div class="tvgbody"><div class="tvgy" style="transform:translateY(' + -G.gy + 'px)">' + (rows || '<p class="tvmu">' + (G.error ? 'The guide could not be loaded.' : 'No channels in this group.') + '</p>') + '</div>' +
      '<div class="tvgnowwrap"><i></i></div></div></div></div>';
    scroll.innerHTML = h;
    const body = scroll.querySelector('.tvgbody');
    let top = 0;
    for (let e = body; e && e !== scroll; e = e.offsetParent) top += e.offsetTop;
    body.style.height = Math.max(ROWH * 2, Math.floor((T.H - top - 8) / ROWH) * ROWH) + 'px';
  }
  function revealGuide(el) {
    const g = document.getElementById('tvguide'), G = T.g;
    if (!g) return;
    const row = el.closest('.tvgrow'), info = document.getElementById('tvginfo'), ch = row && row.querySelector('.tvgch');
    if (el.classList.contains('tvgp')) {
      const x = +el.dataset.x, w = +el.dataset.w;
      let gs = G.gs;
      const GW = gw();
      if (x < gs) gs = x; else if (x + w > gs + GW) gs = w > GW ? x : x + w - GW;
      G.gs = Math.max(0, Math.min(gs, Math.max(0, G.total - GW)));
      g.style.setProperty('--gs', G.gs + 'px');
      const day = document.getElementById('tvgday'); if (day) day.textContent = dayOf(G.start + G.gs / PPM * 60000);
      const s = +el.dataset.s, e = +el.dataset.e, live = s <= now() && e > now();
      if (info) info.innerHTML = '<b>' + esc(el.textContent) + '</b><span>' + esc((live ? 'On now, until ' + hm(e) : dayOf(s) + ' ' + hm(s) + ' to ' + hm(e)) + (ch ? ' \u00b7 ' + ch.textContent.replace(/^(\d+)/, '$1 ') : '')) + '</span>';
    } else if (info && ch) info.innerHTML = '<b>' + esc(ch.textContent.replace(/^(\d+)/, '$1 ')) + '</b><span>OK plays the channel</span>';
    if (!row) return;
    const body = g.querySelector('.tvgbody'), top = row.offsetTop, hgt = body.clientHeight;
    let y = G.gy;
    if (top + ROWH > y + hgt) y = top + ROWH - hgt;
    if (top < y) y = top;
    G.gy = y; g.querySelector('.tvgy').style.transform = 'translateY(' + -y + 'px)';
  }
  // Arrows inside the guide go by time and by row, not by what is nearest on the screen.
  // Returns the place to go, null to stay put, or undefined to leave it to the usual rule.
  function guideMove(cur, dir) {
    const G = T.g, row = cur.closest ? cur.closest('.tvgrow') : null;
    if (!row) {
      if (dir !== 'down' || !cur.classList.contains('tvchip')) return undefined;
      const b = cur.getBoundingClientRect();
      if ([...scroll.querySelectorAll('.tvchip')].some((c) => c.getBoundingClientRect().top > b.bottom - 2)) return undefined;   // another line of groups below
      const r = scroll.querySelector('.tvgrow');
      return r ? guideAt(r) : undefined;
    }
    const isP = cur.classList.contains('tvgp');
    if (dir === 'left' || dir === 'right') {
      const t = isP ? (dir === 'left' ? cur.previousElementSibling || row.querySelector('.tvgch') : cur.nextElementSibling) : (dir === 'right' ? guideAt(row) : null);
      if (t && t.classList.contains('tvgp')) { const s = +t.dataset.s; G.at = s <= now() && +t.dataset.e > now() ? now() : s + 60000; }
      return t || null;
    }
    const r2 = dir === 'up' ? row.previousElementSibling : row.nextElementSibling;
    if (!r2) return dir === 'up' ? [...scroll.querySelectorAll('.tvchip.on')].pop() || undefined : null;   // the line of chips nearest the grid
    return isP ? guideAt(r2) : r2.querySelector('.tvgch');
  }

  // ----- search: channels by name or number, programmes across the whole guide
  function results() {
    const Q = T.q, q = Q.s.trim().toLowerCase();
    if (q.length < 2) return '<p class="tvmu">Press OK on the box for the keyboard and type two letters or more. Finds channels, what is in the guide, and any film or series.</p>';
    const chans = T.chans.filter((c) => c.name.toLowerCase().includes(q) || String(c.num) === q).slice(0, 12);
    let h = '';
    if (chans.length) h += '<h2>Channels</h2><div class="tvgrid">' + chans.map((c, i) => chCard(c, i, 'sch')).join('') + '</div>';
    if (Q.res === null) h += '<p class="tvmu">Searching</p>';
    else if (Q.res.length) h += '<h2>In the guide</h2><div class="tvgrid">' + Q.res.map((p, i) => { const c = T.byId.get(p.ch);
      return card({ key: 'sp:' + p.ch + ':' + p.s, data: 'data-more="' + esc(p.ch) + '" data-s="' + p.s + '"', img: p.img, logo: c && c.logo ? p.ch : '', tag: p.on ? 'On now' : '', title: p.t,
        sub: (p.on ? 'Until ' + hm(p.e) : when(p.s)) + ' \u00b7 ' + chName(p) + (p.n > 1 ? ' \u00b7 ' + (p.n - 1) + ' more' : '') }, i + 3); }).join('') + '</div>';
    const any = (T.qAny && T.qAny.list) || [];
    if (any.length) h += '<h2>Films and series</h2><div class="tvgrid">' + any.map((x, i) => card({ key: 'st:' + x.kind + ':' + x.tmdb, data: 'data-title="' + esc(x.kind) + '" data-tmdb="' + esc(x.tmdb) + '" data-imdb=""',
      img: x.poster ? T.qAny.img + 'w342' + x.poster : '', tag: x.tv && x.tv.on ? 'On now' : x.seen ? 'Seen' : '', title: x.title,
      sub: [x.kind === 'tv' ? 'Series' : 'Film', x.year || '', x.tv ? (x.tv.on ? 'on TV now' : 'on TV ' + when(x.tv.s)) : ''].filter(Boolean).join(' \u00b7 ') }, i + 1)).join('') + '</div>';
    if (Q.res !== null && !Q.res.length && !chans.length && !any.length) h += '<p class="tvmu">' + (T.qAny === null ? 'Searching' : 'Nothing found for that.') + '</p>';
    return h;
  }
  function search() {
    scroll.innerHTML = '<div class="tvpage tvspage"><h1>Search</h1><input class="f tvsearch" id="tvq" data-k="search:q" type="search" enterkeyhint="search" autocomplete="off" spellcheck="false" readonly placeholder="A programme, a channel, or any film or series" value="' + esc(T.q.s) + '">' +
      '<div id="tvres">' + results() + '</div></div>';
  }
  scroll.addEventListener('input', (ev) => {
    if (ev.target.id !== 'tvq') return;
    const Q = T.q, seq = ++Q.seq;
    Q.s = ev.target.value; Q.res = null; T.qAny = null;
    const out = document.getElementById('tvres'); if (out) out.innerHTML = results();
    clearTimeout(Q.timer);
    if (Q.s.trim().length < 2) return;
    Q.timer = setTimeout(() => {
      const show = () => { const el = document.getElementById('tvres'); if (el && T.page === 'search') el.innerHTML = results(); };
      const text = encodeURIComponent(Q.s.trim());
      // the guide first (quick), then any film or series from TMDB, on TV or not
      api('/api/search?q=' + text).then((j) => j.progs, () => []).then((res) => { if (seq !== Q.seq) return; Q.res = res; show(); });
      api('/api/find?q=' + text).then((j) => j, () => ({ img: '', list: [] })).then((j) => { if (seq !== Q.seq) return; T.qAny = j; show(); });
    }, 350);
  });
  // The box only takes typing after OK is pressed on it, so moving the focus onto it with a remote does not throw up
  // the TV's keyboard. Search or Enter on the keyboard, Back, Down or Up end the typing and put the keyboard away.
  function qEdit(on) {
    const el = document.getElementById('tvq');
    if (!el || el.readOnly === !on) return;
    const had = document.activeElement === el;
    el.blur(); el.readOnly = !on;
    if (on || had) el.focus({ preventScroll: true });
    try { if (window.HomeTVApp && HomeTVApp.keyboard) HomeTVApp.keyboard(!!on); } catch (e) { /* not in the TV app, or an older one */ }
  }
  scroll.addEventListener('focusout', (ev) => { if (ev.target.id === 'tvq') ev.target.readOnly = true; });
  scroll.addEventListener('click', (ev) => { if (ev.target.id === 'tvq') qEdit(true); });   // a mouse or a finger

  // ----- update: a restart of the app on the NAS, which fetches the latest code. Then this page loads itself again
  function tvUpdDraw() { if (T.page === 'settings' && !T.play) { const was = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.k || '' : ''; draw(true); if (/^set:upd/.test(was) || !scroll.contains(document.activeElement)) { const e = scroll.querySelector('[data-k="set:upd"]'); if (e) focus(e); } } }
  async function tvUpdate(act) {
    const u = T.u;
    if (act === 'cancel') { u.st = 'idle'; tvUpdDraw(); return; }
    if (act === 'check') {
      u.st = 'checking'; tvUpdDraw();
      try { const j = await api('/api/update'); u.ver = j.version; u.latest = j.latest || ''; u.err = j.error || ''; u.st = j.error && !j.latest ? 'failed' : j.newer ? 'ready' : 'latest'; }
      catch (e) { u.st = 'failed'; u.err = 'no answer from Home TV'; }
      tvUpdDraw(); return;
    }
    let boot = 0;
    try {
      const r = await fetch('/api/update' + (act === 'force' ? '?force=1' : ''), { method: 'POST', headers: { 'X-Home-TV': 'update' } });
      const j = await r.json().catch(() => ({}));
      if (r.status === 409) { u.st = 'playing'; tvUpdDraw(); return; }
      if (!r.ok) throw new Error(j.error || 'refused');
      boot = j.boot;
    } catch (e) { u.st = 'failed'; u.err = String(e.message || e); tvUpdDraw(); return; }
    u.st = 'restarting'; tvUpdDraw();
    const t0 = Date.now();
    const again = async () => {
      let j = null;
      try { j = await fetch('/health', { cache: 'no-store' }).then((r) => r.json()); } catch (e) { /* not back yet */ }
      if (j && j.boot && j.boot !== boot) { location.reload(); return; }
      if (Date.now() - t0 > 90000 && u.st !== 'slow') { u.st = 'slow'; tvUpdDraw(); }
      setTimeout(again, 2000);
    };
    setTimeout(again, 2500);
  }
  // ----- settings: a few choices, each a row of buttons. OK on one sets it
  function settings() {
    const row = (label, note, name, cur, opts) => '<div class="tvset"><h2>' + label + '</h2>' + (note ? '<p class="tvmu">' + note + '</p>' : '') + '<div class="tvchiprow">' +
      opts.map((o) => '<button class="f tvchip' + (cur === o[0] ? ' on' : '') + '" data-k="set:' + name + ':' + o[0] + '" data-set="' + name + '" data-v="' + o[0] + '" aria-pressed="' + (cur === o[0]) + '">' + o[1] + '</button>').join('') + '</div></div>';
    const canFs = !!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen);
    scroll.innerHTML = '<div class="tvpage tvsetpage"><h1>Settings</h1>' +
      row('Big screen version', 'New is the same pages as on a phone or a PC, driven by the remote: the one being worked on. This page is the old one, kept for now. Settings on the new one brings you back.', 'tvui', 'classic', [['classic', 'This one'], ['web', 'New']]) +
      row('Home page', 'For you follows what you watch and the time of day. Classic is the page as it was.', 'tvhome', tvHomeStyle(), [['foryou', 'For you'], ['classic', 'Classic']]) +
      row('Text size', 'Makes everything on the big screen bigger or smaller.', 'tvtext', textSize(), SIZES.map((z) => [z[0], z[1]])) +
      row('Full screen', canFs ? (inFs() ? 'On now: the browser\u2019s own bar is hidden.' : 'Hides the browser\u2019s own bar, where the browser allows it. Press OK on On to try it now.') : 'This browser does not offer full screen to web pages.', 'tvfs', fsOn() ? 'on' : 'off', [['on', 'On'], ['off', 'Off']]) +
      row('Empty event channels', 'Live Sport channels with no event on them.', 'hideempty', tvHide() ? '1' : '0', [['1', 'Hide'], ['0', 'Show']]) +
      '<div class="tvset"><h2>Update</h2><p class="tvmu" role="status">' + ({ idle: 'Home TV fetches its latest version when it restarts. A restart takes about 10 seconds.', checking: 'Checking\u2026',
        latest: 'This is the latest version' + (T.u.ver ? ' (' + esc(T.u.ver) + ')' : '') + '.', ready: 'Version ' + esc(T.u.latest) + ' is ready. This one is ' + esc(T.u.ver) + '.',
        playing: 'Someone is watching through Home TV. An update stops it for about 10 seconds.', restarting: 'Restarting. This takes about 10 seconds\u2026',
        slow: 'Still restarting. If this does not come back in a few minutes, restart home-tv on the NAS.', failed: 'That did not work' + (T.u.err ? ': ' + esc(T.u.err) : '') + '.' }[T.u.st]) + '</p><div class="tvchiprow">' +
        ({ idle: [['check', 'Check for update']], latest: [['go', 'Restart anyway']], ready: [['go', 'Update now']], playing: [['force', 'Update anyway'], ['cancel', 'Not now']], failed: [['check', 'Try again']],
          checking: [['', 'Checking\u2026']], restarting: [['', 'Restarting\u2026']], slow: [['', 'Restarting\u2026']] }[T.u.st])   // a waiting state keeps a button, so the remote's focus has somewhere to stay
          .map((o, i) => '<button class="f tvchip' + (i === 0 && o[0] && T.u.st !== 'latest' ? ' on' : '') + '" data-k="set:upd' + (i || '') + '"' + (o[0] ? ' data-upd="' + o[0] + '"' : ' aria-disabled="true"') + '>' + o[1] + '</button>').join('') + '</div></div>' +
      '<div class="tvset"><h2>Phone layout</h2><p class="tvmu">Leaves the big screen layout on this device. Settings on the phone layout brings it back.</p><div class="tvchiprow"><button class="f tvchip" data-k="set:exit" data-exit>Phone layout</button></div></div></div>';
  }
  function draw(keep) {
    const k = keep && document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.k : '';
    if (!keep) T.y = 0;
    ({ live, guide, search, settings }[T.page] || home)();
    drawMenu();
    const fyNow = fyOn(), hero = document.getElementById('tvhero');
    hero.hidden = !fyNow; scroll.classList.toggle('fy', fyNow); stage.style.setProperty('--fyh', heroH() + 'px');
    hero.classList.toggle('tight', T.H < 780);          // a short stage (Extra large text, or a squat window): one line of description, no hint
    if (fyNow) { const first = T.fyCards.has(T.fyKey) ? T.fyKey : T.fyPicks ? 'pick:' + T.fyPick : T.fyCards.keys().next().value; if (first) fyHero(first); } else T.fyKey = '';
    scroll.style.transform = 'translateY(' + -T.y + 'px)';
    if (!panel.hidden || T.play) return;
    const el = (k && [...stage.querySelectorAll('.f')].find((e) => e.dataset.k === k && !e.closest('[hidden]'))) || (fyNow && T.fyPicks ? hero : null) || scroll.querySelector('.f') || menu.querySelector('.f');
    if (el) focus(el);
  }

  // ----- focus: the arrows move to the nearest thing in that direction
  function reveal(el) {
    if (el.closest('.tvgbody')) { revealGuide(el); T.y = 0; scroll.style.transform = 'translateY(0px)'; return; }
    const track = el.closest('.tvtrack');
    if (track) {
      const w = track.parentNode.clientWidth - 12, l = el.offsetLeft, r = l + el.offsetWidth;
      let x = +track.dataset.x || 0;
      if (r > x + w - 60) x = r - w + 60;
      if (l < x) x = l;
      x = Math.max(0, x); track.dataset.x = x; track.style.transform = 'translateX(' + -x + 'px)';
    }
    if (el.id === 'tvhero') { T.y = 0; scroll.style.transform = 'translateY(0px)'; return; }
    if (el.closest('.tvmenu') || !scroll.contains(el)) return;
    const block = el.closest('.tvrow') || el.closest('.tvspot,.tvchiprow') || el;   // chips inside a row belong to that row
    let top = 0;
    for (let n = block; n && n !== scroll; n = n.offsetParent) top += n.offsetTop;
    const bottom = top + block.offsetHeight;
    let y = T.y;
    if (fyOn()) y = Math.max(0, top - (heroH() + 8), bottom - (T.H - 8));   // For you: the row in focus sits right under the pinned hero (and its foot is never cut off)
    else {
      if (bottom > y + T.H - 30) y = bottom - (T.H - 30);
      if (top < y + 110) y = Math.max(0, top - 110);
      if (top < 200) y = 0;
    }
    T.y = y; scroll.style.transform = 'translateY(' + -y + 'px)';
    menu.classList.toggle('seethru', T.page === 'home' && (y === 0 || fyOn()));
  }
  function focus(el) { el.focus({ preventScroll: true }); reveal(el); }
  function move(dir) {
    const scope = panel.hidden ? stage : panel;
    const all = [...scope.querySelectorAll('.f')].filter((e) => !e.closest('[hidden]') && e.offsetWidth > 0);
    const cur = document.activeElement;
    if (!all.includes(cur)) { const e = all.find((x) => !x.closest('.tvmenu')) || all[0]; if (e) focus(e); return; }
    if (T.page === 'guide' && panel.hidden) { const t = guideMove(cur, dir); if (t) { focus(t); return; } if (t === null) return; }
    if (cur.id === 'tvhero') {   // the hero: Left and Right step through the picks, Down goes to the first row, Up to the menu
      if (dir === 'left' || dir === 'right') fyStep(dir === 'right' ? 1 : -1);
      else { const e = dir === 'down' ? scroll.querySelector('.f') : menu.querySelector('.tvmi.on') || menu.querySelector('.f'); if (e) focus(e); }
      return;
    }
    const a = cur.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
    let best = null, score = Infinity;
    if (dir === 'left' || dir === 'right') {
      for (const e of all) {
        if (e === cur) continue;
        const b = e.getBoundingClientRect(), over = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (over < Math.min(a.height, b.height) * 0.5) continue;             // not on this line
        const d = dir === 'right' ? b.left + b.width / 2 - ax : ax - (b.left + b.width / 2);
        if (d > 2 && d < score) { score = d; best = e; }
      }
    } else {
      const c = [];
      for (const e of all) {
        if (e === cur) continue;
        const b = e.getBoundingClientRect(), by = b.top + b.height / 2, d = dir === 'down' ? by - ay : ay - by;
        if (d <= Math.min(a.height, b.height) * 0.5) continue;               // not above or below
        c.push({ e, d, dx: ax < b.left ? b.left - ax : ax > b.right ? ax - b.right : 0 });
      }
      // Going up the page, the row above wins over the menu even when it has been scrolled out of sight
      // (the menu stays put, so it can be nearer on the screen than the row that is really next).
      if (dir === 'up' && scroll.contains(cur)) { const inPage = c.filter((x) => scroll.contains(x.e)); if (inPage.length) { c.length = 0; c.push(...inPage); } }
      const near = Math.min(...c.map((x) => x.d));
      for (const x of c) if (x.d <= near + 40 * (a.height / Math.max(1, cur.offsetHeight)) && x.dx < score) { score = x.dx; best = x.e; }
    }
    // Up into the menu always lands on the current page's name, never on whatever is nearest
    // (so a stray OK cannot hit "Phone layout").
    if (best && dir === 'up' && best.closest('.tvmenu') && !cur.closest('.tvmenu')) best = menu.querySelector('.tvmi.on') || best;
    if (best && dir === 'down' && cur.closest('.tvmenu') && best.classList.contains('tvchip')) best = scroll.querySelector('.tvchip.on') || best;   // and down from the menu lands on the group in use
    if (best && best.dataset.svc !== undefined && cur.dataset.svc === undefined) best = best.parentNode.querySelector('.tvchip.on') || best;      // and onto the service chips: the one in use
    if (best) focus(best);
  }
  // Each layer (details, a channel playing, the Live TV page) is a step in the browser's history,
  // so a remote's Back button works even where the browser takes that key for itself.
  function push() { T.depth++; try { history.pushState({ tv: T.depth }, ''); } catch (e) { /* not allowed here: the keys still work */ } }
  function stepBack() {
    if (T.play) { leave(); return; }
    if (!panel.hidden) { panel.hidden = true; panel.innerHTML = ''; refocus(); return; }
    if (T.page !== 'home') { T.page = 'home'; draw(false); const m = menu.querySelector('.tvmi.on'); if (m) focus(m); }
  }
  function back() { if (T.depth > 0) history.back(); else stepBack(); }
  window.addEventListener('popstate', () => { T.depth = Math.max(0, T.depth - 1); stepBack(); });
  // For the Android TV app, whose Back key never reaches the page: true when Back did something here, false when
  // there is nothing left to go back from (the app then leaves). On the home page, Back first returns to the top.
  window.hometvBack = () => {
    const q = document.getElementById('tvq');
    if (q && !q.readOnly && !T.play && panel.hidden) { qEdit(false); return true; }   // typing in Search: Back puts the keyboard away
    if (T.play || !panel.hidden || T.page !== 'home' || T.depth > 0) { back(); return true; }
    if (T.y > 0) { T.y = 0; const el = scroll.querySelector('.f'); if (el) focus(el); return true; }
    return false;
  };
  // And for when the app goes to the background (Home pressed, or a hand-off to Nuvio): stop what is playing, so the
  // connection is given back.
  window.hometvStop = () => { if (!T.play) return false; back(); return true; };
  function refocus() {
    const el = T.backEl && document.contains(T.backEl) ? T.backEl : (T.backKey && [...stage.querySelectorAll('.f')].find((e) => e.dataset.k === T.backKey)) || scroll.querySelector('.f');
    if (el) focus(el);
  }

  // ----- details: every way to watch one programme
  async function more(ch, s, from) {
    T.backEl = from; T.backKey = from && from.dataset.k;
    if (panel.hidden) push();          // opened from inside another panel: the same step back
    panel.hidden = false;
    panel.innerHTML = '<div class="tvpbox"><div class="tvpmain"><p class="tvmu">Loading</p><div class="tvbtns"><button class="f tvbtn" data-close>Back</button></div></div></div>';
    focus(panel.querySelector('.f'));
    let j;
    try { j = await api('/api/programme?ch=' + encodeURIComponent(ch) + '&s=' + s); } catch (e) {
      if (panel.hidden) return;
      panel.querySelector('.tvmu').textContent = 'That programme is no longer in the guide.'; return;
    }
    if (panel.hidden) return;
    const p = j.prog, t = j.tmdb, w = j.ways || { list: [] }, on = p.s <= j.now && p.e > j.now;
    const art = t && (t.poster || t.backdrop) ? j.img + 'w780' + (t.poster || t.backdrop) : p.i || '';
    const meta = t ? [t.year, t.cert, (t.genres || []).slice(0, 2).join(', '), t.runtime ? Math.floor(t.runtime / 60) + ' h ' + (t.runtime % 60) + ' min' : ''].filter(Boolean) : [];
    const link = (x) => '<a class="f tvbtn" href="' + esc(x.url) + '" target="_blank" rel="noopener"><span>' + esc(x.name) + '<small>' + esc(x.ep ? 'This episode' : x.mark === 'guess' ? 'Best guess' : x.mark === 'you' ? 'Checked by you' : x.kind) + '</small></span></a>';
    panel.innerHTML = '<div class="tvpbox"><div class="tvpart">' + pic(art) + '</div><div class="tvpmain">' +
      '<h2>' + esc((t && t.title) || p.t) + '</h2>' + (meta.length ? '<div class="tvmeta">' + esc(meta.join(' \u00b7 ')) + '</div>' : '') +
      '<div class="tvpwhen">' + esc((on ? 'On now until ' + hm(p.e) : (p.e <= now() ? 'Shown ' : '') + when(p.s)) + ' on ' + chName(j.channel)) + '</div>' +
      '<p>' + esc((t && t.overview) || p.d || 'No description in the guide.') + '</p>' +
      '<div class="tvbtns">' + (on ? '<button class="f tvbtn main" data-play="' + esc(j.channel.id) + '">' + PLAY + 'Watch live</button>' : '') +
      (w.nuvio ? '<a class="f tvbtn' + (on ? '' : ' main') + '" href="' + esc(w.nuvio) + '"><span>Nuvio<small>Opens it in the app</small></span></a>' : '') +
      w.list.slice(0, 4).map(link).join('') + '<button class="f tvbtn" data-close>Back</button></div></div></div>';
    panel.querySelectorAll('img').forEach((im) => im.addEventListener('error', () => im.remove(), { once: true }));
    focus(panel.querySelector('.f'));
  }

  // ----- playing a channel, full screen
  const msg = (text) => { const m = document.getElementById('tvmsg'); m.hidden = !text; m.textContent = text || ''; };
  function strip(c) {
    const el = document.getElementById('tvstrip'), p = c.now;
    el.innerHTML = '<b>' + esc(chName(c)) + '</b><span>' + esc(p ? p.t + ' \u00b7 until ' + hm(p.e) : '') + '</span><span class="tvhint">Up and Down change channel \u00b7 Back to leave</span>';
    el.classList.add('show'); clearTimeout(T.stripT); T.stripT = setTimeout(() => el.classList.remove('show'), 6000);
  }
  function stopPlay() {
    const p = T.play; if (!p) return;
    T.play = null; clearTimeout(p.timer);
    if (p.hls) { try { p.hls.destroy(); } catch (e) { /* gone */ } }
    video.removeAttribute('src'); video.load();
    if (p.session) navigator.sendBeacon('/api/stop?s=' + p.session + '&c=' + cid);
  }
  async function play(id, from, again) {
    const c = T.byId.get(id); if (!c) return;
    if (!again && !T.play) { if (panel.hidden) push(); T.backEl = from; T.backKey = from && from.dataset.k; T.zap = from && from.closest('.tvgbody') && T.g.rows ? guideRows().map((r) => r.c.id) : from && from.closest('.tvgrid') && T.page === 'live' ? T.liveList : T.chans.map((x) => x.id); }
    stopPlay();
    const me = T.play = { id, session: '', hls: null, timer: 0 };
    panel.hidden = true; panel.innerHTML = ''; player.hidden = false;
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    strip(c); msg('Starting ' + c.name);
    ls.set('tvrecent', [id].concat(ls.get('tvrecent', []).filter((x) => x !== id)).slice(0, 12));
    let j;
    try { j = await api('/api/play/' + encodeURIComponent(id) + '?c=' + cid); } catch (e) {
      if (T.play !== me) return;
      if (e.message === 'busy') {
        msg(e.why === 'app' ? 'Too many channels are playing through Home TV. This starts by itself when one stops.' : 'No free connection. The TVs come first. This starts by itself when one is free.');
        me.timer = setTimeout(() => { if (T.play === me) play(id, null, true); }, Math.max(5, e.retry || 10) * 1000);
      } else msg(e.why === 'setup' ? 'Home TV was restarted a moment ago and the player is still being set up. Press Back and try again in a minute.' : 'This channel did not start. The stream may be down. Press Back.');
      return;
    }
    if (T.play !== me) { navigator.sendBeacon('/api/stop?s=' + j.session + '&c=' + cid); return; }
    me.session = j.session;
    const start = () => { if (T.play === me) video.play().then(() => msg('')).catch(() => msg('Press OK to play')); };
    if (window.Hls && window.Hls.isSupported()) {
      me.hls = new window.Hls({ liveSyncDurationCount: 3, lowLatencyMode: false });
      me.hls.on(window.Hls.Events.ERROR, (ev, d) => { if (d.fatal && T.play === me) msg('Playback stopped. Press OK to try again, or Back.'); });
      me.hls.loadSource(j.url); me.hls.attachMedia(video);
      me.hls.on(window.Hls.Events.MANIFEST_PARSED, start);
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = j.url; video.addEventListener('loadedmetadata', start, { once: true });
    } else msg('This browser cannot play the stream.');
  }
  function leave() { stopPlay(); player.hidden = true; msg(''); draw(true); refocus(); }
  function zap(step) {
    const p = T.play; if (!p || !T.zap.length) return;
    const i = T.zap.indexOf(p.id), id = T.zap[(i + step + T.zap.length) % T.zap.length];
    play(id, null, true);
  }

  // ----- keys, taps and clicks
  const BACK = ['Escape', 'Backspace', 'GoBack', 'BrowserBack'];
  window.addEventListener('keydown', (ev) => {
    const k = ev.key;
    if (!fsTried && fsOn()) { fsTried = true; goFull(); }
    if (T.play) {
      if (BACK.includes(k)) { ev.preventDefault(); back(); }
      else if (k === 'ArrowUp' || k === 'ChannelUp' || k === 'PageUp') { ev.preventDefault(); zap(1); }
      else if (k === 'ArrowDown' || k === 'ChannelDown' || k === 'PageDown') { ev.preventDefault(); zap(-1); }
      else if (k === 'Enter' || k === ' ') { ev.preventDefault(); if (video.paused || !document.getElementById('tvmsg').hidden) play(T.play.id, null, true); else { const c = T.byId.get(T.play.id); if (c) strip(c); } }
      else if (k === 'ArrowLeft' || k === 'ArrowRight') { const c = T.byId.get(T.play.id); if (c) strip(c); }
      return;
    }
    if (ev.target && ev.target.id === 'tvq') {   // while typing, letters, Backspace, Left and Right belong to the box
      const typing = !ev.target.readOnly, toResults = () => { const first = document.querySelector('#tvres .f'); if (first) focus(first); };
      if (k === 'Enter') { ev.preventDefault(); if (typing) { qEdit(false); toResults(); } else qEdit(true); }
      else if (k === 'ArrowDown') { ev.preventDefault(); qEdit(false); toResults(); }
      else if (k === 'ArrowUp') { ev.preventDefault(); qEdit(false); move('up'); }
      else if (k === 'Escape' || k === 'GoBack' || k === 'BrowserBack') { ev.preventDefault(); if (typing) qEdit(false); else back(); }
      else if (!typing && (k === 'ArrowLeft' || k === 'ArrowRight')) { ev.preventDefault(); move(k === 'ArrowLeft' ? 'left' : 'right'); }
      else if (!typing && k.length === 1 && !ev.ctrlKey && !ev.metaKey && !ev.altKey) ev.target.readOnly = false;   // a real keyboard: just start typing
      return;
    }
    const dir = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' }[k];
    if (dir) { ev.preventDefault(); move(dir); }
    else if (BACK.includes(k)) { ev.preventDefault(); back(); }
    else if ((k === 'Enter' || k === ' ') && ev.target && ev.target.id === 'tvhero') { ev.preventDefault(); ev.target.click(); }   // not a button, so OK does not click it by itself
  });
  stage.addEventListener('click', (ev) => {
    if (T.play && !ev.target.closest('[data-play]')) { const c = T.byId.get(T.play.id); if (c) strip(c); return; }
    const t = ev.target.closest('[data-page],[data-play],[data-more],[data-title],[data-svc],[data-open],[data-group],[data-sub],[data-empties],[data-set],[data-upd],[data-close],[data-exit]');
    if (!t) return;
    const d = t.dataset;
    if ('exit' in d) {   // two presses, so it cannot happen by accident. Settings > Big screen layout brings it back
      if (t.dataset.sure) { ls.set('tvmode', 'off'); location.href = '/'; }
      else { t.dataset.sure = '1'; t.textContent = 'Press OK again for the phone layout'; t.addEventListener('blur', () => { delete t.dataset.sure; t.textContent = 'Phone layout'; }, { once: true }); }
    }
    else if ('upd' in d) tvUpdate(d.upd);
    else if ('set' in d) {
      ls.set(d.set, d.v);
      if (d.set === 'tvtext') { fit(); T.g.rows = null; }                       // the guide is laid out again at the new size
      else if (d.set === 'tvfs') { if (d.v === 'on') goFull(); else leaveFull(); }
      else if (d.set === 'hideempty') { tvApplyHide(); T.g.gy = 0; }
      else if (d.set === 'tvhome' && d.v === 'foryou' && !T.fy) loadFy();
      else if (d.set === 'tvui' && d.v === 'web') { location.reload(); return; }
      draw(true);
    }
    else if ('page' in d) {
      if (d.page === T.page) return;
      if (d.page === 'home') { back(); return; }
      if (T.page === 'home') push();   // one step back from any page is Home
      T.page = d.page; draw(false); const m = menu.querySelector('.tvmi.on'); if (m) focus(m);
    }
    else if ('play' in d) play(d.play, panel.hidden ? t : T.backEl);
    else if ('more' in d) more(d.more, +d.s, panel.hidden ? t : T.backEl);
    else if ('title' in d) titlePanel(d.title, d.tmdb, d.imdb, t);
    else if ('svc' in d) { T.fySvc = d.svc; draw(true); }
    else if ('open' in d) window.open(d.open, '_blank', 'noopener');
    else if ('sub' in d) { T.sub = d.sub; T.g.gy = 0; draw(false); const g = [...scroll.querySelectorAll('.tvcomp')].find((e) => e.dataset.sub === T.sub); if (g) focus(g); }
    else if ('empties' in d) { ls.set('hideempty', d.empties); tvApplyHide(); T.g.gy = 0; draw(false); const g = scroll.querySelector('.tvtog') || scroll.querySelector('.tvchip.on'); if (g) focus(g); }
    else if ('group' in d) { T.sub = ''; T.group = d.group; draw(false); const g = [...scroll.querySelectorAll('.tvchip')].find((e) => e.dataset.group === T.group); if (g) focus(g); }
    else if ('close' in d) back();
  });
  window.addEventListener('pagehide', stopPlay);

  // ----- data
  async function load(first) {
    try {
      const [h, c] = await Promise.all([api('/api/tv/home'), api('/api/channels')]);
      T.off = h.now - Date.now(); T.home = h; T.error = false;
      T.all = c.channels; tvApplyHide();
      T.byId = new Map(T.all.map((x) => [x.id, x]));
    } catch (e) { T.error = true; }
    if (first || (panel.hidden && !T.play && T.page !== 'search')) draw(!first);   // a redraw would take the keyboard away from the search box
    if (tvHomeStyle() === 'foryou') loadFy();
  }
  setInterval(() => { const el = document.getElementById('tvclock'); if (el) el.textContent = hm(now()); }, 20000);
  setInterval(() => load(false), 180000);
  draw(false);
  load(true);
})();
