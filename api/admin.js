// Gallery admin API and page. Everything here needs the admin password except the login itself.
//   GET    /gallery-admin                     -> login page or upload page (rewritten to ?view=page)
//   POST   /api/admin?action=login            body {password}
//   POST   /api/admin?action=logout
//   GET    /api/admin?action=entries          list published entries
//   POST   /api/admin?action=photo            raw JPEG/WebP body, header X-Photo-Width/Height
//   POST   /api/admin?action=entries          body {date,title,category,location,summary,photos[]}
//   DELETE /api/admin?action=entries&id=...   remove an entry and its photos
//   GET    /news-admin                        -> login page or news page (rewritten to ?view=news)
//   GET    /api/admin?action=news             list tech news items added here
//   POST   /api/admin?action=news             body {title,summary,url,source,date,region,topic,take}
//   DELETE /api/admin?action=news&id=...      remove a news item
import { randomUUID } from 'node:crypto';
import { configError, passwordMatches, sessionCookie, clearCookie, isAuthed, sameOrigin, rateLimited, json } from './_lib/auth.js';
import { readEntries, writeEntries, savePhoto, deletePhotos, isOwnPhotoUrl, publicEntry, PHOTO_PREFIX, CATEGORIES } from './_lib/store.js';
import { loginPage, adminPage } from './_lib/admin-page.js';
import { readNews, writeNews, isAllowedLink, publicNews, REGIONS, TOPICS } from './_lib/news-store.js';
import { newsPage } from './_lib/news-page.js';

const MAX_PHOTO_BYTES = 4 * 1024 * 1024; // Vercel functions accept bodies up to 4.5 MB.
const MAX_PHOTOS_PER_ENTRY = 30;
const MAX_ENTRIES = 500;
const MAX_NEWS = 300;
const NEWS_DATE_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const DATE_RE = /^(\d{4})(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$/;

const PAGE_HEADERS = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow'
};

function sniffImage(bytes) {
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length > 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return '';
}

const text = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) : '');
const dim = (v) => (Number.isInteger(v) && v > 0 && v <= 10000 ? v : null);

function validateEntry(body) {
  if (!body || typeof body !== 'object') return { error: 'Missing details.' };
  const date = text(body.date, 10);
  if (date && !DATE_RE.test(date)) return { error: 'Date must look like 2024, 2024-05 or 2024-05-17.' };
  const title = text(body.title, 120);
  if (!title) return { error: 'Add a title.' };
  const category = CATEGORIES.includes(body.category) ? body.category : '';
  if (!category) return { error: 'Pick a category.' };
  const photos = Array.isArray(body.photos) ? body.photos : [];
  if (!photos.length || photos.length > MAX_PHOTOS_PER_ENTRY) return { error: `Add between 1 and ${MAX_PHOTOS_PER_ENTRY} photos.` };
  const clean = [];
  for (const p of photos) {
    if (!p || !isOwnPhotoUrl(p.src)) return { error: 'A photo did not upload correctly. Please try again.' };
    const alt = text(p.alt, 200);
    if (!alt) return { error: 'Every photo needs a short description of what it shows.' };
    clean.push({ src: p.src, alt, caption: text(p.caption, 200), width: dim(p.width), height: dim(p.height) });
  }
  return {
    entry: {
      id: randomUUID(), createdAt: new Date().toISOString(), date, title, category,
      location: text(body.location, 80), summary: text(body.summary, 600), photos: clean
    }
  };
}

async function handlePhoto(request) {
  const type = (request.headers.get('content-type') || '').split(';')[0].trim();
  if (type !== 'image/jpeg' && type !== 'image/webp') return json({ error: 'Only JPEG or WebP images are accepted.' }, 415);
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > MAX_PHOTO_BYTES) return json({ error: 'That photo is too large (4 MB max after resizing).' }, 413);
  const bytes = Buffer.from(await request.arrayBuffer());
  if (!bytes.length || bytes.length > MAX_PHOTO_BYTES) return json({ error: 'That photo is empty or too large.' }, 413);
  const sniffed = sniffImage(bytes);
  if (sniffed !== type) return json({ error: 'That file is not a valid JPEG or WebP image.' }, 415);
  const ext = type === 'image/webp' ? 'webp' : 'jpg';
  const pathname = `${PHOTO_PREFIX}${new Date().getUTCFullYear()}/${randomUUID()}.${ext}`;
  const blob = await savePhoto(pathname, bytes, type);
  return json({
    src: blob.url,
    width: dim(Number(request.headers.get('x-photo-width'))),
    height: dim(Number(request.headers.get('x-photo-height')))
  });
}

async function saveWithRetry(change) {
  // Retry once if someone else saved at the same moment.
  for (let attempt = 0; attempt < 2; attempt++) {
    const { entries, etag } = await readEntries();
    const next = change(entries);
    if (next.error) return next;
    try {
      await writeEntries(next.entries, etag);
      return next;
    } catch (err) {
      if (attempt === 1 || !/precondition|already exists/i.test(String(err && err.message))) throw err;
    }
  }
  return { error: 'Could not save. Please try again.' };
}

