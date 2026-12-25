import assert from 'node:assert/strict';
import { test } from 'node:test';
import { handleApi } from '../src/worker.js';
import { isShort, parseDuration } from '../src/youtube.js';

const CH = `UC${'a'.repeat(22)}`;
const vid = (n) => `video${String(n).padStart(6, '0')}`;
const raw = (id, extra = {}) => ({
  id, snippet: { title: `Titel ${id}`, channelId: CH, channelTitle: 'Kanal', publishedAt: '2026-01-01T00:00:00Z', thumbnails: { medium: { url: 'https://i.ytimg.com/x.jpg' } } },
  contentDetails: { duration: 'PT5M3S' }, statistics: { viewCount: '12' }, status: { embeddable: true }, ...extra,
});

function setup(routes, key = 'geheim') {
  const calls = [];
  const fetcher = async (u, init) => {
    const url = new URL(u);
    const resource = url.pathname.split('/').pop();
    calls.push({ resource, q: url.searchParams, url: u, init });
    const out = routes[resource]?.(url.searchParams) ?? { items: [] };
    return out instanceof Response ? out : Response.json(out);
  };
  const store = new Map();
  const cache = { match: async (r) => store.get(r.url)?.clone(), put: async (r, res) => { store.set(r.url, res); } };
  const waits = [];
  const get = async (path, headers = {}) => {
    const res = await handleApi(new Request(`https://x.test${path}`, { headers }), { YOUTUBE_API_KEY: key }, { waitUntil: (p) => waits.push(p) }, { fetcher, cache });
    await Promise.all(waits);
    return { status: res.status, body: await res.json(), res };
  };
  return { get, calls };
}
const googleError = (status, reason) => Response.json({ error: { code: status, errors: [{ reason }] } }, { status });

test('Dauer und Shorts werden erkannt', () => {
  assert.equal(parseDuration('PT1H2M3S'), 3723);
  assert.equal(parseDuration('P1DT1S'), 86401);
  assert.equal(parseDuration('quatsch'), 0);
  assert.equal(isShort(40, { embedHeight: '720', embedWidth: '405' }), true);
  assert.equal(isShort(40, { embedHeight: '720', embedWidth: '1280' }), false);
  assert.equal(isShort(40, {}, 'lustig #shorts'), true);
  assert.equal(isShort(500, { embedHeight: '720', embedWidth: '405' }), false);
});

test('ohne Schlüssel kommt eine klare Meldung und kein Aufruf', async () => {
  const { get, calls } = setup({}, '');
  const r = await get('/api/trending');
  assert.equal(r.status, 503);
  assert.equal(r.body.error.code, 'no_key');
  assert.equal(calls.length, 0);
});

test('Schlüssel steht nie in der Adresse oder Antwort', async () => {
  const { get, calls } = setup({ videos: () => ({ items: [raw(vid(1))] }) });
  const r = await get('/api/trending');
  assert.equal(r.body.items[0].duration, 303);
  assert.ok(calls.every((c) => !c.url.includes('geheim') && c.init.headers['X-Goog-Api-Key'] === 'geheim'));
  assert.ok(!JSON.stringify(r.body).includes('geheim'));
});

test('zweite gleiche Anfrage kommt aus dem Cache, Fehler werden nicht gespeichert', async () => {
  let broken = true;
  const { get, calls } = setup({ videos: () => (broken ? googleError(403, 'quotaExceeded') : { items: [raw(vid(1))] }) });
  const first = await get('/api/trending?region=DE&category=10');
  assert.equal(first.status, 429);
  assert.equal(first.body.error.code, 'quota');
  assert.equal(first.res.headers.get('Cache-Control'), 'no-store');
  broken = false;
  assert.equal((await get('/api/trending?region=DE&category=10')).status, 200);
  const n = calls.length;
  assert.equal((await get('/api/trending?category=10&region=DE')).status, 200);
  assert.equal(calls.length, n);
});

