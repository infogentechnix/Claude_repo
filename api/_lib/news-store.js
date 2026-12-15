// Tech news items added through /news-admin, kept as one JSON file in the project's Vercel Blob store.
import { get, put } from '@vercel/blob';

const MANIFEST = 'news/items.json';
export const REGIONS = ['australia', 'world'];
export const TOPICS = ['cyber', 'ai', 'cloud', 'business', 'tech'];

export async function readNews() {
  const res = await get(MANIFEST, { access: 'public', useCache: false });
  if (!res || res.statusCode !== 200) return { items: [], etag: null };
  const text = await new Response(res.stream).text();
  let items = [];
  try {
    const data = JSON.parse(text);
    if (Array.isArray(data.items)) items = data.items;
  } catch {
    // A damaged file is treated as empty rather than breaking the news list.
  }
  return { items, etag: res.blob.etag };
}

// etag: the version that was read, so two saves at once can't overwrite each other.
export async function writeNews(items, etag) {
  const body = JSON.stringify({ updatedAt: new Date().toISOString(), items });
  const opts = { access: 'public', contentType: 'application/json', addRandomSuffix: false, cacheControlMaxAge: 60 };
  if (etag) opts.ifMatch = etag;
  else opts.allowOverwrite = false;
  return put(MANIFEST, body, opts);
}

// Links must be https web pages, or a page on this site such as blog-example.html.
export function isAllowedLink(value) {
  if (typeof value !== 'string') return false;
  if (/^[a-z0-9-]+\.html$/.test(value)) return true;
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && !u.username && !u.password && value.length <= 500;
  } catch {
    return false;
  }
}

// Public view of an item: only the fields the Insights page shows.
export function publicNews(n) {
  return { id: n.id, date: n.date, title: n.title, summary: n.summary, source: n.source, url: n.url, region: n.region, topic: n.topic, take: n.take, published: true };
}
