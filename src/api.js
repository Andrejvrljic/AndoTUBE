import { ApiError, client, mapChannel, mapComment, mapPlaylist, mapVideo } from './youtube.js';

const VIDEO_PARTS = 'snippet,contentDetails,statistics,status,player';
const VIDEO_ID = /^[\w-]{11}$/;
const CHANNEL_ID = /^UC[\w-]{22}$/;
const LIST_ID = /^[\w-]{10,64}$/;
const TOKEN = /^[\w=.-]{1,600}$/;

const MIN = 60;
const HOUR = 3600;
export const MAX_FEED_CHANNELS = 30;

const bad = (msg) => new ApiError(400, 'bad_request', msg);
const need = (value, pattern, name) => {
  if (!value || !pattern.test(value)) throw bad(`Ungültiger Wert: ${name}`);
  return value;
};
const oneOf = (value, allowed, fallback) => (allowed.includes(value) ? value : fallback);

function common(q) {
  const page = q.get('page');
  return {
    region: /^[A-Z]{2}$/.test(q.get('region') || '') ? q.get('region') : 'DE',
    lang: /^[a-z]{2}$/.test(q.get('lang') || '') ? q.get('lang') : 'de',
    page: page ? need(page, TOKEN, 'page') : undefined,
  };
}

async function videosByIds(yt, ids, ttl) {
  const wanted = [...new Set(ids)].filter((id) => VIDEO_ID.test(id)).slice(0, 50);
  if (!wanted.length) return [];
  const data = await yt('videos', { part: VIDEO_PARTS, id: wanted.join(','), maxResults: 50, maxHeight: 720 }, ttl);
  const byId = new Map((data.items || []).map((v) => [v.id, mapVideo(v)]));
  return wanted.map((id) => byId.get(id)).filter(Boolean);
}

async function withAvatars(yt, videos) {
  const ids = [...new Set(videos.map((v) => v.channelId))].filter(Boolean).slice(0, 50);
  if (!ids.length) return videos;
  try {
    const data = await yt('channels', { part: 'snippet', id: ids.join(','), maxResults: 50 }, 24 * HOUR);
    const map = new Map((data.items || []).map((c) => [c.id, mapChannel(c).avatar]));
    return videos.map((v) => ({ ...v, avatar: map.get(v.channelId) || '' }));
  } catch {
    return videos; // Profilbilder sind nur Zierde
  }
}

const daysAgo = (n) => {
  const d = new Date(Date.now() - n * 86400_000);
  d.setUTCHours(0, 0, 0, 0); // auf den Tag gerundet, damit der Cache greift
  return d.toISOString().replace('.000', '');
};

async function trending(yt, q) {
  const { region, lang, page } = common(q);
  const category = q.get('category') || '';
  if (category && !/^\d{1,2}$/.test(category)) throw bad('Ungültiger Wert: category');
  // Seiten aus der Ersatzsuche sind markiert, weil beide Quellen eigene Seitenmarken haben.
  const viaSearch = page?.startsWith('s.');
  if (!viaSearch) {
    try {
      const data = await yt('videos', {
        part: VIDEO_PARTS, chart: 'mostPopular', regionCode: region, hl: lang,
        videoCategoryId: category, maxResults: 24, pageToken: page, maxHeight: 720,
      }, 30 * MIN);
      const items = (data.items || []).map(mapVideo).filter((v) => v.embeddable);
      if (items.length || page) return { items: await withAvatars(yt, items), next: data.nextPageToken || null };
    } catch (e) {
      const noChart = e.code === 'not_found' || (e.code === 'upstream' && e.status === 400);
      if (!noChart || !category || page) throw e;
    }
  }
  // Nicht jede Kategorie hat in jedem Land eine Chartliste.
  const data = await yt('search', {
    part: 'id', type: 'video', videoEmbeddable: 'true', order: 'viewCount', regionCode: region,
    relevanceLanguage: lang, videoCategoryId: category, publishedAfter: daysAgo(7), maxResults: 24,
    pageToken: viaSearch ? page.slice(2) : undefined,
  }, 6 * HOUR);
  const items = await videosByIds(yt, (data.items || []).map((i) => i.id.videoId), HOUR);
  return { items: await withAvatars(yt, items), next: data.nextPageToken ? `s.${data.nextPageToken}` : null };
}

