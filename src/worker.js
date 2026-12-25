import { client, route } from './api.js';

const json = (data, status, cache) => new Response(JSON.stringify(data), {
  status,
  headers: {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': cache,
    'X-Content-Type-Options': 'nosniff',
  },
});
const fail = (status, code, message) => json({ error: { code, message } }, status, 'no-store');

export async function handleApi(request, env, ctx, { fetcher = fetch, cache = globalThis.caches?.default } = {}) {
  const url = new URL(request.url);
  if (request.method !== 'GET') return fail(405, 'method', 'Nur GET ist erlaubt.');
  // Fremde Webseiten sollen das API-Kontingent nicht mitbenutzen.
  const site = request.headers.get('Sec-Fetch-Site');
  if (site && site !== 'same-origin' && site !== 'none') return fail(403, 'cross_site', 'Zugriff nicht erlaubt.');

  const match = route(url.pathname, url.searchParams);
  if (!match) return fail(404, 'not_found', 'Diese Adresse gibt es nicht.');

  url.searchParams.sort();
  const key = new Request(url.toString());
  const hit = await cache?.match(key);
  if (hit) return hit;

  try {
    const data = await match.run(client(env.YOUTUBE_API_KEY, fetcher));
    const res = json(data, 200, `public, max-age=${match.ttl}`);
    if (cache) ctx.waitUntil(cache.put(key, res.clone()));
    return res;
  } catch (e) {
    if (e.code && e.status) return fail(e.status, e.code, e.message);
    console.error(e);
    return fail(500, 'internal', 'Da ist etwas schiefgelaufen.');
  }
}

export default {
  fetch(request, env, ctx) {
    if (new URL(request.url).pathname.startsWith('/api/')) return handleApi(request, env, ctx);
    return env.ASSETS.fetch(request);
  },
};
