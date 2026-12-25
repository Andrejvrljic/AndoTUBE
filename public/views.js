import { store } from './store.js';
import { player } from './player.js';
import {
  ago, avatar, channelCard, count, empty, fullDate, h, icon, loading, meta, playlistCard, problem,
  richText, shortCard, subButton, toast, toggleButton, videoCard,
} from './ui.js';

const memory = new Map();
export async function api(path, params = {}, signal) {
  const q = new URLSearchParams({ region: store.settings.region });
  for (const [k, v] of Object.entries(params)) if (v) q.set(k, v);
  const url = `/api/${path}?${q}`;
  if (memory.has(url)) return memory.get(url);
  let res;
  try {
    res = await fetch(url, { signal });
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw Object.assign(new Error('Keine Verbindung. Prüfe dein Internet und versuche es erneut.'), { code: 'offline' });
  }
  const body = await res.json().catch(() => null);
  if (!res.ok || !body) {
    throw Object.assign(new Error(body?.error?.message || 'Der Server hat nicht richtig geantwortet.'), { code: body?.error?.code });
  }
  if (memory.size > 150) memory.delete(memory.keys().next().value);
  memory.set(url, body);
  return body;
}

// Seitenweise Liste. "auto" lädt beim Scrollen nach; teure Suchen bekommen einen Knopf.
function pager({ fetchPage, render, cls = 'grid', auto = true, signal, none, onItems }) {
  const list = h('div', { class: cls });
  const foot = h('div', { class: 'foot' });
  const root = h('div', {}, list, foot);
  let page = '';
  let busy = false;
  let shown = 0;
  const seen = new Set();
  const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) more(); }, { rootMargin: '600px' });
  signal.addEventListener('abort', () => io.disconnect());

  async function more() {
    if (busy) return;
    busy = true;
    io.disconnect();
    foot.replaceChildren(loading());
    try {
      const data = await fetchPage(page);
      const items = data.items.filter((i) => !seen.has(i.id) && seen.add(i.id));
      shown += items.length;
      list.append(...items.map(render));
      onItems?.(items, data);
      page = data.next;
      foot.replaceChildren();
      if (page) {
        foot.append(h('button', { class: 'btn', type: 'button', onclick: more }, 'Mehr laden'));
        if (auto && !signal.aborted) setTimeout(() => io.observe(foot));
      } else if (!shown) foot.append(none || empty('Hier ist nichts', 'Dazu gibt es gerade keine Videos.'));
    } catch (e) {
      if (e.name !== 'AbortError') foot.replaceChildren(problem(e, more));
    } finally { busy = false; }
  }
  more();
  return root;
}

const chips = (items, active, href, label) => h('div', { class: 'chips', role: 'navigation', 'aria-label': label },
  items.map(([value, name]) => h('a', { href: href(value), 'aria-current': value === active ? 'true' : null }, name)));

const heading = (text, ...extra) => h('div', { class: 'heading' }, h('h1', {}, text), ...extra);

const CATEGORIES = [['', 'Alles'], ['10', 'Musik'], ['20', 'Gaming'], ['24', 'Unterhaltung'], ['23', 'Comedy'], ['17', 'Sport'],
  ['25', 'Nachrichten'], ['28', 'Technik'], ['26', 'Tipps & Stil'], ['1', 'Film'], ['2', 'Autos'], ['15', 'Tiere']];

export function home({ query, signal }) {
  const cat = query.get('kategorie') || '';
  const root = h('div', {}, h('h1', { class: 'sr' }, 'Startseite'),
    chips(CATEGORIES, cat, (v) => (v ? `/?kategorie=${v}` : '/'), 'Kategorien'));
  const subs = store.subs();
  if (!cat && subs.length) {
    const row = h('div', { class: 'grid' });
    const box = h('section', { hidden: true }, h('div', { class: 'heading' }, h('h2', {}, 'Neu aus deinen Abos'), h('a', { href: '/abos' }, 'Alle ansehen')), row, h('div', { class: 'heading' }, h('h2', {}, 'Gerade beliebt')));
    root.append(box);
    feedItems(signal).then((items) => {
      row.append(...items.filter((v) => !v.short).slice(0, 8).map((v) => videoCard(v)));
      box.hidden = !row.childElementCount;
    }).catch(() => {});
  }
  root.append(pager({ signal, render: (v) => videoCard(v), fetchPage: (page) => api('trending', { category: cat, page }, signal) }));
  return { title: 'Startseite', root, keep: true };
}

