// HTML for /gallery-admin. Served by api/admin.js only: the upload form is sent only after sign-in.
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const LABELS = { milestone: 'Milestones', team: 'Team', event: 'Events', project: 'Projects', community: 'Community' };

const CSS = `
:root{--bg:#07040f;--panel:#0f0a22;--surface:rgba(255,255,255,.05);--border:rgba(255,255,255,.12);--hi:rgba(192,132,252,.55);
--text:#f5f3ff;--muted:#b8b0d6;--dim:#9d95c2;--violet:#a855f7;--cyan:#22d3ee;--ok:#4ade80;--bad:#f87171;
--font:"Inter",ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
*{box-sizing:border-box}
body{margin:0;background:radial-gradient(1200px 600px at 10% -10%,rgba(126,34,206,.35),transparent),var(--bg);color:var(--text);font:16px/1.55 var(--font);min-height:100vh}
a{color:var(--cyan)}
.wrap{width:min(960px,100% - 32px);margin:0 auto;padding:40px 0 80px}
.top{display:flex;justify-content:space-between;align-items:center;gap:16px;margin-bottom:28px}
.brand{display:flex;align-items:center;gap:10px;font-weight:700;font-size:1.1rem;text-decoration:none;color:var(--text)}
.brand img{height:30px;width:auto}
h1{font-size:1.9rem;margin:0 0 6px;letter-spacing:-.02em}
h2{font-size:1.2rem;margin:0 0 14px}
p.lead{color:var(--muted);margin:0 0 26px}
.panel{background:var(--panel);border:1px solid var(--border);border-radius:18px;padding:24px;margin-bottom:24px}
label{display:block;font-size:.88rem;font-weight:600;margin-bottom:6px}
.hint{display:block;font-weight:400;color:var(--dim);font-size:.8rem;margin-top:2px}
input[type=text],input[type=password],select,textarea{width:100%;background:rgba(0,0,0,.35);color:var(--text);border:1px solid var(--border);border-radius:10px;padding:11px 12px;font:inherit}
textarea{min-height:86px;resize:vertical}
input:focus,select:focus,textarea:focus{outline:2px solid var(--cyan);outline-offset:1px;border-color:transparent}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:16px}
.full{grid-column:1/-1}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:46px;padding:0 22px;border-radius:999px;border:0;font:inherit;font-weight:600;cursor:pointer;color:#fff;background:linear-gradient(135deg,#7e22ce,#9333ea 55%,#c026d3)}
.btn:disabled{opacity:.5;cursor:progress}
.btn.ghost{background:var(--surface);border:1px solid var(--border);color:var(--text)}
.btn.small{min-height:36px;padding:0 14px;font-size:.85rem}
.btn.danger{background:rgba(248,113,113,.12);border:1px solid rgba(248,113,113,.45);color:#fecaca}
:focus-visible{outline:2px solid var(--cyan);outline-offset:2px}
.drop{display:block;border:2px dashed var(--hi);border-radius:14px;padding:28px;text-align:center;color:var(--muted);cursor:pointer;background:rgba(168,85,247,.06)}
.drop.over{background:rgba(168,85,247,.16)}
.drop strong{color:var(--text)}
.drop input{position:absolute;width:1px;height:1px;opacity:0}
.thumbs{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:14px;margin-top:16px}
.thumb{border:1px solid var(--border);border-radius:12px;overflow:hidden;background:rgba(0,0,0,.25)}
.thumb img{display:block;width:100%;aspect-ratio:16/10;object-fit:cover;background:#000}
.thumb .f{padding:10px;display:grid;gap:8px}
.thumb input{padding:8px 10px;font-size:.88rem}
.thumb .row{display:flex;justify-content:space-between;align-items:center;font-size:.75rem;color:var(--dim)}
.x{background:none;border:0;color:var(--bad);cursor:pointer;font:inherit;font-size:.8rem;text-decoration:underline}
.msg{margin-top:14px;padding:12px 14px;border-radius:10px;font-size:.92rem}
.msg.err{background:rgba(248,113,113,.12);border:1px solid rgba(248,113,113,.4)}
.msg.ok{background:rgba(74,222,128,.1);border:1px solid rgba(74,222,128,.4)}
.msg.info{background:rgba(34,211,238,.08);border:1px solid rgba(34,211,238,.35)}
progress{width:100%;height:8px;margin-top:12px;accent-color:var(--violet)}
.list{list-style:none;margin:0;padding:0;display:grid;gap:12px}
.item{display:flex;gap:14px;align-items:center;padding:12px;border:1px solid var(--border);border-radius:12px}
.item img{width:84px;height:56px;object-fit:cover;border-radius:8px;flex:none;background:#000}
.item .t{flex:1;min-width:0}
.item .t strong{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.item .t span{color:var(--dim);font-size:.82rem}
.login{max-width:420px;margin:12vh auto 0}
[hidden]{display:none!important}
@media (max-width:640px){.grid{grid-template-columns:1fr}.item{flex-wrap:wrap}}
`;

