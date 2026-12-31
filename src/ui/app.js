import { pickCategories } from './views/shelf.js';
import { h, icon } from './ui.js';
import { loginView } from './views/login.js';
import { homeView } from './views/home.js';
import { liveView } from './views/live.js';
import { catalogView } from './views/catalog.js';
import { detailView } from './views/detail.js';
import { searchView } from './views/search.js';
import { settingsView } from './views/settings.js';

const stage = document.querySelector('#stage');
const bar = document.querySelector('#bar');
const toast = document.querySelector('#toast');
const AREAS = { live: 'Live-TV', movies: 'Filme', series: 'Serien' };
const SIGNS = { live: 'tv', movies: 'film', series: 'series' };
const { device = 'desktop' } = window.tv; // unter Windows nicht gesetzt
const brand = 'IPTV';

/** Gemeinsamer Zustand und die Wege zwischen den Ansichten. */
const app = {
  session: null,
  user: null,
  player: null,
  lists: {}, // je Bereich: { status, categories, items, byId, error }
  call: window.tv.call,
  areas: AREAS,

  say(message) {
    toast.textContent = message;
    toast.classList.add('on');
    clearTimeout(app.toastTimer);
    app.toastTimer = setTimeout(() => toast.classList.remove('on'), 5000);
  },

  async play(item) {
    try {
      await app.call('player:play', item);
    } catch (err) {
      app.say(err.message);
    }
  },

  isFavorite: (area, id) => app.user.favorites[area].includes(id),
  async toggleFavorite(area, id) {
    app.user.favorites = await app.call('user:favorite', area, id);
    current?.onUser?.();
  },

  async loadList(area, force = false) {
    const before = app.lists[area];
    app.lists[area] = { ...before, status: 'loading' };
    current?.onLists?.(area);
    try {
      const data = await app.call('library:get', area, force);
      app.lists[area] = { ...data, status: 'ready', byId: new Map(data.items.map((i) => [i.id, i])) };
      sections.delete(area);
    } catch (err) {
      app.lists[area] = before?.items ? before : { status: 'error', error: err.message };
      if (force) app.say(err.message);
    }
    current?.onLists?.(area);
  },

  async refreshSession() {
    try {
      app.session = await app.call('session:refresh');
      current?.onSession?.();
    } catch (err) {
      app.say(err.message);
    }
  },

  async enter(session) {
    app.session = session;
    app.user = await app.call('user:get');
    app.go('home', { fresh: true });
    // Nacheinander, weil viele Anbieter nur wenige Anfragen gleichzeitig zulassen.
    if (!session.account) await app.refreshSession();
    for (const area of Object.keys(AREAS)) await app.loadList(area);
  },

  go,
  back: () => go(...(trail.pop() ?? ['home'])),
};

const builders = { login: loginView, home: homeView, live: liveView, movies: catalogView, series: catalogView, detail: detailView, search: searchView, settings: settingsView };
const sections = new Map(); // Bereiche behalten Kategorie und Scrollposition
const trail = [];
let current = null;
let here = null;

function go(name, params = {}) {
  if (AREAS[name] && app.lists[name]?.status !== 'ready') {
    if (app.lists[name]?.status === 'error') app.loadList(name);
    else app.say(`Die Liste für ${AREAS[name]} wird noch geladen.`);
    return;
  }
  // Nur Detailseiten führen zurück zu dem Ort, von dem aus sie geöffnet wurden.
  if (name === 'detail' && here && here[0] !== 'detail') trail.push(here);
  else if (name !== 'detail' && !(here?.[0] === 'detail')) trail.length = 0;
  current?.leave?.();
  if (app.player?.now) app.call('player:stop');
  here = [name, name === 'search' ? params : {}];

  const keep = Boolean(AREAS[name]);
  const view = (keep && sections.get(name)) || builders[name](app, { ...params, area: params.area ?? name });
  if (keep) sections.set(name, view);
  current = view;
  view.el.classList.add('view');
  stage.replaceChildren(view.el);
  document.body.dataset.view = name;
  drawBar(name, params);
  view.enter?.(params);
}

function drawBar(name, params) {
  if (name === 'login') {
    bar.replaceChildren(h('button', { class: 'home', tabIndex: -1 }, mark(), h('span', { class: 'brand' }, brand)));
    return;
  }
  const active = params.area ?? name;
  const entry = (id, label, sign, extra = '') =>
    h('button', { class: extra, 'data-area': id, 'aria-current': active === id ? 'page' : null, onclick: () => go(id) }, icon(sign), h('span', {}, label));
  bar.replaceChildren(
    h('button', { class: 'home', onclick: () => go('home') }, mark(), h('span', { class: 'brand' }, brand), h('span', { class: 'start' }, 'Start')),
    ...Object.entries(AREAS).map(([id, label]) => entry(id, label, SIGNS[id], 'area')),
    h('span', { class: 'grow' }),
    entry('search', 'Suche', 'search'),
    entry('settings', 'Einstellungen', 'sliders', 'prefs-link'),
  );
}

const mark = () => h('span', { class: 'mark' }, ['--yellow', '--cyan', '--magenta'].map((c) => h('i', { style: { background: `var(${c})` } })));

window.tv.on('player:update', async (snapshot) => {
  const wasPlaying = app.player?.now;
  app.player = snapshot;
  if (wasPlaying && !snapshot.now) app.user = await app.call('user:get');
  current?.onPlayer?.(snapshot, wasPlaying);
});
window.tv.on('player:zap', (direction) => current?.onZap?.(direction));
window.tv.on('player:finished', (item) => (current?.onFinished ? current.onFinished(item) : app.call('player:stop')));

if (device !== 'desktop') {
  window.tv.on('host:back', () => {
    const picking = stage.querySelector('.library.picking');
    if (picking) pickCategories(picking, false);
    else if (here[0] === 'detail') app.back();
    else if (!['home', 'login'].includes(here[0])) go('home');
    else app.call('host:exit');
  });
  window.tv.on('host:say', (message) => app.say(message));
}

document.addEventListener('keydown', (e) => {
  if (!app.session?.loggedIn || app.player?.mode === 'full' && app.player.now) return;
  const typing = e.target.matches('input, select');
  if ((e.ctrlKey && (e.key === 'k' || e.key === 'f')) || (e.key === '/' && !typing)) {
    e.preventDefault();
    go('search');
  } else if (e.key === 'Escape') {
    if (here[0] === 'detail') app.back();
    else if (here[0] !== 'home') go('home');
  } else if (e.key === 'Backspace' && !typing && here[0] === 'detail') {
    app.back();
  }
});

const session = await app.call('session:get');
if (session.loggedIn) app.enter(session);
else go('login');
