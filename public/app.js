import { store } from './store.js';
import { player } from './player.js';
import { empty, icon, internalLink, h } from './ui.js';
import * as views from './views.js';

const main = document.getElementById('main');
const nav = document.getElementById('nav');
const form = document.getElementById('search');
const input = form.elements.q;

for (const el of document.querySelectorAll('[data-icon]')) el.append(icon(el.dataset.icon));

const NAV = [['/', 'home', 'Start'], ['/shorts', 'shorts', 'Shorts'], ['/abos', 'subs', 'Abos'], ['/mediathek', 'library', 'Mediathek'],
  ['/verlauf', 'history', 'Verlauf'], ['/spaeter', 'later', 'Später'], ['/likes', 'like', 'Mag ich'], ['/einstellungen', 'settings', 'Einstellungen']];
nav.append(...NAV.map(([href, ic, name], i) => h('a', { href, class: i > 3 ? 'wide-only' : i === 3 ? 'small-only' : '' }, icon(ic), h('span', {}, name))));

const ROUTES = {
  '': views.home, results: views.results, watch: views.watch, shorts: views.shorts, channel: views.channel, playlist: views.playlist,
  abos: views.subscriptions, verlauf: views.historyView, spaeter: views.later, likes: views.likes, mediathek: views.library, einstellungen: views.settings,
};

let page = null; // { key, view, abort, scroll }
const kept = new Map(); // fertige Listen, damit "Zurück" sofort an die alte Stelle springt
let counter = Date.now();

function leave() {
  if (!page) return;
  if (page.view.keep) {
    kept.set(page.key, { ...page, scroll: page.scroll });
    if (kept.size > 8) { const [k, old] = kept.entries().next().value; old.abort.abort(); kept.delete(k); }
  } else page.abort.abort();
}

function render(restore) {
  leave();
  const key = history.state?.key;
  const url = new URL(location.href);
  const old = restore && kept.get(key);
  if (old) kept.delete(key);
  const first = url.pathname.split('/')[1];
  const abort = old?.abort || new AbortController();
  let view = old?.view;
  if (!view) {
    const make = Object.hasOwn(ROUTES, first) ? ROUTES[first] : first.startsWith('@') || first.startsWith('%40') ? views.channel : null;
    view = make ? make({ path: url.pathname, query: url.searchParams, signal: abort.signal, go })
      : { title: 'Nicht gefunden', root: empty('Diese Seite gibt es nicht', 'Vielleicht ist der Link veraltet.', h('a', { class: 'btn', href: '/' }, 'Zur Startseite')) };
  }
  page = { key, view, abort, scroll: old?.scroll || 0 };
  if (!view.mount) player.detach();
  main.replaceChildren(view.root);
  document.title = old?.title || `${view.title} – AndoTUBE`;
  for (const a of nav.children) {
    const path = a.getAttribute('href');
    if (path === '/' ? url.pathname === '/' : url.pathname.startsWith(path)) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  input.value = first === 'results' ? url.searchParams.get('q') || '' : '';
  document.getElementById('recent').replaceChildren(...store.searches().map((s) => h('option', { value: s })));
  scrollTo(0, page.scroll);
  view.mount?.();
}

export function go(href, { replace = false } = {}) {
  const url = new URL(href, location.origin);
  if (page) page.title = document.title;
  counter += 1;
  history[replace ? 'replaceState' : 'pushState']({ key: counter }, '', url);
  render(false);
  main.focus({ preventScroll: true });
}

history.scrollRestoration = 'manual';
if (!history.state?.key) history.replaceState({ key: counter }, '');
addEventListener('popstate', () => { if (page) page.title = document.title; render(true); });
addEventListener('scroll', () => { if (page) page.scroll = scrollY; }, { passive: true });

document.addEventListener('click', (e) => {
  const a = e.target.closest('a[href]');
  if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || a.target || a.hasAttribute('download')) return;
  const url = new URL(a.href);
  if (url.origin !== location.origin || a.getAttribute('href').startsWith('#')) return;
  e.preventDefault();
  go(url.href);
});
document.addEventListener('go', (e) => go(e.detail));

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const q = input.value.trim();
  if (!q) return;
  input.blur();
  const direct = internalLink(q);
  if (!direct) store.addSearch(q);
  go(direct || `/results?q=${encodeURIComponent(q)}`);
});

document.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || e.target.closest('input, select, textarea')) return;
  if (e.key === '/') { e.preventDefault(); input.focus(); return; }
  if (page?.view.step && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    e.preventDefault();
    page.view.step(e.key === 'ArrowDown' ? 1 : -1);
    return;
  }
  if (!player.current) return;
  if (e.key === 'N') { page.view.playNext?.(); return; }
  const act = { k: () => player.toggle(), j: () => player.skip(-10), l: () => player.skip(10), m: () => player.mute(), f: () => player.fullscreen(), t: () => page.view.theater?.() }[e.key];
  act?.();
});

render(false);
