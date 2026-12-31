import { h, art } from '../ui.js';
import { VGrid } from '../vgrid.js';
import { categories, matcher, pickButton } from './shelf.js';

const SORTS = {
  provider: ['Wie vom Anbieter', null],
  added: ['Neueste zuerst', (a, b) => b.added - a.added],
  name: ['Von A bis Z', (a, b) => a.name.localeCompare(b.name, 'de')],
  rating: ['Beste Bewertung', (a, b) => b.rating - a.rating],
};

export function posterTile(app, area, item) {
  const p = area === 'movies' ? app.user.progress[`movie:${item.id}`] : null;
  const image = art(item.icon, item.name);
  if (p) image.append(p.done ? h('span', { class: 'seen' }, 'Gesehen') : h('span', { class: 'meter' }, h('i', { style: { width: `${(p.pos / p.dur) * 100}%` } })));
  return h('div', { class: 'poster', title: item.name }, image, h('span', { class: 'name' }, item.name));
}

export function catalogView(app, { area }) {
  const noun = app.areas[area];
  const grid = new VGrid({
    label: noun,
    minColumn: 148,
    gap: 20,
    padding: 20,
    compact: { minColumn: 100, gap: 12, padding: 16 },
    rowHeight: (width) => width * 1.5 + 44,
    render: (item) => posterTile(app, area, item),
    onOpen: (item) => app.go('detail', { area, id: item.id }),
    empty: () => (cats.active === 'favorites' && !filter.value ? 'Noch keine Favoriten. Auf jeder Titelseite gibt es dafür einen Knopf.' : 'Hier passt kein Titel zu deiner Eingabe.'),
  });
  const title = h('h1');
  const filter = h('input', { type: 'text', placeholder: 'Titel finden', 'aria-label': 'Titel in dieser Kategorie finden', oninput: () => fill() });
  const sort = h('select', { 'aria-label': 'Sortierung', onchange: () => fill() }, Object.entries(SORTS).map(([value, [label]]) => h('option', { value }, label)));
  const cats = categories(app, area, () => { filter.value = ''; fill(); });

  function fill() {
    title.textContent = cats.active === 'all' ? `Alle ${noun}` : cats.title();
    let items = cats.items();
    if (filter.value) items = items.filter(matcher(filter.value));
    const compare = SORTS[sort.value][1];
    grid.setItems(compare ? [...items].sort(compare) : items);
  }

  fill();
  return {
    el: h('div', { class: 'library', 'data-area': area }, cats.el,
      h('section', { class: 'shelf' }, h('div', { class: 'head' }, title, pickButton(), filter, sort), grid.el)),
    enter() {
      const top = this.top ?? 0;
      cats.draw();
      if (cats.active === 'favorites') fill();
      else grid.refresh();
      grid.el.scrollTop = top;
      grid.el.focus({ focusVisible: false });
    },
    leave() { this.top = grid.el.scrollTop; },
  };
}
