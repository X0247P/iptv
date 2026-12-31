import { h, number } from '../ui.js';
import { channelRow } from './live.js';
import { posterTile } from './catalog.js';
import { dividerText, matcher } from './shelf.js';

const LIMIT = { live: 12, movies: 24, series: 24 };

export function searchView(app, params) {
  const hits = h('div', { class: 'hits scroll' });
  const input = h('input', {
    type: 'text', value: params.query ?? '', placeholder: 'Sender, Film oder Serie', 'aria-label': 'Suche', autocomplete: 'off',
    oninput: () => { clearTimeout(timer); timer = setTimeout(draw, 120); },
  });
  let timer;

  function group(area, items) {
    const shown = items.slice(0, LIMIT[area]);
    const open = (item) => (area === 'live' ? app.go('live', { channel: item.id }) : app.go('detail', { area, id: item.id }));
    const more = items.length - shown.length;
    return h('section', { 'data-area': area },
      h('h2', {}, app.areas[area], h('span', {}, more > 0 ? ` ${number(shown.length)} von ${number(items.length)} Treffern` : ` ${number(items.length)}`)),
      h('div', { class: `row ${area === 'live' ? 'channels' : ''}` }, shown.map((item) =>
        h('button', { onclick: () => open(item) }, area === 'live' ? channelRow(app, item) : posterTile(app, area, item)))));
  }

  function draw() {
    const query = input.value.trim();
    params.query = query; // damit „Zurück“ von einer Titelseite die Suche wiederherstellt
    if (query.length < 2) {
      hits.replaceChildren(h('p', { class: 'hint' }, 'Die Suche geht durch alle geladenen Listen. Ab zwei Buchstaben erscheinen Treffer.'));
      return;
    }
    const match = matcher(query);
    const groups = Object.keys(app.areas)
      .map((area) => [area, (app.lists[area]?.items ?? []).filter((i) => match(i) && (area !== 'live' || !dividerText(i.name)))])
      .filter(([, items]) => items.length);
    hits.replaceChildren(...(groups.length ? groups.map(([area, items]) => group(area, items)) : [h('p', { class: 'hint' }, `Nichts gefunden für „${query}“. Versuch es mit einem kürzeren Teil des Namens.`)]));
    hits.scrollTop = 0;
  }

  return {
    el: h('div', { class: 'search' }, h('div', { class: 'ask' }, input), hits),
    enter() { draw(); input.focus(); input.select(); },
    onLists: draw,
  };
}