async function search(yt, q) {
  const { region, lang, page } = common(q);
  const text = (q.get('q') || '').trim().slice(0, 200);
  if (!text) throw bad('Suchbegriff fehlt');
  const kind = oneOf(q.get('type'), ['video', 'channel', 'playlist', 'live'], 'video');
  const isVideo = kind === 'video' || kind === 'live';
  const since = { day: 1, week: 7, month: 30, year: 365 }[q.get('since')];
  const data = await yt('search', {
    part: 'id', q: text, type: isVideo ? 'video' : kind, regionCode: region, relevanceLanguage: lang,
    order: oneOf(q.get('order'), ['relevance', 'date', 'viewCount', 'rating'], 'relevance'),
    maxResults: 24, pageToken: page, safeSearch: 'moderate',
    ...(isVideo && {
      videoEmbeddable: 'true',
      eventType: kind === 'live' ? 'live' : undefined,
      videoDuration: oneOf(q.get('length'), ['short', 'medium', 'long'], undefined),
      publishedAfter: since && daysAgo(since),
    }),
  }, 3 * HOUR);
  const found = data.items || [];
  let items;
  if (isVideo) {
    items = await withAvatars(yt, await videosByIds(yt, found.map((i) => i.id.videoId), HOUR));
  } else if (!found.length) {
    items = [];
  } else {
    const ids = found.map((i) => (kind === 'channel' ? i.id.channelId : i.id.playlistId));
    const details = kind === 'channel'
      ? await yt('channels', { part: 'snippet,statistics', id: ids.join(','), maxResults: 50 }, HOUR)
      : await yt('playlists', { part: 'snippet,contentDetails', id: ids.join(','), maxResults: 50 }, HOUR);
    const map = kind === 'channel' ? mapChannel : mapPlaylist;
    const byId = new Map((details.items || []).map((x) => [x.id, map(x)]));
    items = ids.map((id) => byId.get(id)).filter(Boolean);
  }
  return { kind: isVideo ? 'video' : kind, items, next: data.nextPageToken || null };
}

async function shorts(yt, q) {
  const { region, lang, page } = common(q);
  const topic = (q.get('q') || '').trim().slice(0, 80);
  const data = await yt('search', {
    part: 'id', q: `${topic} #shorts`.trim(), type: 'video', videoDuration: 'short', videoEmbeddable: 'true',
    regionCode: region, relevanceLanguage: lang, order: topic ? 'relevance' : 'viewCount',
    publishedAfter: daysAgo(topic ? 365 : 14), maxResults: 50, pageToken: page, safeSearch: 'moderate',
  }, 6 * HOUR);
  const videos = await videosByIds(yt, (data.items || []).map((i) => i.id.videoId), HOUR);
  const items = videos.filter((v) => v.short && v.embeddable);
  return { items: await withAvatars(yt, items), next: data.nextPageToken || null };
}

async function video(yt, id, q) {
  need(id, VIDEO_ID, 'id');
  const { lang } = common(q);
  const data = await yt('videos', { part: VIDEO_PARTS, id, hl: lang, maxHeight: 720 }, 10 * MIN);
  const raw = data.items?.[0];
  if (!raw) throw new ApiError(404, 'not_found', 'Dieses Video gibt es nicht oder es ist privat.');
  const v = mapVideo(raw);
  const ch = await yt('channels', { part: 'snippet,statistics', id: v.channelId }, HOUR).catch(() => null);
  return {
    ...v,
    description: raw.snippet.description || '',
    category: raw.snippet.categoryId || '',
    owner: ch?.items?.[0] ? mapChannel(ch.items[0]) : null,
  };
}

async function playlistVideos(yt, playlistId, page, max = 24) {
  const data = await yt('playlistItems', {
    part: 'contentDetails', playlistId, maxResults: max, pageToken: page,
  }, 15 * MIN);
  const items = await videosByIds(yt, (data.items || []).map((i) => i.contentDetails.videoId), 30 * MIN);
  return { items, next: data.nextPageToken || null };
}

// Google hat die "Ähnliche Videos"-Schnittstelle abgeschaltet. Ersatz: Kanal + Beliebtes derselben Kategorie.
async function related(yt, q) {
  const { region, lang } = common(q);
  const id = need(q.get('id'), VIDEO_ID, 'id');
  const channel = need(q.get('channel'), CHANNEL_ID, 'channel');
  const category = /^\d{1,2}$/.test(q.get('category') || '') ? q.get('category') : '';
  const [own, popular] = await Promise.all([
    playlistVideos(yt, `UU${channel.slice(2)}`, undefined, 16).catch(() => ({ items: [] })),
    yt('videos', {
      part: VIDEO_PARTS, chart: 'mostPopular', regionCode: region, hl: lang, videoCategoryId: category,
      maxResults: 24, maxHeight: 720,
    }, HOUR).then((d) => (d.items || []).map(mapVideo)).catch(() => []),
  ]);
  const usable = (v) => v.id !== id && v.embeddable && !v.short && !v.upcoming;
  const a = own.items.filter(usable);
  const b = popular.filter((v) => usable(v) && v.channelId !== channel);
  const items = [];
  while (a.length || b.length) items.push(...a.splice(0, 2), ...b.splice(0, 2));
  return { items: items.slice(0, 30) };
}

async function comments(yt, q) {
  const { page } = common(q);
  const data = await yt('commentThreads', {
    part: 'snippet', videoId: need(q.get('id'), VIDEO_ID, 'id'), maxResults: 20, pageToken: page,
    order: oneOf(q.get('order'), ['relevance', 'time'], 'relevance'), textFormat: 'plainText',
  }, 15 * MIN);
  return {
    items: (data.items || []).map((t) => ({
      ...mapComment(t.snippet.topLevelComment), replies: t.snippet.totalReplyCount || 0,
    })),
    next: data.nextPageToken || null,
  };
}

