/* Renders gallery.html. Entries come from the upload page (/gallery-admin, served by /api/gallery)
   plus js/gallery-data.js; the example entries there show only while nothing has been uploaded. */
(() => {
  'use strict';
  const local = window.GALLERY || { categories: {}, entries: [] };

  const load = async () => {
    if (location.protocol === 'file:') return [];
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4000);
    try {
      const r = await fetch('/api/gallery', { signal: ctrl.signal, headers: { Accept: 'application/json' } });
      const d = r.ok ? await r.json() : null;
      return d && Array.isArray(d.entries) ? d.entries : [];
    } catch (_) {
      return [];
    } finally {
      clearTimeout(timer);
    }
  };

  load().then(uploaded => {
    const own = (local.entries || []).filter(e => e && !e.placeholder);
    const entries = uploaded.length || own.length ? [...uploaded, ...own] : (local.entries || []);
    start({ categories: local.categories, entries });
  });

  function start(data) {
    const CATS = data.categories || {};
    const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
    const UNDATED = 'Date to come';
    const $ = id => document.getElementById(id);
    const NS = 'http://www.w3.org/2000/svg';

    // Only photos on this site (relative paths, no scheme) or in its Vercel Blob store.
    const BLOB = /^https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com\/gallery\/photos\/[\w\-./]+\.(jpe?g|webp)$/i;
    const safeSrc = s => typeof s === 'string' && (BLOB.test(s.trim()) ||
      /^(?!\/\/)(?![a-z][a-z0-9+.-]*:)[\w\-./%]+\.(jpe?g|png|webp|avif|gif|svg)$/i.test(s.trim()));
    const str = v => (typeof v === 'string' ? v.trim() : '');

    const parseDate = d => {
      const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(str(d));
      if (!m) return null;
      const y = +m[1], mo = m[2] ? +m[2] : 0, da = m[3] ? +m[3] : 0;
      if (mo > 12 || da > 31 || (m[2] && !mo) || (m[3] && !da)) return null;
      return { y, m: mo, d: da, key: str(d), n: y * 10000 + mo * 100 + da };
    };
    const fmtDate = p => !p ? UNDATED : p.d ? `${p.d} ${MONTHS[p.m - 1]} ${p.y}` : p.m ? `${MONTHS[p.m - 1]} ${p.y}` : String(p.y);

    const entries = (Array.isArray(data.entries) ? data.entries : []).map((e, i) => {
      const date = parseDate(e && e.date);
      const photos = (Array.isArray(e && e.photos) ? e.photos : []).filter(p => p && safeSrc(p.src)).map(p => ({
        src: p.src.trim(), alt: str(p.alt), caption: str(p.caption),
        width: +p.width > 0 ? +p.width : 1600, height: +p.height > 0 ? +p.height : 1000
      }));
      return {
        i, date, year: date ? String(date.y) : UNDATED,
        title: str(e && e.title) || 'Untitled', summary: str(e && e.summary), location: str(e && e.location),
        category: CATS[e && e.category] ? e.category : '', placeholder: !!(e && e.placeholder), photos
      };
    }).filter(e => e.photos.length);

    const state = { cat: 'all', year: 'all', newest: true };
    let visiblePhotos = [];

    const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
    const icon = id => { const s = document.createElementNS(NS, 'svg'); s.setAttribute('aria-hidden', 'true'); const u = document.createElementNS(NS, 'use'); u.setAttribute('href', '#i-' + id); s.appendChild(u); return s; };

    // ---------- Filters ----------
    const chip = (label, group, value) => {
      const b = el('button', 'chip', label);
      b.type = 'button'; b.dataset.group = group; b.dataset.value = value;
      b.setAttribute('aria-pressed', String(state[group] === value));
      return b;
    };
    const usedCats = Object.keys(CATS).filter(k => entries.some(e => e.category === k));
    const catBox = $('cat-chips');
    catBox.appendChild(chip('All', 'cat', 'all'));
    usedCats.forEach(k => catBox.appendChild(chip(CATS[k], 'cat', k)));

    const cmp = (a, b) => {
      // Undated entries always go last; ties keep the order they have in the data file.
      if (!a.date || !b.date) return (!a.date) - (!b.date) || a.i - b.i;
      const d = a.date.n - b.date.n;
      return (state.newest ? -d : d) || a.i - b.i;
    };
    const yearBox = $('year-chips');
    const renderYearChips = () => {
      const years = [...new Set(entries.slice().sort(cmp).map(e => e.year))];
      yearBox.replaceChildren(chip('All years', 'year', 'all'), ...years.map(y => chip(y, 'year', y)));
    };

    document.querySelector('.g-tools').addEventListener('click', ev => {
      const b = ev.target.closest('.chip[data-group]');
      if (!b) return;
      state[b.dataset.group] = b.dataset.value;
      b.parentElement.querySelectorAll('.chip').forEach(c => c.setAttribute('aria-pressed', String(c === b)));
      render();
    });
    const orderBtn = $('g-order');
    orderBtn.addEventListener('click', () => {
      state.newest = !state.newest;
      orderBtn.textContent = state.newest ? 'Newest first' : 'Oldest first';
      orderBtn.setAttribute('aria-pressed', String(!state.newest));
      renderYearChips(); render();
    });
    $('g-reset').addEventListener('click', () => {
      state.cat = 'all'; state.year = 'all';
      document.querySelectorAll('.chip[data-group]').forEach(c => c.setAttribute('aria-pressed', String(c.dataset.value === 'all')));
      render();
    });

    // ---------- Timeline ----------
    const tl = $('timeline');
    function render() {
      const list = entries.filter(e => (state.cat === 'all' || e.category === state.cat) && (state.year === 'all' || e.year === state.year)).sort(cmp);
      visiblePhotos = [];
      const groups = new Map();
      list.forEach(e => { if (!groups.has(e.year)) groups.set(e.year, []); groups.get(e.year).push(e); });

      const frag = document.createDocumentFragment();
      groups.forEach((evs, year) => {
        const li = el('li', 'tl-year');
        const h = el('h2', null, year); h.id = 'y-' + year.replace(/\W+/g, '-').toLowerCase();
        li.appendChild(h);
        const ol = el('ol', 'tl-events');
        evs.forEach(e => {
          const item = el('li', 'tl-event');
          const art = el('article', 'ev');
          const head = el('div', 'ev-head');
          const time = el(e.date ? 'time' : 'span', 'ev-date', fmtDate(e.date));
          if (e.date) time.setAttribute('datetime', e.date.key);
          head.appendChild(time);
          if (e.category) head.appendChild(el('span', 'ev-tag', CATS[e.category]));
          if (e.placeholder) head.appendChild(el('span', 'ev-tag demo', 'Example'));
          if (e.location) { const l = el('span', 'ev-loc'); l.append(icon('pin'), e.location); head.appendChild(l); }
          art.append(head, el('h3', null, e.title));
          if (e.summary) art.appendChild(el('p', null, e.summary));
          const grid = el('div', 'ev-photos' + (e.photos.length === 1 ? ' one' : ''));
          e.photos.forEach((p, n) => {
            const idx = visiblePhotos.push({ ...p, entry: e }) - 1;
            const b = el('button', 'ph'); b.type = 'button'; b.dataset.idx = idx;
            b.setAttribute('aria-label', `Open photo ${n + 1} of ${e.photos.length}: ${p.alt || e.title}`);
            const img = el('img'); img.src = p.src; img.alt = ''; img.loading = 'lazy'; img.decoding = 'async';
            img.width = p.width; img.height = p.height;
            b.appendChild(img); grid.appendChild(b);
          });
          art.appendChild(grid); item.appendChild(art); ol.appendChild(item);
        });
        li.appendChild(ol); frag.appendChild(li);
      });
      tl.replaceChildren(frag);
      const nPhotos = visiblePhotos.length;
      $('g-count').textContent = list.length ? `${list.length} ${list.length === 1 ? 'event' : 'events'}, ${nPhotos} ${nPhotos === 1 ? 'photo' : 'photos'}` : 'No matches';
      $('g-empty').hidden = list.length > 0 || entries.length === 0;
    }
    tl.addEventListener('click', ev => { const b = ev.target.closest('.ph'); if (b) openLb(+b.dataset.idx); });

    // ---------- Lightbox ----------
    const lb = $('lb'), lbImg = $('lb-img'), prev = $('lb-prev'), next = $('lb-next');
    let cur = 0;
    const show = i => {
      if (!visiblePhotos.length) return;
      cur = (i + visiblePhotos.length) % visiblePhotos.length;
      const p = visiblePhotos[cur], e = p.entry;
      lbImg.src = p.src; lbImg.alt = p.alt || e.title; lbImg.width = p.width; lbImg.height = p.height;
      $('lb-title').textContent = e.title;
      $('lb-cap').textContent = p.caption;
      $('lb-cap').hidden = !p.caption;
      $('lb-meta').textContent = [fmtDate(e.date), CATS[e.category], e.location].filter(Boolean).join(' · ');
      $('lb-count').textContent = `${cur + 1} / ${visiblePhotos.length}`;
      const many = visiblePhotos.length > 1;
      prev.disabled = next.disabled = !many;
      // Warm up the neighbours so next/previous feel instant.
      if (many) [cur + 1, cur - 1].forEach(j => { const q = visiblePhotos[(j + visiblePhotos.length) % visiblePhotos.length]; new Image().src = q.src; });
    };
    function openLb(i) {
      show(i);
      document.documentElement.classList.add('lb-open');
      if (typeof lb.showModal === 'function') lb.showModal(); else lb.setAttribute('open', '');
      $('lb-close').focus();
    }
    const opener = { el: null };
    tl.addEventListener('click', ev => { const b = ev.target.closest('.ph'); if (b) opener.el = b; }, true);
    lb.addEventListener('close', () => {
      document.documentElement.classList.remove('lb-open');
      lbImg.removeAttribute('src');
      if (opener.el && document.contains(opener.el)) opener.el.focus();
    });
    $('lb-close').addEventListener('click', () => lb.close());
    prev.addEventListener('click', () => show(cur - 1));
    next.addEventListener('click', () => show(cur + 1));
    lb.addEventListener('click', ev => { if (ev.target === lb) lb.close(); });
    lb.addEventListener('keydown', ev => {
      if (ev.key === 'ArrowRight') { ev.preventDefault(); show(cur + 1); }
      else if (ev.key === 'ArrowLeft') { ev.preventDefault(); show(cur - 1); }
      else if (ev.key === 'Home') { ev.preventDefault(); show(0); }
      else if (ev.key === 'End') { ev.preventDefault(); show(visiblePhotos.length - 1); }
    });
    // Swipe left/right on touch screens.
    let sx = null;
    $('lb-stage').addEventListener('pointerdown', ev => { if (ev.pointerType !== 'mouse') sx = ev.clientX; });
    $('lb-stage').addEventListener('pointerup', ev => {
      if (sx == null) return;
      const dx = ev.clientX - sx; sx = null;
      if (Math.abs(dx) > 50) show(cur + (dx < 0 ? 1 : -1));
    });

    // ---------- Start ----------
    $('g-note').hidden = !entries.some(e => e.placeholder);
    if (!entries.length) {
      document.querySelector('.g-tools').hidden = true;
      tl.replaceChildren(el('li', 'g-empty', 'Photos are coming soon.'));
      return;
    }
    renderYearChips();
    render();
  }
})();
