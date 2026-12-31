// Gegenstück zu src/main für Plattformen, auf denen die ganze App in einer Webansicht läuft.
// Das Gerät selbst steckt hinter `platform`: Zugang verwahren, HTTP, Videobild.
import { XtreamClient, XtreamError, parseServerInput, explainFailure } from './xtream.mjs';
import { platform } from './platform.js';
import { enableRemote, holdFocus, moveFocus, typeOnDemand } from './focus.js';
import * as store from './store.js';

const LIST_MAX_AGE = 24 * 3600;
const RETRY_DELAYS = [400, 1500, 4000];
const DEFAULT_USER_AGENT = `IPTV/${platform.version}`;
const EMPTY_USER = { favorites: { live: [], movies: [], series: [] }, recent: [], progress: {} };
const DEFAULT_SETTINGS = { format: 'ts', hwdec: true, language: 'de', userAgent: '' };

const listeners = new Map();
const emit = (channel, data) => listeners.get(channel)?.forEach((fn) => fn(data));

let client = null;
let account = null;
let user = structuredClone(EMPTY_USER);
let settings = { ...DEFAULT_SETTINGS };
const epgCache = new Map();
const userAgent = () => settings.userAgent || DEFAULT_USER_AGENT;

/* ---------- Zugang und Listen ---------- */

const ready = (async () => {
  user = { ...structuredClone(EMPTY_USER), ...(await store.read('user')) };
  settings = { ...DEFAULT_SETTINGS, ...(await store.read('settings')) };
  platform.setUserAgent(userAgent());
  const saved = platform.loadSecret();
  if (saved) client = createClient(saved);
})();

function createClient({ base, username, password }) {
  platform.allow(new URL(base).host);
  return new XtreamClient({ base, username, password, fetchImpl: platform.fetch });
}

function requireClient() {
  if (!client) throw new XtreamError('auth', 'Du bist nicht angemeldet.');
  return client;
}

const sessionInfo = () => ({ loggedIn: Boolean(client), server: client?.base ?? '', username: client?.username ?? '', account });

async function login({ server, username, password }) {
  const parsed = parseServerInput(server);
  const name = String(username ?? '').trim() || parsed.username;
  const pass = String(password ?? '').trim() || parsed.password;
  if (!name || !pass) throw new XtreamError('input', 'Benutzername und Passwort fehlen noch.');
  const bases = [parsed.base];
  if (parsed.assumedScheme) {
    bases.push(parsed.base.startsWith('https:') ? parsed.base.replace('https:', 'http:') : parsed.base.replace('http:', 'https:'));
  }
  let failure;
  for (const base of bases) {
    const candidate = createClient({ base, username: name, password: pass });
    try {
      account = await candidate.account();
      platform.saveSecret({ base, username: name, password: pass });
      client = candidate;
      return sessionInfo();
    } catch (err) {
      failure ??= err;
      if (err.code !== 'network' && err.code !== 'timeout') throw err;
    }
  }
  throw failure;
}

async function logout() {
  stop();
  client = null;
  account = null;
  user = structuredClone(EMPTY_USER);
  epgCache.clear();
  platform.clearSecret();
  await store.clear();
  await store.write('settings', settings);
  return sessionInfo();
}

async function getLibrary(kind, force) {
  const cached = await store.read(`list:${kind}`);
  if (cached && !force && Date.now() / 1000 - cached.loadedAt < LIST_MAX_AGE) return cached;
  try {
    const fresh = await requireClient().library(kind);
    // Kein Platz auf dem Gerät ist kein Grund, die Liste nicht anzuzeigen.
    await store.write(`list:${kind}`, fresh).catch(() => {});
    return fresh;
  } catch (err) {
    if (cached && !force) return { ...cached, stale: true };
    throw err;
  }
}

async function getEpg(id) {
  const hit = epgCache.get(id);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.items;
  const items = await requireClient().epg(id);
  epgCache.set(id, { at: Date.now(), items });
  return items;
}