export function results({ query, signal }) {
  const q = (query.get('q') || '').trim();
  if (!q) return { title: 'Suche', root: empty('Wonach suchst du?', 'Gib oben einen Begriff ein oder füge einen YouTube-Link ein.') };
  const now = { type: query.get('type') || 'video', order: query.get('order') || '', since: query.get('since') || '', length: query.get('length') || '' };
  const link = (change) => {
    const p = new URLSearchParams({ q });
    for (const [k, v] of Object.entries({ ...now, ...change })) if (v && !(k === 'type' && v === 'video')) p.set(k, v);
    return `/results?${p}`;
  };
  const pick = (key, label, options) => h('label', { class: 'pick' }, h('span', {}, label),
    h('select', { onchange: (e) => e.target.dispatchEvent(new CustomEvent('go', { bubbles: true, detail: link({ [key]: e.target.value }) })) },
      options.map(([v, n]) => h('option', { value: v, selected: v === now[key] }, n))));
  const isVideo = now.type === 'video' || now.type === 'live';
  const render = { channel: channelCard, playlist: playlistCard }[now.type] || ((v) => videoCard(v));
  return {
    title: q, keep: true,
    root: h('div', {}, heading(`Ergebnisse für „${q}“`),
      chips([['video', 'Videos'], ['live', 'Live'], ['channel', 'Kanäle'], ['playlist', 'Playlists']], now.type,
        (type) => `/results?${new URLSearchParams({ q, ...(type !== 'video' && { type }) })}`, 'Art der Ergebnisse'),
      isVideo && h('div', { class: 'filters' },
        pick('order', 'Sortierung', [['', 'Relevanz'], ['date', 'Neueste'], ['viewCount', 'Meiste Aufrufe'], ['rating', 'Beste Bewertung']]),
        pick('since', 'Zeitraum', [['', 'Beliebig'], ['day', 'Heute'], ['week', 'Diese Woche'], ['month', 'Dieser Monat'], ['year', 'Dieses Jahr']]),
        pick('length', 'Länge', [['', 'Beliebig'], ['short', 'Unter 4 Minuten'], ['medium', '4 bis 20 Minuten'], ['long', 'Über 20 Minuten']])),
      pager({ signal, auto: false, render, cls: now.type === 'channel' ? 'stack' : 'grid', fetchPage: (page) => api('search', { q, ...now, page }, signal),
        none: empty('Keine Treffer', 'Versuche einen anderen Begriff oder weniger Filter.') })),
  };
}

const PLAYER_ERRORS = {
  2: 'Diese Video-Adresse ist ungültig.',
  5: 'Der Player konnte dieses Video nicht starten.',
  100: 'Dieses Video wurde entfernt oder ist privat.',
  101: 'Der Kanal erlaubt das Abspielen nur direkt auf YouTube.',
  150: 'Der Kanal erlaubt das Abspielen nur direkt auf YouTube.',
  blocked: 'Der YouTube-Player wurde blockiert, zum Beispiel von einer Browser-Erweiterung oder deinem Netzwerk.',
};
function showError(stage, id, code) {
  player.hideVideo();
  stage.replaceChildren(h('div', { class: 'stage-error', role: 'alert' },
    h('p', {}, PLAYER_ERRORS[code] || `Das Video lässt sich hier nicht abspielen (Fehler ${code}).`),
    h('a', { class: 'btn', href: `https://www.youtube.com/watch?v=${id}`, target: '_blank', rel: 'noopener' }, 'Auf YouTube öffnen')));
}

async function share(id, short) {
  const url = `${location.origin}/${short ? `shorts/${id}` : `watch?v=${id}`}`;
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) await navigator.share({ url });
    else { await navigator.clipboard.writeText(url); toast('Link kopiert'); }
  } catch (e) { if (e.name !== 'AbortError') toast(url); }
}

