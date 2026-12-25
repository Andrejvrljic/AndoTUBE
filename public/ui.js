import { store } from './store.js';

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(3).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

const PATHS = {
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm5 12 5 5',
  home: 'm3 11 9-8 9 8v10h-6v-6H9v6H3z',
  shorts: 'M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Zm3 7v6l5-3z',
  subs: 'M3 9h18v12H3zM5 5h14M8 2h8m-6 10v6l5-3z',
  library: 'M4 4v16M9 4v16m4-15 5 15',
  history: 'M4 12a8 8 0 1 0 3-6.200L4 8m0-5v5h5m3-1v5l3 2',
  later: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 4v5l4 2',
  like: 'M7 10v11H3V10zm0 0 5-8c2 0 3 1.500 2.500 3.500L14 9h6l-2 12H7',
  settings: 'M4 7h9m4 0h3M4 17h3m4 0h9M13 7a2 2 0 1 0 4 0 2 2 0 0 0-4 0Zm-6 10a2 2 0 1 0 4 0 2 2 0 0 0-4 0Z',
  close: 'm5 5 14 14M19 5 5 19',
  up: 'm5 15 7-7 7 7',
  down: 'm5 9 7 7 7-7',
  share: 'M14 4h6v6m0-6-9 9M18 14v6H4V6h6',
  theater: 'M2 6h20v12H2z',
  next: 'M5 5v14l10-7zM19 5v14',
  comment: 'M3 4h18v13H9l-6 4z',
};
export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  svg.classList.add('icon');
  const p = document.createElementNS(svg.namespaceURI, 'path');
  p.setAttribute('d', PATHS[name]);
  svg.append(p);
  return svg;
}

const compact = new Intl.NumberFormat('de-DE', { notation: 'compact', maximumFractionDigits: 1 });
const relative = new Intl.RelativeTimeFormat('de', { numeric: 'auto' });
export const count = (n) => compact.format(n);
export const fullDate = (iso) => new Date(iso).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });

export function ago(iso) {
  const s = (new Date(iso) - Date.now()) / 1000;
  if (Number.isNaN(s)) return '';
  for (const [unit, len] of [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]]) {
    if (Math.abs(s) >= len) return relative.format(Math.trunc(s / len), unit);
  }
  return 'gerade eben';
}

