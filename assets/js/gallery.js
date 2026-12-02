/* ==========================================================================
   gallery.js — photo engine for writtenwithlight.com
   Reads photos.json written by process_photos.py and builds:

   • the homepage hero slideshow
       <section class="hero pg-hero" data-gallery="assets/gallery/">

   • masonry grids (photos drop into the shortest column, so the columns
     stay even and the pattern holds at every screen width)
       <div class="pg-grid" data-gallery="assets/gallery/"
            data-show="featured"      all | featured | bw | colour | newest
            data-limit="9"            optional: how many photos
            data-random="true"        optional: new random selection and order
                                      on every visit, with balanced columns
            data-meta="camera,lens,focal_length,aperture,shutter_speed,iso,date_taken">
                                      optional: which details the lightbox shows

   • filter buttons
       <div class="pg-filters" data-for="grid-id"> <button data-filter="all">…
     (a button is hidden while it would show fewer than data-min photos, default 4)

   • collections: a grid limited to a place and/or a tag
       <div class="pg-grid" data-place="Paris" data-tag="night">   (| = or: "India|Nepal")
     and cover cards for them
       <a class="pg-collection" href="paris.html" data-place="Paris" data-cover="043">

   • a print-enquiry form (<form class="pg-enquiry">, see contact/index.qmd)

   • one shared lightbox: keyboard arrows, Esc, touch swipe, and a details
     bar on the bottom edge of the photo (from photos.json)
   Adapted from the Cinematic Darkroom gallery engine.
   ========================================================================== */
