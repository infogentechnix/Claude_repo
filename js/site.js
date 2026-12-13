/* Shared behaviour for the dark-theme pages (insights.html and blog-*.html):
   sticky nav, mobile menu, reveal on scroll, social icons, analytics, motion toggle.
   Social links and the GA4 ID come from js/site-settings.js. */
(() => {
  const S = window.SITE_SETTINGS || {};

  // Social icons in the footer (hidden until at least one https URL is set)
  const labels = { youtube: 'YouTube', instagram: 'Instagram', facebook: 'Facebook', linkedin: 'LinkedIn', x: 'X (Twitter)', tiktok: 'TikTok' };
  const NS = 'http://www.w3.org/2000/svg';
  const socialEntries = Object.entries(S.social || {}).filter(([k, url]) => labels[k] && /^https:\/\//.test(url || ''));
  window.SOCIAL_ENTRIES = socialEntries;
  window.SOCIAL_LABELS = labels;
  const list = document.getElementById('social');
  if (list) {
    socialEntries.forEach(([k, url]) => {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
      a.setAttribute('aria-label', 'Infogentechnix on ' + labels[k] + ' (opens in a new tab)');
      a.dataset.cta = 'social-' + k;
      const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('aria-hidden', 'true');
      const use = document.createElementNS(NS, 'use'); use.setAttribute('href', '#i-' + k);
      svg.appendChild(use); a.appendChild(svg); li.appendChild(a); list.appendChild(li);
    });
    if (socialEntries.length) list.hidden = false;
  }

  // Analytics (loads only when an ID is set)
  if (/^G-[A-Z0-9]+$/.test(S.ga4Id || '')) {
    const s = document.createElement('script');
    s.async = true; s.src = 'https://www.googletagmanager.com/gtag/js?id=' + S.ga4Id;
    document.head.appendChild(s);
    window.dataLayer = window.dataLayer || [];
    window.gtag = function () { window.dataLayer.push(arguments); };
    window.gtag('js', new Date()); window.gtag('config', S.ga4Id);
  }
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-cta]');
    if (el && window.gtag) window.gtag('event', 'cta_click', { cta: el.dataset.cta, link_url: el.href });
  });

  const yr = document.getElementById('yr');
  if (yr) yr.textContent = new Date().getFullYear();

  // Pause / resume animations
  const btn = document.getElementById('motion-toggle');
  if (btn) {
    const setPaused = p => {
      document.documentElement.classList.toggle('paused', p);
      btn.setAttribute('aria-pressed', String(p));
      btn.textContent = p ? 'Play animations' : 'Pause animations';
      window.__motionPaused = p;
      try { localStorage.setItem('motionPaused', p ? '1' : '0'); } catch (_) {}
    };
    let saved = null; try { saved = localStorage.getItem('motionPaused'); } catch (_) {}
    if (saved === '1') setPaused(true);
    btn.addEventListener('click', () => setPaused(!window.__motionPaused));
  }

  // Sticky nav background + mobile menu
  const nav = document.getElementById('nav');
  const onScroll = () => nav.classList.toggle('scrolled', window.scrollY > 10);
  onScroll(); window.addEventListener('scroll', onScroll, { passive: true });
  const menuBtn = document.getElementById('menu-btn');
  menuBtn.addEventListener('click', () => {
    const open = nav.classList.toggle('open');
    menuBtn.setAttribute('aria-expanded', String(open));
    menuBtn.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && nav.classList.contains('open')) { menuBtn.click(); menuBtn.focus(); } });

  // Reveal on scroll (also used for content rendered later)
  const io = 'IntersectionObserver' in window ? new IntersectionObserver(entries => entries.forEach(en => {
    if (en.isIntersecting) { en.target.classList.add('in'); io.unobserve(en.target); }
  }), { threshold: 0.12, rootMargin: '0px 0px -40px 0px' }) : null;
  window.observeReveal = root => (root || document).querySelectorAll('.reveal:not(.in)').forEach(el => io ? io.observe(el) : el.classList.add('in'));
  window.observeReveal();
})();
