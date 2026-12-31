// Kleine Helfer. Texte vom Anbieter landen immer als Textknoten im Dokument, nie als HTML.

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'style') Object.assign(el.style, value);
    else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key in el && !key.startsWith('aria') && key !== 'list') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  el.append(...children.flat(3).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

const PATHS = {
  play: ['M7 4l13 8-13 8z', true],
  pause: ['M6 4h4v16H6zM14 4h4v16h-4z', true],
  next: ['M5 4l10 8-10 8zM16 4h3v16h-3z', true],
  prev: ['M19 4L9 12l10 8zM5 4h3v16H5z', true],
  back10: ['M4 5v5h5M4.6 10A8 8 0 1 1 4 13.5'],
  fwd10: ['M20 5v5h-5M19.4 10A8 8 0 1 0 20 13.5'],
  volume: ['M4 9v6h4l5 4V5L8 9zM16.5 9a4 4 0 0 1 0 6M19 6.500a8 8 0 0 1 0 11'],
  mute: ['M4 9v6h4l5 4V5L8 9zM17 9.500l5 5M22 9.500l-5 5'],
  audio: ['M12 4v16M8 8v8M4 10.500v3M16 7v10M20 10v4'],
  text: ['M3 5h18v14H3zM7 15h4M14 15h3M7 11h2M12 11h5'],
  full: ['M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5'],
  window: ['M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5'],
  left: ['M15 4l-8 8 8 8'],
  star: ['M12 3l2.700 5.900 6.300.7-4.700 4.300 1.300 6.300L12 17l-5.600 3.200 1.300-6.300L3 9.600l6.300-.7z'],
  search: ['M10.500 4a6.500 6.500 0 1 1 0 13 6.500 6.500 0 0 1 0-13zM15.500 15.500L21 21'],
  sliders: ['M4 7h9M19 7h1M4 17h2M12 17h8M16 4v6M9 14v6'],
  tv: ['M3 8h18v12H3zM8 3.500L12 8l4-4.500'],
  film: ['M4 4h16v16H4zM8 4v16M16 4v16M4 9h4M4 15h4M16 9h4M16 15h4'],
  series: ['M3 10h18v10H3zM6 6.500h12M9 3h6'],
  list: ['M4 6h16M4 12h16M4 18h10'],
  reload: ['M20 5v5h-5M19.400 10A8 8 0 1 0 20 13.500'],
};

export function icon(name) {
  const [d, solid] = PATHS[name];
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', d);
  if (solid) path.setAttribute('class', 'solid');
  svg.append(path);
  return svg;
}

/** Bild mit Ersatz: fehlt es oder lädt es nicht, steht der Name da. */
export function art(src, name, className = '') {
  const box = h('div', { class: `art ${className}` }, h('span', { class: 'stand-in' }, name));
  if (src) {
    const img = h('img', { alt: '', decoding: 'async', draggable: false, referrerPolicy: 'no-referrer' });
    img.addEventListener('load', () => box.querySelector('.stand-in')?.remove());
    img.addEventListener('error', () => img.remove());
    img.src = window.tv.image?.(src) ?? src;
    box.append(img);
  }
  return box;
}

export const number = (n) => n.toLocaleString('de-DE');
export const day = (unix) => new Date(unix * 1000).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
export const clock = (unix) => new Date(unix * 1000).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
export const when = (unix) => {
  const d = new Date(unix * 1000);
  const today = d.toDateString() === new Date().toDateString();
  return today ? `heute um ${clock(unix)} Uhr` : `am ${d.toLocaleDateString('de-DE', { day: 'numeric', month: 'long' })} um ${clock(unix)} Uhr`;
};
export function timecode(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  const parts = [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60];
  return (parts[0] ? parts : parts.slice(1)).map((p, i) => (i ? String(p).padStart(2, '0') : p)).join(':');
}
export function duration(seconds) {
  const min = Math.round(seconds / 60);
  if (min < 60) return `${min} Min.`;
  return `${Math.floor(min / 60)} Std.${min % 60 ? ` ${min % 60} Min.` : ''}`;
}

const SMPTE = [
  ['#c0c0c0', '#f3c433', '#35b9be', '#3fae5a', '#e66a9f', '#c8383f', '#2a55c9'],
  ['#2a55c9', '#0a0a0a', '#e66a9f', '#0a0a0a', '#35b9be', '#0a0a0a', '#c0c0c0'],
  ['#06213f', '#eef3f2', '#3b1173', '#0a0a0a', '#0a0a0a', '#1c1c1c', '#0a0a0a'],
];
export const testcard = () =>
  h('div', { class: 'testcard', 'aria-hidden': 'true' }, SMPTE.map((row) => h('div', {}, row.map((background) => h('i', { style: { background } })))));

export const pulse = () => h('span', { class: 'pulse', role: 'img', 'aria-label': 'Lädt' }, h('i'), h('i'), h('i'));