const actions = (v) => [
  toggleButton({ on: store.has('likes', v.id), labels: [v.likes === null ? 'Mag ich' : count(v.likes), 'Gefällt dir'], iconName: 'like', action: () => store.toggle('likes', v) }),
  toggleButton({ on: store.has('later', v.id), labels: ['Später', 'Gespeichert'], iconName: 'later', action: () => store.toggle('later', v) }),
  h('button', { class: 'btn', type: 'button', onclick: () => share(v.id, v.short) }, icon('share'), h('span', {}, 'Teilen')),
];

const LOCAL_LISTS = { spaeter: ['later', 'Später ansehen'], likes: ['likes', 'Videos, die du magst'] };

export function watch({ query, signal, go }) {
  const id = query.get('v') || '';
  if (!/^[\w-]{11}$/.test(id)) return { title: 'Video', root: empty('Kein Video ausgewählt', 'Diese Adresse enthält kein gültiges Video.') };
  const listId = query.get('list');
  const stage = h('div', { class: 'stage' });
  const body = h('div', { class: 'watch-body' }, loading());
  const talk = h('section', { class: 'comments' });
  const side = h('aside', { 'aria-label': 'Nächste Videos' });
  const root = h('div', { class: 'watch' }, stage, h('div', { class: 'watch-main' }, body, talk), side);
  if (store.settings.theater) root.classList.add('theater');
  let queue = [];
  const nextUp = () => {
    const at = queue.findIndex((v) => v.id === id);
    const next = queue[at + 1];
    return next && `/watch?v=${next.id}${listId ? `&list=${encodeURIComponent(listId)}` : ''}`;
  };
  const playNext = () => { const n = nextUp(); if (n) go(n); else toast('Das war das letzte Video'); };

  const params = new URLSearchParams({ v: id, ...(listId && { list: listId }) });
  const wanted = query.has('t') ? parseInt(query.get('t'), 10) || 0 : store.position(id);
  const mount = () => {
    player.attach(stage, 'watch');
    player.play({ id, title: 'Video' }, {
      start: player.current?.id === id && !query.has('t') ? 0 : wanted,
      href: `/watch?${params}`,
      onEnd: () => {
        if (store.settings.autoplay && nextUp() && !signal.aborted) go(nextUp());
      },
      onProgress: (vid, pos) => store.progress(vid, pos),
      onError: (code) => { if (!signal.aborted) showError(stage, id, code); },
    });
  };

  const autoplay = toggleButton({
    on: store.settings.autoplay, labels: ['Autoplay aus', 'Autoplay an'],
    action: () => { store.set('autoplay', !store.settings.autoplay); return store.settings.autoplay; },
  });
  const sideHead = (name) => h('div', { class: 'heading' }, h('h2', {}, name), autoplay);

  async function loadList() {
    if (!listId) return false;
    if (Object.hasOwn(LOCAL_LISTS, listId)) {
      const [key, name] = LOCAL_LISTS[listId];
      queue = store.list(key);
      side.append(sideHead(name));
    } else {
      const data = await api(`playlist/${encodeURIComponent(listId)}`, {}, signal).catch(() => null);
      if (!data) return false;
      queue = data.items;
      side.append(sideHead(data.info?.title || 'Playlist'));
    }
    if (!queue.length) { side.replaceChildren(); return false; }
    const box = h('div', { class: 'queue' }, queue.map((v) => {
      const card = videoCard(v, { list: listId, row: true });
      if (v.id === id) card.classList.add('active');
      return card;
    }));
    side.append(box);
    requestAnimationFrame(() => { box.scrollTop = (box.querySelector('.active')?.offsetTop || 0) - 80; });
    return true;
  }

  async function load() {
    const listed = loadList();
    let v;
    try {
      v = await api(`video/${id}`, {}, signal);
    } catch (e) {
      if (e.name !== 'AbortError') body.replaceChildren(problem(e, () => { body.replaceChildren(loading()); load(); }));
      return;
    }
    document.title = `${v.title} – AndoTUBE`;
    if (player.current?.id === id) document.getElementById('mini-title').textContent = v.title;
    const owner = v.owner || { id: v.channelId, title: v.channel, avatar: '', subs: null };
    store.watched({ ...v, avatar: owner.avatar });
    store.refreshSub(owner);
    const text = h('div', { class: 'text' }, richText(v.description, (s) => { player.seek(s); stage.scrollIntoView({ block: 'center' }); }));
    const long = v.description.length > 220;
    body.replaceChildren(
      h('h1', {}, v.title),
      h('div', { class: 'bar' },
        h('a', { class: 'owner', href: `/channel/${owner.id}` }, avatar(owner.avatar, owner.title), h('span', {}, h('b', {}, owner.title), owner.subs !== null && h('small', {}, `${count(owner.subs)} Abos`))),
        subButton(owner),
        h('div', { class: 'actions' }, actions({ ...v, avatar: owner.avatar }),
          h('button', { class: 'btn', type: 'button', onclick: playNext }, icon('next'), h('span', {}, 'Nächstes')),
          h('button', { class: 'btn wide-only', type: 'button', onclick: () => toggleTheater(root) }, icon('theater'), h('span', {}, 'Kinomodus')))),
      h('div', { class: `description${long ? ' cut' : ''}` },
        h('p', { class: 'facts' }, meta(v.views !== null && `${v.views.toLocaleString('de-DE')} Aufrufe`, v.published && fullDate(v.published))),
        text,
        long && h('button', { class: 'link', type: 'button', onclick: (e) => { const cut = e.target.parentNode.classList.toggle('cut'); e.target.textContent = cut ? 'Mehr anzeigen' : 'Weniger anzeigen'; } }, 'Mehr anzeigen')));
    comments(talk, v, signal);
    const isListed = await listed;
    try {
      const rel = await api('related', { id, channel: v.channelId, category: v.category }, signal);
      if (!isListed) { queue = rel.items; side.append(sideHead('Als Nächstes')); } else side.append(h('div', { class: 'heading' }, h('h2', {}, 'Weitere Videos')));
      side.append(...rel.items.map((x) => videoCard(x, { row: true })));
    } catch { /* Vorschläge sind verzichtbar */ }
  }
  load();
  return { title: 'Video', root, mount, playNext, theater: () => toggleTheater(root) };
}

