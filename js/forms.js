/* Shared form sender for every form on the site (contact, partner enquiry, ...).
 *
 * The site has no server, so form data goes to a form service.
 * Set ONE of these up, then paste the values below:
 *
 *   FormSubmit (in use now, free, no sign-up): see endpoint below.
 *
 *   Web3Forms (free: 250 submissions a month, emails go to the address you sign up with)
 *     1. Go to https://web3forms.com and enter info@infogentechnix.com to get an access key.
 *     2. endpoint: 'https://api.web3forms.com/submit', accessKey: '<the key>'
 *
 *   Formspree (free: 50 submissions a month per form)
 *     1. Create a form at https://formspree.io and copy its endpoint.
 *     2. endpoint: 'https://formspree.io/f/<form id>', accessKey: ''
 *
 * While endpoint is '', a submitted form opens the visitor's email app with the
 * enquiry filled in and addressed to FORM_SETTINGS.fallbackEmail, so nothing is lost.
 * If you use another service, add its host to connect-src in vercel.json.
 */
window.FORM_SETTINGS = {
  // FormSubmit (free, no account): emails every enquiry to the address in the URL.
  // The FIRST enquiry sends a one-time "Activate form" email to that inbox: click it,
  // then later enquiries arrive straight away. To change the inbox, change the address below.
  endpoint: 'https://formsubmit.co/ajax/info@infogentechnix.com',
  accessKey: '',
  fallbackEmail: 'info@infogentechnix.com'
};

(() => {
  const S = window.FORM_SETTINGS;
  const MAX_FIELD = 4000;

  // Turn the form into a plain object. Repeated names (checkboxes) are joined with ", ".
  function collect(form) {
    const data = {};
    new FormData(form).forEach((value, key) => {
      if (typeof value !== 'string') return; // files are not supported by this sender
      const v = value.trim().slice(0, MAX_FIELD);
      if (!v) return;
      data[key] = data[key] ? data[key] + ', ' + v : v;
    });
    return data;
  }

  function asText(data) {
    return Object.entries(data)
      .filter(([k]) => !k.startsWith('_') && k !== 'botcheck' && k !== 'access_key')
      .map(([k, v]) => k.replace(/_/g, ' ') + ': ' + v)
      .join('\n');
  }

  function setStatus(el, kind, msg) {
    if (!el) return;
    el.textContent = msg;
    el.dataset.kind = kind;
    el.hidden = false;
  }

  async function send(form, opts) {
    const data = collect(form);
    if (data.botcheck) return { ok: true }; // honeypot filled in: quietly drop it
    delete data.botcheck;
    const topic = opts.subjectField && data[opts.subjectField] ? ': ' + data[opts.subjectField] : '';
    const subject = (opts.subject || 'Website enquiry') + topic + (data.company ? ' from ' + data.company : data.name ? ' from ' + data.name : '');

    if (!/^https:\/\//.test(S.endpoint || '')) {
      let body = asText(data);
      if (body.length > 1200) body = body.slice(0, 1200) + '\n…'; // some email apps reject very long mailto links
      window.location.href = 'mailto:' + S.fallbackEmail + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
      return { ok: true, viaEmail: true };
    }

    const payload = Object.assign({}, data, { subject, from_name: 'Infogentechnix website', form: opts.formName || form.id || 'form' });
    if (S.accessKey) payload.access_key = S.accessKey;
    if (data.email) payload.replyto = data.email;
    if (/formsubmit\.co/.test(S.endpoint)) {
      payload._subject = subject; payload._template = 'table'; payload._captcha = 'false';
      if (data.email) payload._replyto = data.email;
    }
    const res = await fetch(S.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload)
    });
    return { ok: res.ok };
  }

  // attach(form, { subject, subjectField, formName, statusEl, successMessage, onSuccess })
  // subjectField: name of a field whose value is added to the email subject (e.g. 'service')
  function attach(form, opts = {}) {
    if (!form) return;
    const statusEl = opts.statusEl || form.querySelector('[data-form-status]');
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (!form.reportValidity()) return;
      const btn = form.querySelector('[type="submit"]');
      if (btn) btn.disabled = true;
      setStatus(statusEl, 'info', 'Sending…');
      try {
        const r = await send(form, opts);
        if (!r.ok) throw new Error('send failed');
        setStatus(statusEl, 'ok', r.viaEmail
          ? 'Your email app should now open with your enquiry filled in. Press send there to reach us at ' + S.fallbackEmail + '.'
          : (opts.successMessage || 'Thanks, your enquiry has been sent. We will reply within one business day.'));
        if (!r.viaEmail) { form.reset(); if (opts.onSuccess) opts.onSuccess(); }
      } catch (_) {
        setStatus(statusEl, 'error', 'Sorry, that did not send. Please email ' + S.fallbackEmail + ' or call +61 410 824 546.');
      } finally {
        if (btn) btn.disabled = false;
      }
    });
  }

  window.InfogenForms = { attach };
})();