(() => {
  'use strict';

  const $  = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const pad = (n) => String(n).padStart(2, '0');
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.documentElement.classList.add('js');

  /* ---------- data ---------- */
  const cache = {};
  function loadPhotos(base) {
    if (!cache[base]) {
      cache[base] = fetch(`${base}photos.json?v=${Date.now()}`)
        .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
        .then((db) => (db.photos || []).map((p) => ({
          ...p,
          fullUrl: base + p.full.src,
          thumbUrl: base + p.thumb.src,
        })));
    }
    return cache[base];
  }
  const label = (p, i) => p.title || `Photograph ${pad(i + 1)}`;
  // descriptive alt text (search engines and screen readers):
  // "Snowfall on Rue X, Montreal, 2026 — photograph by Praveen Kumar Singh"
  const altText = (p) => {
    const year = (p.date_taken || '').slice(0, 4) || (p.copyright_year ? String(p.copyright_year) : '');
    if (!p.title && !p.location) return [`Photograph № ${p.id}`, year].filter(Boolean).join(', ') + ', by Praveen Kumar Singh';
    return `${[p.title, p.location, year].filter(Boolean).join(', ')} — photograph by Praveen Kumar Singh`;
  };
  // "shop" in photos.json: { "Saatchi Art": "https://…", "Artfinder": { "url": "https://…", "note": "Limited edition of 15" } }
  const shopLinks = (p) => Object.entries(p.shop || {})
    .map(([name, v]) => (typeof v === 'string' ? { name, url: v } : { name, url: v && v.url, note: v && v.note }))
    .filter((s) => s.url && /^https?:\/\//.test(s.url));
  // "© 2025 Praveen Kumar Singh · All rights reserved" (year the photo was taken)
  const OWNER = 'Praveen Kumar Singh';
  const rights = (p) => {
    const year = p.copyright_year || (p.date_taken ? p.date_taken.slice(0, 4) : new Date().getFullYear());
    return `© ${year} ${OWNER} · All rights reserved`;
  };
  const place = (p) => [p.title, p.location, p.date_taken ? p.date_taken.slice(0, 4) : null].filter(Boolean).join(' — ');

  /* ---------- photo details shown in the lightbox ---------- */
  const DEFAULT_META = ['camera', 'lens', 'focal_length', 'aperture', 'shutter_speed', 'iso', 'date_taken'];
  const META = {
    camera:            { label: 'Camera' },
    lens:              { label: 'Lens' },
    focal_length:      { label: 'Focal length' },
    focal_length_35mm: { label: '35 mm equiv.' },
    aperture:          { label: 'Aperture' },
    shutter_speed:     { label: 'Shutter' },
    iso:               { label: 'ISO' },
    date_taken:        { label: 'Taken', format: (v) => {
                           const d = new Date(v);
                           return isNaN(d) ? v : d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
                         } },
    location:          { label: 'Location' },
  };
  const metaFields = (el) => {
    const raw = el && el.dataset.meta;
    return raw ? raw.split(',').map((s) => s.trim()).filter((k) => META[k]) : DEFAULT_META;
  };

  /* ---------- reveal on scroll ---------- */
  const reveal = new IntersectionObserver((entries) => {
    entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('is-visible'); reveal.unobserve(e.target); } });
  }, { threshold: 0.06, rootMargin: '60px 0px' });
  $$('.pg-reveal').forEach((el) => reveal.observe(el));

  /* ---------- lightbox (one for the whole page) ---------- */
  let lb = null, lbList = [], lbIndex = -1, lbToken = 0, lbFields = DEFAULT_META;
  // Photo details are hidden until the visitor asks for them; the choice is remembered.
  const META_KEY = 'pg.lightbox.details';
  let showMeta = false;
  try { showMeta = localStorage.getItem(META_KEY) === '1'; } catch (e) { /* storage blocked: start hidden */ }
  function applyMeta() {
    lb.classList.toggle('show-meta', showMeta);
    const btn = $('.pg-lb-info', lb);
    btn.setAttribute('aria-expanded', String(showMeta));
    const label = showMeta ? 'Hide photo details' : 'Show photo details';
    btn.setAttribute('aria-label', label); btn.title = `${label} (I)`;
  }
  function toggleMeta() {
    if ($('.pg-lb-info', lb).hidden) return;
    showMeta = !showMeta;
    try { localStorage.setItem(META_KEY, showMeta ? '1' : '0'); } catch (e) { /* not remembered */ }
    applyMeta(); fitSoon();
  }
  function buildLightbox() {
    lb = document.createElement('div');
    lb.className = 'pg-lightbox';
    lb.setAttribute('role', 'dialog');
    lb.setAttribute('aria-modal', 'true');
    lb.setAttribute('aria-label', 'Photo viewer');
    lb.innerHTML = `
      <button class="pg-lb-btn pg-lb-close" aria-label="Close">&times;</button>
      <button class="pg-lb-btn pg-lb-prev" aria-label="Previous photo">&#8249;</button>
      <button class="pg-lb-btn pg-lb-next" aria-label="Next photo">&#8250;</button>
      <figure class="pg-lb-stage">
        <span class="pg-lb-ring" aria-hidden="true"></span>
        <div class="pg-lb-frame">
          <img src="" alt="">
          <dl class="pg-lb-meta" id="pg-lb-meta" aria-label="Photo details"></dl>
        </div>
        <figcaption>
          <span class="pg-lb-title"></span><span class="pg-lb-caption"></span>
          <span class="pg-lb-counter"></span>
          <button type="button" class="pg-lb-info" aria-controls="pg-lb-meta" aria-expanded="false" aria-label="Show photo details" title="Show photo details (I)">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M12 11v6M12 7.5v.5"/></svg>
          </button>
          <span class="pg-lb-rights"></span>
        </figcaption>
        <div class="pg-lb-shop" hidden>
          <span class="pg-lb-shop-label">Available as a print</span>
          <span class="pg-lb-shop-links"></span>
        </div>
        <a class="pg-lb-enquire" href="#">Enquire about this photograph</a>
      </figure>`;
    document.body.appendChild(lb);
    $$('img', lb).forEach((im) => { im.draggable = false; });
    $('.pg-lb-close', lb).addEventListener('click', closeLb);
    $('.pg-lb-info', lb).addEventListener('click', (e) => { e.stopPropagation(); toggleMeta(); });
    applyMeta();
    $('.pg-lb-prev', lb).addEventListener('click', (e) => { e.stopPropagation(); step(-1); });
    $('.pg-lb-next', lb).addEventListener('click', (e) => { e.stopPropagation(); step(1); });
    lb.addEventListener('click', (e) => { if (e.target === lb) closeLb(); });
    document.addEventListener('keydown', (e) => {
      if (!lb.classList.contains('is-open')) return;
      if (e.key === 'Escape') closeLb();
      else if (e.key === 'ArrowLeft') step(-1);
      else if (e.key === 'ArrowRight') step(1);
      else if ((e.key === 'i' || e.key === 'I') && !e.ctrlKey && !e.metaKey && !e.altKey) toggleMeta();
    });
    let x0 = null;
    lb.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; }, { passive: true });
    lb.addEventListener('touchend', (e) => {
      if (x0 === null) return;
      const dx = e.changedTouches[0].clientX - x0;
      if (Math.abs(dx) > 48) step(dx > 0 ? -1 : 1);
      x0 = null;
    }, { passive: true });
  }
  function renderMeta(p) {
    const dl = $('.pg-lb-meta', lb);
    dl.innerHTML = '';
    lbFields.forEach((key) => {
      let v = p[key];
      if (v === null || v === undefined || v === '') return;
      if (key === 'iso') v = String(v);
      if (META[key].format) v = META[key].format(v);
      const item = document.createElement('div');
      const dt = document.createElement('dt'); dt.textContent = META[key].label;
      const dd = document.createElement('dd'); dd.textContent = v;
      item.append(dt, dd);
      dl.appendChild(item);
    });
    dl.hidden = !dl.children.length;
    $('.pg-lb-info', lb).hidden = dl.hidden;     // no details for this photo: no button
  }
  function renderShop(p) {
    const box = $('.pg-lb-shop', lb), links = $('.pg-lb-shop-links', lb);
    links.innerHTML = '';
    shopLinks(p).forEach((s) => {
      const a = document.createElement('a');
      a.className = 'pg-lb-shop-link';
      a.href = s.url; a.target = '_blank'; a.rel = 'noopener';
      a.textContent = `${s.name} ↗`;
      if (s.note) { const n = document.createElement('small'); n.textContent = s.note; a.appendChild(n); }
      a.setAttribute('aria-label', `Buy a print of ${p.title || 'this photograph'} on ${s.name} (opens in a new tab)`);
      links.appendChild(a);
    });
    box.hidden = !links.children.length;
    // "Enquire about this photograph" -> contact page with the photo filled in
    const enq = $('.pg-lb-enquire', lb);
    const nav = $('.navbar a[href$="contact/index.html"], .navbar a[href$="contact/"]');
    if (enq && nav) {
      const u = new URL(nav.href, location.href);
      u.search = `?about=licensing&photo=${encodeURIComponent(p.id)}`; u.hash = 'enquiry';
      enq.href = u.href;
      // DIRECT SALES (on hold): was 'Other sizes, framing or licensing? Enquire' / 'Enquire about a print or licence'
      enq.textContent = shopLinks(p).length ? 'Licensing? Enquire' : 'Enquire about licensing';
    } else if (enq) enq.hidden = true;
  }
  function renderLb() {
    const p = lbList[lbIndex], token = ++lbToken, img = $('.pg-lb-frame img', lb);
    img.alt = altText(p);
    $('.pg-lb-title', lb).textContent = p.title || '';
    $('.pg-lb-caption', lb).textContent = [p.caption, p.location].filter(Boolean).join(' · ');
    $('.pg-lb-counter', lb).textContent = `${pad(lbIndex + 1)} / ${pad(lbList.length)}`;
    $('.pg-lb-rights', lb).textContent = rights(p);
    renderMeta(p);
    renderShop(p);
    img.src = p.thumbUrl;                       // instant, already cached
    lb.classList.add('is-loading');
    const full = new Image();
    full.onload = () => { if (token === lbToken) { img.src = p.fullUrl; lb.classList.remove('is-loading'); fitSoon(); } };
    full.onerror = () => { if (token === lbToken) lb.classList.remove('is-loading'); };
    full.src = p.fullUrl;
    [-1, 1].forEach((d) => { const n = lbList[lbIndex + d]; if (n) new Image().src = n.fullUrl; });
    fitSoon();
  }
  function openLb(list, index, fields) {
    if (!lb) buildLightbox();
    lbList = list; lbIndex = index; lbFields = fields || DEFAULT_META;
    renderLb();
    lb.classList.add('is-open');
    fitLb();
    document.body.style.overflow = 'hidden';
    $('.pg-lb-close', lb).focus({ preventScroll: true });
  }
  function closeLb() { lb.classList.remove('is-open'); document.body.style.overflow = ''; }
  // Size the photo so the details, caption, print links and enquiry link all
  // fit on screen, however short the window (14" laptops, landscape phones).
  // Run twice: a smaller photo is narrower, so the details may wrap onto
  // another line and need a little more room.
  function fitLb() {
    if (!lb || !lb.classList.contains('is-open')) return;
    const stage = $('.pg-lb-stage', lb), img = $('.pg-lb-frame img', lb);
    for (let k = 0; k < 2; k++) {
      const rest = stage.getBoundingClientRect().height - img.getBoundingClientRect().height;
      const room = Math.floor(lb.clientHeight - rest - 2 * 16);   // 16 px clear above and below
      img.style.maxHeight = `${Math.max(180, room)}px`;            // very short windows: lightbox scrolls
    }
  }
  const fitSoon = () => requestAnimationFrame(fitLb);
  window.addEventListener('resize', fitSoon);
  function step(d) { lbIndex = (lbIndex + d + lbList.length) % lbList.length; renderLb(); }

  /* ---------- masonry grids ---------- */
  const FILTERS = {
    all: () => true,
    featured: (p) => p.featured,
    bw: (p) => p.black_and_white,
    colour: (p) => !p.black_and_white,
    forsale: (p) => shopLinks(p).length > 0,
    fineart: (p) => Number(p.fine_art) > 0,       // the Fine art prints selection ("fine_art": 1, 2, … in photos.json)
    newest: () => true,                         // every photo, newest first (see byNewest)
  };
  // newest first: most recent "added" date (set by process_photos.py), then the highest number
  const byNewest = (a, b) => {
    const d = String(b.added || '').localeCompare(String(a.added || ''));
    return d || (parseInt(b.id, 10) || 0) - (parseInt(a.id, 10) || 0);
  };
  // data-place / data-tag on an element -> does photo p belong to it?
  const norm = (t) => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  // data-only="fineart" (any FILTERS name) limits it further
  function inScope(el) {
    const places = (el.dataset.place || '').split('|').map(norm).filter(Boolean);
    const tags = (el.dataset.tag || '').split('|').map(norm).filter(Boolean);
    const only = FILTERS[el.dataset.only] || null;
    return (p) => (!places.length || places.some((pl) => norm(p.location).includes(pl)))
      && (!tags.length || tags.some((tg) => (p.tags || []).map(norm).includes(tg)))
      && (!only || only(p));
  }
  // the Fine art prints selection is shown in its chosen order (1, 2, 3 …)
  const byFineArt = (a, b) => Number(a.fine_art) - Number(b.fine_art);
  const ratio = (p) => p.thumb.height / p.thumb.width;
  const shuffle = (a) => {
    const b = a.slice();
    for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; }
    return b;
  };
  function columnCount(grid) {
    const w = grid.clientWidth || grid.parentElement.clientWidth;
    const gap = parseFloat(getComputedStyle(grid).columnGap) || 14;
    const min = parseFloat(getComputedStyle(grid).getPropertyValue('--pg-col-min')) || (w < 768 ? 150 : 300);
    return Math.max(1, Math.floor((w + gap) / (min + gap)));
  }
  // Waterfall placement: each photo goes into the currently shortest column.
  // Returns the column of each photo and how uneven the column bottoms are.
  function waterfall(list, cols, gapRatio) {
    const h = new Array(cols).fill(0), where = [];
    list.forEach((p) => {
      const c = h.indexOf(Math.min(...h));
      where.push(c);
      h[c] += ratio(p) + gapRatio;
    });
    return { where, spread: Math.max(...h) - Math.min(...h) };
  }
  // Random selection with an even pattern: try many random picks/orders,
  // keep the one whose columns end closest to level.
  function balancedRandom(pool, limit, cols, gapRatio, tries = 400) {
    const n = limit ? Math.min(limit, pool.length) : pool.length;
    let best = null;
    for (let t = 0; t < tries; t++) {
      const pick = shuffle(pool).slice(0, n);
      const { spread } = waterfall(pick, cols, gapRatio);
      if (!best || spread < best.spread) best = { pick, spread };
      if (spread < 0.02) break;                 // already level
    }
    return best.pick;
  }
  /* ---- justified rows (data-layout="rows") -------------------------------
     Photos sit in rows of equal height; every row is scaled to the full width,
     so edges line up on both sides and the bottom is straight. The number of
     rows follows from the width and data-row-height (target height in px). */
  const rowsLayout = (grid) => grid.dataset.layout === 'rows';
  function rowTarget(grid) {
    const w = grid.clientWidth || grid.parentElement.clientWidth;
    const h = parseFloat(grid.dataset.rowHeight || '330');
    return w < 768 ? Math.min(h, 190) : w < 1100 ? Math.min(h, 260) : h;
  }
  // split the photos (in order) into k rows whose widths are as even as possible
  function partition(ars, k) {
    const n = ars.length; k = Math.max(1, Math.min(k, n));
    const pre = [0]; ars.forEach((a) => pre.push(pre[pre.length - 1] + a));
    const ideal = pre[n] / k;
    // dp[j][i]: best cost for the first i photos in j rows (squared deviation from the ideal row)
    const dp = Array.from({ length: k + 1 }, () => new Array(n + 1).fill(Infinity));
    const cut = Array.from({ length: k + 1 }, () => new Array(n + 1).fill(0));
    dp[0][0] = 0;
    for (let j = 1; j <= k; j++) for (let i = j; i <= n; i++) for (let m = j - 1; m < i; m++) {
      const c = dp[j - 1][m] + (pre[i] - pre[m] - ideal) ** 2;
      if (c < dp[j][i]) { dp[j][i] = c; cut[j][i] = m; }
    }
    const rows = []; let i = n;
    for (let j = k; j >= 1; j--) { const m = cut[j][i]; rows.unshift([m, i]); i = m; }
    return { rows, cost: dp[k][n] };
  }
  function rowPlan(grid, list) {
    const w = grid.clientWidth || grid.parentElement.clientWidth;
    const gap = parseFloat(getComputedStyle(grid).columnGap) || 14;
    const ars = list.map(ratioWH);
    const total = ars.reduce((a, b) => a + b, 0);
    const k = Math.max(1, Math.round(total * rowTarget(grid) / w));
    return { k, gap, ...partition(ars, k) };
  }
  const ratioWH = (p) => p.thumb.width / p.thumb.height;
  // random pick for a rows grid: keep the order whose rows come out most even
  function rowsRandom(grid, pool, limit, tries = 300) {
    const n = limit ? Math.min(limit, pool.length) : pool.length;
    let best = null;
    for (let t = 0; t < tries; t++) {
      const pick = shuffle(pool).slice(0, n);
      const { cost } = rowPlan(grid, pick);
      if (!best || cost < best.cost) best = { pick, cost };
      if (cost < 0.01) break;
    }
    return best.pick;
  }

  function makeItem(p, i, list, fields) {
    const fig = document.createElement('figure');
    fig.className = 'pg-item';
    fig.tabIndex = 0;
    fig.setAttribute('role', 'button');
    fig.setAttribute('aria-label', `Open ${label(p, i)}`);
    fig.style.aspectRatio = `${p.thumb.width} / ${p.thumb.height}`;
    fig.innerHTML = `<img src="${p.thumbUrl}" alt="" loading="lazy" decoding="async"
        width="${p.thumb.width}" height="${p.thumb.height}">
      <div class="pg-overlay"><span class="pg-num">№ ${p.id}</span>
      ${p.title ? `<span class="pg-name"></span>` : ''}<span class="pg-exp"></span></div>
      ${shopLinks(p).length ? '<span class="pg-sale-tag">Print available</span>' : ''}`;
    $('img', fig).alt = altText(p);
    if (p.title) $('.pg-name', fig).textContent = p.title;
    $('.pg-exp', fig).textContent = [p.aperture, p.shutter_speed, p.iso ? `ISO ${p.iso}` : null].filter(Boolean).join('  ·  ');
    const open = () => openLb(list, i, fields);
    fig.addEventListener('click', open);
    fig.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    return fig;
  }
  function drawRows(grid, list, fields) {
    const { k, rows } = rowPlan(grid, list);
    grid.innerHTML = '';
    grid.dataset.cols = 'rows' + k;
    grid.classList.add('pg-grid--rows');
    rows.forEach(([a, b]) => {
      const row = document.createElement('div'); row.className = 'pg-row';
      for (let i = a; i < b; i++) {
        const fig = makeItem(list[i], i, list, fields);
        fig.style.flex = `${ratioWH(list[i])} 1 0`;      // width ∝ aspect ratio → equal heights
        row.appendChild(fig);
      }
      grid.appendChild(row);
    });
  }

  function drawGrid(grid, list, fields) {
    if (rowsLayout(grid)) { drawRows(grid, list, fields); return; }
    const cols = columnCount(grid);
    const gap = parseFloat(getComputedStyle(grid).columnGap) || 14;
    const colW = (grid.clientWidth - gap * (cols - 1)) / cols;
    const { where } = waterfall(list, cols, gap / colW);
    grid.innerHTML = '';
    grid.dataset.cols = cols;
    const colEls = Array.from({ length: cols }, () => {
      const c = document.createElement('div'); c.className = 'pg-col'; grid.appendChild(c); return c;
    });
    list.forEach((p, i) => { colEls[where[i]].appendChild(makeItem(p, i, list, fields)); });
  }
  async function initGrid(grid) {
    grid.innerHTML = '<p class="pg-status">Loading…</p>';
    let all;
    try { all = await loadPhotos(grid.dataset.gallery || 'assets/gallery/'); }
    catch (err) { console.error('photos.json', err); grid.innerHTML = '<p class="pg-status">The gallery could not be loaded</p>'; return; }
    all = all.filter(inScope(grid));             // collection pages: one place / theme
    const fields = metaFields(grid);
    const limit = parseInt(grid.dataset.limit || '0', 10);
    const random = grid.dataset.random === 'true';
    let filter = grid.dataset.show || 'all';
    const bar = grid.id && $(`.pg-filters[data-for="${grid.id}"]`);
    const wanted = new URLSearchParams(location.search).get('show');   // e.g. gallery/?show=newest
    if (wanted && bar && $(`button[data-filter="${wanted}"]`, bar)) filter = wanted;
    // featured-only grids fall back to all photos if nothing is featured yet
    if (filter === 'featured' && !all.some((p) => p.featured)) filter = 'all';

    let list = [];
    const build = () => {
      let pool = all.filter(FILTERS[filter] || FILTERS.all);
      if (filter === 'newest') pool.sort(byNewest);
      if (filter === 'fineart') pool.sort(byFineArt);
      // a "featured" grid on the home page skips photos already shown in "New work"
      if (filter === 'featured') {
        const shown = new Set($$('.pg-new-item').map((f) => f.dataset.id));
        if (shown.size) pool = pool.filter((p) => !shown.has(p.id));
      }
      const counter = grid.dataset.count && document.getElementById(grid.dataset.count);
      if (!pool.length) {
        if (counter) counter.textContent = '0 photographs';
        grid.innerHTML = '<p class="pg-status">No photographs here yet</p>';
        list = []; return;
      }
      if (random && filter !== 'newest' && rowsLayout(grid)) {
        list = rowsRandom(grid, pool, limit);
      } else if (random && filter !== 'newest') {
        const cols = columnCount(grid);
        const gap = parseFloat(getComputedStyle(grid).columnGap) || 14;
        const colW = (grid.clientWidth - gap * (cols - 1)) / cols;
        list = balancedRandom(pool, limit, cols, gap / colW);
      } else {
        list = limit ? pool.slice(0, limit) : pool;
      }
      if (counter) counter.textContent = `${list.length} photograph${list.length === 1 ? '' : 's'}`;
      drawGrid(grid, list, fields);
    };
    build();

    if (bar) {
      const min = parseInt(bar.dataset.min || '4', 10);
      $$('button', bar).forEach((b) => {     // hide filters that would show (almost) nothing
        const f = b.dataset.filter;
        if (f !== 'all' && all.filter(FILTERS[f] || FILTERS.all).length < min) b.hidden = true;
      });
      $$('button', bar).forEach((b) => {
        b.setAttribute('aria-pressed', String(b.dataset.filter === filter));
        b.addEventListener('click', () => {
          filter = b.dataset.filter;
          $$('button', bar).forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
          build();
        });
      });
    }
    // re-flow when the number of columns changes (keeps the same photos/order)
    let t;
    window.addEventListener('resize', () => {
      clearTimeout(t);
      t = setTimeout(() => {
        const now = rowsLayout(grid) ? 'rows' + rowPlan(grid, list).k : String(columnCount(grid));
        if (list.length && now !== grid.dataset.cols) {
          if (random && !rowsLayout(grid)) build(); else drawGrid(grid, list, fields);
        }
      }, 150);
    });
  }
  $$('.pg-grid').forEach(initGrid);

  /* ---------- home page "New work" row ---------- */
  // <div class="pg-new-row" data-new-days="60"> holding <figure class="pg-new-item"
  // data-id="122" data-added="2026-11-24">, written by scripts/seo_photos.py.
  // Adds the lightbox and shows "New" on photos added within the last N days.
  $$('.pg-new-row').forEach(async (row) => {
    const days = parseInt(row.dataset.newDays || '60', 10);
    const now = Date.now();
    const figs = $$('.pg-new-item', row);
    figs.forEach((fig) => {
      const added = Date.parse(fig.dataset.added || '');
      const badge = $('.pg-new-badge', fig);
      if (badge && added && now - added < days * 864e5) badge.hidden = false;
    });
    let all;
    try { all = await loadPhotos(row.dataset.gallery || 'assets/gallery/'); } catch { return; }
    const byId = new Map(all.map((p) => [p.id, p]));
    const list = figs.map((f) => byId.get(f.dataset.id)).filter(Boolean);
    const fields = metaFields(row);
    figs.forEach((fig) => {
      const i = list.indexOf(byId.get(fig.dataset.id));
      const link = $('.pg-new-link', fig);
      if (i < 0 || !link) return;
      link.setAttribute('role', 'button');
      link.setAttribute('aria-label', `Open ${label(list[i], i)}`);
      link.addEventListener('click', (e) => { e.preventDefault(); openLb(list, i, fields); });
    });
  });

  /* ---------- collection cards: cover photo + count ---------- */
  // <ul class="pg-collections" data-random="true">: places first, then themes,
  // each group in a new order, and a new cover photo (from that collection)
  // on every visit. data-per-row="3": one row of each, showing 3 picked at
  // random when a group has more (e.g. 3 of the 4 themes)
  const usedCovers = new Set();
  $$('.pg-collections[data-random="true"]').forEach((ul) => {
    const items = Array.from(ul.children).filter((li) => !$('.pg-collection[data-pin]', li));   // data-pin: stays first
    const isPlace = (li) => !!$('.pg-collection[data-place]', li);
    const per = parseInt(ul.dataset.perRow || '0', 10);
    [items.filter(isPlace), items.filter((li) => !isPlace(li))].forEach((group) => {
      shuffle(group).forEach((li, i) => {
        ul.appendChild(li);
        if (per && i >= per) li.style.display = 'none';
      });
    });
    $$('.pg-collection:not([data-pin])', ul).forEach((card) => { card.dataset.cover = 'random'; });
  });
  $$('.pg-collection').forEach(async (card) => {
    let all;
    try { all = await loadPhotos(card.dataset.gallery || 'assets/gallery/'); } catch { return; }
    const pool = all.filter(inScope(card));
    const count = $('.pg-collection-count', card);
    if (count) count.textContent = `${pool.length} photograph${pool.length === 1 ? '' : 's'}`;
    const cover = card.dataset.cover === 'random'
      ? (shuffle(pool).find((p) => !usedCovers.has(p.id)) || shuffle(pool)[0])
      : pool.find((p) => p.id === card.dataset.cover) || pool.find((p) => p.featured) || pool[0];
    const img = $('img', card);
    if (cover) usedCovers.add(cover.id);             // no two cards with the same photo
    if (cover && img) {
      img.src = cover.thumbUrl; img.alt = altText(cover);
      img.width = cover.thumb.width; img.height = cover.thumb.height;
    }
    if (!pool.length) card.classList.add('is-empty');
  });

  /* ---------- print-enquiry form (Cloudflare Worker + Resend, or e-mail if not set up) ---------- */
  $$('form.pg-enquiry').forEach(async (form) => {
    const photoField = form.elements.photo;
    const asked = new URLSearchParams(location.search).get('photo');
    if (asked && photoField) {
      photoField.value = `№ ${asked}`;
      try {
        const all = await loadPhotos(form.dataset.gallery || '../assets/gallery/');
        const p = all.find((x) => x.id === asked || x.id === asked.padStart(3, '0'));
        if (p) photoField.value = `№ ${p.id}${p.title ? ' – ' + p.title : ''}`;
      } catch { /* keep the number */ }
      if (form.elements.kind) form.elements.kind.value = 'Print';
    }
    const status = $('.pg-enquiry-status', form);
    const say = (msg, kind) => { if (status) { status.textContent = msg; status.dataset.kind = kind || ''; } };
    const sentFlag = new URLSearchParams(location.search).get('sent');     // back from a no-JavaScript post
    if (sentFlag === '1') say('Thank you, your message has been sent. I will reply by e-mail.', 'ok');
    if (sentFlag === '0') say(`Sorry, the message could not be sent. Please e-mail ${form.dataset.email} instead.`, 'error');
    const widget = $('.cf-turnstile', form);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (form.elements._gotcha && form.elements._gotcha.value) return;      // a bot filled the hidden field
      if (!form.reportValidity()) return;
      const data = new FormData(form);
      const configured = /^https:\/\//.test(form.action || '') && !/YOUR_/.test(form.action)
        && !(widget && /YOUR_/.test(widget.dataset.sitekey || ''));
      if (!configured) {                                                     // fallback: open the visitor's e-mail app
        const to = form.dataset.email;
        const body = ['kind', 'photo', 'message'].map((k) => data.get(k) ? `${k === 'kind' ? 'About' : k[0].toUpperCase() + k.slice(1)}: ${data.get(k)}` : '').filter(Boolean).join('\n\n')
          + `\n\n${data.get('name') || ''}`;
        location.href = `mailto:${to}?subject=${encodeURIComponent('Enquiry: ' + (data.get('kind') || 'Photography'))}&body=${encodeURIComponent(body)}`;
        return;
      }
      const btn = $('button[type="submit"]', form);
      if (btn) btn.disabled = true;
      say('Sending…');
      try {
        const r = await fetch(form.action, { method: 'POST', body: data, headers: { Accept: 'application/json' } });
        const res = await r.json().catch(() => ({}));
        if (r.ok && res.ok) {
          form.reset();
          say('Thank you, your message has been sent. A confirmation is on its way to your inbox.', 'ok');
        } else if (res.error === 'captcha') {
          say('Please wait for the security check below the message to finish, then send again.', 'error');
        } else if (res.error === 'invalid') {
          say('Please check your name, e-mail address and message, then send again.', 'error');
        } else throw new Error(res.detail || res.error || `HTTP ${r.status}`);
      } catch (err) {
        console.warn('Enquiry form:', err && err.message);
        say(`Sorry, the message could not be sent. Please e-mail ${form.dataset.email} instead.`
          + (err && err.message ? ` (Reason: ${err.message})` : ''), 'error');
      } finally {
        if (btn) btn.disabled = false;
        if (widget && window.turnstile) { try { window.turnstile.reset(widget); } catch { /* ignore */ } }   // a token works only once
      }
    });
  });

  /* ---------- hero slideshow ---------- */
  async function initHero(hero) {
    let photos;
    try { photos = await loadPhotos(hero.dataset.gallery || 'assets/gallery/'); } catch { return; } // keep static image
    let slides = photos.filter((p) => p.featured);
    if (!slides.length) return;                     // nothing featured: keep the static hero image
    if (hero.dataset.random === 'true') slides = shuffle(slides);
    const interval = parseInt(hero.dataset.interval || '6500', 10);
    const caption = $('.hero__caption', hero);
    // the photo written into the page (assets/images/hero.jpg): it shows instantly
    // and is the first slide; the featured photos follow with the normal crossfade
    const staticImg = $('img:not(.pg-slide)', hero);
    const staticOk = !!staticImg && !(staticImg.complete && !staticImg.naturalWidth);   // missing file -> skip it
    if (staticOk && reduceMotion) return;           // no slideshow wanted: keep the opening photo
    const imgs = slides.map((p, i) => {
      const img = document.createElement('img');
      img.className = 'pg-slide';
      img.alt = altText(p);
      img.decoding = 'async';
      if (i === 0 && !staticOk) img.fetchPriority = 'high';
      if (i === 0) img.src = p.fullUrl;             // later slides load just before they show
      hero.insertBefore(img, staticImg ? staticImg.nextSibling : hero.firstChild);
      return img;
    });
    const show = (i) => {
      const p = slides[i];
      if (!imgs[i].getAttribute('src')) imgs[i].src = p.fullUrl;
      imgs.forEach((im, k) => im.classList.toggle('is-active', k === i));
      if (staticImg) staticImg.classList.remove('is-active');
      if (caption) {
        caption.classList.add('is-changing');
        setTimeout(() => { caption.textContent = place(p); caption.classList.remove('is-changing'); }, 300);
      }
      const n = (i + 1) % slides.length;           // preload the next one
      if (!imgs[n].getAttribute('src')) imgs[n].src = slides[n].fullUrl;
    };
    let current = -1;
    const advance = () => { current = (current + 1) % slides.length; show(current); };
    const run = () => {                              // show the first featured photo, then rotate
      advance();
      if (slides.length > 1 && !reduceMotion) {
        setInterval(() => { if (!document.hidden) advance(); }, interval);
      }
    };
    const whenReady = (img, fn) => (img.decode ? img.decode().then(fn, fn) : (img.complete ? fn() : (img.onload = img.onerror = fn)));
    if (staticOk) {
      staticImg.classList.add('pg-slide', 'is-active');   // same fade and slow zoom as the other slides
      let started = false;
      const begin = () => { if (!started) { started = true; whenReady(imgs[0], run); } };
      const timer = setTimeout(begin, interval);
      staticImg.addEventListener('error', () => { clearTimeout(timer); begin(); }, { once: true });
    } else {
      whenReady(imgs[0], () => { if (staticImg) staticImg.style.display = 'none'; run(); });
    }
  }
  $$('.pg-hero').forEach(initHero);

  /* ---------- transparent navbar over the full-screen hero ---------- */
  const heroEl = $('.pg-hero');
  if (heroEl) {
    const header = $('#quarto-header');
    const update = () => {
      const navH = header ? header.offsetHeight : 70;
      const over = heroEl.getBoundingClientRect().bottom > navH + 1;
      // keep the solid bar while the phone menu is open
      const menuOpen = !!$('.navbar-collapse.show');
      document.body.classList.toggle('pg-over-hero', over && !menuOpen);
    };
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    document.addEventListener('shown.bs.collapse', update);
    document.addEventListener('hidden.bs.collapse', update);
    update();
  }

  /* image protection: see assets/js/protect.js (loaded on every page) */
})();