function toggleTheater(root) {
  store.set('theater', root.classList.toggle('theater'));
}

function comments(box, v, signal, order = 'relevance') {
  if (v.live) return;
  const count_ = v.comments;
  const draw = () => {
    const pick = h('label', { class: 'pick' }, h('span', { class: 'sr' }, 'Kommentare sortieren'),
      h('select', { onchange: (e) => { order = e.target.value; draw(); } },
        [['relevance', 'Top-Kommentare'], ['time', 'Neueste zuerst']].map(([val, n]) => h('option', { value: val, selected: val === order }, n))));
    box.replaceChildren(h('div', { class: 'heading' }, h('h2', {}, count_ === null ? 'Kommentare' : `${count_.toLocaleString('de-DE')} Kommentare`), pick),
      pager({
        signal, cls: 'thread', auto: true, render: (c) => comment(c, signal),
        fetchPage: (page) => api('comments', { id: v.id, order, page }, signal).catch((e) => {
          if (e.code === 'comments_disabled') return { items: [], next: null, off: true };
          throw e;
        }),
        none: h('p', { class: 'loading' }, 'Hier gibt es keine Kommentare.'),
      }));
  };
  draw();
}

function comment(c, signal) {
  const kids = h('div', { class: 'replies' });
  const open = c.replies > 0 && h('button', { class: 'link', type: 'button', onclick: () => {
    open.remove();
    kids.append(pager({ signal, auto: false, cls: 'thread', render: (r) => comment({ ...r, replies: 0 }, signal), fetchPage: (page) => api('replies', { id: c.id, page }, signal) }));
  } }, c.replies === 1 ? '1 Antwort anzeigen' : `${c.replies} Antworten anzeigen`);
  return h('article', { class: 'comment' }, avatar(c.avatar, c.author.replace('@', '')),
    h('div', {}, h('p', { class: 'who' }, c.authorId ? h('a', { href: `/channel/${c.authorId}` }, c.author) : c.author, ' ', h('small', {}, ago(c.published), c.edited && ' (bearbeitet)')),
      h('div', { class: 'text' }, richText(c.text, (s) => player.seek(s))),
      c.likes > 0 && h('p', { class: 'facts' }, `${count(c.likes)} Mal „Mag ich“`), open, kids));
}

