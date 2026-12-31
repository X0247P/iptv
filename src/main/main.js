'use strict';
const { app, BrowserWindow, ipcMain, net, safeStorage, session, Menu } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { XtreamClient, XtreamError, parseServerInput } = require('../shared/xtream.mjs');
const { JsonFile, CredentialStore } = require('./store');
const { NetworkGuard } = require('./network');
const { Playback } = require('./playback');
const { pageUrl, isOwnPage } = require('./pages');

const LIST_MAX_AGE = 24 * 3600;
const DEFAULT_USER_AGENT = `IPTV/${app.getVersion()}`;

// Version 1.0 hieß Testbild. Wer sie benutzt hat, behält Zugang, Favoriten und Verlauf.
const former = path.join(app.getPath('appData'), 'Testbild');
if (!app.commandLine.hasSwitch('user-data-dir') && fs.existsSync(path.join(former, 'testbild'))) app.setPath('userData', former);

if (!app.requestSingleInstanceLock()) app.exit(0);
Menu.setApplicationMenu(null);
app.setAppUserModelId('local.iptv.player');

let main;
let guard;
let playback;
let client = null;
let account = null;
let credentials;
let settings;
let library;
const epgCache = new Map();

const dataFile = (...p) => path.join(app.getPath('userData'), 'testbild', ...p);
const userAgent = () => settings.data.userAgent || DEFAULT_USER_AGENT;
const mpvBinary = () =>
  app.isPackaged ? path.join(process.resourcesPath, 'mpv', 'mpv.exe') : path.join(__dirname, '..', '..', 'vendor', 'mpv', 'mpv.exe');

function createClient({ base, username, password }) {
  guard.allow(base);
  return new XtreamClient({ base, username, password, fetchImpl: (url, init) => net.fetch(url, { ...init, cache: 'no-store', credentials: 'omit' }) });
}

function requireClient() {
  if (!client) throw new XtreamError('auth', 'Du bist nicht angemeldet.');
  return client;
}

async function login({ server, username, password }) {
  const parsed = parseServerInput(server);
  const user = String(username ?? '').trim() || parsed.username;
  const pass = String(password ?? '').trim() || parsed.password;
  if (!user || !pass) throw new XtreamError('input', 'Benutzername und Passwort fehlen noch.');

  const bases = [parsed.base];
  if (parsed.assumedScheme) {
    bases.push(parsed.base.startsWith('https:') ? parsed.base.replace('https:', 'http:') : parsed.base.replace('http:', 'https:'));
  }
  let failure;
  for (const base of bases) {
    const candidate = createClient({ base, username: user, password: pass });
    try {
      account = await candidate.account();
      await credentials.save({ base, username: user, password: pass });
      client = candidate;
      return sessionInfo();
    } catch (err) {
      failure ??= err;
      if (err.code !== 'network' && err.code !== 'timeout') throw err;
    }
  }
  throw failure;
}

function logout() {
  playback.stop();
  client = null;
  account = null;
  epgCache.clear();
  credentials.clear();
  library.reset();
  guard.reset();
  fs.rmSync(dataFile('lists'), { recursive: true, force: true });
  return sessionInfo();
}

const sessionInfo = () => ({
  loggedIn: Boolean(client),
  server: client?.base ?? '',
  username: client?.username ?? '',
  account,
});

async function getLibrary(kind, force) {
  if (!['live', 'movies', 'series'].includes(kind)) throw new XtreamError('input', 'Unbekannte Liste.');
  const file = dataFile('lists', `${kind}.json`);
  let cached = null;
  try {
    cached = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch { /* noch keine Liste gespeichert */ }
  if (cached && !force && Date.now() / 1000 - cached.loadedAt < LIST_MAX_AGE) return cached;
  try {
    const fresh = await requireClient().library(kind);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(fresh));
    return fresh;
  } catch (err) {
    if (cached && !force) return { ...cached, stale: true };
    throw err;
  }
}

async function getEpg(id) {
  const now = Date.now();
  const hit = epgCache.get(id);
  if (hit && now - hit.at < 5 * 60_000) return hit.items;
  const items = await requireClient().epg(id);
  epgCache.set(id, { at: now, items });
  return items;
}

