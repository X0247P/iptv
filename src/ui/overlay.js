import { h, icon, clock, pulse, timecode } from './ui.js';

// Unter Android liegt diese Seite als Rahmen in der App und nutzt deren Zugang.
const host = window.tv ?? window.parent.tv;
const { call, on, device = 'desktop' } = host;
document.body.classList.add(device);
const send = (name, value) => call('player:command', name, value).catch(() => {});
const LANG = new Intl.DisplayNames(['de'], { type: 'language' });
const THREE = { ger: 'de', deu: 'de', eng: 'en', tur: 'tr', fre: 'fr', fra: 'fr', ita: 'it', spa: 'es', pol: 'pl', ara: 'ar', dut: 'nl', nld: 'nl', rus: 'ru', por: 'pt' };

let snap = null;
let epg = [];
let dragging = false;
let menu = null;
let sleepTimer;
let lastKey = '';

const round = (sign, label, run, extra = {}) => h('button', { class: 'round', title: label, 'aria-label': label, onclick: run, ...extra }, icon(sign));

const title = h('h1');
const subtitle = h('p');
const quality = h('span', { class: 'quality' });
const line = h('div', { class: 'line' });
const seek = h('input', {
  type: 'range', min: 0, step: 1, tabIndex: -1, 'aria-label': 'Position',
  oninput: () => { dragging = true; paintRange(seek); position.textContent = timecode(seek.value); wake(); },
  onchange: () => { dragging = false; send('seek', Number(seek.value)); seek.blur(); },
});
const position = h('span');
const total = h('span');
const pause = round('pause', 'Pause', () => send('pause'), { class: 'round big' });
const prev = round('prev', 'Vorheriger', () => send('prev'));
const next = round('next', 'Nächster', () => send('next'));
const rewind = round('back10', '10 Sekunden zurück', () => send('seek-by', -10));
const forward = round('fwd10', '10 Sekunden vor', () => send('seek-by', 10));
const mute = round('volume', 'Ton aus', () => send('mute'));
const volume = h('input', { type: 'range', min: 0, max: 100, tabIndex: -1, 'aria-label': 'Lautstärke', oninput: () => { paintRange(volume); send('volume', Number(volume.value)); wake(); }, onchange: () => volume.blur() });
const audio = round('audio', 'Tonspur', () => toggleMenu('audio'));
const subs = round('text', 'Untertitel', () => toggleMenu('sub'));
const full = round('full', 'Vollbild', () => send('fullscreen'));
const status = h('div', { class: 'status', hidden: true });
const veil = h('div', { class: 'veil' },
  h('div', { class: 'top' }, round('left', 'Zurück', () => send('back')), h('div', { class: 'name' }, title, subtitle), quality),
  h('div', { class: 'bottom' }, line,
    h('div', { class: 'controls' }, pause, prev, rewind, forward, next, h('div', { class: 'volume' }, mute, volume), h('span', { class: 'gap' }), audio, subs, full)));
document.body.append(status, veil, h('span', { class: 'round enlarge' }, icon('full')));

const paintRange = (el) => el.style.setProperty('--fill', `${((el.value - el.min) / (el.max - el.min || 1)) * 100}%`);

function wake() {
  document.body.classList.add('awake');
  document.body.classList.remove('still');
  clearTimeout(sleepTimer);
  sleepTimer = setTimeout(() => {
    if (menu || dragging || snap?.state.paused || snap?.state.status === 'error') return;
    sleep();
  }, 3000);
}
function sleep() {
  clearTimeout(sleepTimer);
  document.body.classList.remove('awake', 'steer');
  if (snap?.mode === 'full') document.body.classList.add('still');
  document.activeElement?.blur();
}

function trackName(t, i) {
  let name = '';
  if (t.lang) {
    const code = THREE[t.lang] ?? t.lang;
    try { name = LANG.of(code); } catch { name = t.lang; }
  }
  const sound = t.type === 'audio' && t.channels > 2 ? (t.channels === 6 ? '5.1' : `${t.channels} Kanäle`) : '';
  const label = t.title && t.title !== name ? (name && !t.title.includes(name) ? `${name}, ${t.title}` : t.title) : name;
  return [label || `Spur ${i + 1}`, sound && !label.includes(sound) && sound].filter(Boolean).join(', ');
}

function toggleMenu(type) {
  const open = menu?.dataset.type;
  closeMenu();
  if (open === type) return;
  const tracks = snap.state.tracks.filter((t) => t.type === type);
  const entry = (label, checked, run) => h('button', { role: 'menuitemradio', 'aria-checked': String(checked), onclick: () => { run(); closeMenu(); } }, label);
  menu = h('div', { class: 'menu', role: 'menu', 'data-type': type },
    h('h2', {}, type === 'audio' ? 'Tonspur' : 'Untertitel'),
    type === 'sub' && entry('Aus', !tracks.some((t) => t.selected), () => send('subtitle', null)),
    tracks.map((t, i) => entry(trackName(t, i), t.selected, () => send(type === 'audio' ? 'audio' : 'subtitle', t.id))));
  document.body.append(menu);
  menu.querySelector('[aria-checked="true"], button')?.focus();
}
function closeMenu() {
  menu?.remove();
  menu = null;
  wake();
}

async function loadEpg() {
  epg = [];
  const key = snap?.now?.key;
  if (snap?.now?.kind !== 'live') return;
  try {
    const rows = await call('epg:get', snap.now.id);
    if (snap?.now?.key === key) epg = rows;
  } catch { /* ohne Programmdaten bleibt die Zeile leer */ }
  drawLine();
}

