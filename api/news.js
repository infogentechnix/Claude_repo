// Public, read-only list of tech news items added through /news-admin.
import { readNews, publicNews } from './_lib/news-store.js';

export default {
  async fetch(request) {
    if (request.method !== 'GET') return new Response('Method not allowed', { status: 405 });
    const headers = { 'Cache-Control': 'public, max-age=0, s-maxage=30, stale-while-revalidate=300' };
    if (!process.env.BLOB_READ_WRITE_TOKEN) return Response.json({ items: [] }, { headers });
    try {
      const { items } = await readNews();
      return Response.json({ items: items.map(publicNews) }, { headers });
    } catch (err) {
      console.error('news read error', err);
      return Response.json({ items: [], error: 'unavailable' }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
    }
  }
};
