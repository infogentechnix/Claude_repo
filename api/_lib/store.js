// Gallery entries are kept as one JSON file in the project's Vercel Blob store.
import { get, put, del } from '@vercel/blob';

const MANIFEST = 'gallery/entries.json';
export const PHOTO_PREFIX = 'gallery/photos/';
export const CATEGORIES = ['milestone', 'team', 'event', 'project', 'community'];

export async function readEntries() {
  const res = await get(MANIFEST, { access: 'public', useCache: false });
  if (!res || res.statusCode !== 200) return { entries: [], etag: null };
  const text = await new Response(res.stream).text();
  let entries = [];
  try {
    const data = JSON.parse(text);
    if (Array.isArray(data.entries)) entries = data.entries;
  } catch {
    // A damaged file is treated as empty rather than breaking the gallery.
  }
  return { entries, etag: res.blob.etag };
}

// etag: the version that was read, so two saves at once can't overwrite each other.
export async function writeEntries(entries, etag) {
  const body = JSON.stringify({ updatedAt: new Date().toISOString(), entries });
  const opts = { access: 'public', contentType: 'application/json', addRandomSuffix: false, cacheControlMaxAge: 60 };
  if (etag) opts.ifMatch = etag;
  else opts.allowOverwrite = false;
  return put(MANIFEST, body, opts);
}

export async function savePhoto(pathname, bytes, contentType) {
  return put(pathname, bytes, { access: 'public', contentType, addRandomSuffix: false, cacheControlMaxAge: 31536000 });
}

export async function deletePhotos(urls) {
  if (urls.length) await del(urls);
}

// Only photos that this API stored in this project's Blob store may be referenced.
export function isOwnPhotoUrl(value) {
  try {
    const u = new URL(value);
    return u.protocol === 'https:' && u.hostname.endsWith('.public.blob.vercel-storage.com') &&
      u.pathname.startsWith('/' + PHOTO_PREFIX) && !u.search && !u.hash;
  } catch {
    return false;
  }
}

// Public view of an entry: only the fields the gallery shows.
export function publicEntry(e) {
  return {
    id: e.id, date: e.date, title: e.title, category: e.category, location: e.location, summary: e.summary,
    photos: e.photos.map((p) => ({ src: p.src, alt: p.alt, caption: p.caption, width: p.width, height: p.height }))
  };
}
