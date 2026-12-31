'use strict';
const { spawn } = require('node:child_process');
const { EventEmitter } = require('node:events');
const { randomUUID } = require('node:crypto');
const net = require('node:net');

const OBSERVED = {
  pause: 'paused',
  'time-pos': 'position',
  duration: 'duration',
  volume: 'volume',
  mute: 'muted',
  'track-list': 'tracks',
  'paused-for-cache': 'buffering',
  'core-idle': 'idle',
  'video-params/h': 'height',
  seekable: 'seekable',
};

/**
 * Steuert genau einen mpv-Prozess über dessen JSON-Schnittstelle.
 * Stream-URLs gehen nur durch die Pipe, nie über die Kommandozeile: Dort könnte
 * jedes andere Programm das Passwort aus der Prozessliste lesen.
 */
class Player extends EventEmitter {
  constructor({ binary, userAgent }) {
    super();
    this.binary = binary;
    this.userAgent = userAgent;
    this.process = null;
    this.socket = null;
    this.pending = new Map();
    this.nextId = 1;
    this.lastError = '';
    this.starting = null;
  }

  start(windowId, options) {
    this.starting ??= this.#start(windowId, options).catch((err) => {
      this.starting = null;
      throw err;
    });
    return this.starting;
  }

  async #start(windowId, { hwdec, volume, language }) {
    const pipe = `\\\\.\\pipe\\iptv-${randomUUID()}`;
    const proc = spawn(this.binary, [
      '--no-config',
      '--load-scripts=no',
      '--ytdl=no',
      '--osc=no',
      '--osd-level=0',
      '--input-default-bindings=no',
      '--input-vo-keyboard=no',
      '--input-cursor=no',
      '--cursor-autohide=no',
      '--no-terminal',
      '--idle=yes',
      '--force-window=yes',
      '--keep-open=no',
      '--background-color=#000000',
      '--vo=gpu-next',
      '--gpu-api=d3d11',
      `--hwdec=${hwdec ? 'auto-safe' : 'no'}`,
      '--cache=yes',
      '--demuxer-max-bytes=128MiB',
      '--demuxer-max-back-bytes=32MiB',
      '--network-timeout=20',
      '--audio-client-name=IPTV',
      `--user-agent=${this.userAgent}`,
      `--alang=${language}`,
      `--volume=${volume}`,
      '--volume-max=100',
      `--input-ipc-server=${pipe}`,
      `--wid=${windowId}`,
    ], { stdio: 'ignore', windowsHide: true });
    this.process = proc;
    proc.once('error', () => this.#gone('Der Videoplayer (mpv) lässt sich nicht starten.'));
    proc.once('exit', () => this.#gone('Der Videoplayer wurde unerwartet beendet.'));

    this.socket = await this.#connect(pipe, proc);
    let rest = '';
    this.socket.setEncoding('utf8');
    this.socket.on('error', () => {});
    this.socket.on('data', (chunk) => {
      const lines = (rest + chunk).split('\n');
      rest = lines.pop();
      for (const line of lines) if (line) this.#receive(line);
    });
    await this.command('request_log_messages', 'error');
    let id = 1;
    for (const name of Object.keys(OBSERVED)) await this.command('observe_property', id++, name);
  }

  async #connect(pipe, proc) {
    for (let i = 0; i < 100; i++) {
      if (proc.exitCode !== null) break;
      const socket = await new Promise((resolve) => {
        const s = net.connect(pipe);
        s.once('connect', () => resolve(s));
        s.once('error', () => resolve(null));
      });
      if (socket) return socket;
      await new Promise((r) => setTimeout(r, 50));
    }
    throw new Error('Der Videoplayer (mpv) antwortet nicht.');
  }

  #gone(message) {
    if (!this.process) return;
    this.process = null;
    this.socket?.destroy();
    this.socket = null;
    this.starting = null;
    for (const { reject } of this.pending.values()) reject(new Error(message));
    this.pending.clear();
    this.emit('gone', message);
  }

  #receive(line) {
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (msg.request_id && this.pending.has(msg.request_id)) {
      const { resolve, reject } = this.pending.get(msg.request_id);
      this.pending.delete(msg.request_id);
      if (msg.error === 'success') resolve(msg.data);
      else reject(new Error(msg.error));
      return;
    }
    if (msg.event === 'property-change') {
      this.emit('state', OBSERVED[msg.name], msg.data ?? null);
    } else if (msg.event === 'log-message') {
      this.lastError = `${this.lastError}\n${msg.text}`.slice(-2000);
    } else if (msg.event === 'file-loaded') {
      this.emit('loaded');
    } else if (msg.event === 'end-file') {
      this.emit('ended', { reason: msg.reason, entry: msg.playlist_entry_id, detail: this.lastError });
    }
  }

  command(...args) {
    return new Promise((resolve, reject) => {
      if (!this.socket) return reject(new Error('Der Videoplayer läuft nicht.'));
      const id = this.nextId++;
      this.pending.set(id, { resolve, reject });
      this.socket.write(`${JSON.stringify({ command: args, request_id: id })}\n`);
    });
  }

  /** Gibt die mpv-Kennung des Eintrags zurück, damit späte Ereignisse alter Streams erkennbar sind. */
  async load(url, { start = 0 } = {}) {
    this.lastError = '';
    await this.command('set_property', 'pause', false);
    await this.command('set_property', 'aid', 'auto');
    await this.command('set_property', 'sid', 'no');
    await this.command('set_property', 'start', start > 0 ? String(Math.floor(start)) : 'none');
    const result = await this.command('loadfile', url, 'replace');
    return result?.playlist_entry_id ?? null;
  }

  set(name, value) {
    return this.command('set_property', name, value);
  }

  stop() {
    return this.socket ? this.command('stop').catch(() => {}) : Promise.resolve();
  }

  quit() {
    const proc = this.process;
    this.process = null;
    this.socket?.destroy();
    this.socket = null;
    this.starting = null;
    proc?.kill();
  }
}

module.exports = { Player };