const TOPICS = [['', 'Alle'], ['Comedy', 'Comedy'], ['Gaming', 'Gaming'], ['Musik', 'Musik'], ['Fußball', 'Fußball'], ['Tiere', 'Tiere'], ['Kochen', 'Kochen'], ['Wissen', 'Wissen']];
let shortsContext = null; // Shorts eines Kanals, wenn man von dort kommt

export function shorts({ path, query, signal }) {
  const first = path.split('/')[2] || '';
  const topic = query.get('thema') || '';
  const context = first && shortsContext?.items.some((v) => v.id === first) ? shortsContext : null;
  const stage = h('div', { class: 'stage portrait' });
  const info = h('div', { class: 'short-info' }, loading());
  const side = h('div', { class: 'short-side' });
  const wrap = h('div', { class: 'shorts' }, h('div', { class: 'short-col' }, stage, info), side);
  const root = h('div', {}, h('h1', { class: 'sr' }, 'Shorts'),
    context ? h('p', { class: 'context' }, 'Shorts von ', h('a', { href: `/channel/${context.id}/shorts` }, context.title))
      : chips(TOPICS, topic, (t) => (t ? `/shorts?thema=${encodeURIComponent(t)}` : '/shorts'), 'Themen'), wrap);
  let queue = context ? [...context.items] : [];
  let at = context ? queue.findIndex((v) => v.id === first) : 0;
  let next = context ? null : '';
  let busy = false;

  async function fill() {
    if (busy || next === null) return;
    busy = true;
    try {
      const data = await api('shorts', { q: topic, page: next }, signal);
      next = data.next;
      const fresh = data.items.filter((v) => !queue.some((x) => x.id === v.id));
      queue.push(...fresh.filter((v) => !store.wasSeen(v.id)), ...fresh.filter((v) => store.wasSeen(v.id)));
    } finally { busy = false; }
  }

  function show() {
    const v = queue[at];
    if (!v || signal.aborted) return;
    stage.replaceChildren();
    const url = `/shorts/${v.id}${topic ? `?thema=${encodeURIComponent(topic)}` : ''}`;
    history.replaceState(history.state, '', url);
    document.title = `${v.title || 'Shorts'} – AndoTUBE`;
    player.attach(stage, 'short');
    player.play(v, {
      href: url,
      onEnd: () => { if (store.settings.loop) player.replay(); else step(1); },
      onProgress: (id, pos) => store.progress(id, pos),
      onError: (code) => { if (!signal.aborted) showError(stage, v.id, code); },
    });
    store.see(v.id);
    if (v.title) store.watched({ ...v, short: true });
    info.replaceChildren(
      h('div', { class: 'bar' }, h('a', { class: 'owner', href: `/channel/${v.channelId}` }, avatar(v.avatar || v.owner?.avatar, v.channel), h('b', {}, v.channel)),
        v.channelId && subButton({ id: v.channelId, title: v.channel, avatar: v.avatar || v.owner?.avatar })),
      h('h2', {}, v.title));
    side.replaceChildren(
      h('button', { class: 'round', type: 'button', 'aria-label': 'Vorheriges Short', disabled: at === 0, onclick: () => step(-1) }, icon('up')),
      h('button', { class: 'round', type: 'button', 'aria-label': 'Nächstes Short', onclick: () => step(1) }, icon('down')),
      ...actions({ ...v, short: true }),
      h('a', { class: 'btn', href: `/watch?v=${v.id}` }, icon('comment'), h('span', {}, v.comments ? count(v.comments) : 'Kommentare')),
      toggleButton({ on: store.settings.loop, labels: ['Weiter nach Ende', 'Wiederholen'], action: () => { store.set('loop', !store.settings.loop); return store.settings.loop; } }));
  }

  async function step(dir) {
    if (dir > 0 && at + 1 >= queue.length) await fill().catch((e) => { if (e.name !== 'AbortError') toast(e.message); });
    if (signal.aborted) return;
    if (!queue[at + dir]) { if (dir > 0) toast('Das waren alle Shorts'); return; }
    at += dir;
    show();
  }

  async function start() {
    try {
      if (!context && /^[\w-]{11}$/.test(first)) {
        const v = await api(`video/${first}`, {}, signal);
        queue.push({ ...v, avatar: v.owner?.avatar });
        show();
        return;
      }
      if (!context) {
        // Nicht jede Suchseite enthält echte Shorts, deshalb höchstens eine zweite holen.
        await fill();
        if (!queue.length) await fill();
      }
      if (queue.length) show();
      else info.replaceChildren(empty('Keine Shorts gefunden', 'Versuche ein anderes Thema.'));
    } catch (e) {
      if (e.name !== 'AbortError') info.replaceChildren(problem(e, () => { info.replaceChildren(loading()); start(); }));
    }
  }

  // Wischen und Mausrad wirken neben dem Video; im Player selbst gehören Gesten YouTube.
  let y = null;
  wrap.addEventListener('touchstart', (e) => { y = e.touches[0].clientY; }, { passive: true });
  wrap.addEventListener('touchend', (e) => {
    const d = y === null ? 0 : y - e.changedTouches[0].clientY;
    y = null;
    if (Math.abs(d) > 50) step(Math.sign(d));
  });
  let wheel = 0;
  wrap.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (Date.now() - wheel < 600 || Math.abs(e.deltaY) < 8) return;
    wheel = Date.now();
    step(Math.sign(e.deltaY));
  }, { passive: false });
  return { title: 'Shorts', root, mount: start, step };
}

