'use strict';
const { BrowserWindow } = require('electron');
const path = require('node:path');
const { Player } = require('./player');
const { explainFailure } = require('../shared/xtream.mjs');
const { pageUrl } = require('./pages');

const TITLE_BAR = 48;
const RETRY_DELAYS = [400, 1500, 4000];
const LANGUAGES = {
  de: 'deu,ger,de', en: 'eng,en', tr: 'tur,tr', fr: 'fra,fre,fr', it: 'ita,it', es: 'spa,es', pl: 'pol,pl', ar: 'ara,ar', '': '',
};

/**
 * Über dem Hauptfenster liegt ein zweites, durchsichtiges Fenster. mpv hängt sein Bild als
 * Kindfenster hinein. Windows sortiert neue Kindfenster nach unten, das Bild landet also
 * hinter der HTML-Oberfläche und scheint durch sie hindurch.
 */
class Playback {
  constructor({ main, mpvBinary, userAgent, settings, library, guard, getClient }) {
    Object.assign(this, { main, userAgent, settings, library, guard, getClient });
    this.now = null;
    this.mode = 'preview';
    this.rect = null;
    this.entry = null;
    this.retries = 0;
    this.retryTimer = null;
    this.state = this.#emptyState();

    this.overlay = new BrowserWindow({
      parent: main,
      transparent: true,
      frame: false,
      thickFrame: false,
      hasShadow: false,
      roundedCorners: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      skipTaskbar: true,
      show: false,
      width: 320,
      height: 180,
      webPreferences: { preload: path.join(__dirname, '..', 'preload.js'), sandbox: true, contextIsolation: true, spellcheck: false },
    });
    this.overlay.loadURL(pageUrl('overlay.html'));

    this.player = new Player({ binary: mpvBinary, userAgent: userAgent() });
    this.player.on('state', (key, value) => this.#onState(key, value));
    this.player.on('loaded', () => this.#onLoaded());
    this.player.on('ended', (e) => this.#onEnded(e));
    this.player.on('gone', (message) => this.now && this.#setStatus('error', message));

    for (const event of ['move', 'resize', 'enter-full-screen', 'leave-full-screen', 'maximize', 'unmaximize', 'restore']) {
      main.on(event, () => this.#layout());
    }
    for (const event of ['enter-full-screen', 'leave-full-screen']) main.on(event, () => this.#broadcast());
    for (const contents of [main.webContents, this.overlay.webContents]) {
      contents.on('before-input-event', (e, input) => this.#onKey(e, input));
    }
    main.on('close', () => this.#saveProgress());
  }

  /** Nach einem Neustart des Grafikprozesses ist auch die Videofläche verloren: neu aufbauen. */
  async recover() {
    this.player.quit();
    if (this.now) await new Promise((r) => setTimeout(r, 1000));
    if (this.now) this.command('retry');
  }

  #emptyState() {
    return { status: 'idle', message: '', paused: false, position: 0, duration: 0, tracks: [], buffering: false, height: 0, seekable: false };
  }

  async play(item) {
    const client = this.getClient();
    const kind = { live: 'live', movie: 'movie', episode: 'episode' }[item?.kind];
    if (!kind) throw new Error('Unbekannte Art von Stream.');
    this.#saveProgress();
    clearTimeout(this.retryTimer);
    this.entry = null;
    this.retries = 0;
    this.now = {
      kind,
      key: `${kind}:${item.id}`,
      id: String(item.id),
      ext: kind === 'live' ? this.settings.data.format : item.ext,
      title: String(item.title ?? ''),
      subtitle: String(item.subtitle ?? ''),
      icon: String(item.icon ?? ''),
      seriesId: item.seriesId ? String(item.seriesId) : '',
      hasNext: Boolean(item.hasNext),
      hasPrev: Boolean(item.hasPrev),
    };
    const saved = this.library.data.progress[this.now.key];
    const start = kind !== 'live' && item.resume !== false && saved && !saved.done ? saved.pos : 0;
    this.url = client.streamUrl(kind, this.now.id, this.now.ext);
    this.guard.record(new URL(this.url).host, 'Wiedergabe');
    this.state = { ...this.#emptyState(), status: 'loading' };
    if (item.mode) this.mode = item.mode;
    this.#show();
    this.#broadcast();
    await this.#load(start);
  }

  async #load(start) {
    const { hwdec, volume, language } = this.settings.data;
    const now = this.now;
    try {
      const wid = this.overlay.getNativeWindowHandle().readUInt32LE(0);
      await this.player.start(wid, { hwdec, volume, language: LANGUAGES[language] ?? '' });
      if (this.now !== now) return;
      const entry = await this.player.load(this.url, { start });
      if (this.now === now) this.entry = entry;
    } catch (err) {
      if (this.now === now) this.#setStatus('error', err.message);
    }
  }

  stop() {
    if (!this.now) return;
    this.#saveProgress();
    clearTimeout(this.retryTimer);
    this.now = null;
    this.entry = null;
    this.state = this.#emptyState();
    this.player.stop();
    if (this.main.isFullScreen()) this.main.setFullScreen(false);
    this.overlay.hide();
    if (!this.main.isDestroyed()) this.main.focus();
    this.#broadcast();
  }

  setMode(mode) {
    if (!this.now || this.mode === mode) return;
    this.mode = mode === 'full' ? 'full' : 'preview';
    if (this.mode === 'preview' && this.main.isFullScreen()) this.main.setFullScreen(false);
    this.#layout();
    if (this.mode === 'full') this.overlay.focus();
    else this.main.focus();
    this.#broadcast();
  }

  setRect(rect) {
    this.rect = rect;
    this.#layout();
  }

  /** Zurück: Vollbild verlassen, dann Fenster, dann (bei Filmen) Wiedergabe beenden. */
  back() {
    if (this.main.isFullScreen()) this.main.setFullScreen(false);
    else if (this.now?.kind === 'live') this.setMode('preview');
    else this.stop();
  }

  command(name, value) {
    if (!this.now) return null;
    const p = this.player;
    const quiet = (promise) => promise.catch(() => {});
    switch (name) {
      case 'pause': return quiet(p.set('pause', !this.state.paused));
      case 'seek': return quiet(p.command('seek', Number(value) || 0, 'absolute'));
      case 'seek-by': return this.now.kind === 'live' ? null : quiet(p.command('seek', Number(value) || 0, 'relative'));
      case 'volume': return this.#setVolume(Number(value));
      case 'volume-by': return this.#setVolume(this.settings.data.volume + Number(value));
      case 'mute': return quiet(p.set('mute', !this.state.muted));
      case 'audio': return quiet(p.set('aid', Number(value)));
      case 'subtitle': return quiet(p.set('sid', value === null ? 'no' : Number(value)));
      case 'fullscreen':
        if (this.mode !== 'full') this.setMode('full');
        this.main.setFullScreen(!this.main.isFullScreen());
        this.overlay.focus();
        return null;
      case 'expand': return this.setMode('full');
      case 'back': return this.back();
      case 'retry':
        this.retries = 0;
        this.#setStatus('loading');
        return this.#load(this.now.kind === 'live' ? 0 : this.state.position);
      case 'next':
      case 'prev':
        this.main.webContents.send('player:zap', name);
        return null;
      default: return null;
    }
  }

  #setVolume(value) {
    const volume = Math.max(0, Math.min(100, Math.round(value)));
    this.settings.data.volume = volume;
    this.settings.saveSoon();
    if (this.state.muted && volume > 0) this.player.set('mute', false).catch(() => {});
    return this.player.set('volume', volume).catch(() => {});
  }

  applySettings() {
    const { hwdec, language } = this.settings.data;
    this.player.userAgent = this.userAgent();
    if (!this.player.socket) return;
    this.player.set('hwdec', hwdec ? 'auto-safe' : 'no').catch(() => {});
    this.player.set('alang', LANGUAGES[language] ?? '').catch(() => {});
    this.player.set('user-agent', this.userAgent()).catch(() => {});
  }

  #onKey(event, input) {
    if (!this.now || this.mode !== 'full' || input.type !== 'keyDown' || input.control || input.alt || input.meta) return;
    const live = this.now.kind === 'live';
    const action = {
      ' ': ['pause'],
      f: ['fullscreen'],
      F: ['fullscreen'],
      m: ['mute'],
      M: ['mute'],
      Escape: ['back'],
      Backspace: ['back'],
      ArrowLeft: ['seek-by', -10],
      ArrowRight: ['seek-by', 10],
      ArrowUp: live ? ['prev'] : ['volume-by', 5],
      ArrowDown: live ? ['next'] : ['volume-by', -5],
      PageUp: ['prev'],
      PageDown: ['next'],
      '+': ['volume-by', 5],
      '-': ['volume-by', -5],
    }[input.key];
    if (!action) return;
    event.preventDefault();
    if (input.isAutoRepeat && ['pause', 'fullscreen', 'mute', 'back'].includes(action[0])) return;
    this.command(...action);
    this.overlay.webContents.send('player:activity');
  }

  #onState(key, value) {
    if (!key) return;
    if (key === 'tracks') {
      value = (value ?? [])
        .filter((t) => t.type === 'audio' || t.type === 'sub')
        .map((t) => ({ id: t.id, type: t.type, lang: t.lang ?? '', title: t.title ?? '', codec: t.codec ?? '', channels: t['demux-channel-count'] ?? 0, selected: Boolean(t.selected) }));
    }
    if (key === 'position' && value === null) return;
    this.state[key] = value;
    if (key === 'position') {
      if (Math.abs(value - (this.savedAt ?? 0)) > 10) this.#saveProgress();
      if (Math.floor(value) === this.lastSecond) return;
      this.lastSecond = Math.floor(value);
      // Läuft ein Stream stabil, darf er später wieder dreimal neu verbinden.
      if (this.retries && value > 10) this.retries = 0;
    }
    if (this.now) this.#broadcast();
  }

  #onLoaded() {
    if (!this.now) return;
    this.#setStatus('playing');
    const { hasNext, hasPrev, ...entry } = this.now;
    const recent = this.library.data.recent.filter((r) => r.key !== entry.key && !(entry.seriesId && r.seriesId === entry.seriesId));
    this.library.data.recent = [{ ...entry, at: Date.now() }, ...recent].slice(0, 30);
    this.library.saveSoon();
  }

  #onEnded({ reason, entry, detail }) {
    if (!this.now || entry !== this.entry || (reason !== 'eof' && reason !== 'error')) return;
    const { position, duration } = this.state;
    const live = this.now.kind === 'live';
    const finished = !live && reason === 'eof' && (!duration || position > duration * 0.95 || duration - position < 60);
    if (finished) {
      this.#saveProgress(true);
      this.main.webContents.send('player:finished', this.now);
      return;
    }
    const denied = /HTTP error (401|403|404)/.test(detail);
    if (denied || this.retries >= RETRY_DELAYS.length) {
      this.#setStatus('error', explainFailure(detail, this.now.kind));
      return;
    }
    this.#setStatus('loading', 'Verbindung unterbrochen, neuer Versuch.');
    this.retryTimer = setTimeout(() => this.#load(live ? 0 : position), RETRY_DELAYS[this.retries]);
    this.retries += 1;
  }

  #saveProgress(done = false) {
    if (!this.now || this.now.kind === 'live') return;
    const { position, duration } = this.state;
    this.savedAt = position;
    if (!done && (!duration || position < 5)) return;
    this.library.data.progress[this.now.key] = {
      pos: Math.floor(position),
      dur: Math.floor(duration),
      done: done || position > duration * 0.95,
    };
    this.library.saveSoon();
  }

  #setStatus(status, message = '') {
    this.state.status = status;
    this.state.message = message;
    this.#broadcast();
  }

  snapshot() {
    return {
      now: this.now,
      mode: this.mode,
      fullscreen: this.main.isFullScreen(),
      state: { ...this.state, volume: this.settings.data.volume },
    };
  }

  #broadcast() {
    const data = this.snapshot();
    for (const win of [this.main, this.overlay]) {
      if (!win.isDestroyed()) win.webContents.send('player:update', data);
    }
  }

  #show() {
    this.#layout();
    if (this.mode === 'full') this.overlay.focus();
  }

  #layout() {
    if (!this.now || this.main.isDestroyed() || this.main.isMinimized()) return;
    const area = this.main.getContentBounds();
    let bounds;
    if (this.mode === 'full') {
      const top = this.main.isFullScreen() ? 0 : TITLE_BAR;
      bounds = { x: area.x, y: area.y + top, width: area.width, height: area.height - top };
    } else {
      if (!this.rect || this.rect.width < 2) {
        this.overlay.hide();
        return;
      }
      bounds = {
        x: area.x + Math.round(this.rect.x),
        y: area.y + Math.round(this.rect.y),
        width: Math.round(this.rect.width),
        height: Math.round(this.rect.height),
      };
    }
    this.overlay.setBounds(bounds);
    if (!this.overlay.isVisible()) this.overlay.showInactive();
  }

  quit() {
    this.player.quit();
  }
}

module.exports = { Playback };