async function replies(yt, q) {
  const { page } = common(q);
  const parentId = need(q.get('id'), /^[\w.-]{10,100}$/, 'id');
  const data = await yt('comments', {
    part: 'snippet', parentId, maxResults: 50, pageToken: page, textFormat: 'plainText',
  }, 15 * MIN);
  return { items: (data.items || []).map(mapComment), next: data.nextPageToken || null };
}

async function channel(yt, id) {
  let ref = '';
  try { ref = decodeURIComponent(id); } catch { /* kaputte Kodierung: unten abgelehnt */ }
  const by = CHANNEL_ID.test(ref) ? { id: ref }
    : /^@[^\s/?#]{1,60}$/.test(ref) ? { forHandle: ref } : null;
  if (!by) throw bad('Ungültiger Kanal');
  const data = await yt('channels', { part: 'snippet,statistics,brandingSettings', ...by }, HOUR);
  if (!data.items?.[0]) throw new ApiError(404, 'not_found', 'Diesen Kanal gibt es nicht.');
  return mapChannel(data.items[0]);
}

async function channelContent(yt, id, tab, q) {
  need(id, CHANNEL_ID, 'channel');
  const { page } = common(q);
  if (tab === 'playlists') {
    const data = await yt('playlists', {
      part: 'snippet,contentDetails', channelId: id, maxResults: 24, pageToken: page,
    }, HOUR);
    return { items: (data.items || []).map(mapPlaylist), next: data.nextPageToken || null };
  }
  // YouTube führt pro Kanal automatische Listen: UULF = lange Videos, UUSH = Shorts, UULV = Livestreams.
  const prefix = { videos: 'UULF', shorts: 'UUSH', live: 'UULV' }[tab];
  try {
    const out = await playlistVideos(yt, prefix + id.slice(2), page);
    if (tab === 'shorts') out.items = out.items.map((v) => ({ ...v, short: true }));
    return out;
  } catch (e) {
    if (e.code !== 'not_found') throw e;
    // Die Liste fehlt, wenn der Kanal nichts in dieser Rubrik hat.
    if (tab !== 'videos') return { items: [], next: null };
    return playlistVideos(yt, `UU${id.slice(2)}`, page).catch((err) => {
      if (err.code === 'not_found') return { items: [], next: null };
      throw err;
    });
  }
}

async function playlist(yt, id, q) {
  need(id, LIST_ID, 'playlist');
  const { page } = common(q);
  const [info, content] = await Promise.all([
    page ? null : yt('playlists', { part: 'snippet,contentDetails', id }, HOUR),
    playlistVideos(yt, id, page, 50),
  ]);
  return { info: info?.items?.[0] ? mapPlaylist(info.items[0]) : null, ...content };
}

async function feed(yt, q) {
  const ids = [...new Set((q.get('channels') || '').split(','))].filter((c) => CHANNEL_ID.test(c)).slice(0, MAX_FEED_CHANNELS);
  if (!ids.length) return { items: [] };
  const results = await Promise.allSettled(ids.map((id) => yt('playlistItems', {
    part: 'contentDetails', playlistId: `UU${id.slice(2)}`, maxResults: 10,
  }, 15 * MIN)));
  // Einzelne leere oder gelöschte Kanäle dürfen den Feed nicht stoppen, ein Gesamtausfall schon.
  const failed = results.find((r) => r.status === 'rejected' && r.reason.code !== 'not_found');
  const entries = results.flatMap((r) => (r.status === 'fulfilled' ? r.value.items || [] : []));
  if (!entries.length && failed) throw failed.reason;
  const newest = entries
    .map((i) => ({ id: i.contentDetails.videoId, at: i.contentDetails.videoPublishedAt || '' }))
    .sort((a, b) => b.at.localeCompare(a.at)).slice(0, 50);
  return { items: await withAvatars(yt, await videosByIds(yt, newest.map((n) => n.id), 15 * MIN)) };
}

// Pfad -> [Cache-Dauer in Sekunden, Funktion]
export function route(path, q) {
  const p = path.replace(/^\/api\//, '').split('/');
  const simple = {
    trending: [30 * MIN, trending], search: [3 * HOUR, search], shorts: [6 * HOUR, shorts],
    related: [HOUR, related], comments: [15 * MIN, comments], replies: [15 * MIN, replies], feed: [15 * MIN, feed],
  };
  if (p.length === 1 && Object.hasOwn(simple, p[0])) {
    const [ttl, fn] = simple[p[0]];
    return { ttl, run: (yt) => fn(yt, q) };
  }
  if (p.length === 2 && p[0] === 'video') return { ttl: 10 * MIN, run: (yt) => video(yt, p[1], q) };
  if (p.length === 2 && p[0] === 'playlist') return { ttl: 15 * MIN, run: (yt) => playlist(yt, p[1], q) };
  if (p.length === 2 && p[0] === 'channel') return { ttl: HOUR, run: (yt) => channel(yt, p[1]) };
  if (p.length === 3 && p[0] === 'channel' && ['videos', 'shorts', 'live', 'playlists'].includes(p[2])) {
    return { ttl: 15 * MIN, run: (yt) => channelContent(yt, p[1], p[2], q) };
  }
  return null;
}

export { client };