export function channel({ path, signal }) {
  const parts = path.split('/').filter(Boolean);
  const ref = parts[0] === 'channel' ? parts[1] || '' : parts[0];
  const tabs = [['videos', 'Videos'], ['shorts', 'Shorts'], ['live', 'Live'], ['playlists', 'Playlists'], ['info', 'Info']];
  const wanted = parts[0] === 'channel' ? parts[2] : parts[1];
  const tab = tabs.some(([t]) => t === wanted) ? wanted : 'videos';
  const root = h('div', {}, loading());
  const load = () => api(`channel/${ref}`, {}, signal).then((c) => {
    document.title = `${c.title} – AndoTUBE`;
    store.refreshSub(c);
    let content;
    if (tab === 'info') {
      content = h('div', { class: 'description' }, h('p', { class: 'facts' }, meta(c.videos !== null && `${c.videos.toLocaleString('de-DE')} Videos`, c.views !== null && `${c.views.toLocaleString('de-DE')} Aufrufe`)),
        h('div', { class: 'text' }, richText(c.description || 'Dieser Kanal hat keine Beschreibung.')));
    } else {
      const collected = { id: c.id, title: c.title, items: [] };
      content = pager({
        signal, cls: tab === 'shorts' ? 'grid tall' : 'grid',
        fetchPage: (page) => api(`channel/${c.id}/${tab}`, { page }, signal),
        onItems: (items) => { if (tab === 'shorts') { collected.items.push(...items.map((v) => ({ ...v, avatar: c.avatar }))); shortsContext = collected; } },
        render: (x) => {
          if (tab === 'playlists') return playlistCard(x);
          if (tab !== 'shorts') return videoCard({ ...x, avatar: c.avatar });
          const card = shortCard(x);
          card.addEventListener('click', () => { shortsContext = collected; }, true);
          return card;
        },
      });
    }
    root.replaceChildren(
      ...(c.banner ? [h('img', { class: 'banner', src: `${c.banner}=w1707-fcrop64=1,00005a57ffffa5a8-k-c0xffffffff-no-nd-rj`, alt: '', referrerpolicy: 'no-referrer', onerror: (e) => e.target.remove() })] : []),
      h('div', { class: 'channel-head' }, avatar(c.avatar, c.title, 'huge'),
        h('div', {}, h('h1', {}, c.title), h('p', {}, meta(c.handle, c.subs !== null && `${count(c.subs)} Abos`, c.videos !== null && `${count(c.videos)} Videos`))), subButton(c)),
      chips(tabs, tab, (t) => `/channel/${c.id}${t === 'videos' ? '' : `/${t}`}`, 'Kanalbereiche'), content);
  }).catch((e) => { if (e.name !== 'AbortError') root.replaceChildren(problem(e, () => { root.replaceChildren(loading()); load(); })); });
  load();
  return { title: 'Kanal', root, keep: true };
}