let userTimer = null;
function saveUser(now = false) {
  clearTimeout(userTimer);
  if (now) return store.write('user', user);
  userTimer = setTimeout(() => store.write('user', user), 1500);
  return null;
}

/* ---------- Wiedergabe ---------- */

const emptyState = () => ({ status: 'idle', message: '', paused: false, position: 0, duration: 0, tracks: [], buffering: false, height: 0 });
let now = null;
let mode = 'preview';
let rect = null;
let state = emptyState();
let url = '';
let ticket = 0; // jeder Ladevorgang bekommt eine Nummer, Meldungen älterer Vorgänge werden verworfen
let retries = 0;
let retryTimer = null;
let savedAt = 0;
let suspended = false;
let frame = null;

const snapshot = () => ({ now, mode, fullscreen: mode === 'full', state: { ...state, volume: 100, muted: false } });
const broadcast = () => emit('player:update', snapshot());

function setStatus(status, message = '') {
  state.status = status;
  state.message = message;
  layout();
  broadcast();
}

function play(item) {
  if (!['live', 'movie', 'episode'].includes(item?.kind)) throw new Error('Unbekannte Art von Stream.');
  saveProgress();
  clearTimeout(retryTimer);
  retries = 0;
  now = {
    kind: item.kind,
    key: `${item.kind}:${item.id}`,
    id: String(item.id),
    ext: item.kind === 'live' ? settings.format : item.ext,
    title: String(item.title ?? ''),
    subtitle: String(item.subtitle ?? ''),
    icon: String(item.icon ?? ''),
    seriesId: item.seriesId ? String(item.seriesId) : '',
    hasNext: Boolean(item.hasNext),
    hasPrev: Boolean(item.hasPrev),
  };
  const saved = user.progress[now.key];
  const start = now.kind !== 'live' && item.resume !== false && saved && !saved.done ? saved.pos : 0;
  url = requireClient().streamUrl(now.kind, now.id, now.ext);
  state = { ...emptyState(), status: 'loading' };
  if (item.mode) mode = item.mode;
  layout();
  broadcast();
  load(start);
}

function load(start) {
  state.paused = false;
  ticket += 1;
  platform.load({ url, start, ticket, live: now.kind === 'live', hwdec: settings.hwdec, language: settings.language, userAgent: userAgent() });
}

function stop() {
  if (!now) return;
  saveProgress();
  saveUser(true);
  clearTimeout(retryTimer);
  now = null;
  ticket += 1;
  state = emptyState();
  platform.stop();
  layout();
  broadcast();
}

function setMode(next) {
  if (!now || mode === next) return;
  mode = next === 'full' ? 'full' : 'preview';
  layout();
  broadcast();
}

function back() {
  if (now?.kind === 'live') setMode('preview');
  else stop();
}

function command(name, value) {
  if (!now) return;
  const live = now.kind === 'live';
  switch (name) {
    case 'pause': platform.pause(!state.paused); break;
    case 'seek': seek(Number(value) || 0); break;
    case 'seek-by': if (!live) seek(state.position + (Number(value) || 0)); break;
    case 'audio': platform.audio(Number(value)); break;
    case 'subtitle': platform.subtitle(value === null ? -1 : Number(value)); break;
    case 'expand': setMode('full'); break;
    case 'back': back(); break;
    case 'retry':
      retries = 0;
      setStatus('loading');
      load(live ? 0 : state.position);
      break;
    case 'next':
    case 'prev': emit('player:zap', name); break;
  }
}

function seek(position) {
  const target = Math.max(0, Math.min(position, state.duration ? state.duration - 2 : position));
  state.position = target; // sofort anzeigen, mehrfaches Drücken summiert sich
  platform.seek(target);
  broadcast();
}

function saveProgress(done = false) {
  if (!now || now.kind === 'live') return;
  const { position, duration } = state;
  savedAt = position;
  if (!done && (!duration || position < 5)) return;
  user.progress[now.key] = { pos: Math.floor(position), dur: Math.floor(duration), done: done || position > duration * 0.95 };
  saveUser();
}

