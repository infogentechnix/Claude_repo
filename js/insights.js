/* Renders success stories and shorts on insights.html from data/insights.json.
   All text is inserted with textContent, never as HTML. */
(() => {
  const preview = new URLSearchParams(location.search).has('preview');
  const NS = 'http://www.w3.org/2000/svg';
  const YT_ID = /^[A-Za-z0-9_-]{11}$/;
  const IG_URL = /^https:\/\/(www\.)?instagram\.com\/(reel|reels|p)\/[A-Za-z0-9_-]+\/?/;
  const LOCAL_IMG = /^assets\/[A-Za-z0-9_\/.-]+\.(png|jpe?g|webp|avif)$/i;

  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const icon = (id, cls) => {
    const s = document.createElementNS(NS, 'svg'); s.setAttribute('aria-hidden', 'true');
    if (cls) s.setAttribute('class', cls);
    const u = document.createElementNS(NS, 'use'); u.setAttribute('href', '#' + id);
    s.appendChild(u); return s;
  };
  const str = v => (typeof v === 'string' ? v.trim() : '');

  const shortReady = s => s.platform === 'youtube' ? YT_ID.test(str(s.id))
    : s.platform === 'instagram' ? IG_URL.test(str(s.url)) : false;
  const visible = (item, ready) => preview || (item.published === true && ready);

  function renderStories(stories, root) {
    const items = stories.filter(s => visible(s, !!str(s.title)));
    if (!items.length) return false;
    const grid = el('div', 'stories');
    items.forEach((s, i) => {
      const ph = s.placeholder || s.published !== true;
      const card = el('article', 'story reveal' + (i % 3 ? ' d' + (i % 3) : '') + (ph ? ' is-placeholder' : ''));
      if (ph) card.appendChild(el('span', 'ph-badge', 'PLACEHOLDER'));
      if (Array.isArray(s.services) && s.services.length) {
        const sv = el('div', 'services');
        s.services.forEach(x => sv.appendChild(el('span', 'chip', str(x))));
        card.appendChild(sv);
      }
      card.appendChild(el('h3', null, str(s.title)));
      const who = [str(s.client), str(s.industry), str(s.location)].filter(Boolean).join(' · ');
      if (who) card.appendChild(el('p', 'who', who));
      const dl = el('dl');
      [['Challenge', s.challenge], ['What we did', s.solution]].forEach(([k, v]) => {
        if (!str(v)) return;
        const d = el('div'); d.appendChild(el('dt', null, k)); d.appendChild(el('dd', null, str(v))); dl.appendChild(d);
      });
      card.appendChild(dl);
      if (Array.isArray(s.results) && s.results.length) {
        const ul = el('ul', 'results');
        s.results.forEach(r => { const li = el('li'); li.appendChild(icon('i-check')); li.appendChild(el('span', null, str(r))); ul.appendChild(li); });
        card.appendChild(ul);
      }
      if (s.quote && str(s.quote.text)) {
        const bq = el('blockquote');
        bq.appendChild(el('p', null, '“' + str(s.quote.text) + '”'));
        const by = [str(s.quote.name), str(s.quote.role)].filter(Boolean).join(', ');
        if (by) bq.appendChild(el('footer', null, by));
        card.appendChild(bq);
      }
      grid.appendChild(card);
    });
    root.replaceChildren(grid);
    return true;
  }

  function loadYouTube(frame, id, title) {
    const f = document.createElement('iframe');
    f.src = 'https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1&rel=0&playsinline=1';
    f.title = title || 'YouTube short';
    f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
    f.referrerPolicy = 'strict-origin-when-cross-origin';
    f.loading = 'lazy';
    frame.replaceChildren(f);
    f.focus();
  }

  function renderShorts(shorts, root) {
    const items = shorts.filter(s => visible(s, shortReady(s)));
    if (!items.length) return false;
    const grid = el('div', 'shorts');
    items.forEach((s, i) => {
      const ready = shortReady(s);
      const card = el('article', 'short reveal' + (i % 4 ? ' d' + (i % 4) : ''));
      const frame = el('div', 'short-frame thumb ' + (s.platform === 'instagram' ? 't-magenta' : 't-violet'));
      const title = str(s.title) || 'Short video';
      const src = el('span', 'src');
      src.appendChild(icon(s.platform === 'instagram' ? 'i-instagram' : 'i-youtube'));
      src.appendChild(document.createTextNode(s.platform === 'instagram' ? 'Instagram' : 'YouTube'));

      if (s.platform === 'youtube' && ready) {
        const id = str(s.id);
        const img = el('img'); img.src = 'https://i.ytimg.com/vi/' + id + '/hqdefault.jpg'; img.alt = ''; img.loading = 'lazy';
        const btn = el('button', 'play'); btn.type = 'button';
        btn.setAttribute('aria-label', 'Play video: ' + title + ' (loads YouTube)');
        const b = el('span'); b.appendChild(icon('i-play')); btn.appendChild(b);
        btn.addEventListener('click', () => loadYouTube(frame, id, title));
        frame.append(img, src, btn);
      } else if (s.platform === 'instagram' && ready) {
        const a = el('a', 'play'); a.href = str(s.url); a.target = '_blank'; a.rel = 'noopener noreferrer';
        a.setAttribute('aria-label', 'Watch on Instagram: ' + title + ' (opens in a new tab)');
        if (LOCAL_IMG.test(str(s.thumbnail))) { const img = el('img'); img.src = str(s.thumbnail); img.alt = ''; img.loading = 'lazy'; frame.appendChild(img); }
        else { const g = el('span', 'glyph'); g.appendChild(icon('i-instagram')); frame.appendChild(g); }
        const b = el('span'); b.appendChild(icon('i-play')); a.appendChild(b);
        frame.append(src, a);
      } else {
        const g = el('span', 'glyph'); g.appendChild(icon(s.platform === 'instagram' ? 'i-instagram' : 'i-youtube'));
        frame.append(g, src, el('span', 'ph-badge', 'PLACEHOLDER'));
      }
      card.appendChild(frame);
      card.appendChild(el('h3', null, title));
      if (str(s.date)) card.appendChild(el('p', null, str(s.date)));
      grid.appendChild(card);
    });
    root.replaceChildren(grid);
    return true;
  }

  function renderFollow(root) {
    const entries = (window.SOCIAL_ENTRIES || []).filter(([k]) => ['youtube', 'instagram', 'tiktok', 'facebook'].includes(k));
    if (!root || !entries.length) return;
    entries.forEach(([k, url]) => {
      const a = el('a', 'btn btn-ghost btn-sm'); a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
      a.dataset.cta = 'follow-' + k;
      a.appendChild(icon('i-' + k));
      a.appendChild(document.createTextNode((window.SOCIAL_LABELS || {})[k] || k));
      root.appendChild(a);
    });
    root.hidden = false;
  }

  renderFollow(document.getElementById('follow'));
  if (preview) document.querySelectorAll('[data-preview-note]').forEach(n => { n.hidden = false; });

  fetch('data/insights.json', { cache: 'no-cache' })
    .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then(data => {
      const sRoot = document.getElementById('stories-list');
      const vRoot = document.getElementById('shorts-list');
      if (renderStories(Array.isArray(data.stories) ? data.stories : [], sRoot)) window.observeReveal && window.observeReveal(sRoot);
      if (renderShorts(Array.isArray(data.shorts) ? data.shorts : [], vRoot)) window.observeReveal && window.observeReveal(vRoot);
    })
    .catch(err => { console.warn('Insights data could not be loaded:', err.message); });
})();
