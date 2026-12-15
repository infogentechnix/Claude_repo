/* Social media icons for every page.
   Fills every <ul class="social" data-social> list (the footer, and the "Follow us" card on the
   contact page) from SITE_SETTINGS in js/site-settings.js: one place to set the links.
   WhatsApp shows whenever SITE_SETTINGS.whatsapp holds a number; any other network shows
   once its page address (https://...) is filled in. Empty = icon hidden. */
(() => {
  const S = window.SITE_SETTINGS || {};
  const NS = 'http://www.w3.org/2000/svg';
  const WA_PATH = 'M17.5 14.4c-.3-.1-1.8-.9-2-1-.3-.1-.5-.1-.7.1-.2.3-.8 1-.9 1.2-.2.2-.3.2-.6.1-.3-.1-1.3-.5-2.4-1.5-.9-.8-1.5-1.8-1.7-2.1-.2-.3 0-.5.1-.6l.4-.5c.2-.2.2-.3.3-.5.1-.2 0-.4 0-.5l-.9-2.2c-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.5s1.1 2.9 1.2 3.1c.1.2 2.1 3.2 5.1 4.5.7.3 1.3.5 1.7.6.7.2 1.4.2 1.9.1.6-.1 1.8-.7 2-1.4.2-.7.2-1.3.2-1.4-.1-.2-.3-.3-.6-.4ZM12 21.8c-1.8 0-3.5-.5-5-1.4l-.4-.2-3.7 1 1-3.6-.2-.4A9.8 9.8 0 1 1 12 21.8Zm0-21.6A11.8 11.8 0 0 0 1.9 18L.2 24l6.2-1.6A11.8 11.8 0 1 0 12 .2Z';
  // Display order
  const LABELS = { whatsapp: 'WhatsApp', youtube: 'YouTube', facebook: 'Facebook', instagram: 'Instagram', linkedin: 'LinkedIn', x: 'X (Twitter)', tiktok: 'TikTok' };

  const entries = [];
  const num = String(S.whatsapp || '').replace(/\D/g, '');
  Object.keys(LABELS).forEach(k => {
    if (k === 'whatsapp') {
      if (/^\d{8,15}$/.test(num)) entries.push([k, 'https://wa.me/' + num + '?text=' + encodeURIComponent((S.whatsappMessage || "Hi Infogentechnix, I'd like to ask about ") + 'your services.')]);
      return;
    }
    const url = (S.social || {})[k] || '';
    if (/^https:\/\/[^\s"'<>]+$/.test(url)) entries.push([k, url]);
  });

  function icon(k) {
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('aria-hidden', 'true');
    if (k === 'whatsapp') {
      svg.setAttribute('viewBox', '0 0 24 24');
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('fill', 'currentColor'); p.setAttribute('d', WA_PATH);
      svg.appendChild(p);
    } else {
      const use = document.createElementNS(NS, 'use');
      use.setAttribute('href', '#i-' + k);
      svg.appendChild(use);
    }
    return svg;
  }

  function render(list) {
    if (!list || list.dataset.rendered) return;
    list.dataset.rendered = '1';
    entries.forEach(([k, url]) => {
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
      a.title = LABELS[k];
      a.dataset.net = k;
      a.dataset.cta = 'social-' + k;
      a.setAttribute('aria-label', (k === 'whatsapp' ? 'Chat with Infogentechnix on WhatsApp' : 'Infogentechnix on ' + LABELS[k]) + ' (opens in a new tab)');
      a.appendChild(icon(k));
      li.appendChild(a); list.appendChild(li);
    });
    if (entries.length) list.hidden = false;
    // A "Follow us" block around the list stays hidden until there is something in it
    const wrap = list.closest('[data-social-wrap]');
    if (wrap && entries.length) wrap.hidden = false;
  }

  // Each icon takes its network's colour on hover / keyboard focus
  const css = document.createElement('style');
  css.textContent = '.social a[data-net]:hover,.social a[data-net]:focus-visible{color:#fff}' +
    '.social a[data-net=whatsapp]:hover,.social a[data-net=whatsapp]:focus-visible{background:#25d366;border-color:#25d366;color:#05210f}' +
    '.social a[data-net=youtube]:hover,.social a[data-net=youtube]:focus-visible{background:#ff0033;border-color:#ff0033}' +
    '.social a[data-net=facebook]:hover,.social a[data-net=facebook]:focus-visible{background:#1877f2;border-color:#1877f2}' +
    '.social a[data-net=instagram]:hover,.social a[data-net=instagram]:focus-visible{background:#d62976;border-color:#d62976}' +
    '.social a[data-net=linkedin]:hover,.social a[data-net=linkedin]:focus-visible{background:#0a66c2;border-color:#0a66c2}' +
    '.social a[data-net=x]:hover,.social a[data-net=x]:focus-visible,.social a[data-net=tiktok]:hover,.social a[data-net=tiktok]:focus-visible{background:#000;border-color:#555}' +
    '.social svg{width:20px;height:20px}';
  document.head.appendChild(css);

  window.SOCIAL_ENTRIES = entries;
  window.SOCIAL_LABELS = LABELS;
  const run = () => document.querySelectorAll('ul.social[data-social], #social').forEach(render);
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', run) : run();
})();