function started() {
  setStatus('playing');
  const { hasNext, hasPrev, ...entry } = now;
  const recent = user.recent.filter((r) => r.key !== entry.key && !(entry.seriesId && r.seriesId === entry.seriesId));
  user.recent = [{ ...entry, at: Date.now() }, ...recent].slice(0, 30);
  saveUser();
}

async function ended(failed) {
  const { position, duration } = state;
  const live = now.kind === 'live';
  if (!live && !failed && (!duration || position > duration * 0.95 || duration - position < 60)) {
    saveProgress(true);
    emit('player:finished', now);
    return;
  }
  setStatus('loading', 'Verbindung unterbrochen, neuer Versuch.');
  const mine = ticket;
  // Der Player verrät den Grund nicht, der Server schon.
  const code = await platform.probe(url);
  if (mine !== ticket || !now || suspended) return;
  if ([401, 403, 404].includes(code) || retries >= RETRY_DELAYS.length) {
    setStatus('error', explainFailure(code >= 400 ? `HTTP error ${code}` : code === 0 ? 'timeout' : '', now.kind));
    return;
  }
  retryTimer = setTimeout(() => load(live ? 0 : position), RETRY_DELAYS[retries]);
  retries += 1;
}

platform.onEvent = (event, data) => {
  if (event === 'back') {
    if (now && mode === 'full') {
      const page = frame.contentDocument;
      if (page.querySelector('.menu')) page.querySelector('.controls').click();
      else if (page.body.classList.contains('steer')) page.body.classList.remove('steer', 'awake');
      else back();
    } else emit('host:back');
    return;
  }
  if (event === 'key') return void (now && command(data));
  if (event === 'suspend') return suspend();
  if (event === 'resume') return resume();
  if (event === 'tap') return setMode('full');
  if (!now || data.ticket !== ticket) return;
  switch (event) {
    case 'time':
      if (state.status === 'loading') started();
      state.position = data.value;
      if (Math.abs(data.value - savedAt) > 10) saveProgress();
      if (retries && data.value > 10) retries = 0;
      break;
    case 'duration': state.duration = data.value; break;
    case 'paused': state.paused = data.value; break;
    case 'buffering': if (state.buffering === data.value) return; state.buffering = data.value; break;
    case 'tracks': state.tracks = data.value; break;
    case 'height': state.height = data.value; break;
    case 'ended': return void ended(false);
    case 'error': return void ended(true);
  }
  broadcast();
};

/** App im Hintergrund: Stream freigeben, damit der Zugang nicht belegt bleibt. */
function suspend() {
  if (!now) return;
  suspended = true;
  clearTimeout(retryTimer);
  saveProgress();
  saveUser(true);
  ticket += 1;
  platform.stop();
}
function resume() {
  if (!suspended) return;
  suspended = false;
  if (!now || state.status === 'error') return;
  setStatus('loading');
  load(now.kind === 'live' ? 0 : state.position);
}

/* ---------- Anordnung von Video, App und Bedienelementen ---------- */

/**
 * Vorschau: Das Bild liegt vor der App im Rahmen. Groß: Es liegt dahinter, die App wird
 * durchsichtig und nur die Bedienelemente bleiben stehen. Lädt es noch oder gab es einen
 * Fehler, bleibt es hinten, damit die Meldung zu sehen ist.
 */
let restoreFocus = () => {};
function layout() {
  if (!frame) return;
  const full = Boolean(now) && mode === 'full';
  const covered = Boolean(document.querySelector('.library.picking'));
  const shown = Boolean(now) && (full || (Boolean(rect) && !covered));
  document.documentElement.classList.toggle('cinema', full);
  frame.hidden = !shown;
  const box = full || !rect ? { x: 0, y: 0, width: innerWidth, height: innerHeight } : rect;
  Object.assign(frame.style, full ? { left: 0, top: 0, width: '100%', height: '100%' } : { left: `${box.x}px`, top: `${box.y}px`, width: `${box.width}px`, height: `${box.height}px` });
  platform.arrange({ full, front: shown && !full && state.status === 'playing', playing: Boolean(now), ...box, page: innerWidth });
  if (full && document.activeElement !== frame) frame.contentWindow.focus();
  if (!full && document.activeElement === frame) {
    frame.blur();
    window.focus();
    document.querySelector('.vgrid')?.focus();
    restoreFocus();
  }
}