function drawLine() {
  if (!snap?.now) return;
  if (snap.now.kind !== 'live') {
    if (seek.parentNode !== line) line.replaceChildren(position, seek, total);
    if (!dragging) {
      seek.max = Math.max(1, Math.floor(snap.state.duration || 0));
      seek.value = Math.floor(snap.state.position || 0);
      position.textContent = timecode(snap.state.position);
      paintRange(seek);
    }
    total.textContent = timecode(snap.state.duration);
    return;
  }
  const now = Date.now() / 1000;
  const i = epg.findIndex((r) => r.start <= now && r.end > now);
  if (i < 0) return line.replaceChildren();
  const [current, following] = [epg[i], epg[i + 1]];
  line.replaceChildren(
    h('div', { class: 'onair' }, current.title, following && h('span', {}, `Danach: ${following.title}`)),
    h('span', {}, clock(current.start)),
    h('div', { class: 'track' }, h('i', { style: { width: `${((now - current.start) / (current.end - current.start)) * 100}%` } })),
    h('span', {}, clock(current.end)));
}

let statusShown = '';
function drawStatus() {
  const { status: state, message, buffering } = snap.state;
  const kind = state === 'error' ? 'error' : state === 'loading' || buffering ? 'busy' : '';
  const signature = `${kind}|${message}|${snap.mode}`;
  if (signature === statusShown) return;
  statusShown = signature;
  status.hidden = !kind;
  status.classList.toggle('failed', kind === 'error');
  if (kind === 'busy') status.replaceChildren(pulse(), message ? h('p', {}, message) : '');
  if (kind === 'error') {
    status.replaceChildren(h('p', {}, message), h('div', { class: 'row' },
      h('button', { onclick: (e) => { e.stopPropagation(); send('retry'); } }, 'Noch einmal versuchen'),
      snap.mode === 'full' && h('button', { onclick: () => send('back') }, 'Zurück')));
  }
}

const setIcon = (button, name, label) => {
  if (button.dataset.sign === name) return;
  button.dataset.sign = name;
  button.replaceChildren(icon(name));
  button.title = label;
  button.setAttribute('aria-label', label);
};

function update(snapshot) {
  const modeChanged = snapshot.mode !== snap?.mode || snapshot.fullscreen !== snap?.fullscreen;
  snap = snapshot;
  const { now, state } = snap;
  if (!now) {
    lastKey = '';
    if (menu) closeMenu();
    return;
  }
  const live = now.kind === 'live';
  document.body.dataset.area = { live: 'live', movie: 'movies', episode: 'series' }[now.kind];
  document.body.classList.toggle('full', snap.mode === 'full');
  document.body.classList.toggle('picture', state.status === 'playing' || state.height > 0);
  if (now.key !== lastKey) {
    lastKey = now.key;
    title.textContent = now.title;
    subtitle.textContent = now.subtitle;
    line.replaceChildren();
    if (menu) closeMenu();
    loadEpg();
    wake();
  }
  if (modeChanged) wake();
  quality.textContent = state.height ? (state.height >= 2000 ? '4K' : `${state.height}p`) : '';
  setIcon(pause, state.paused ? 'play' : 'pause', state.paused ? 'Weiter' : 'Pause');
  setIcon(mute, state.muted || state.volume === 0 ? 'mute' : 'volume', state.muted ? 'Ton an' : 'Ton aus');
  setIcon(full, snap.fullscreen ? 'window' : 'full', snap.fullscreen ? 'Vollbild verlassen' : 'Vollbild');
  prev.hidden = !live && !now.hasPrev;
  next.hidden = !live && !now.hasNext;
  rewind.hidden = forward.hidden = live;
  audio.disabled = state.tracks.filter((t) => t.type === 'audio').length < 2;
  subs.disabled = !state.tracks.some((t) => t.type === 'sub');
  if (document.activeElement !== volume) {
    volume.value = state.volume;
    paintRange(volume);
  }
  drawLine();
  drawStatus();
}

on('player:update', update);
on('player:activity', wake);
addEventListener('mousemove', (e) => !touched && wake(e));

// Touch: Antippen blendet ein und aus, Doppeltippen links oder rechts spult.
let touched = false;
let lastTap = { at: 0, side: 0 };
addEventListener('pointerdown', (e) => { touched = e.pointerType === 'touch'; }, true);
function tap(e) {
  const third = e.clientX / innerWidth;
  const side = third < 0.35 ? -1 : third > 0.65 ? 1 : 0;
  const double = side && side === lastTap.side && e.timeStamp - lastTap.at < 350;
  lastTap = { at: e.timeStamp, side };
  if (double && snap.now?.kind !== 'live') {
    send('seek-by', side * 10);
    wake();
  } else if (document.body.classList.contains('awake')) sleep();
  else wake();
}

addEventListener('click', (e) => {
  if (snap?.mode === 'preview') send('expand');
  else if (touched && !menu && !e.target.closest('button, input')) tap(e);
  else if (touched && e.target.closest('button, input')) wake();
  else if (menu && !menu.contains(e.target) && !e.target.closest('.controls')) closeMenu();
});
addEventListener('dblclick', (e) => {
  if (!touched && snap?.mode === 'full' && !e.target.closest('button, input, .menu')) send('fullscreen');
});
setInterval(() => snap?.now?.kind === 'live' && drawLine(), 30_000);
update(await call('player:snapshot'));
