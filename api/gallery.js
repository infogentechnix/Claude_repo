// Public, read-only list of gallery entries uploaded through /gallery-admin.
import { readEntries, publicEntry } from './_lib/store.js';

export default {
  async fetch(request) {
    if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 });
    const headers = { 'Cache-Control': 'public, max-age=0, s-maxage=30, stale-while-revalidate=300' };
    if (!process.env.BLOB_READ_WRITE_TOKEN) return Response.json({ entries: [] }, { headers });
    try {
      const { entries } = await readEntries();
      return Response.json({ entries: entries.map(publicEntry) }, { headers });
    } catch (err) {
      console.error('gallery read error', err);
      return Response.json({ entries: [], error: 'unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
    }
  }
};