function validateNews(body) {
  if (!body || typeof body !== 'object') return { error: 'Missing details.' };
  const title = text(body.title, 160);
  const summary = text(body.summary, 400);
  const source = text(body.source, 80);
  const url = text(body.url, 500);
  const date = text(body.date, 10);
  if (!title || !summary || !source || !url || !date) return { error: 'Fill in the headline, summary, link, source and date.' };
  if (!NEWS_DATE_RE.test(date)) return { error: 'Date must look like 2026-12-15.' };
  if (!isAllowedLink(url)) return { error: 'The link must start with https://, or be one of our blog pages.' };
  const region = REGIONS.includes(body.region) ? body.region : '';
  const topic = TOPICS.includes(body.topic) ? body.topic : '';
  if (!region || !topic) return { error: 'Pick where and the topic.' };
  return { item: { id: randomUUID(), createdAt: new Date().toISOString(), date, title, summary, source, url, region, topic, take: text(body.take, 300) } };
}

async function saveNewsWithRetry(change) {
  for (let attempt = 0; attempt < 2; attempt++) {
    const { items, etag } = await readNews();
    const next = change(items);
    if (next.error) return next;
    try {
      await writeNews(next.items, etag);
      return next;
    } catch (err) {
      if (attempt === 1 || !/precondition|already exists/i.test(String(err && err.message))) throw err;
    }
  }
  return { error: 'Could not save. Please try again.' };
}

async function handleNews(request, url) {
  if (request.method === 'GET') {
    const { items } = await readNews();
    return json({ items });
  }
  if (request.method === 'POST') {
    let body;
    try { body = await request.json(); } catch { return json({ error: 'Invalid request.' }, 400); }
    const { item, error } = validateNews(body);
    if (error) return json({ error }, 400);
    const result = await saveNewsWithRetry((items) =>
      items.length >= MAX_NEWS ? { error: `The news list is full (${MAX_NEWS} items). Delete some old ones first.` } : { items: [...items, item] });
    if (result.error) return json({ error: result.error }, 400);
    return json({ item: publicNews(item) }, 201);
  }
  if (request.method === 'DELETE') {
    const id = url.searchParams.get('id') || '';
    const result = await saveNewsWithRetry((items) =>
      items.some((n) => n.id === id) ? { items: items.filter((n) => n.id !== id) } : { error: 'That news item no longer exists.' });
    if (result.error) return json({ error: result.error }, 404);
    return json({ ok: true });
  }
  return json({ error: 'Not found.' }, 404);
}

async function handle(request) {
  const url = new URL(request.url);
  const action = url.searchParams.get('action') || '';
  const method = request.method;

  if (method === 'GET' && url.searchParams.get('view') === 'page') {
    const problem = configError();
    const html = isAuthed(request) ? adminPage(CATEGORIES) : loginPage(problem);
    return new Response(html, { headers: PAGE_HEADERS });
  }
  if (method === 'GET' && url.searchParams.get('view') === 'news') {
    const problem = configError();
    const html = isAuthed(request) ? newsPage(REGIONS, TOPICS) : loginPage(problem, 'news');
    return new Response(html, { headers: PAGE_HEADERS });
  }

  if (method !== 'GET' && !sameOrigin(request)) return json({ error: 'Request blocked.' }, 403);

  if (method === 'POST' && action === 'login') {
    if (rateLimited(request, 'login', 5, 15 * 60e3)) return json({ error: 'Too many attempts. Wait 15 minutes and try again.' }, 429, { 'Retry-After': '900' });
    const problem = configError();
    if (problem) return json({ error: 'The upload page is not set up yet: ' + problem }, 503);
    let body = {};
    try { body = await request.json(); } catch { /* treated as a wrong password */ }
    if (!passwordMatches(body.password)) return json({ error: 'Wrong password.' }, 401);
    return json({ ok: true }, 200, { 'Set-Cookie': sessionCookie() });
  }

  if (method === 'POST' && action === 'logout') return json({ ok: true }, 200, { 'Set-Cookie': clearCookie() });

  if (!isAuthed(request)) return json({ error: 'Please sign in again.' }, 401);
  if (rateLimited(request, 'admin', 300, 10 * 60e3)) return json({ error: 'Too many requests. Wait a few minutes.' }, 429);

  if (method === 'GET' && action === 'entries') {
    const { entries } = await readEntries();
    return json({ entries });
  }

  if (method === 'POST' && action === 'photo') return handlePhoto(request);
  if (action === 'news') return handleNews(request, url);

  if (method === 'POST' && action === 'entries') {
    let body;
    try { body = await request.json(); } catch { return json({ error: 'Invalid request.' }, 400); }
    const { entry, error } = validateEntry(body);
    if (error) return json({ error }, 400);
    const result = await saveWithRetry((entries) =>
      entries.length >= MAX_ENTRIES ? { error: `The gallery is full (${MAX_ENTRIES} entries).` } : { entries: [...entries, entry] });
    if (result.error) return json({ error: result.error }, 400);
    return json({ entry: publicEntry(entry) }, 201);
  }

  if (method === 'DELETE' && action === 'entries') {
    const id = url.searchParams.get('id') || '';
    let removed = null;
    const result = await saveWithRetry((entries) => {
      removed = entries.find((e) => e.id === id) || null;
      return removed ? { entries: entries.filter((e) => e.id !== id) } : { error: 'That entry no longer exists.' };
    });
    if (result.error) return json({ error: result.error }, 404);
    await deletePhotos(removed.photos.map((p) => p.src).filter(isOwnPhotoUrl));
    return json({ ok: true });
  }

  return json({ error: 'Not found.' }, 404);
}

export default {
  async fetch(request) {
    try {
      return await handle(request);
    } catch (err) {
      console.error('gallery admin error', err);
      return json({ error: 'Something went wrong on the server. Please try again.' }, 500);
    }
  }
};
