// HTML for /news-admin. Served by api/admin.js only after sign-in (same password as /gallery-admin).
import { esc, head } from './admin-page.js';

const REGION_LABELS = { australia: 'Australia', world: 'World' };
const TOPIC_LABELS = { cyber: 'Cyber security', ai: 'AI', cloud: 'Cloud', business: 'Business IT', tech: 'Technology' };

export function newsPage(regions, topics) {
  const opt = (list, labels) => list.map((v) => `<option value="${v}">${esc(labels[v] || v)}</option>`).join('');
  const today = new Date().toISOString().slice(0, 10);
  return `${head('News admin | Infogentechnix')}
<body><main class="wrap">
<div class="top"><a class="brand" href="/"><img src="/assets/logo-mark.png" alt="" width="64" height="30">Infogentechnix</a>
<div style="display:flex;gap:10px"><a class="btn ghost small" href="/insights.html#news" target="_blank" rel="noopener">View news</a><a class="btn ghost small" href="/gallery-admin">Gallery admin</a><button class="btn ghost small" id="logout" type="button">Sign out</button></div></div>
<h1>Add tech news</h1>
<p class="lead">Share a news story from a trusted source on the Insights page. Write the headline and summary in your own words and link to the original article. It appears on the site within about a minute.</p>

<form class="panel" id="form" novalidate>
<div class="grid">
<div class="full"><label for="title">Headline</label><input type="text" id="title" maxlength="160" required placeholder="e.g. ASD warns of active attacks on unpatched Microsoft servers"></div>
<div class="full"><label for="summary">Summary <span class="hint">Two or three sentences in your own words. Do not paste the original article.</span></label><textarea id="summary" maxlength="400" required></textarea></div>
<div class="full"><label for="url">Link to the original article <span class="hint">Starts with https://, or the file name of one of our blog posts such as blog-example.html</span></label><input type="text" id="url" maxlength="500" required inputmode="url" placeholder="https://"></div>
<div><label for="source">Source name</label><input type="text" id="source" maxlength="80" required placeholder="e.g. ABC News, cyber.gov.au"></div>
<div><label for="date">Date of the news</label><input type="text" id="date" maxlength="10" required inputmode="numeric" value="${today}" placeholder="YYYY-MM-DD"></div>
<div><label for="region">Where</label><select id="region">${opt(regions, REGION_LABELS)}</select></div>
<div><label for="topic">Topic</label><select id="topic">${opt(topics, TOPIC_LABELS)}</select></div>
<div class="full"><label for="take">Our take <span class="hint">Optional. One or two sentences on what it means for Australian businesses.</span></label><textarea id="take" maxlength="300"></textarea></div>
</div>
<p class="msg err" id="err" role="alert" hidden></p>
<p class="msg ok" id="ok" role="status" hidden></p>
<div style="margin-top:20px"><button class="btn" type="submit" id="publish">Publish news</button></div>
</form>

<section class="panel"><h2>Published news</h2><p class="hint" id="empty">Nothing added here yet. The Insights page also shows the stories listed in data/news.json.</p><ul class="list" id="list"></ul></section>
</main>
<script>
(() => {
  const $ = (id) => document.getElementById(id);
  const show = (el, text) => { el.textContent = text; el.hidden = !text; };
  async function api(path, opts = {}) {
    const r = await fetch('/api/admin?' + path, opts);
    if (r.status === 401) { location.reload(); throw new Error('Signed out'); }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || ('Error ' + r.status));
    return d;
  }
  $('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    show($('err'), ''); show($('ok'), '');
    const body = {};
    ['title', 'summary', 'url', 'source', 'date', 'region', 'topic', 'take'].forEach((k) => { body[k] = $(k).value.trim(); });
    for (const k of ['title', 'summary', 'url', 'source', 'date']) if (!body[k]) { show($('err'), 'Fill in every field except "Our take".'); $(k).focus(); return; }
    if (!/^\\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\\d|3[01])$/.test(body.date)) { show($('err'), 'Date must look like 2026-12-15.'); $('date').focus(); return; }
    if (!/^https:\\/\\//.test(body.url) && !/^[a-z0-9-]+\\.html$/.test(body.url)) { show($('err'), 'The link must start with https://'); $('url').focus(); return; }
    const btn = $('publish'); btn.disabled = true; btn.textContent = 'Publishing...';
    try {
      await api('action=news', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      show($('ok'), 'Published "' + body.title + '". It appears on the Insights page within about a minute.');
      const keep = $('date').value; $('form').reset(); $('date').value = keep;
      loadList();
    } catch (err) { show($('err'), err.message + ' Nothing was published; you can try again.'); }
    btn.disabled = false; btn.textContent = 'Publish news';
  });
  async function loadList() {
    let items = [];
    try { items = (await api('action=news')).items || []; } catch (err) { show($('err'), err.message); return; }
    $('empty').hidden = items.length > 0;
    const list = $('list'); list.replaceChildren();
    items.slice().sort((a, b) => (b.date || '').localeCompare(a.date || '')).forEach((n) => {
      const li = document.createElement('li'); li.className = 'item';
      const t = document.createElement('div'); t.className = 't';
      const s = document.createElement('strong'); s.textContent = n.title;
      const m = document.createElement('span'); m.textContent = [n.date, n.source, n.region === 'australia' ? 'Australia' : 'World'].filter(Boolean).join(' · ');
      t.append(s, m);
      const del = Object.assign(document.createElement('button'), { type: 'button', className: 'btn small danger', textContent: 'Delete' });
      del.setAttribute('aria-label', 'Delete ' + n.title);
      del.onclick = async () => {
        if (del.dataset.armed !== '1') { del.dataset.armed = '1'; del.textContent = 'Click again to delete'; setTimeout(() => { del.dataset.armed = ''; del.textContent = 'Delete'; }, 4000); return; }
        del.disabled = true;
        try { await api('action=news&id=' + encodeURIComponent(n.id), { method: 'DELETE' }); loadList(); show($('ok'), 'Deleted "' + n.title + '".'); }
        catch (err) { show($('err'), err.message); del.disabled = false; }
      };
      li.append(t, del); list.appendChild(li);
    });
  }
  $('logout').addEventListener('click', async () => { await fetch('/api/admin?action=logout', { method: 'POST' }); location.reload(); });
  loadList();
})();
</script></body></html>`;
}