test('Kategorie ohne Chartliste weicht auf die Suche aus, auch auf Seite 2', async () => {
  const { get, calls } = setup({
    videos: (q) => (q.get('chart') ? googleError(404, 'videoChartNotFound') : { items: q.get('id').split(',').map((i) => raw(i)) }),
    search: () => ({ items: [{ id: { videoId: vid(1) } }], nextPageToken: 'ABC' }),
  });
  const r = await get('/api/trending?category=27');
  assert.equal(r.body.items.length, 1);
  assert.equal(r.body.next, 's.ABC');
  await get('/api/trending?category=27&page=s.ABC');
  assert.equal(calls.filter((c) => c.resource === 'search').at(-1).q.get('pageToken'), 'ABC');
});

test('Suche behält die Reihenfolge und gibt Filter weiter', async () => {
  const { get, calls } = setup({
    search: () => ({ items: [2, 1].map((n) => ({ id: { videoId: vid(n) } })) }),
    videos: () => ({ items: [raw(vid(1)), raw(vid(2))] }),
  });
  const r = await get('/api/search?q=katze&order=date&since=week&length=long');
  assert.deepEqual(r.body.items.map((v) => v.id), [vid(2), vid(1)]);
  const q = calls[0].q;
  assert.equal(q.get('order'), 'date');
  assert.equal(q.get('videoDuration'), 'long');
  assert.match(q.get('publishedAfter'), /^\d{4}-\d\d-\d\dT00:00:00Z$/);
});

test('Kanalsuche liefert Kanäle', async () => {
  const { get } = setup({ search: () => ({ items: [{ id: { channelId: CH } }] }), channels: () => ({ items: [{ id: CH, snippet: { title: 'K' }, statistics: { subscriberCount: '5' } }] }) });
  const r = await get('/api/search?q=k&type=channel');
  assert.equal(r.body.items[0].subs, 5);
});

test('Shorts-Feed enthält nur Shorts', async () => {
  const { get } = setup({
    search: () => ({ items: [1, 2].map((n) => ({ id: { videoId: vid(n) } })) }),
    videos: () => ({ items: [raw(vid(1), { contentDetails: { duration: 'PT30S' }, player: { embedHeight: '720', embedWidth: '405' } }), raw(vid(2))] }),
  });
  assert.deepEqual((await get('/api/shorts')).body.items.map((v) => v.id), [vid(1)]);
});

test('Kanal ohne Shorts zeigt eine leere Liste statt eines Fehlers', async () => {
  const { get } = setup({ playlistItems: () => googleError(404, 'playlistNotFound') });
  const r = await get(`/api/channel/${CH}/shorts`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.items, []);
});

test('Abo-Feed: ein kaputter Kanal stoppt nicht, ein Kontingentfehler schon', async () => {
  const other = `UC${'b'.repeat(22)}`;
  const item = { contentDetails: { videoId: vid(1), videoPublishedAt: '2026-01-01T00:00:00Z' } };
  const ok = setup({
    playlistItems: (q) => (q.get('playlistId').includes('bbb') ? googleError(404, 'playlistNotFound') : { items: [item] }),
    videos: () => ({ items: [raw(vid(1))] }),
  });
  assert.equal((await ok.get(`/api/feed?channels=${CH},${other},quatsch`)).body.items.length, 1);
  const quota = setup({ playlistItems: () => googleError(403, 'quotaExceeded') });
  assert.equal((await quota.get(`/api/feed?channels=${CH}`)).status, 429);
});

test('deaktivierte Kommentare haben einen eigenen Code', async () => {
  const { get } = setup({ commentThreads: () => googleError(403, 'commentsDisabled') });
  assert.equal((await get(`/api/comments?id=${vid(1)}`)).body.error.code, 'comments_disabled');
});

test('ungültige Eingaben, fremde Seiten und unbekannte Pfade werden abgelehnt', async () => {
  const { get, calls } = setup({});
  assert.equal((await get('/api/video/zu-kurz')).status, 400);
  assert.equal((await get('/api/channel/%E0%A4%A')).status, 400);
  assert.equal((await get('/api/search?q=')).status, 400);
  assert.equal((await get('/api/constructor')).status, 404);
  assert.equal((await get('/api/trending', { 'Sec-Fetch-Site': 'cross-site' })).status, 403);
  assert.equal(calls.length, 0);
});