export function clock(sec) {
  const s = Math.floor(sec % 60);
  const m = Math.floor(sec / 60) % 60;
  const hrs = Math.floor(sec / 3600);
  const pad = (n) => String(n).padStart(2, '0');
  return hrs ? `${hrs}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

let timer;
export function toast(text) {
  const el = document.getElementById('toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(timer);
  timer = setTimeout(() => el.classList.remove('show'), 3200);
}

export function avatar(url, name, cls = '') {
  const letter = h('span', { class: `avatar ${cls}`, 'aria-hidden': 'true' }, (name || '?').trim().charAt(0).toUpperCase());
  if (url) {
    const img = h('img', { src: url, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' });
    img.addEventListener('error', () => img.remove());
    letter.append(img);
  }
  return letter;
}

export const meta = (...parts) => parts.filter(Boolean).join(' · ');
const views = (v) => (v.views !== null && v.views !== undefined ? `${count(v.views)} Aufrufe` : '');

export function toggleButton({ on, labels, iconName, action, cls = '' }) {
  const btn = h('button', { class: `btn ${cls}`, type: 'button' });
  const draw = (state) => {
    btn.setAttribute('aria-pressed', String(state));
    btn.replaceChildren(...(iconName ? [icon(iconName)] : []), h('span', {}, labels[state ? 1 : 0]));
  };
  draw(on);
  btn.addEventListener('click', () => draw(action()));
  return btn;
}

export const subButton = (channel) => toggleButton({
  on: store.isSub(channel.id), labels: ['Abonnieren', 'Abonniert'], cls: 'sub',
  action: () => {
    const now = store.toggleSub(channel);
    toast(now ? `${channel.title} abonniert` : `Abo von ${channel.title} beendet`);
    return now;
  },
});

export function videoCard(v, { list, onRemove, row } = {}) {
  if (v.short && !row && !list && !onRemove) return shortCard(v);
  const href = `/watch?v=${v.id}${list ? `&list=${encodeURIComponent(list)}` : ''}`;
  const done = store.fraction(v.id);
  const badge = v.live ? h('span', { class: 'badge live' }, 'LIVE')
    : v.upcoming ? h('span', { class: 'badge' }, 'Bald')
      : v.duration ? h('span', { class: 'badge' }, clock(v.duration)) : null;
  const later = h('button', {
    class: 'quick', type: 'button', 'aria-label': onRemove ? 'Aus Liste entfernen' : 'Später ansehen',
    title: onRemove ? 'Aus Liste entfernen' : 'Später ansehen',
    onclick: () => {
      if (onRemove) { onRemove(v); card.remove(); return; }
      toast(store.toggle('later', v) ? 'Unter „Später ansehen“ gespeichert' : 'Aus „Später ansehen“ entfernt');
    },
  }, icon(onRemove ? 'close' : 'later'));
  const card = h('article', { class: `card${row ? ' row' : ''}` },
    h('div', { class: 'thumb' },
      h('a', { href, tabindex: '-1', 'aria-hidden': 'true' }, h('img', { src: v.thumb, alt: '', loading: 'lazy' })),
      badge, done > 0.02 && h('span', { class: 'done', style: `width:${done * 100}%` }), later),
    h('div', { class: 'info' },
      !row && h('a', { href: `/channel/${v.channelId}`, tabindex: '-1', 'aria-hidden': 'true' }, avatar(v.avatar, v.channel)),
      h('div', {},
        h('h3', {}, h('a', { href }, v.title)),
        h('p', {}, h('a', { href: `/channel/${v.channelId}` }, v.channel)),
        h('p', {}, meta(views(v), v.published && ago(v.published))))));
  return card;
}

export const shortCard = (v) => h('article', { class: 'card short' },
  h('a', { class: 'thumb', href: `/shorts/${v.id}`, tabindex: '-1', 'aria-hidden': 'true' }, h('img', { src: v.thumb, alt: '', loading: 'lazy' })),
  h('h3', {}, h('a', { href: `/shorts/${v.id}` }, v.title)), h('p', {}, views(v)));

export const channelCard = (c) => h('article', { class: 'channel-card' },
  h('a', { href: `/channel/${c.id}`, tabindex: '-1', 'aria-hidden': 'true' }, avatar(c.avatar, c.title, 'big')),
  h('div', {}, h('h3', {}, h('a', { href: `/channel/${c.id}` }, c.title)),
    h('p', {}, meta(c.handle, c.subs !== null && c.subs !== undefined && `${count(c.subs)} Abos`))),
  subButton(c));

export const playlistCard = (p) => h('article', { class: 'card' },
  h('div', { class: 'thumb' }, h('a', { href: `/playlist?list=${p.id}`, tabindex: '-1', 'aria-hidden': 'true' }, h('img', { src: p.thumb, alt: '', loading: 'lazy' })),
    p.count !== null && h('span', { class: 'badge' }, `${p.count} Videos`)),
  h('div', { class: 'info' }, h('div', {}, h('h3', {}, h('a', { href: `/playlist?list=${p.id}` }, p.title)), h('p', {}, p.channel))));

export const empty = (title, text, action) => h('div', { class: 'empty' }, h('h2', {}, title), h('p', {}, text), action);
export const loading = () => h('p', { class: 'loading', role: 'status' }, 'Wird geladen …');

export function problem(e, retry) {
  if (e.code === 'no_key' || e.code === 'bad_key') {
    return empty(e.code === 'no_key' ? 'Fast fertig: Der YouTube-Schlüssel fehlt noch' : 'Google lehnt den YouTube-Schlüssel ab',
      'Lege in GitHub unter Settings → Secrets and variables → Actions das Secret YOUTUBE_API_KEY an und starte den Workflow „Deploy“ neu. Die genauen Schritte stehen in der README.');
  }
  if (e.code === 'quota') {
    return empty('Für heute ist das YouTube-Kontingent aufgebraucht',
      'Google setzt es täglich um Mitternacht pazifischer Zeit zurück, das ist meist 9 Uhr in Deutschland. Direkte Videolinks kannst du weiter einfügen und abspielen.');
  }
  return empty('Das hat nicht geklappt', e.message || 'Bitte versuche es noch einmal.',
    retry && h('button', { class: 'btn', type: 'button', onclick: retry }, 'Erneut versuchen'));
}

// Macht Links, Hashtags und Zeitmarken klickbar, ohne je fremdes HTML einzusetzen.
export function richText(text, onSeek) {
  const out = [];
  let last = 0;
  for (const m of text.matchAll(/https?:\/\/[^\s<>"]+|(?<![\w:])(?:\d{1,2}:)?\d{1,2}:\d{2}(?![\w:])|(?<!\S)#[\p{L}\p{N}_]+/gu)) {
    out.push(text.slice(last, m.index));
    let t = m[0];
    if (t.startsWith('http')) {
      t = t.replace(/[).,!?;:]+$/, '');
      out.push(h('a', { href: internalLink(t) || t, ...(internalLink(t) ? {} : { target: '_blank', rel: 'noopener noreferrer' }) }, t));
    } else if (t.startsWith('#')) {
      out.push(h('a', { href: `/results?q=${encodeURIComponent(t)}` }, t));
    } else {
      const sec = t.split(':').reduce((a, n) => a * 60 + Number(n), 0);
      out.push(onSeek ? h('button', { class: 'time', type: 'button', onclick: () => onSeek(sec) }, t) : t);
    }
    last = m.index + t.length;
  }
  out.push(text.slice(last));
  return out;
}

// YouTube-Adressen auf die passende Seite hier umleiten.
export function internalLink(text) {
  let u;
  try { u = new URL(/^https?:/.test(text) ? text : `https://${text}`); } catch { return null; }
  const host = u.hostname.replace(/^(www|m|music)\./, '');
  const id = (s) => /^[\w-]{11}$/.test(s || '');
  if (host === 'youtu.be') {
    const v = u.pathname.slice(1);
    return id(v) ? `/watch?v=${v}${u.searchParams.has('t') ? `&t=${parseInt(u.searchParams.get('t'), 10) || 0}` : ''}` : null;
  }
  if (host !== 'youtube.com') return null;
  const [, a, b] = u.pathname.split('/');
  if (a === 'watch' && id(u.searchParams.get('v'))) {
    const q = new URLSearchParams();
    for (const k of ['v', 'list']) if (u.searchParams.has(k)) q.set(k, u.searchParams.get(k));
    if (u.searchParams.has('t')) q.set('t', parseInt(u.searchParams.get('t'), 10) || 0);
    return `/watch?${q}`;
  }
  if ((a === 'live' || a === 'embed') && id(b)) return `/watch?v=${b}`;
  if (a === 'shorts' && id(b)) return `/shorts/${b}`;
  if (a === 'playlist' && u.searchParams.has('list')) return `/playlist?list=${encodeURIComponent(u.searchParams.get('list'))}`;
  if (a === 'channel' && b) return `/channel/${b}`;
  if (a?.startsWith('@')) return `/${a}`;
  return null;
}