const handlers = {
  'session:get': () => sessionInfo(),
  'session:login': (data) => login(data),
  'session:logout': () => logout(),
  'session:refresh': async () => {
    account = await requireClient().account();
    return sessionInfo();
  },
  'library:get': (kind, force) => getLibrary(kind, Boolean(force)),
  'info:movie': (id) => requireClient().movieInfo(String(id)),
  'info:series': (id) => requireClient().seriesInfo(String(id)),
  'epg:get': (id) => getEpg(String(id)),

  'user:get': () => library.data,
  'user:favorite': (kind, id) => {
    const set = new Set(library.data.favorites[kind]);
    if (!set.delete(id)) set.add(id);
    library.data.favorites[kind] = [...set];
    library.save();
    return library.data.favorites;
  },
  'user:forget': (key) => {
    library.data.recent = library.data.recent.filter((r) => r.key !== key);
    library.save();
    return library.data;
  },

  'settings:get': () => ({ ...settings.data, defaultUserAgent: DEFAULT_USER_AGENT }),
  'settings:set': (patch) => {
    for (const key of ['format', 'hwdec', 'language', 'userAgent']) {
      if (key in patch) settings.data[key] = patch[key];
    }
    settings.save();
    session.defaultSession.setUserAgent(userAgent());
    playback.applySettings();
    return { ...settings.data, defaultUserAgent: DEFAULT_USER_AGENT };
  },
  'network:get': () => guard.report(),

  'player:play': (item) => playback.play(item),
  'player:stop': () => playback.stop(),
  'player:mode': (mode) => playback.setMode(mode),
  'player:rect': (rect) => playback.setRect(rect),
  'player:command': (name, value) => playback.command(name, value),
  'player:snapshot': () => playback.snapshot(),
};

function registerIpc() {
  for (const [channel, handler] of Object.entries(handlers)) {
    ipcMain.handle(channel, async (event, ...args) => {
      if (!isOwnPage(event.senderFrame?.url)) return { error: { code: 'denied', message: 'Nicht erlaubt.' } };
      try {
        return { value: await handler(...args) };
      } catch (err) {
        return { error: { code: err.code ?? 'internal', message: err.message } };
      }
    });
  }
}

function createWindow() {
  main = new BrowserWindow({
    width: 1360,
    height: 840,
    minWidth: 1024,
    minHeight: 640,
    show: false,
    title: 'IPTV',
    icon: path.join(__dirname, '..', '..', 'build', 'icon.ico'),
    backgroundColor: '#06213f',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#06213f', symbolColor: '#eef3f2', height: 48 },
    webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), sandbox: true, contextIsolation: true, spellcheck: false },
  });
  main.once('ready-to-show', () => main.show());
  main.on('closed', () => app.quit());
  main.loadURL(pageUrl('index.html'));
}

app.on('web-contents-created', (_e, contents) => {
  contents.on('will-navigate', (e) => e.preventDefault());
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('did-finish-load', () => contents.setVisualZoomLevelLimits(1, 1));
});

app.on('second-instance', () => {
  if (main?.isMinimized()) main.restore();
  main?.focus();
});

app.whenReady().then(async () => {
  settings = new JsonFile(dataFile('settings.json'), { format: 'ts', hwdec: true, language: 'de', userAgent: '', volume: 80 });
  library = new JsonFile(dataFile('library.json'), { favorites: { live: [], movies: [], series: [] }, recent: [], progress: {} });
  credentials = new CredentialStore(dataFile('zugang.bin'), safeStorage);
  guard = new NetworkGuard(session.defaultSession);
  session.defaultSession.setUserAgent(userAgent());
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, done) => done(false));

  const saved = await credentials.load();
  if (saved) client = createClient(saved);

  createWindow();
  playback = new Playback({ main, mpvBinary: mpvBinary(), userAgent, settings, library, guard, getClient: requireClient });
  registerIpc();
});

app.on('child-process-gone', (_e, { type }) => type === 'GPU' && playback?.recover());
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => {
  playback?.quit();
  settings?.flush();
  library?.flush();
});
