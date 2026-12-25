// Alles Persönliche (Abos, Verlauf, Listen, Einstellungen) bleibt in diesem Browser.
const KEY = 'andotube';
const LIMITS = { history: 500, later: 1000, likes: 2000, searches: 12, seen: 600 };

const region = (navigator.language.split('-')[1] || 'DE').toUpperCase();
const fresh = () => ({
  subs: {}, history: [], later: [], likes: [], searches: [], seen: [],
  settings: { theme: 'auto', region: /^[A-Z]{2}$/.test(region) ? region : 'DE', autoplay: true, loop: true, keepHistory: true, theater: false },
});

function clean(raw) {
  const base = fresh();
  if (!raw || typeof raw !== 'object') return base;
  const videos = (list) => (Array.isArray(list) ? list.filter((v) => v && /^[\w-]{11}$/.test(v.id)) : []);
  for (const k of ['history', 'later', 'likes']) base[k] = videos(raw[k]).slice(0, LIMITS[k]);
  for (const k of ['searches', 'seen']) {
    if (Array.isArray(raw[k])) base[k] = raw[k].filter((x) => typeof x === 'string').slice(0, LIMITS[k]);
  }
  for (const [id, c] of Object.entries(raw.subs || {})) {
    if (/^UC[\w-]{22}$/.test(id) && c) base.subs[id] = { id, title: String(c.title || id), avatar: String(c.avatar || '') };
  }
  for (const [k, def] of Object.entries(base.settings)) {
    if (typeof raw.settings?.[k] === typeof def) base.settings[k] = raw.settings[k];
  }
  if (!/^[A-Z]{2}$/.test(base.settings.region)) base.settings.region = 'DE';
  return base;
}

function read() {
  try { return clean(JSON.parse(localStorage.getItem(KEY))); } catch { return fresh(); }
}

let data = read();
// Ein zweiter offener Tab soll Änderungen aus diesem nicht überschreiben.
addEventListener('storage', (e) => { if (e.key === KEY) data = read(); });

function save() {
  try { localStorage.setItem(KEY, JSON.stringify(data)); return true; } catch { return false; }
}

const slim = ({ id, title, channelId, channel, avatar, thumb, published, duration, views, short }) =>
  ({ id, title, channelId, channel, avatar, thumb, published, duration, views, short });

export const store = {
  get settings() { return data.settings; },
  set(key, value) { data.settings[key] = value; save(); },

  subs: () => Object.values(data.subs).sort((a, b) => a.title.localeCompare(b.title, 'de')),
  isSub: (id) => Object.hasOwn(data.subs, id),
  toggleSub({ id, title, avatar }) {
    if (data.subs[id]) delete data.subs[id];
    else data.subs[id] = { id, title, avatar: avatar || '' };
    save();
    return this.isSub(id);
  },
  refreshSub({ id, title, avatar }) {
    if (data.subs[id] && avatar) { data.subs[id] = { id, title, avatar }; save(); }
  },

  list: (name) => data[name],
  has: (name, id) => data[name].some((v) => v.id === id),
  toggle(name, video) {
    const had = this.has(name, video.id);
    data[name] = data[name].filter((v) => v.id !== video.id);
    if (!had) data[name] = [slim(video), ...data[name]].slice(0, LIMITS[name]);
    save();
    return !had;
  },
  remove(name, id) { data[name] = data[name].filter((v) => v.id !== id); save(); },
  clear(name) { data[name] = []; save(); },

  watched(video) {
    if (!data.settings.keepHistory) return;
    const old = data.history.find((v) => v.id === video.id);
    data.history = [{ ...slim(video), at: Date.now(), pos: old?.pos || 0 },
      ...data.history.filter((v) => v.id !== video.id)].slice(0, LIMITS.history);
    save();
  },
  progress(id, pos) {
    const item = data.history.find((v) => v.id === id);
    if (item) { item.pos = Math.floor(pos); save(); }
  },
  position(id) {
    const v = data.history.find((x) => x.id === id);
    if (!v?.pos || !v.duration || v.pos < 10 || v.pos > v.duration * 0.95) return 0;
    return v.pos;
  },
  fraction(id) {
    const v = data.history.find((x) => x.id === id);
    return v?.duration ? Math.min(1, (v.pos || 0) / v.duration) : 0;
  },

  searches: () => data.searches,
  addSearch(q) {
    if (!data.settings.keepHistory) return;
    data.searches = [q, ...data.searches.filter((s) => s !== q)].slice(0, LIMITS.searches);
    save();
  },
  wasSeen: (id) => data.seen.includes(id),
  see(id) { data.seen = [id, ...data.seen.filter((s) => s !== id)].slice(0, LIMITS.seen); save(); },

  export: () => JSON.stringify(data, null, 2),
  // Nimmt die eigene Sicherung (JSON) oder die subscriptions.csv aus Google Takeout.
  import(text) {
    const before = Object.keys(data.subs).length;
    if (text.trimStart().startsWith('{')) {
      const incoming = clean(JSON.parse(text));
      const merge = (a, b) => [...a, ...b.filter((v) => !a.some((x) => x.id === v.id))];
      data = clean({
        ...data,
        subs: { ...incoming.subs, ...data.subs },
        history: merge(data.history, incoming.history).sort((a, b) => (b.at || 0) - (a.at || 0)),
        later: merge(data.later, incoming.later),
        likes: merge(data.likes, incoming.likes),
      });
    } else {
      let found = 0;
      for (const line of text.split(/\r?\n/)) {
        const m = /^"?(UC[\w-]{22})"?,[^,]*,(.*)$/.exec(line);
        if (!m) continue;
        found += 1;
        const title = m[2].trim().replace(/^"|"$/g, '').replaceAll('""', '"');
        data.subs[m[1]] ??= { id: m[1], title: title || m[1], avatar: '' };
      }
      if (!found) throw new Error('Keine Abos in dieser Datei gefunden.');
    }
    if (!save()) throw new Error('Der Browser-Speicher ist voll.');
    return Object.keys(data.subs).length - before;
  },
  reset() { data = fresh(); save(); },
};