export function playlist({ query, signal }) {
  const id = query.get('list') || '';
  const head = h('div', {});
  return {
    title: 'Playlist', keep: true,
    root: h('div', {}, head, pager({
      signal, render: (v) => videoCard(v, { list: id }),
      fetchPage: (page) => api(`playlist/${encodeURIComponent(id)}`, { page }, signal),
      onItems: (items, data) => {
        if (!data.info) return;
        document.title = `${data.info.title} – AndoTUBE`;
        head.replaceChildren(heading(data.info.title, items[0] && h('a', { class: 'btn primary', href: `/watch?v=${items[0].id}&list=${encodeURIComponent(id)}` }, 'Alle abspielen')),
          h('p', { class: 'facts' }, h('a', { href: `/channel/${data.info.channelId}` }, data.info.channel), ` · ${data.info.count} Videos`));
      },
    })),
  };
}

async function feedItems(signal) {
  const ids = store.subs().map((c) => c.id).sort();
  const groups = [];
  for (let i = 0; i < ids.length; i += 30) groups.push(ids.slice(i, i + 30));
  const parts = await Promise.all(groups.map((g) => api('feed', { channels: g.join(',') }, signal)));
  return parts.flatMap((p) => p.items).sort((a, b) => b.published.localeCompare(a.published));
}

export function subscriptions({ query, signal }) {
  const subs = store.subs();
  if (!subs.length) {
    return { title: 'Abos', root: h('div', {}, heading('Abos'), empty('Noch keine Abos', 'Abonniere Kanäle, dann erscheinen ihre neuen Videos hier. Deine bisherigen YouTube-Abos kannst du in den Einstellungen importieren.', h('a', { class: 'btn', href: '/einstellungen' }, 'Abos importieren'))) };
  }
  const tab = query.get('ansicht') || '';
  const root = h('div', {}, heading('Abos'), chips([['', 'Videos'], ['shorts', 'Shorts'], ['kanaele', `Kanäle (${subs.length})`]], tab, (t) => (t ? `/abos?ansicht=${t}` : '/abos'), 'Ansicht'));
  if (tab === 'kanaele') root.append(h('div', { class: 'stack' }, subs.map(channelCard)));
  else {
    root.append(pager({
      signal, cls: tab ? 'grid tall' : 'grid', render: (v) => (tab ? shortCard(v) : videoCard(v)),
      fetchPage: async () => ({ items: (await feedItems(signal)).filter((v) => v.short === Boolean(tab)), next: null }),
      onItems: (items) => { if (tab) shortsContext = { id: '', title: 'deinen Abos', items }; },
    }));
  }
  return { title: 'Abos', root };
}

function localList(title, key, listId, hint) {
  return () => {
    const items = store.list(key);
    const root = h('div', {});
    const draw = (list) => root.replaceChildren(
      heading(title,
        listId && list[0] && h('a', { class: 'btn primary', href: `/watch?v=${list[0].id}&list=${listId}` }, 'Alle abspielen'),
        list.length > 0 && h('button', { class: 'btn', type: 'button', onclick: () => { if (confirm(`„${title}“ wirklich leeren?`)) { store.clear(key); draw([]); } } }, 'Leeren')),
      list.length ? h('div', { class: 'grid' }, list.map((v) => videoCard(v, { list: listId, onRemove: (x) => store.remove(key, x.id) }))) : empty('Noch leer', hint));
    draw(items);
    return { title, root };
  };
}
export const historyView = localList('Verlauf', 'history', '', 'Videos, die du dir ansiehst, erscheinen hier.');
export const later = localList('Später ansehen', 'later', 'spaeter', 'Tippe bei einem Video auf die Uhr, um es hier zu speichern.');
export const likes = localList('Videos, die du magst', 'likes', 'likes', 'Tippe unter einem Video auf „Mag ich“, um es hier zu sammeln.');

export function library() {
  const link = (href, ic, name, n) => h('a', { href, class: 'lib' }, icon(ic), h('span', {}, name), h('small', {}, n));
  return { title: 'Mediathek', root: h('div', {}, heading('Mediathek'), h('div', { class: 'libs' },
    link('/verlauf', 'history', 'Verlauf', store.list('history').length),
    link('/spaeter', 'later', 'Später ansehen', store.list('later').length),
    link('/likes', 'like', 'Videos, die du magst', store.list('likes').length),
    link('/abos?ansicht=kanaele', 'subs', 'Abonnierte Kanäle', store.subs().length),
    link('/einstellungen', 'settings', 'Einstellungen', ''))) };
}

