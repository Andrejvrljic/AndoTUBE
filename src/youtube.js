// Dünne Schicht über der offiziellen YouTube Data API v3.
const API = 'https://www.googleapis.com/youtube/v3/';

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const QUOTA_REASONS = new Set(['quotaExceeded', 'dailyLimitExceeded', 'rateLimitExceeded', 'userRateLimitExceeded']);
const KEY_REASONS = new Set(['keyInvalid', 'API_KEY_INVALID', 'accessNotConfigured', 'SERVICE_DISABLED', 'API_KEY_SERVICE_BLOCKED', 'forbidden', 'ipRefererBlocked']);

export function client(key, fetcher = fetch) {
  return async function call(resource, params, ttl = 600) {
    if (!key) throw new ApiError(503, 'no_key', 'Es ist noch kein YouTube-API-Schlüssel hinterlegt.');
    const url = new URL(API + resource);
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v);
    }
    // Der Schlüssel geht als Header mit, damit er nie in URLs oder Logs auftaucht.
    const res = await fetcher(url.toString(), {
      headers: { 'X-Goog-Api-Key': key, Accept: 'application/json' },
      cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': ttl, '300-599': 0 } },
    });
    const body = await res.json().catch(() => ({}));
    if (res.ok) return body;

    const err = body.error || {};
    const reasons = [
      ...(err.errors || []).map((e) => e.reason),
      ...(err.details || []).map((d) => d.reason),
    ].filter(Boolean);
    if (res.status === 429 || reasons.some((r) => QUOTA_REASONS.has(r))) {
      throw new ApiError(429, 'quota', 'Das Tageskontingent der YouTube-API ist aufgebraucht.');
    }
    if (reasons.includes('commentsDisabled')) {
      throw new ApiError(403, 'comments_disabled', 'Kommentare sind bei diesem Video deaktiviert.');
    }
    if (res.status === 404) throw new ApiError(404, 'not_found', 'Nicht gefunden.');
    if (reasons.some((r) => KEY_REASONS.has(r))) {
      throw new ApiError(503, 'bad_key', 'Der YouTube-API-Schlüssel wird von Google abgelehnt.');
    }
    throw new ApiError(res.status === 400 ? 400 : 502, 'upstream', 'YouTube hat die Anfrage nicht beantwortet.');
  };
}

export function parseDuration(iso) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso || '');
  if (!m) return 0;
  const [d, h, min, s] = m.slice(1).map((n) => Number(n || 0));
  return d * 86400 + h * 3600 + min * 60 + s;
}

const thumb = (t = {}, max = 'medium') =>
  (t[max] || t.high || t.medium || t.default || {}).url || '';
const num = (v) => (v === undefined ? null : Number(v));

// Die API kennzeichnet Shorts nicht. Hochformat bis 3 Minuten oder der Hashtag sind die besten Hinweise.
export function isShort(seconds, player = {}, text = '') {
  if (!seconds || seconds > 180) return false;
  const vertical = Number(player.embedHeight) > Number(player.embedWidth);
  return vertical || /#shorts?\b/i.test(text);
}

export function mapVideo(v) {
  const s = v.snippet || {};
  const st = v.statistics || {};
  const duration = parseDuration(v.contentDetails?.duration);
  return {
    id: v.id,
    title: s.title || '',
    channelId: s.channelId || '',
    channel: s.channelTitle || '',
    thumb: thumb(s.thumbnails),
    published: s.publishedAt || '',
    duration,
    live: s.liveBroadcastContent === 'live',
    upcoming: s.liveBroadcastContent === 'upcoming',
    views: num(st.viewCount),
    likes: num(st.likeCount),
    comments: num(st.commentCount),
    short: isShort(duration, v.player, `${s.title} ${s.description} ${(s.tags || []).join(' ')}`),
    embeddable: v.status?.embeddable !== false,
  };
}

export function mapChannel(c) {
  const s = c.snippet || {};
  const st = c.statistics || {};
  return {
    id: c.id,
    title: s.title || '',
    handle: s.customUrl || '',
    description: s.description || '',
    avatar: thumb(s.thumbnails),
    banner: c.brandingSettings?.image?.bannerExternalUrl || '',
    subs: st.hiddenSubscriberCount ? null : num(st.subscriberCount),
    videos: num(st.videoCount),
    views: num(st.viewCount),
  };
}

export function mapPlaylist(p) {
  const s = p.snippet || {};
  return {
    id: p.id,
    title: s.title || '',
    description: s.description || '',
    channelId: s.channelId || '',
    channel: s.channelTitle || '',
    thumb: thumb(s.thumbnails),
    count: num(p.contentDetails?.itemCount),
  };
}

export function mapComment(c) {
  const s = c.snippet || {};
  return {
    id: c.id,
    author: s.authorDisplayName || '',
    authorId: s.authorChannelId?.value || '',
    avatar: s.authorProfileImageUrl || '',
    text: s.textOriginal || s.textDisplay || '',
    likes: Number(s.likeCount || 0),
    published: s.publishedAt || '',
    edited: Boolean(s.updatedAt && s.updatedAt !== s.publishedAt),
  };
}