/** Tasten bei großem Bild. OK holt die Knöpfe, danach wandert das Steuerkreuz über sie. */
function cinemaKey(e) {
  if (!now || mode !== 'full' || e.ctrlKey || e.altKey || e.metaKey) return;
  const page = frame.contentDocument;
  const steering = page.body.classList.contains('steer');
  const arrow = e.key.startsWith('Arrow');
  if (steering || state.status === 'error') {
    if (arrow) {
      moveFocus(page, e.key, page.querySelector('.menu') ?? page.querySelector('.status.failed') ?? page);
      e.preventDefault();
    }
    emit('player:activity');
    return;
  }
  const live = now.kind === 'live';
  const action = {
    ' ': ['pause'],
    ArrowLeft: ['seek-by', -10],
    ArrowRight: ['seek-by', 10],
    ArrowUp: live ? ['prev'] : null,
    ArrowDown: live ? ['next'] : null,
    PageUp: ['prev'],
    PageDown: ['next'],
    Escape: ['back'],
  }[e.key];
  if (e.key === 'Enter') {
    page.body.classList.add('steer');
    page.querySelector('.round.big').focus();
  } else if (action) command(...action);
  else return;
  e.preventDefault();
  emit('player:activity');
}

/* ---------- Schnittstelle zur Oberfläche ---------- */

const handlers = {
  'session:get': () => sessionInfo(),
  'session:login': login,
  'session:logout': logout,
  'session:refresh': async () => {
    account = await requireClient().account();
    return sessionInfo();
  },
  'library:get': getLibrary,
  'info:movie': (id) => requireClient().movieInfo(String(id)),
  'info:series': (id) => requireClient().seriesInfo(String(id)),
  'epg:get': (id) => getEpg(String(id)),
  'user:get': () => structuredClone(user),
  'user:favorite': async (kind, id) => {
    const set = new Set(user.favorites[kind]);
    if (!set.delete(id)) set.add(id);
    user.favorites[kind] = [...set];
    await saveUser(true);
    return structuredClone(user.favorites);
  },
  'settings:get': () => ({ ...settings, defaultUserAgent: DEFAULT_USER_AGENT }),
  'settings:set': async (patch) => {
    settings = { ...settings, ...patch };
    platform.setUserAgent(userAgent());
    await store.write('settings', settings);
    return { ...settings, defaultUserAgent: DEFAULT_USER_AGENT };
  },
  'network:get': () => platform.contacts(),
  'player:play': play,
  'player:stop': stop,
  'player:mode': setMode,
  'player:rect': (next) => { rect = next; layout(); },
  'player:command': command,
  'player:snapshot': snapshot,
  'host:exit': () => platform.exit(),
};

window.tv = {
  device: platform.device,
  image: platform.image,
  call: async (channel, ...args) => {
    await ready;
    try {
      return await handlers[channel](...args);
    } catch (err) {
      throw { code: err.code ?? 'internal', message: err.message };
    }
  },
  on: (channel, listener) => {
    if (!listeners.has(channel)) listeners.set(channel, new Set());
    listeners.get(channel).add(listener);
  },
};

document.body.classList.add(platform.device);
if (platform.device === 'tv') document.querySelector('meta[name=viewport]').content = 'width=1280';
frame = document.createElement('iframe');
frame.id = 'overlay';
frame.title = 'Wiedergabe';
frame.hidden = true;
frame.src = 'overlay.html';
frame.addEventListener('load', () => frame.contentWindow.addEventListener('keydown', cinemaKey, true));
document.body.append(frame);
addEventListener('keydown', cinemaKey, true);
addEventListener('resize', layout);
if (platform.device === 'tv') {
  typeOnDemand(document, platform.showKeyboard);
  restoreFocus = holdFocus(document.getElementById('stage'));
}
enableRemote(document);
