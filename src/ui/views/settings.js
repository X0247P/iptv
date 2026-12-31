import { h, icon, day, number, when, pulse } from '../ui.js';
import { license, statusText } from '../license.js';

const LANGUAGES = { de: 'Deutsch', en: 'Englisch', tr: 'Türkisch', fr: 'Französisch', it: 'Italienisch', es: 'Spanisch', pl: 'Polnisch', ar: 'Arabisch', '': 'Wie gesendet' };

export function settingsView(app) {
  const pass = h('section', { class: 'pass scroll' });
  const lists = h('div', { class: 'lists' });
  const hosts = h('div');
  const options = h('div', { class: 'options' });
  let checking = false;

  function drawPass() {
    const a = app.session.account;
    const l = license(a);
    const rows = a ? [
      ['Status', statusText(a.status) + (a.trial ? ', Testzugang' : '')],
      ['Ablaufdatum', a.expires ? day(a.expires) : 'Keins'],
      ['Angelegt', a.created ? day(a.created) : 'Nicht angegeben'],
      ['Geräte gleichzeitig', a.maxConnections ? `${a.activeConnections} von ${a.maxConnections} in Benutzung` : 'Nicht angegeben'],
      ['Benutzername', app.session.username],
      ['Server', app.session.server],
      ['Übertragung', a.secure ? 'Verschlüsselt (https)' : 'Unverschlüsselt (http)'],
      ...(a.message ? [['Nachricht', a.message]] : []),
    ] : [['Benutzername', app.session.username], ['Server', app.session.server]];
    pass.replaceChildren(...[
      h('h1', {}, 'Lizenz'),
      h('div', { class: `days ${l.word ? 'word' : ''}` }, l.big),
      h('p', { class: 'unit' }, l.unit && `${l.unit} übrig`, l.unit && h('br'), l.line),
      l.share !== null && h('div', { class: `life ${l.low ? 'low' : ''}` }, h('i', { style: { width: `${l.share * 100}%` } })),
      h('dl', {}, rows.map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])),
      h('button', { class: 'button', disabled: checking, onclick: check }, checking ? pulse() : icon('reload'), 'Lizenz neu prüfen'),
      a && h('p', {}, `Zuletzt geprüft ${when(a.checkedAt)}`),
    ].filter(Boolean));
  }

  async function check() {
    checking = true;
    drawPass();
    await app.refreshSession();
    checking = false;
    drawPass();
  }

  function drawLists() {
    lists.replaceChildren(...Object.entries(app.areas).flatMap(([area, label]) => {
      const l = app.lists[area];
      const loading = l?.status === 'loading' || !l;
      return [
        h('div', {}, h('b', {}, label), h('p', {}, l?.items ? `${number(l.items.length)} Einträge, geladen ${when(l.loadedAt)}` : loading ? 'Wird geladen' : l.error)),
        h('button', { class: 'button', disabled: loading, onclick: () => app.loadList(area, true) }, loading ? pulse() : icon('reload'), 'Neu laden'),
      ];
    }));
  }

  async function drawOptions() {
    const s = await app.call('settings:get');
    const set = (patch) => app.call('settings:set', patch).catch((err) => app.say(err.message));
    const select = (key, values, label, hint) => h('label', { class: 'field' }, h('span', {}, label),
      h('select', { onchange: (e) => set({ [key]: e.target.value }) }, Object.entries(values).map(([value, text]) => h('option', { value, selected: s[key] === value }, text))),
      h('small', {}, hint));
    options.replaceChildren(
      select('language', LANGUAGES, 'Bevorzugte Tonspur', 'Gilt, wenn ein Titel mehrere Sprachen mitbringt.'),
      select('format', { ts: 'MPEG-TS', m3u8: 'HLS (m3u8)' }, 'Übertragung bei Live-TV', 'Wechsle zu HLS, wenn Sender oft abbrechen.'),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: s.hwdec, onchange: (e) => set({ hwdec: e.target.checked }) }),
        h('span', {}, window.tv.device ? 'Videochip zum Dekodieren benutzen' : 'Grafikkarte zum Dekodieren benutzen', h('small', {}, 'Schont den Prozessor. Nur abschalten, wenn das Bild gestört ist.'))),
      h('label', { class: 'field', style: { gridColumn: '1 / -1' } }, h('span', {}, 'Kennung gegenüber dem Server (User-Agent)'),
        h('input', { type: 'text', value: s.userAgent, placeholder: s.defaultUserAgent, onchange: (e) => set({ userAgent: e.target.value.trim() }) }),
        h('small', {}, 'Nur ändern, wenn dein Anbieter eine bestimmte Kennung verlangt.')));
  }

  async function drawHosts() {
    const rows = await app.call('network:get');
    hosts.replaceChildren(rows.length ? h('table', { class: 'hosts' }, h('tbody', {}, rows.map((r) => h('tr', {},
      h('td', {}, r.host), h('td', {}, Object.keys(r.purposes).join(', ')), h('td', {}, when(r.last / 1000)))))) : h('p', {}, 'Seit dem Start noch keine Verbindung.'));
  }

  const leave = h('button', { class: 'button', onclick: async () => {
    if (!leave.classList.contains('primary')) {
      leave.classList.add('primary');
      leave.textContent = 'Wirklich entfernen';
      setTimeout(() => { leave.classList.remove('primary'); leave.textContent = 'Zugang entfernen'; }, 4000);
      return;
    }
    app.session = await app.call('session:logout');
    app.lists = {};
    app.go('login');
  } }, 'Zugang entfernen');

  drawPass();
  drawLists();
  drawOptions();
  drawHosts();
  return {
    el: h('div', { class: 'settings' }, pass, h('div', { class: 'prefs scroll' },
      h('section', {}, h('h2', {}, 'Listen'), lists),
      h('section', {}, h('h2', {}, 'Wiedergabe'), options),
      h('section', {}, h('h2', {}, 'Wohin die App Kontakt hatte'),
        h('p', {}, 'Die App spricht nur mit deinem Anbieter und lädt Bilder, die er verlinkt. Alles andere wird blockiert. Den Videostream kann der Anbieter auf weitere eigene Server umleiten, diese stehen nicht in der Liste.'), hosts),
      h('section', { class: 'danger' }, h('h2', {}, 'Zugang entfernen'),
        h('p', {}, 'Löscht Zugangsdaten, Listen, Favoriten und den Verlauf von diesem Gerät. Dein Zugang beim Anbieter bleibt bestehen.'), h('div', { class: 'danger' }, leave)))),
    enter: check,
    onLists: () => { drawLists(); drawHosts(); },
    onSession: drawPass,
  };
}