export const head = (title) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta name="robots" content="noindex, nofollow"><title>${title}</title>
<link rel="icon" href="/favicon.ico" sizes="any"><style>${CSS}</style></head>`;

const LOGIN_TEXT = {
  gallery: { title: 'Gallery admin', lead: 'Sign in to add photos to the gallery.' },
  news: { title: 'News admin', lead: 'Sign in to add tech news to the Insights page.' }
};

export function loginPage(problem, kind = 'gallery') {
  const t = LOGIN_TEXT[kind] || LOGIN_TEXT.gallery;
  return `${head(t.title + ' | Infogentechnix')}
<body><main class="wrap"><div class="login panel">
<a class="brand" href="/"><img src="/assets/logo-mark.png" alt="" width="64" height="30">Infogentechnix</a>
<h1 style="margin-top:22px">${t.title}</h1>
<p class="lead">${t.lead}</p>
${problem ? `<p class="msg err" role="alert">This page is not set up yet: ${esc(problem)}</p>` : ''}
<form id="login">
<label for="pw">Password</label>
<input type="password" id="pw" name="password" autocomplete="current-password" required maxlength="256">
<p class="msg err" id="err" role="alert" hidden></p>
<button class="btn" style="margin-top:16px;width:100%" type="submit">Sign in</button>
</form></div></main>
<script>
document.getElementById('login').addEventListener('submit', async (e) => {
  e.preventDefault();
  const btn = e.target.querySelector('button'), err = document.getElementById('err');
  btn.disabled = true; err.hidden = true;
  try {
    const r = await fetch('/api/admin?action=login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: document.getElementById('pw').value }) });
    if (r.ok) { location.reload(); return; }
    const d = await r.json().catch(() => ({}));
    err.textContent = d.error || 'Sign-in failed.'; err.hidden = false;
  } catch (_) { err.textContent = 'Network error. Check your connection.'; err.hidden = false; }
  btn.disabled = false;
});
</script></body></html>`;
}

export function adminPage(categories) {
  const options = categories.map((c) => `<option value="${c}">${esc(LABELS[c] || c)}</option>`).join('');
  return `${head('Gallery admin | Infogentechnix')}
<body><main class="wrap">
<div class="top"><a class="brand" href="/"><img src="/assets/logo-mark.png" alt="" width="64" height="30">Infogentechnix</a>
<div style="display:flex;gap:10px"><a class="btn ghost small" href="/gallery.html" target="_blank" rel="noopener">View gallery</a><button class="btn ghost small" id="logout" type="button">Sign out</button></div></div>
<h1>Add to the gallery</h1>
<p class="lead">One entry is one event or milestone on the timeline. Add its details, pick its photos and publish. Photos are resized in your browser before they upload.</p>

<form class="panel" id="form" novalidate>
<h2>1. Event details</h2>
<div class="grid">
<div class="full"><label for="title">Title</label><input type="text" id="title" maxlength="120" required placeholder="e.g. Opened our Parramatta office"></div>
<div><label for="date">Date <span class="hint">2024, 2024-05 or 2024-05-17. Leave empty if unknown.</span></label><input type="text" id="date" maxlength="10" inputmode="numeric" placeholder="YYYY-MM-DD" pattern="\\d{4}(-\\d{2}(-\\d{2})?)?"></div>
<div><label for="category">Category</label><select id="category" required>${options}</select></div>
<div class="full"><label for="location">Location <span class="hint">Optional</span></label><input type="text" id="location" maxlength="80" placeholder="e.g. Parramatta, NSW"></div>
<div class="full"><label for="summary">Short description <span class="hint">Optional, one or two sentences</span></label><textarea id="summary" maxlength="600"></textarea></div>
</div>

<h2 style="margin-top:26px">2. Photos</h2>
<label class="drop" id="drop" for="files"><input type="file" id="files" accept="image/jpeg,image/png,image/webp,image/heic,image/heif" multiple>
<strong>Choose photos</strong> or drag them here<br><span class="hint">JPG, PNG or WebP, up to 30 per entry. Each photo needs a short description.</span></label>
<div class="thumbs" id="thumbs"></div>

<p class="msg err" id="err" role="alert" hidden></p>
<p class="msg ok" id="ok" role="status" hidden></p>
<progress id="prog" max="100" value="0" hidden></progress>
<div style="margin-top:20px"><button class="btn" type="submit" id="publish">Publish to gallery</button></div>
</form>

<section class="panel"><h2>Published entries</h2><p class="hint" id="empty">Nothing uploaded yet. Until you publish something, the gallery shows its example entries.</p><ul class="list" id="list"></ul></section>
</main>
<script>
(() => {
  const LABELS = ${JSON.stringify(LABELS)};
  const MAX_EDGE = 2000, MAX_BYTES = 3.8 * 1024 * 1024;
  const $ = (id) => document.getElementById(id);
  const picked = [];
  const show = (el, text) => { el.textContent = text; el.hidden = !text; };

  async function api(path, opts = {}) {
    const r = await fetch('/api/admin?' + path, opts);
    if (r.status === 401) { location.reload(); throw new Error('Signed out'); }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || ('Error ' + r.status));
    return d;
  }

  // ---- Resize and compress in the browser ----
  async function decode(file) {
    if ('createImageBitmap' in window) {
      try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (_) {}
    }
    return new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('cannot read')); i.src = URL.createObjectURL(file); });
  }
  const toBlob = (c, type, q) => new Promise((res) => c.toBlob(res, type, q));
  async function compress(file) {
    const img = await decode(file);
    const w0 = img.width || img.naturalWidth, h0 = img.height || img.naturalHeight;
    const scale = Math.min(1, MAX_EDGE / Math.max(w0, h0));
    const w = Math.round(w0 * scale), h = Math.round(h0 * scale);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h); ctx.drawImage(img, 0, 0, w, h);
    if (img.close) img.close();
    for (const q of [0.82, 0.72, 0.6, 0.5]) {
      let b = await toBlob(c, 'image/webp', q);
      if (!b || b.type !== 'image/webp') b = await toBlob(c, 'image/jpeg', q + 0.05);
      if (b && b.size <= MAX_BYTES) return { blob: b, width: w, height: h };
    }
    throw new Error('too large');
  }

  // ---- Picking photos ----
  function addFiles(files) {
    show($('err'), '');
    for (const f of files) {
      if (!/^image\\//.test(f.type) && !/\\.(heic|heif)$/i.test(f.name)) { show($('err'), f.name + ' is not an image.'); continue; }
      if (picked.length >= 30) { show($('err'), 'Up to 30 photos per entry.'); break; }
      const item = { file: f, url: URL.createObjectURL(f) };
      picked.push(item);
      const card = document.createElement('div'); card.className = 'thumb';
      const img = document.createElement('img'); img.src = item.url; img.alt = '';
      img.onerror = () => { img.replaceWith(Object.assign(document.createElement('p'), { className: 'hint', style: 'padding:10px', textContent: 'No preview for this file. If it is an iPhone HEIC photo, it may not upload: export it as JPG first.' })); };
      const f2 = document.createElement('div'); f2.className = 'f';
      const alt = Object.assign(document.createElement('input'), { type: 'text', maxLength: 200, placeholder: 'What the photo shows (required)', required: true });
      alt.setAttribute('aria-label', 'Description of ' + f.name);
      const cap = Object.assign(document.createElement('input'), { type: 'text', maxLength: 200, placeholder: 'Caption (optional)' });
      cap.setAttribute('aria-label', 'Caption for ' + f.name);
      const row = document.createElement('div'); row.className = 'row';
      const name = document.createElement('span'); name.textContent = f.name.length > 28 ? f.name.slice(0, 25) + '...' : f.name;
      const rm = Object.assign(document.createElement('button'), { type: 'button', className: 'x', textContent: 'Remove' });
      rm.setAttribute('aria-label', 'Remove ' + f.name);
      rm.onclick = () => { picked.splice(picked.indexOf(item), 1); URL.revokeObjectURL(item.url); card.remove(); };
      row.append(name, rm); f2.append(alt, cap, row); card.append(img, f2);
      item.alt = alt; item.cap = cap;
      $('thumbs').appendChild(card);
    }
  }
  $('files').addEventListener('change', (e) => { addFiles(e.target.files); e.target.value = ''; });
  const drop = $('drop');
  ['dragenter', 'dragover'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach((t) => drop.addEventListener(t, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', (e) => addFiles(e.dataTransfer.files));

  // ---- Publish ----
  $('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    show($('err'), ''); show($('ok'), '');
    const title = $('title').value.trim(), date = $('date').value.trim();
    if (!title) { show($('err'), 'Add a title.'); $('title').focus(); return; }
    if (date && !/^\\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\\d|3[01]))?)?$/.test(date)) { show($('err'), 'Date must look like 2024, 2024-05 or 2024-05-17.'); $('date').focus(); return; }
    if (!picked.length) { show($('err'), 'Add at least one photo.'); return; }
    const missing = picked.find((p) => !p.alt.value.trim());
    if (missing) { show($('err'), 'Every photo needs a short description of what it shows.'); missing.alt.focus(); return; }

    const btn = $('publish'), prog = $('prog');
    btn.disabled = true; prog.hidden = false; prog.value = 0;
    try {
      const photos = [];
      for (let i = 0; i < picked.length; i++) {
        const p = picked[i];
        btn.textContent = 'Uploading photo ' + (i + 1) + ' of ' + picked.length + '...';
        let out;
        try { out = await compress(p.file); } catch (_) { throw new Error(p.file.name + ' could not be read. If it is an iPhone HEIC photo, export it as JPG and try again.'); }
        const up = await api('action=photo', { method: 'POST', headers: { 'Content-Type': out.blob.type, 'X-Photo-Width': String(out.width), 'X-Photo-Height': String(out.height) }, body: out.blob });
        photos.push({ src: up.src, width: out.width, height: out.height, alt: p.alt.value.trim(), caption: p.cap.value.trim() });
        prog.value = Math.round(((i + 1) / (picked.length + 1)) * 100);
      }
      btn.textContent = 'Publishing...';
      await api('action=entries', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title, date, category: $('category').value, location: $('location').value.trim(), summary: $('summary').value.trim(), photos }) });
      prog.value = 100;
      show($('ok'), 'Published "' + title + '". It appears on the gallery within about a minute.');
      $('form').reset(); picked.splice(0).forEach((p) => URL.revokeObjectURL(p.url)); $('thumbs').replaceChildren();
      loadList();
    } catch (err) {
      show($('err'), err.message + ' Nothing was published; you can try again.');
    }
    btn.disabled = false; btn.textContent = 'Publish to gallery'; setTimeout(() => { prog.hidden = true; }, 800);
  });

  // ---- Published list ----
  async function loadList() {
    let entries = [];
    try { entries = (await api('action=entries')).entries || []; } catch (err) { show($('err'), err.message); return; }
    $('empty').hidden = entries.length > 0;
    const list = $('list'); list.replaceChildren();
    entries.slice().reverse().forEach((en) => {
      const li = document.createElement('li'); li.className = 'item';
      const img = document.createElement('img'); img.src = en.photos[0].src; img.alt = ''; img.loading = 'lazy';
      const t = document.createElement('div'); t.className = 't';
      const s = document.createElement('strong'); s.textContent = en.title;
      const m = document.createElement('span'); m.textContent = [en.date || 'Date to come', LABELS[en.category], en.photos.length + (en.photos.length === 1 ? ' photo' : ' photos')].filter(Boolean).join(' · ');
      t.append(s, m);
      const del = Object.assign(document.createElement('button'), { type: 'button', className: 'btn small danger', textContent: 'Delete' });
      del.setAttribute('aria-label', 'Delete ' + en.title);
      del.onclick = async () => {
        if (del.dataset.armed !== '1') { del.dataset.armed = '1'; del.textContent = 'Click again to delete'; setTimeout(() => { del.dataset.armed = ''; del.textContent = 'Delete'; }, 4000); return; }
        del.disabled = true;
        try { await api('action=entries&id=' + encodeURIComponent(en.id), { method: 'DELETE' }); loadList(); show($('ok'), 'Deleted "' + en.title + '".'); }
        catch (err) { show($('err'), err.message); del.disabled = false; }
      };
      li.append(img, t, del); list.appendChild(li);
    });
  }
  $('logout').addEventListener('click', async () => { await fetch('/api/admin?action=logout', { method: 'POST' }); location.reload(); });
  loadList();
})();
</script></body></html>`;
}