const REGIONS = ['DE', 'AT', 'CH', 'HR', 'BA', 'RS', 'SI', 'US', 'GB', 'FR', 'IT', 'ES', 'NL', 'PL', 'TR', 'BR', 'IN', 'JP', 'KR'];
export function settings() {
  const names = new Intl.DisplayNames('de', { type: 'region' });
  const s = store.settings;
  const regions = REGIONS.includes(s.region) ? REGIONS : [s.region, ...REGIONS];
  const check = (key, label) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: s[key], onchange: (e) => store.set(key, e.target.checked) }), label);
  const file = h('input', { type: 'file', accept: '.json,.csv', class: 'sr', id: 'import', onchange: async () => {
    if (!file.files[0]) return;
    try {
      const n = store.import(await file.files[0].text());
      toast(`Import fertig, ${n} neue Abos`);
    } catch (e) { toast(e instanceof SyntaxError ? 'Diese Datei ist beschädigt.' : e.message); }
    file.value = '';
  } });
  return { title: 'Einstellungen', root: h('div', { class: 'settings' }, heading('Einstellungen'),
    h('section', {}, h('h2', {}, 'Anzeige'),
      h('label', { class: 'pick' }, h('span', {}, 'Farbschema'), h('select', { onchange: (e) => {
        store.set('theme', e.target.value);
        if (e.target.value === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = e.target.value;
      } }, [['auto', 'Wie das Gerät'], ['dark', 'Dunkel'], ['light', 'Hell']].map(([v, n]) => h('option', { value: v, selected: v === s.theme }, n)))),
      h('label', { class: 'pick' }, h('span', {}, 'Land für Trends und Suche'), h('select', { onchange: (e) => store.set('region', e.target.value) },
        regions.map((r) => h('option', { value: r, selected: r === s.region }, names.of(r)))))),
    h('section', {}, h('h2', {}, 'Wiedergabe'), check('autoplay', 'Nächstes Video automatisch abspielen'), check('loop', 'Shorts wiederholen'), check('keepHistory', 'Verlauf und Suchbegriffe merken')),
    h('section', {}, h('h2', {}, 'Deine Daten'),
      h('p', {}, 'Abos, Verlauf und Listen liegen nur in diesem Browser. Sichere sie, bevor du Browserdaten löschst oder das Gerät wechselst.'),
      h('p', {}, 'YouTube-Abos übernehmen: Exportiere sie bei Google Takeout und wähle hier die Datei subscriptions.csv (deutsch: Abos.csv) aus.'),
      h('div', { class: 'actions' }, h('label', { class: 'btn', for: 'import' }, 'Datei importieren'), file,
        h('button', { class: 'btn', type: 'button', onclick: () => {
          const url = URL.createObjectURL(new Blob([store.export()], { type: 'application/json' }));
          h('a', { href: url, download: 'andotube-sicherung.json' }).click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        } }, 'Sicherung speichern'),
        h('button', { class: 'btn danger', type: 'button', onclick: () => { if (confirm('Wirklich alle Abos, Listen und Einstellungen in diesem Browser löschen?')) { store.reset(); location.reload(); } } }, 'Alles löschen'))),
    h('section', {}, h('h2', {}, 'Tastenkürzel'), h('p', {}, '/ Suche · K Pause · J und L 10 Sekunden zurück und vor · M Ton · F Vollbild · T Kinomodus · Umschalt+N nächstes Video · Pfeile hoch und runter bei Shorts')),
    h('section', {}, h('h2', {}, 'Über diese Seite'),
      h('p', {}, 'AndoTUBE nutzt die YouTube API Services und den offiziellen YouTube-Player und gehört nicht zu YouTube oder Google. Die Seite selbst zeigt keine Werbung. Ob im Player welche läuft, entscheidet YouTube. Beim Abspielen gelten die ',
        h('a', { href: 'https://www.youtube.com/t/terms', target: '_blank', rel: 'noopener' }, 'YouTube-Nutzungsbedingungen'), ' und die ',
        h('a', { href: 'https://policies.google.com/privacy', target: '_blank', rel: 'noopener' }, 'Datenschutzerklärung von Google'), '.'))) };
}
