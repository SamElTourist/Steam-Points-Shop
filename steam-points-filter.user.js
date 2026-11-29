// ==UserScript==
// @name         Steam Points Shop Filter (ElTourist)
// @namespace    eltourist
// @version      1.5.1
// @description  Filter the Steam Points Shop by type, animated/still, colour, price, game and name.
// @author       ElTourist (SamElTourist)
// @homepageURL  https://github.com/SamElTourist/Steam-points-store-filter
// @supportURL   https://github.com/SamElTourist/Steam-points-store-filter/issues
// @updateURL    https://raw.githubusercontent.com/SamElTourist/Steam-points-store-filter/main/steam-points-filter.user.js
// @downloadURL  https://raw.githubusercontent.com/SamElTourist/Steam-points-store-filter/main/steam-points-filter.user.js
// @license      MIT
// @match        https://store.steampowered.com/points/*
// @grant        none
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';
  if (window.__spfLoaded) return;
  window.__spfLoaded = true;

  // ---------- config ----------
  const API = 'https://api.steampowered.com/ILoyaltyRewardsService/QueryRewardItems/v1/';
  const APPS_API = 'https://api.steampowered.com/IStoreBrowseService/GetItems/v1/';
  const IMG = 'https://shared.fastly.steamstatic.com/community_assets/images/items/'; // the shop's CSP lets fetch() reach fastly, not akamai
  const CACHE_KEY = 'spf_colors_v2'; // v2: better black / white / grey detection
  try { localStorage.removeItem('spf_colors'); } catch {} // v1 cache: unused, but it eats the ~5 MB storage quota

  const TYPES = [
    { cls: 15, label: 'Avatars' },
    { cls: 14, label: 'Avatar Frames' },
    { cls: 3, label: 'Backgrounds' },
    { cls: 13, label: 'Mini-Profiles' },
    { cls: 11, label: 'Stickers' },
    { cls: 12, label: 'Chat Effects' },
    { cls: 4, label: 'Emoticons' },
    { cls: 16, label: 'Keyboards' },
    { cls: 17, label: 'Startup Movies' },
  ];
  const TYPE_NAME = Object.fromEntries(TYPES.map(t => [t.cls, t.label.replace(/s$/, '')]));
  const STILL_IS_LARGE = new Set([15, 14, 11]); // avatar, frame, sticker
  const SHORT = { 15: 'Avatar', 14: 'Frame', 3: 'BG', 13: 'Mini', 11: 'Sticker', 12: 'Effect', 4: 'Emote', 16: 'Keys', 17: 'Movie' };

  const COLORS = {
    red: '#e53935', orange: '#fb8c00', yellow: '#fdd835', green: '#43a047',
    teal: '#00acc1', blue: '#1e88e5', purple: '#8e24aa', pink: '#ec407a',
    brown: '#795548', black: '#111111', gray: '#8a8a8a', white: '#f5f5f5',
  };
  const COLOR_KEYS = Object.keys(COLORS);

  // ---------- state ----------
  const S = {
    items: [],            // loaded definitions
    loadedTypes: new Set(),
    apps: {},             // appid -> name
    adultApps: new Set(), // games Steam labels 'Adult Only Sexual Content' / 'Frequent Nudity or Sexual Content'
    adultHidden: 0,
    colors: {},           // defid -> {color: pct}, filled from IndexedDB by cacheReady
    queue: [], analyzing: 0,
    filtered: [], page: 0, pageKey: null,
    f: { types: new Set([15, 14]), motion: 'all', colors: new Set(), colorMode: 'together', minPct: 25,
         min: '', max: '', q: '', sort: 'new' },
  };

  // Colour results live in IndexedDB: localStorage stops at ~5 MB, and Backgrounds + Emoticons
  // (~150k items at ~50 bytes each) go past that, after which nothing would save at all.
  const DB = new Promise(res => {
    try {
      const r = indexedDB.open('spf', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
    } catch { res(null); }
  });
  const idb = (db, mode, fn) => new Promise(res => {
    const tx = db.transaction('kv', mode), q = fn(tx.objectStore('kv'));
    tx.oncomplete = () => res(q.result);
    tx.onerror = tx.onabort = () => res(undefined);
  });
  const cacheReady = DB.then(async db => {
    let old = null; try { old = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); } catch {}
    const saved = db ? await idb(db, 'readonly', s => s.get(CACHE_KEY)) : null;
    S.colors = Object.assign({}, old, saved, S.colors);
    if (db && old) { // one-time move out of localStorage (1.5.0)
      await idb(db, 'readwrite', s => s.put(S.colors, CACHE_KEY));
      try { localStorage.removeItem(CACHE_KEY); } catch {}
    }
  });
  // Write at most every 10 s while colours come in, and straight away when the panel closes or the page is left.
  let saveT = null;
  function writeCache() {
    clearTimeout(saveT); saveT = null;
    cacheReady.then(() => DB).then(db => db ? idb(db, 'readwrite', s => s.put(S.colors, CACHE_KEY))
                     : localStorage.setItem(CACHE_KEY, JSON.stringify(S.colors))).catch(() => {});
  }
  function saveCache() { if (!saveT) saveT = setTimeout(writeCache, 10000); }
  function flushCache() { if (saveT) writeCache(); }
  window.addEventListener('pagehide', flushCache);

  // ---------- styles ----------
  const css = `
  #spf-btn{position:fixed;right:22px;bottom:22px;z-index:99998;background:linear-gradient(135deg,#1a9fff,#7b2ff7);
    color:#fff;border:0;border-radius:24px;padding:12px 18px;font:600 14px "Motiva Sans",Arial;cursor:pointer;
    box-shadow:0 6px 20px rgba(0,0,0,.5)}
  #spf{position:fixed;inset:0;z-index:99999;background:#0a0e14;color:#dcdedf;display:none;
    font:13px "Motiva Sans",Arial,sans-serif}
  #spf.open{display:flex}
  #spf aside{width:290px;flex:none;padding:16px;overflow:auto;background:#171d25;border-right:1px solid #2a3340}
  #spf main{flex:1;overflow:auto;padding:16px}
  #spf h2{margin:0 0 12px;font-size:18px;color:#fff}
  #spf h3{margin:16px 0 6px;font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#8f98a0}
  #spf .chips{display:flex;flex-wrap:wrap;gap:6px}
  #spf .chip{padding:5px 10px;border-radius:14px;background:#2a3340;cursor:pointer;user-select:none;border:1px solid transparent}
  #spf .chip.on{background:#1a9fff;color:#fff}
  #spf .chip small{opacity:.7}
  #spf .sw{width:26px;height:26px;border-radius:50%;cursor:pointer;border:2px solid #2a3340;box-sizing:border-box}
  #spf .sw.on{border:3px solid #fff;box-shadow:0 0 0 2px #1a9fff}
  #spf .sw.bw{background:linear-gradient(135deg,#111 50%,#f5f5f5 50%)}
  #spf .mode{margin-top:8px}
  #spf .mode .chip{padding:3px 9px;font-size:12px}
  #spf input[type=text],#spf input[type=number],#spf select{width:100%;box-sizing:border-box;background:#0e141b;
    color:#fff;border:1px solid #2a3340;border-radius:4px;padding:6px 8px}
  #spf .row{display:flex;gap:8px}
  #spf button.act{width:100%;margin-top:10px;padding:9px;border:0;border-radius:4px;background:#1a9fff;color:#fff;
    font-weight:600;cursor:pointer}
  #spf button.ghost{background:#2a3340}
  #spf .stat{margin-top:12px;color:#8f98a0;line-height:1.5}
  #spf .bar{height:4px;background:#2a3340;border-radius:2px;margin-top:4px;overflow:hidden}
  #spf .bar i{display:block;height:100%;background:#1a9fff;width:0}
  #spf .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:12px}
  #spf .card{background:#1e2530;border-radius:6px;overflow:hidden;cursor:pointer;text-decoration:none;color:inherit;
    display:block;transition:transform .1s}
  #spf .card:hover{transform:translateY(-2px);outline:1px solid #1a9fff}
  #spf .thumb{height:150px;display:flex;align-items:center;justify-content:center;background:#0e141b;overflow:hidden}
  #spf .thumb img,#spf .thumb video{max-width:100%;max-height:100%;object-fit:contain}
  #spf .wide .thumb img,#spf .wide .thumb video{width:100%;height:100%;object-fit:cover}
  #spf .info{padding:8px}
  #spf .nm{color:#fff;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  #spf .gm{color:#8f98a0;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  #spf .meta{display:flex;justify-content:space-between;align-items:center;gap:4px;margin-top:5px;font-size:11px;white-space:nowrap}
  #spf .pts{color:#5dd0ff;font-weight:600}
  #spf .dots{display:flex;gap:2px}
  #spf .dots i{width:10px;height:10px;border-radius:50%;display:block;border:1px solid #0006}
  #spf .tag{background:#2a3340;border-radius:3px;padding:1px 5px}
  #spf .nsfw{background:#c62828;color:#fff;border-radius:3px;padding:0 4px;font-size:10px;font-weight:700;margin-right:5px;vertical-align:1px}
  #spf #spf-adult .chip.on[data-v="only"]{background:#c62828}
  #spf .x{position:absolute;right:18px;top:12px;font-size:22px;cursor:pointer;color:#8f98a0}
  #spf .empty{color:#8f98a0;padding:40px;text-align:center}
  #spf .pager{display:none;align-items:center;justify-content:center;gap:14px;margin:12px 0}
  #spf .pager button{background:#2a3340;color:#fff;border:0;border-radius:4px;padding:7px 14px;cursor:pointer;font-weight:600}
  #spf .pager button:hover:not(:disabled){background:#1a9fff}
  #spf .pager button:disabled{opacity:.35;cursor:default}
  #spf .pg-info{color:#8f98a0;min-width:110px;text-align:center}
  `;
  document.head.appendChild(Object.assign(document.createElement('style'), { textContent: css }));

  // ---------- UI ----------
  const btn = Object.assign(document.createElement('button'), { id: 'spf-btn', textContent: '🎨 Filter Shop' });
  document.body.appendChild(btn);

  const root = document.createElement('div');
  root.id = 'spf';
  root.innerHTML = `
    <aside>
      <h2>Points Shop Filter</h2>
      <h3>Type</h3><div class="chips" id="spf-types"></div>
      <button class="act" id="spf-load">Load selected types</button>
      <div class="stat" id="spf-loadstat"></div>
      <h3>Motion</h3>
      <div class="chips" id="spf-motion">
        <span class="chip on" data-v="all">All</span><span class="chip" data-v="anim">Animated</span><span class="chip" data-v="still">Still</span>
      </div>
      <h3>Colour</h3><div class="chips" id="spf-colors"></div>
      <div class="chips mode" id="spf-cmode" title="When you pick more than one colour">
        <span class="stat" style="margin:0 4px 0 0">Several colours:</span>
        <span class="chip on" data-v="together" title="The picked colours must add up to the % below, and each must be clearly present">Together</span>
        <span class="chip" data-v="any" title="Any one of the picked colours reaches the % below">Any</span>
      </div>
      <div class="stat">Min. share of colour: <b id="spf-pctv">25%</b>
        <input type="range" id="spf-pct" min="5" max="80" step="5" value="25" style="width:100%"></div>
      <h3>18+ content</h3>
      <div class="chips" id="spf-adult" title="Uses Steam's own maturity labels for each game, plus obvious words in item and game names">
        <span class="chip" data-v="hide">Hide</span><span class="chip" data-v="show">Show</span><span class="chip" data-v="only">Only 18+</span>
      </div>
      <h3>Price (points)</h3>
      <div class="row"><input type="number" id="spf-min" placeholder="Min"><input type="number" id="spf-max" placeholder="Max"></div>
      <h3>Search name / game</h3><input type="text" id="spf-q" placeholder="e.g. cyber, Halloween, Portal">
      <h3>Sort</h3>
      <select id="spf-sort">
        <option value="new">Newest first</option><option value="old">Oldest first</option>
        <option value="cheap">Price: low → high</option><option value="dear">Price: high → low</option>
        <option value="name">Name A → Z</option><option value="color">Most of selected colour</option>
      </select>
      <h3>Performance</h3>
      <div class="stat" style="margin-top:0">Items per page</div>
      <select id="spf-pagesize">
        <option value="24">24</option><option value="48">48</option><option value="96">96</option><option value="200">200</option>
      </select>
      <div class="stat" style="margin-top:8px">Colour-check speed</div>
      <select id="spf-colorspeed">
        <option value="2">Slow (lightest)</option><option value="6">Normal</option><option value="12">Fast</option>
      </select>
      <div class="stat" style="margin-top:8px">Video previews playing at once</div>
      <select id="spf-maxplay">
        <option value="0">Hover only</option><option value="4">4</option><option value="6">6</option>
        <option value="10">10</option><option value="16">16 (fast PC / connection)</option>
      </select>
      <button class="act ghost" id="spf-reset">Reset filters</button>
      <div class="stat" id="spf-colorstat"></div>
      <div class="bar"><i id="spf-colorbar"></i></div>
    </aside>
    <main>
      <span class="x" id="spf-x" title="Close (Esc)">✕</span>
      <div class="stat" id="spf-count" style="margin:0 0 8px"></div>
      <div class="pager"><button class="pg-prev">◀ Prev</button><span class="pg-info"></span><button class="pg-next">Next ▶</button></div>
      <div class="grid" id="spf-grid"></div>
      <div class="pager"><button class="pg-prev">◀ Prev</button><span class="pg-info"></span><button class="pg-next">Next ▶</button></div>
    </main>`;
  document.body.appendChild(root);
  const $ = id => root.querySelector('#' + id);

  // type chips
  $('spf-types').innerHTML = TYPES.map(t =>
    `<span class="chip ${S.f.types.has(t.cls) ? 'on' : ''}" data-c="${t.cls}">${t.label}</span>`).join('');
  $('spf-types').addEventListener('click', e => {
    const c = e.target.closest('.chip'); if (!c) return;
    const cls = +c.dataset.c;
    S.f.types.has(cls) ? S.f.types.delete(cls) : S.f.types.add(cls);
    c.classList.toggle('on');
    apply();
  });

  // colour swatches
  $('spf-colors').innerHTML = COLOR_KEYS.map(k =>
    `<span class="sw" data-k="${k}" title="${k}" style="background:${COLORS[k]}"></span>`).join('') +
    `<span class="sw bw" data-k="bw" title="Black & white: mostly black, white and grey, with both black and white in it"></span>`;
  $('spf-cmode').addEventListener('click', e => {
    const c = e.target.closest('.chip'); if (!c) return;
    root.querySelectorAll('#spf-cmode .chip').forEach(x => x.classList.toggle('on', x === c));
    S.f.colorMode = c.dataset.v; apply();
  });
  $('spf-colors').addEventListener('click', e => {
    const s = e.target.closest('.sw'); if (!s) return;
    const k = s.dataset.k;
    S.f.colors.has(k) ? S.f.colors.delete(k) : S.f.colors.add(k);
    s.classList.toggle('on');
    apply();
  });

  $('spf-motion').addEventListener('click', e => {
    const c = e.target.closest('.chip'); if (!c) return;
    root.querySelectorAll('#spf-motion .chip').forEach(x => x.classList.toggle('on', x === c));
    S.f.motion = c.dataset.v; apply();
  });
  let applyRaf = 0; // slider drags and typing fire many events per frame: refresh once per frame
  const applySoon = () => { if (!applyRaf) applyRaf = requestAnimationFrame(() => { applyRaf = 0; apply(); }); };
  $('spf-pct').addEventListener('input', e => { S.f.minPct = +e.target.value; $('spf-pctv').textContent = S.f.minPct + '%'; applySoon(); });
  $('spf-min').addEventListener('input', e => { S.f.min = e.target.value; applySoon(); });
  $('spf-max').addEventListener('input', e => { S.f.max = e.target.value; applySoon(); });
  let qT; $('spf-q').addEventListener('input', e => { clearTimeout(qT); qT = setTimeout(() => { S.f.q = e.target.value.trim().toLowerCase(); apply(); }, 200); });
  $('spf-sort').addEventListener('change', e => { S.f.sort = e.target.value; apply(); });
  $('spf-reset').addEventListener('click', () => {
    S.f.motion = 'all'; S.f.colors.clear(); S.f.colorMode = 'together'; S.f.minPct = 25;
    root.querySelectorAll('#spf-cmode .chip').forEach(x => x.classList.toggle('on', x.dataset.v === 'together')); S.f.min = S.f.max = S.f.q = ''; S.f.sort = 'new';
    root.querySelectorAll('#spf-motion .chip').forEach(x => x.classList.toggle('on', x.dataset.v === 'all'));
    root.querySelectorAll('.sw').forEach(x => x.classList.remove('on'));
    $('spf-pct').value = 25; $('spf-pctv').textContent = '25%';
    $('spf-min').value = $('spf-max').value = $('spf-q').value = ''; $('spf-sort').value = 'new';
    apply();
  });

  // While the panel is open, hide the Steam page behind it so the browser stops
  // drawing and animating it (its GIFs, videos and carousels). Restored on close.
  const hiddenPage = [];
  function suspendSteamPage() {
    for (const el of document.body.children) {
      if (el === root || el === btn || el.tagName === 'SCRIPT' || el.tagName === 'STYLE') continue;
      hiddenPage.push([el, el.style.getPropertyValue('display'), el.style.getPropertyPriority('display')]);
      el.querySelectorAll('video').forEach(v => { if (!v.paused) { v.pause(); v.dataset.spfResume = '1'; } });
      el.style.setProperty('display', 'none', 'important'); // beats Steam's own !important rules
    }
    document.documentElement.style.overflow = 'hidden';
  }
  function resumeSteamPage() {
    for (const [el, disp, prio] of hiddenPage.splice(0)) {
      if (disp) el.style.setProperty('display', disp, prio); else el.style.removeProperty('display');
      el.querySelectorAll('video[data-spf-resume]').forEach(v => { delete v.dataset.spfResume; v.play().catch(() => {}); });
    }
    document.documentElement.style.overflow = '';
  }
  function openPanel() {
    if (root.classList.contains('open')) return;
    root.classList.add('open');
    btn.style.display = 'none';
    suspendSteamPage();
    if (!S.items.length) loadTypes(); else { pump(); scheduleVideos(); } // resume colour checking + previews
  }
  function closePanel() {
    if (!root.classList.contains('open')) return;
    root.classList.remove('open');
    btn.style.display = '';
    for (const v of root.querySelectorAll('video')) v.pause(); // stop previews too
    resumeSteamPage();
    flushCache();
  }
  btn.addEventListener('click', openPanel);
  $('spf-x').addEventListener('click', closePanel);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closePanel(); });
  $('spf-load').addEventListener('click', loadTypes);

  // ---------- video previews ----------
  // Mini-profiles / backgrounds are full-size videos; Chrome stalls if dozens play at once.
  // So: only the first N on screen autoplay, the one under the mouse always plays, the rest show their poster.
  let maxPlay = +(localStorage.getItem('spf_maxplay') ?? 6);
  const visibleVids = new Set();
  let hoverVid = null, schedQueued = false;
  function scheduleVideos() {
    if (schedQueued) return;
    schedQueued = true;
    requestAnimationFrame(() => {
      schedQueued = false;
      const pos = v => { const r = v.getBoundingClientRect(); return r.top * 10000 + r.left; };
      const order = [...visibleVids].filter(v => v.isConnected).sort((a, b) => pos(a) - pos(b));
      const allow = new Set(order.slice(0, maxPlay));
      if (hoverVid && hoverVid.isConnected) allow.add(hoverVid);
      for (const v of root.querySelectorAll('video[data-spf-vid]')) {
        if (allow.has(v)) { if (v.paused) v.play().catch(() => {}); }
        else if (!v.paused) v.pause();
      }
    });
  }
  const vidObs = new IntersectionObserver(es => {
    for (const e of es) e.isIntersecting ? visibleVids.add(e.target) : visibleVids.delete(e.target);
    scheduleVideos();
  }, { root: root.querySelector('main') });
  $('spf-maxplay').value = String(maxPlay);
  $('spf-maxplay').addEventListener('change', e => {
    maxPlay = +e.target.value;
    try { localStorage.setItem('spf_maxplay', maxPlay); } catch {}
    scheduleVideos();
  });

  // ---------- performance settings (remembered) ----------
  const pref = (k, def) => { try { const v = localStorage.getItem(k); return v === null ? def : +v; } catch { return def; } };
  const setPref = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
  const ADULT_MODES = ['hide', 'show', 'only'];
  S.f.adult = (() => { try { const v = localStorage.getItem('spf_adult'); return ADULT_MODES.includes(v) ? v : 'hide'; } catch { return 'hide'; } })();
  const syncAdult = () => root.querySelectorAll('#spf-adult .chip').forEach(x => x.classList.toggle('on', x.dataset.v === S.f.adult));
  syncAdult();
  $('spf-adult').addEventListener('click', e => {
    const c = e.target.closest('.chip'); if (!c) return;
    S.f.adult = c.dataset.v; syncAdult(); setPref('spf_adult', S.f.adult); apply();
  });
  let pageSize = pref('spf_pagesize', 48);
  let colorSpeed = pref('spf_colorspeed', 6);
  $('spf-pagesize').value = String(pageSize);
  $('spf-colorspeed').value = String(colorSpeed);
  $('spf-pagesize').addEventListener('change', e => { pageSize = +e.target.value; setPref('spf_pagesize', pageSize); S.page = 0; S.pageKey = null; renderPage(true); });
  $('spf-colorspeed').addEventListener('change', e => { colorSpeed = +e.target.value; setPref('spf_colorspeed', colorSpeed); pump(); });
  root.addEventListener('click', e => {
    if (e.target.closest('.pg-prev')) goPage(-1);
    else if (e.target.closest('.pg-next')) goPage(1);
  });

  // ---------- data loading ----------
  async function loadTypes() {
    const want = [...S.f.types].filter(c => !S.loadedTypes.has(c));
    if (!want.length) { $('spf-loadstat').textContent = 'Selected types are already loaded.'; return; }
    if ($('spf-load').disabled) return; // a load is already running
    $('spf-load').disabled = true;
    await cacheReady; // so saved colours aren't downloaded again
    let error = '';
    for (const cls of want) {
      let cursor = '', got = 0, total = '?';
      do {
        $('spf-loadstat').textContent = `Loading ${TYPE_NAME[cls]}s… ${got} / ${total}`;
        const p = new URLSearchParams({ count: 1000, 'community_item_classes[0]': cls });
        if (cursor) p.set('cursor', cursor);
        let j;
        try {
          const res = await fetch(API + '?' + p);
          if (!res.ok) throw new Error('HTTP ' + res.status);
          j = await res.json();
        } catch (e) {
          error = `Loading ${TYPE_NAME[cls]}s failed (${e.message}). Press “Load selected types” to try again.`;
          break;
        }
        const r = j.response || {};
        const defs = (r.definitions || []).filter(d => d.active !== false && d.community_item_data);
        S.items.push(...defs);
        got += (r.definitions || []).length; total = r.total_count ?? total;
        cursor = r.next_cursor && (r.definitions || []).length ? r.next_cursor : '';
        apply(got !== (r.definitions || []).length); // show results (and start colour checks) as pages arrive
      } while (cursor);
      if (error) { S.items = S.items.filter(d => d.community_item_class !== cls); break; } // drop the partial type so a retry starts clean
      S.loadedTypes.add(cls);
      apply(true);
    }
    $('spf-load').disabled = false;
    $('spf-loadstat').textContent = error || `Loaded ${S.items.length.toLocaleString()} items.`;
    apply(true);
    await loadAppNames();   // game names fill in afterwards
    S.pageKey = null;       // force the current page to redraw with names
    apply(true);
  }

  async function loadAppNames() {
    const ids = [...new Set(S.items.map(d => d.appid))].filter(a => !(a in S.apps));
    const chunks = [];
    for (let i = 0; i < ids.length; i += 200) chunks.push(ids.slice(i, i + 200));
    // 4 requests at a time: Backgrounds alone span ~14k games, ~0.5 s per request of 200
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let chunk; (chunk = chunks.shift());) await loadAppChunk(chunk);
    }));
  }

  async function loadAppChunk(chunk) {
    const input = { ids: chunk.map(appid => ({ appid })), context: { language: 'english', country_code: 'US' }, data_request: {} };
    try {
      const j = await (await fetch(APPS_API + '?input_json=' + encodeURIComponent(JSON.stringify(input)))).json();
      for (const it of j.response?.store_items || []) {
        const id = it.appid || it.id;
        if (it.name) S.apps[id] = it.name;
        // 3 = Adult Only Sexual Content, 4 = Frequent Nudity or Sexual Content
        // (1 = "Some Nudity" is skipped: it also tags mainstream games like The Witcher 3 or Cyberpunk 2077)
        if ((it.content_descriptorids || []).some(x => x === 3 || x === 4)) S.adultApps.add(id);
      }
    } catch {}
    chunk.forEach(a => { if (!(a in S.apps)) S.apps[a] = 'App ' + a; });
    apply(true);
  }

  // ---------- colour analysis ----------
  const SZ = 48; // big enough to keep thin frame borders
  const cv = document.createElement('canvas'); cv.width = cv.height = SZ;
  const cx = cv.getContext('2d', { willReadFrequently: true });

  function analysisUrl(d) {
    const c = d.community_item_data;
    // Use the lightest still image for colour: animated GIFs / APNGs are 0.2–1 MB each.
    // Avatars, frames and stickers: item_image_small is the animated file, item_image_large is a small still.
    const f = STILL_IS_LARGE.has(d.community_item_class)
      ? (c.item_image_large || c.item_image_small)
      : (c.item_image_small || c.item_image_large);
    return f ? IMG + d.appid + '/' + f : null;
  }

  // Only the items that match the current non-colour filters get colour-checked (a background
  // image is ~120 KB, so checking all 64k backgrounds would be ~7 GB). apply() rebuilds this queue.
  const inflight = new Set(), failed = new Set();
  function queueColors(basic) {
    S.queue = basic.filter(d => !S.colors[d.defid] && !inflight.has(d.defid) && !failed.has(d.defid) && analysisUrl(d));
    pump();
  }

  function pump() {
    // colour checking pauses while the panel is closed, so the normal shop isn't slowed down
    while (root.classList.contains('open') && S.analyzing < colorSpeed && S.queue.length) {
      const d = S.queue.shift();
      if (S.colors[d.defid] || inflight.has(d.defid)) continue;
      S.analyzing++; inflight.add(d.defid);
      analyze(d).catch(() => failed.add(d.defid)).finally(() => {
        S.analyzing--; inflight.delete(d.defid);
        updateColorStat();
        // refresh the results now and then while colours come in (at most every 2 s), and once more when all are done
        const idle = !S.queue.length && !S.analyzing;
        if (S.f.colors.size && (idle || Date.now() - (S.lastLive || 0) > 2000)) { S.lastLive = Date.now(); apply(true); }
        pump();
      });
    }
    updateColorStat();
  }

  async function analyze(d) {
    const blob = await (await fetch(analysisUrl(d))).blob();
    const bmp = await createImageBitmap(blob);
    cx.clearRect(0, 0, SZ, SZ);
    cx.drawImage(bmp, 0, 0, SZ, SZ);
    bmp.close && bmp.close();
    const px = cx.getImageData(0, 0, SZ, SZ).data;
    const counts = Object.fromEntries(COLOR_KEYS.map(k => [k, 0]));
    let n = 0;
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] < 100) continue; // skip transparent pixels (frames, stickers)
      counts[bucket(px[i], px[i + 1], px[i + 2])]++; n++;
    }
    const out = {};
    if (n) for (const k of COLOR_KEYS) { const p = Math.round(counts[k] * 100 / n); if (p >= 1) out[k] = p; }
    S.colors[d.defid] = out;
    saveCache();
  }

  function bucket(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), dlt = mx - mn, l = (mx + mn) / 2;
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;   // perceived brightness
    // Neutral (black / white / grey) is decided by chroma (max - min), which, unlike HSL
    // saturation, doesn't blow up for very dark or very light pixels.
    if (mx < 0.13 || (lum < 0.10 && dlt < 0.20)) return 'black';
    if (lum > 0.90 && dlt < 0.16) return 'white';
    if (dlt < 0.10 || (dlt < 0.14 && (lum < 0.22 || lum > 0.80))) {
      return lum < 0.22 ? 'black' : lum > 0.78 ? 'white' : 'gray';
    }
    let h;
    if (mx === r) h = 60 * (((g - b) / dlt) % 6);
    else if (mx === g) h = 60 * ((b - r) / dlt + 2);
    else h = 60 * ((r - g) / dlt + 4);
    if (h < 0) h += 360;
    if (h >= 12 && h < 45 && l < 0.42 && mx < 0.65) return 'brown';
    if (h < 15 || h >= 345) return 'red';
    if (h < 40) return 'orange';
    if (h < 66) return 'yellow';
    if (h < 160) return 'green';
    if (h < 195) return 'teal';
    if (h < 255) return 'blue';
    if (h < 290) return 'purple';
    return 'pink';
  }

  // Counting means a pass over every matching item (~5 ms for 64k), so it runs at most 4 times a second,
  // not after each of the thousands of checks.
  let statT = null;
  function updateColorStat() {
    if (!statT) statT = setTimeout(drawColorStat, 250);
  }
  function drawColorStat() {
    statT = null;
    const list = S.basicList || [];
    const total = list.length;
    let done = 0; for (const d of list) if (S.colors[d.defid]) done++;
    $('spf-colorstat').textContent = total ? `Colours checked for these filters: ${done.toLocaleString()} / ${total.toLocaleString()}` +
      (S.queue.length || S.analyzing ? ' (running…)' : ' ✓') : '';
    $('spf-colorbar').style.width = total ? (done * 100 / total) + '%' : '0';
  }

  // ---------- filtering & rendering ----------
  // share (0-100) of one swatch in an item; 'bw' = black + white + grey, only if both black and white are present
  function share(c, k) {
    if (k !== 'bw') return c[k] || 0;
    const bk = c.black || 0, wh = c.white || 0;
    return (bk >= 8 && wh >= 8) ? bk + wh + (c.gray || 0) : 0;
  }
  function colorScore(d) {
    const c = S.colors[d.defid]; if (!c) return -1;
    const keys = [...S.f.colors];
    if (S.f.colorMode === 'any' || keys.length === 1) {
      let best = 0; for (const k of keys) best = Math.max(best, share(c, k));
      return best;
    }
    // Together: every picked colour must be clearly there, and together they must cover the image
    const parts = new Set();
    for (const k of keys) {
      if (share(c, k) < 8) return 0;
      (k === 'bw' ? ['black', 'white', 'gray'] : [k]).forEach(x => parts.add(x));
    }
    let sum = 0; for (const k of parts) sum += c[k] || 0;
    return Math.min(100, sum);
  }

  const ADULT_WORDS = /\b(sex|sexy|lust|lusty|xxx|nsfw|hentai|porn|porno|nude|nudes|naked|erotic|erotica|milf|horny|fetish|bdsm|orgasm|whore|cum|lewd|uncensored)\b|18\+|🔞/i;
  // Lowercased "item name + game name" and its adult-word test, kept per item once the game
  // name is known: re-testing the regex on 64k items cost ~23 ms on every refresh.
  const textCache = new WeakMap(), wordCache = new WeakMap();
  function itemText(d) {
    let t = textCache.get(d);
    if (t === undefined) {
      const c = d.community_item_data;
      t = ((c.item_title || c.item_name || '') + ' ' + (S.apps[d.appid] || '')).toLowerCase();
      if (d.appid in S.apps) textCache.set(d, t);
    }
    return t;
  }
  function isAdult(d) {
    if (S.adultApps.has(d.appid)) return true;
    let hit = wordCache.get(d);
    if (hit === undefined) {
      hit = ADULT_WORDS.test(itemText(d));
      if (d.appid in S.apps) wordCache.set(d, hit);
    }
    return hit;
  }

  // every filter except colour
  function matchesBasic(d) {
    const f = S.f;
    if (!f.types.has(d.community_item_class)) return false;
    const a = !!d.community_item_data.animated;
    if (f.motion === 'anim' && !a) return false;
    if (f.motion === 'still' && a) return false;
    const cost = +d.point_cost;
    if (f.min !== '' && cost < +f.min) return false;
    if (f.max !== '' && cost > +f.max) return false;
    if (f.q && !itemText(d).includes(f.q)) return false;
    if (f.adult !== 'show') {
      const adult = isAdult(d);
      if (f.adult === 'hide' && adult) { S.adultHidden++; return false; }
      if (f.adult === 'only' && !adult) return false;
    }
    return true;
  }

  function apply(keepScroll) {
    const f = S.f;
    S.adultHidden = 0;
    const basic = S.items.filter(matchesBasic);
    const adultHidden = S.adultHidden;
    const usesColour = f.colors.size > 0 || f.sort === 'color';
    const scores = usesColour ? new Map(basic.map(d => [d, colorScore(d)])) : null; // once per item, not per comparison
    let list = f.colors.size ? basic.filter(d => scores.get(d) >= f.minPct) : basic;
    const title = d => (d.community_item_data.item_title || d.community_item_data.item_name || '').toLowerCase();
    const sorts = {
      new: (a, b) => b.timestamp_created - a.timestamp_created,
      old: (a, b) => a.timestamp_created - b.timestamp_created,
      cheap: (a, b) => a.point_cost - b.point_cost,
      dear: (a, b) => b.point_cost - a.point_cost,
      name: (a, b) => title(a).localeCompare(title(b)),
      color: (a, b) => scores.get(b) - scores.get(a),
    };
    list.sort(sorts[f.sort] || sorts.new);
    S.filtered = list;

    // Colour-check exactly what matches the other filters, in the order it's shown, and only once a
    // colour is in use: with no colour picked, all 64k backgrounds would mean ~7 GB of downloads.
    S.basicList = usesColour ? basic : [];
    queueColors(S.basicList);

    const pending = f.colors.size ? basic.filter(d => !S.colors[d.defid] && !failed.has(d.defid)).length : 0;
    $('spf-count').textContent = `${list.length.toLocaleString()} matching items` +
      (pending ? ` · ${pending.toLocaleString()} still being colour-checked, more may appear` : '') +
      (f.adult === 'hide' && adultHidden ? ` · ${adultHidden.toLocaleString()} hidden as 18+` : '');

    if (!keepScroll) S.page = 0;
    renderPage(!keepScroll);
  }

  // Only one page of cards exists at a time, so scrolling never piles up hundreds of GIFs/videos.
  function renderPage(scrollTop) {
    const pages = Math.max(1, Math.ceil(S.filtered.length / pageSize));
    S.page = Math.min(Math.max(0, S.page), pages - 1);
    const slice = S.filtered.slice(S.page * pageSize, (S.page + 1) * pageSize);
    const key = slice.map(d => d.defid).join(',');

    for (const p of root.querySelectorAll('.pager')) {
      p.style.display = pages > 1 ? 'flex' : 'none';
      p.querySelector('.pg-info').textContent = `Page ${S.page + 1} / ${pages}`;
      p.querySelector('.pg-prev').disabled = S.page === 0;
      p.querySelector('.pg-next').disabled = S.page >= pages - 1;
    }

    if (key === S.pageKey && !scrollTop) return; // same cards as before: don't rebuild (keeps videos playing)
    S.pageKey = key;
    vidObs.disconnect(); visibleVids.clear(); hoverVid = null;
    const grid = $('spf-grid');
    grid.innerHTML = '';
    if (!slice.length) {
      grid.innerHTML = `<div class="empty">${S.items.length ? 'Nothing matches these filters.' : 'Pick types and press “Load selected types”.'}</div>`;
    } else {
      const frag = document.createDocumentFragment();
      for (const d of slice) frag.appendChild(card(d));
      grid.appendChild(frag);
    }
    if (scrollTop) root.querySelector('main').scrollTop = 0;
  }

  function goPage(delta) {
    S.page += delta;
    S.pageKey = null;
    renderPage(true);
  }

  function card(d) {
    const c = d.community_item_data, cls = d.community_item_class;
    const a = document.createElement('a');
    a.className = 'card' + ([3, 13, 17].includes(cls) ? ' wide' : '');
    a.href = `https://store.steampowered.com/points/shop/app/${d.appid}/reward/${d.defid}`;
    a.target = '_blank'; a.rel = 'noopener';
    const base = IMG + d.appid + '/';
    let media;
    // small previews first; MP4 (H.264) decodes in hardware more often than WebM
    const movie = c.item_movie_mp4_small || c.item_movie_webm_small || c.item_movie_mp4 || c.item_movie_webm;
    const poster = c.item_image_large || c.item_image_small;
    if (c.animated && movie) {
      // animated backgrounds / mini-profiles / startup movies: muted looping preview, plays while on screen
      media = `<video muted loop playsinline preload="none" data-spf-vid ${poster ? `poster="${base + poster}"` : ''} src="${base + movie}"></video>`;
    } else if (c.animated && STILL_IS_LARGE.has(cls) && c.item_image_small) {
      // animated avatar (GIF) / frame / sticker (APNG) live in item_image_small
      media = `<img loading="lazy" src="${base + c.item_image_small}">`;
    } else {
      media = `<img loading="lazy" src="${base + (STILL_IS_LARGE.has(cls) ? poster : (c.item_image_large || c.item_image_small))}">`;
    }
    const cols = S.colors[d.defid];
    const dots = cols ? Object.entries(cols).sort((x, y) => y[1] - x[1]).slice(0, 4)
      .map(([k, p]) => `<i title="${k} ${p}%" style="background:${COLORS[k]}"></i>`).join('') : '';
    const name = esc(c.item_title || c.item_name || 'Untitled');
    const badge = S.f.adult !== 'hide' && isAdult(d) ? '<span class="nsfw">18+</span>' : '';
    a.innerHTML = `<div class="thumb">${media}</div>
      <div class="info"><div class="nm" title="${name}">${badge}${name}</div>
      <div class="gm">${esc(S.apps[d.appid] || '')}</div>
      <div class="meta"><span class="pts">${(+d.point_cost).toLocaleString()} pts</span>
      <span class="tag" title="${c.animated ? 'Animated' : 'Still'}">${SHORT[cls] || 'Item'}${c.animated ? ' ▶' : ''}</span><span class="dots">${dots}</span></div></div>`;
    const v = a.querySelector('video[data-spf-vid]');
    if (v) {
      vidObs.observe(v);
      a.addEventListener('mouseenter', () => { hoverVid = v; scheduleVideos(); });
      a.addEventListener('mouseleave', () => { if (hoverVid === v) hoverVid = null; scheduleVideos(); });
    }
    return a;
  }

  function esc(s) { return String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])); }
})();
