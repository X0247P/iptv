import { h, icon, number } from '../ui.js';

// Anbieter tarnen Überschriften gern als Einträge: "##### DEUTSCHLAND #####"
const DIVIDER = /^[#=*_\-━═▬•|\s]{3,}(.*?)[#=*_\-━═▬•|\s]{3,}$/;
export const dividerText = (name) => {
  const m = name.match(DIVIDER);
  return m ? m[1].trim() || null : null;
};

// Umlaute und Akzente zählen bei der Suche nicht. Reine ASCII-Namen überspringen den teuren Teil.
const fold = (s) => {
  const low = s.toLowerCase();
  return /[^\x00-\x7f]/.test(low) ? low.normalize('NFD').replace(/\p{M}/gu, '') : low;
};
export const matcher = (query) => {
  const words = fold(query).split(/\s+/).filter(Boolean);
  return (item) => {
    item.folded ??= fold(item.name);
    return words.every((w) => item.folded.includes(w));
  };
};

/** Auf schmalen Bildschirmen liegen die Kategorien hinter diesem Knopf. */
/** Kategorien als Blatt auf schmalen Bildschirmen. Das Videobild richtet sich nach „resize“ neu aus. */
export function pickCategories(library, open) {
  library.classList.toggle('picking', open);
  dispatchEvent(new Event('resize'));
}

export const pickButton = () =>
  h('button', { class: 'button pick', onclick: (e) => pickCategories(e.currentTarget.closest('.library'), true) }, icon('list'), 'Kategorien');

/** Kategoriespalte: Alle, Favoriten, dann die Kategorien des Anbieters. */
export function categories(app, area, onPick) {
  const { categories: rows, items } = app.lists[area];
  const counts = new Map();
  for (const item of items) for (const c of item.cats) counts.set(c, (counts.get(c) ?? 0) + 1);
  const filled = rows.filter((c) => counts.has(c.id));
  let active = 'all';

  const listEl = h('ul', { class: 'scroll' });
  const search = h('input', { type: 'text', placeholder: 'Kategorie finden', 'aria-label': 'Kategorie finden', oninput: () => draw() });

  function draw() {
    const match = matcher(search.value);
    const fixed = search.value ? [] : [
      { id: 'all', name: 'Alle', count: items.length },
      { id: 'favorites', name: 'Favoriten', count: app.user.favorites[area].filter((id) => app.lists[area].byId.has(id)).length },
    ];
    const shown = [...fixed, ...filled.filter(match).map((c) => ({ ...c, count: counts.get(c.id) }))];
    listEl.replaceChildren(...(shown.length
      ? shown.map((c) => h('li', {}, h('button', { 'aria-current': String(c.id === active), onclick: () => pick(c.id) }, h('span', {}, c.name), h('span', {}, number(c.count)))))
      : [h('li', { class: 'none' }, 'Keine Kategorie mit diesem Namen.')]));
  }

  function pick(id) {
    active = id;
    const top = listEl.scrollTop;
    draw();
    listEl.scrollTop = top;
    const library = listEl.closest('.library.picking');
    if (library) pickCategories(library, false);
    onPick(id);
  }

  draw();
  return {
    el: h('aside', { class: 'cats' }, h('div', { class: 'filter' }, search), listEl),
    pick,
    draw,
    get active() { return active; },
    title: (id = active) => (id === 'all' ? 'Alle' : id === 'favorites' ? 'Favoriten' : rows.find((c) => c.id === id)?.name ?? ''),
    items: (id = active) => {
      if (id === 'all') return items;
      if (id === 'favorites') return app.user.favorites[area].map((f) => app.lists[area].byId.get(f)).filter(Boolean);
      return items.filter((i) => i.cats.includes(id));
    },
  };
}
