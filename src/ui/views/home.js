import { h, icon, art, number } from '../ui.js';
import { license } from '../license.js';

const UNITS = { live: 'Sender', movies: 'Filme', series: 'Serien' };

export function homeView(app, { fresh }) {
  const bars = h('nav', { class: 'bars', 'aria-label': 'Bereiche' });
  const lower = h('div', { class: 'lower' });
  const el = h('div', { class: `home-view ${fresh ? 'fresh' : ''}` }, bars,
    h('div', { class: 'castellation', 'aria-hidden': 'true' }, ['#2a55c9', '#0a0a0a', '#e66a9f', '#0a0a0a', '#35b9be', '#0a0a0a', '#c0c0c0'].map((background) => h('i', { style: { background } }))),
    lower);

  const facts = Object.fromEntries(Object.keys(app.areas).map((area) => [area, h('span', { class: 'facts' })]));
  bars.append(...Object.entries(app.areas).map(([area, label]) =>
    h('button', { 'data-area': area, onclick: () => app.go(area) }, facts[area], h('strong', {}, label))));

  function drawFacts() {
    for (const area of Object.keys(app.areas)) {
      const list = app.lists[area];
      if (list?.items) facts[area].replaceChildren(h('b', {}, number(list.items.length)), h('span', {}, `${UNITS[area]} in ${number(list.categories.length)} Kategorien`));
      else if (list?.status === 'error') facts[area].replaceChildren(h('b', {}, 'Nicht geladen'), h('span', {}, 'Auswählen, um es noch einmal zu versuchen'));
      else facts[area].replaceChildren(h('b', {}, 'Wird geladen'), h('span', {}, 'Beim ersten Mal dauert das etwas'));
    }
  }

  function resume(entry) {
    if (entry.kind === 'live') {
      if (app.lists.live?.status !== 'ready') return app.say('Die Senderliste wird noch geladen.');
      return app.go('live', { channel: entry.id });
    }
    if (entry.kind === 'episode') return app.go('detail', { area: 'series', id: entry.seriesId, episode: entry.id });
    return app.go('detail', { area: 'movies', id: entry.id, autoplay: true });
  }

  function drawLower() {
    // Nur so viele Kacheln, wie nebeneinander passen: 250 je Kachel, 528 für die Felder daneben.
    const fits = innerWidth < 840 ? 8 : Math.max(1, Math.floor((innerWidth - 528 + 14) / 250));
    const recent = app.user.recent.filter((r) => !app.user.progress[r.key]?.done).slice(0, fits);
    const tiles = recent.map((r) => {
      const p = app.user.progress[r.key];
      const area = { live: 'live', movie: 'movies', episode: 'series' }[r.kind];
      return h('li', {}, h('button', { class: `tile ${r.kind}`, 'data-area': area, title: r.title, onclick: () => resume(r) },
        art(r.icon, r.title.slice(0, 24), r.kind === 'live' ? 'logo' : ''),
        h('span', { class: 'text' }, h('b', {}, r.title), r.subtitle && h('span', {}, r.subtitle)),
        p?.dur ? h('span', { class: 'meter' }, h('i', { style: { width: `${(p.pos / p.dur) * 100}%` } })) : null));
    });
    const l = license(app.session.account);
    lower.replaceChildren(
      h('section', { class: 'resume' }, h('h2', {}, 'Zuletzt gesehen'),
        tiles.length ? h('ul', {}, tiles) : h('p', { class: 'hint' }, 'Sender, Filme und Folgen, die du ansiehst, findest du hier wieder. Filme laufen dort weiter, wo du aufgehört hast.')),
      h('button', { class: 'license', onclick: () => app.go('settings') },
        h('h2', {}, 'Lizenz'),
        h('span', { class: `days ${l.word ? 'word' : ''}` }, l.big, l.unit && h('small', {}, l.unit)),
        h('span', { class: 'until' }, l.line),
        l.share !== null && h('span', { class: `life ${l.low ? 'low' : ''}` }, h('i', { style: { width: `${l.share * 100}%` } }))),
      h('div', { class: 'tools' },
        h('button', { onclick: () => app.go('search') }, icon('search'), 'Suche'),
        h('button', { onclick: () => app.go('settings') }, icon('sliders'), 'Einstellungen')));
  }

  drawFacts();
  drawLower();
  return {
    el,
    enter: () => addEventListener('resize', drawLower),
    leave: () => removeEventListener('resize', drawLower),
    onLists: drawFacts,
    onSession: drawLower,
  };
}
