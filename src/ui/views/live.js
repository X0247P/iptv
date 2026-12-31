import { h, icon, art, clock, testcard } from '../ui.js';
import { VGrid } from '../vgrid.js';
import { categories, dividerText, matcher, pickButton } from './shelf.js';

const HINT = {
  desktop: 'Ein Klick startet die Vorschau, ein zweiter macht das Bild groß.',
  phone: 'Einmal antippen startet die Vorschau, noch einmal macht das Bild groß.',
  tablet: 'Einmal antippen startet die Vorschau, noch einmal macht das Bild groß.',
  tv: 'Mit OK startet die Vorschau, noch einmal OK macht das Bild groß.',
};

const initials = (name) => name.replace(/^[^|:]{1,4}[|:]\s*/, '').split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();

export function channelRow(app, channel, { on = false, onStar } = {}) {
  const starred = app.isFavorite('live', channel.id);
  return h('div', { class: `channel ${on ? 'on' : ''}` },
    channel.num && h('span', { class: 'no' }, channel.num),
    art(channel.icon, initials(channel.name), 'logo'),
    h('span', { class: 'name' }, channel.name),
    onStar && h('button', { class: 'star', tabIndex: -1, 'aria-pressed': String(starred), title: starred ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen', onclick: (e) => { e.stopPropagation(); onStar(channel); } }, icon('star')));
}

export function liveView(app) {
  let selected = null;
  let epgTimer = null;
  let visible = false;

  const star = async (channel) => {
    await app.toggleFavorite('live', channel.id);
  };
  const grid = new VGrid({
    label: 'Sender',
    rowHeight: () => 60,
    render: (c) => {
      const heading = dividerText(c.name);
      return heading ? h('div', { class: 'divider' }, heading) : channelRow(app, c, { on: selected?.id === c.id, onStar: star });
    },
    skips: (c) => Boolean(dividerText(c.name)),
    onOpen: (c) => !dividerText(c.name) && open(c),
    empty: () => (cats.active === 'favorites' && !filter.value ? window.tv.device === 'tv' ? 'Noch keine Favoriten. Starte einen Sender und wähle rechts daneben den Stern.' : 'Noch keine Favoriten. Setze bei einem Sender den Stern.' : 'Hier passt kein Sender zu deiner Eingabe.'),
  });
  const title = h('h1');
  const filter = h('input', { type: 'text', placeholder: 'Sender finden', 'aria-label': 'Sender in dieser Kategorie finden', oninput: () => fill() });
  const cats = categories(app, 'live', () => { filter.value = ''; fill(); });

  const slot = h('div', { class: 'slot' }, testcard());
  const head = h('div', { class: 'title' });
  const guide = h('ul', { class: 'guide scroll' });
  const el = h('div', { class: 'library live', 'data-area': 'live' }, cats.el,
    h('section', { class: 'shelf' }, h('div', { class: 'head' }, title, pickButton(), filter), grid.el),
    h('section', { class: 'watch' }, slot, head, guide));

  const report = () => {
    if (!visible) return;
    const { x, y, width, height } = slot.getBoundingClientRect();
    app.call('player:rect', { x, y, width, height });
  };
  new ResizeObserver(report).observe(slot);
  addEventListener('resize', report);

  function fill() {
    title.textContent = cats.title();
    const items = cats.items();
    const shown = filter.value ? items.filter((c) => !dividerText(c.name)).filter(matcher(filter.value)) : items;
    grid.setItems(shown, { cursor: selected ? shown.indexOf(selected) : -1 });
  }

  function drawHead() {
    el.classList.toggle('watching', Boolean(selected));
    if (!selected) {
      head.replaceChildren(h('h2', {}, 'Wähle einen Sender'));
      guide.replaceChildren(h('li', { class: 'hint' }, HINT[window.tv.device] ?? HINT.desktop));
      return;
    }
    const starred = app.isFavorite('live', selected.id);
    const label = starred ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen';
    head.replaceChildren(h('h2', {}, selected.name),
      h('button', { class: 'button', 'aria-pressed': String(starred), title: label, 'aria-label': label, onclick: () => star(selected) }, icon('star')),
      h('button', { class: 'button primary', onclick: () => app.call('player:mode', 'full') }, icon('full'), 'Groß ansehen'));
  }

  async function drawGuide() {
    clearTimeout(epgTimer);
    const channel = selected;
    if (!channel || !visible) return;
    let rows = [];
    try {
      rows = await app.call('epg:get', channel.id);
    } catch { /* ohne Programmdaten geht es auch */ }
    if (channel !== selected || !visible) return;
    const now = Date.now() / 1000;
    const upcoming = rows.filter((r) => r.end > now);
    guide.replaceChildren(...(upcoming.length
      ? upcoming.map((r) => {
        const running = r.start <= now;
        return h('li', { class: running ? 'now' : '' }, h('span', {}, clock(r.start)), h('b', {}, r.title),
          running && r.text && r.text !== r.title && h('p', {}, r.text),
          running && h('span', { class: 'span' }, h('i', { style: { width: `${((now - r.start) / (r.end - r.start)) * 100}%` } })));
      })
      : [h('li', { class: 'hint' }, 'Für diesen Sender liefert der Anbieter kein Programm.')]));
    epgTimer = setTimeout(drawGuide, 60_000);
  }

  function select(channel, mode) {
    selected = channel;
    grid.refresh();
    drawHead();
    guide.replaceChildren();
    drawGuide();
    app.play({ kind: 'live', id: channel.id, title: channel.name, icon: channel.icon, hasNext: true, hasPrev: true, mode });
  }

  function open(channel) {
    const playing = app.player?.now?.kind === 'live' && app.player.now.id === channel.id;
    if (playing) app.call('player:mode', 'full');
    else select(channel, 'preview');
  }

  function zap(direction) {
    const step = direction === 'next' ? 1 : -1;
    const { items } = grid;
    let i = items.indexOf(selected);
    if (i < 0) return;
    for (let n = 0; n < items.length; n++) {
      i = (i + step + items.length) % items.length;
      if (!dividerText(items[i].name)) break;
    }
    select(items[i]);
    grid.setCursor(i);
  }

  fill();
  drawHead();
  return {
    el,
    enter({ channel }) {
      visible = true;
      report();
      const found = channel && app.lists.live.byId.get(channel);
      if (channel && !found) app.say('Diesen Sender gibt es beim Anbieter nicht mehr.');
      if (found) {
        selected = found;
        cats.pick('all');
        select(found, 'full');
      } else {
        // Beim Zurückkommen läuft nichts mehr, also zeigt auch die Vorschau keinen Sender.
        selected = null;
        grid.refresh();
        drawHead();
      }
      grid.el.focus({ focusVisible: false });
    },
    leave() {
      visible = false;
      clearTimeout(epgTimer);
      app.call('player:rect', null);
    },
    onUser() {
      cats.draw();
      drawHead();
      if (cats.active === 'favorites') fill();
      else grid.refresh();
    },
    onPlayer(snapshot, before) {
      if (before && snapshot.now && snapshot.mode === 'preview') report();
    },
    onZap: zap,
  };
}
