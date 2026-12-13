/* Green "Chat on WhatsApp" button on every page.
   Number and greeting come from SITE_SETTINGS.whatsapp / whatsappMessage (js/site-settings.js;
   the homepage has its own SITE_SETTINGS in index.html). */
(() => {
  const S = window.SITE_SETTINGS || {};
  const num = String(S.whatsapp || '61410824546').replace(/\D/g, '');
  if (!/^\d{8,15}$/.test(num)) return;
  const msg = S.whatsappMessage || "Hi Infogentechnix, I'd like to ask about ";
  const page = document.title.split('|')[0].split(' - ')[0].trim();
  const href = 'https://wa.me/' + num + '?text=' + encodeURIComponent(msg + (page ? page.toLowerCase() : 'your services') + '.');

  const css = document.createElement('style');
  css.textContent = '.wa-fab{position:fixed;right:20px;bottom:20px;z-index:60;display:flex;align-items:center;gap:10px;padding:0 18px 0 14px;height:54px;border-radius:999px;background:#25d366;color:#05210f;font:600 15px/1 Inter,system-ui,sans-serif;box-shadow:0 12px 30px -8px rgba(37,211,102,.6);text-decoration:none;transition:transform .2s,box-shadow .2s}.wa-fab:hover{transform:translateY(-2px);box-shadow:0 18px 40px -8px rgba(37,211,102,.75)}.wa-fab:focus-visible{outline:3px solid #22d3ee;outline-offset:3px}.wa-fab svg{width:26px;height:26px;flex:none}@media (max-width:600px){.wa-fab{width:56px;height:56px;padding:0;justify-content:center;right:16px;bottom:16px}.wa-fab span{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}}@media print{.wa-fab{display:none}}';
  document.head.appendChild(css);

  const a = document.createElement('a');
  a.className = 'wa-fab'; a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer';
  a.dataset.cta = 'whatsapp';
  a.setAttribute('aria-label', 'Chat with Infogentechnix on WhatsApp (opens in a new tab)');
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg'); svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(NS, 'path'); p.setAttribute('fill', 'currentColor');
  p.setAttribute('d', 'M17.5 14.4c-.3-.1-1.8-.9-2-1-.3-.1-.5-.1-.7.1-.2.3-.8 1-.9 1.2-.2.2-.3.2-.6.1-.3-.1-1.3-.5-2.4-1.5-.9-.8-1.5-1.8-1.7-2.1-.2-.3 0-.5.1-.6l.4-.5c.2-.2.2-.3.3-.5.1-.2 0-.4 0-.5l-.9-2.2c-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.5s1.1 2.9 1.2 3.1c.1.2 2.1 3.2 5.1 4.5.7.3 1.3.5 1.7.6.7.2 1.4.2 1.9.1.6-.1 1.8-.7 2-1.4.2-.7.2-1.3.2-1.4-.1-.2-.3-.3-.6-.4ZM12 21.8c-1.8 0-3.5-.5-5-1.4l-.4-.2-3.7 1 1-3.6-.2-.4A9.8 9.8 0 1 1 12 21.8Zm0-21.6A11.8 11.8 0 0 0 1.9 18L.2 24l6.2-1.6A11.8 11.8 0 1 0 12 .2Z');
  svg.appendChild(p); a.appendChild(svg);
  const t = document.createElement('span'); t.textContent = 'Chat on WhatsApp'; a.appendChild(t);
  const add = () => document.body.appendChild(a);
  document.body ? add() : document.addEventListener('DOMContentLoaded', add);
})();
