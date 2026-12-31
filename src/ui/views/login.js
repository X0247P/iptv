import { h, testcard, pulse } from '../ui.js';

export function loginView(app) {
  const server = h('input', { type: 'text', name: 'server', placeholder: 'http://server.example:8080', autocomplete: 'off', required: true });
  const username = h('input', { type: 'text', name: 'username', autocomplete: 'off' });
  const password = h('input', { type: 'password', name: 'password', autocomplete: 'off' });
  const reveal = h('button', { type: 'button', onclick: () => {
    const hidden = password.type === 'password';
    password.type = hidden ? 'text' : 'password';
    reveal.textContent = hidden ? 'Verbergen' : 'Anzeigen';
  } }, 'Anzeigen');
  const problem = h('p', { class: 'problem', role: 'alert', hidden: true });
  const submit = h('button', { class: 'button primary', type: 'submit' }, 'Anmelden');

  // Viele bekommen nur einen langen Link mit allem drin: dann füllen sich die Felder selbst.
  server.addEventListener('input', () => {
    if (!/[?&]username=/.test(server.value)) return;
    try {
      const url = new URL(server.value.trim());
      username.value = url.searchParams.get('username') ?? '';
      password.value = url.searchParams.get('password') ?? '';
      server.value = url.origin + url.pathname.replace(/\/[a-z_]+\.php$/i, '').replace(/\/$/, '');
    } catch { /* Link noch unvollständig */ }
  });

  const form = h('form', {
    onsubmit: async (e) => {
      e.preventDefault();
      problem.hidden = true;
      submit.disabled = true;
      submit.replaceChildren(pulse(), 'Verbinde mit dem Server');
      try {
        app.enter(await app.call('session:login', { server: server.value, username: username.value, password: password.value }));
      } catch (err) {
        problem.textContent = err.message;
        problem.hidden = false;
        submit.disabled = false;
        submit.replaceChildren('Anmelden');
      }
    },
  },
  h('h1', {}, 'Zugang eintragen'),
  h('p', {}, 'Du brauchst die Server-URL, deinen Benutzernamen (manchmal „ID“ genannt) und das Passwort. Hast du nur einen langen Link bekommen, füge ihn bei der Server-URL ein.'),
  h('label', { class: 'field' }, h('span', {}, 'Server-URL'), server),
  h('label', { class: 'field' }, h('span', {}, 'Benutzername oder ID'), username),
  h('div', { class: 'password' }, h('label', { class: 'field' }, h('span', {}, 'Passwort'), password), reveal),
  problem,
  submit,
  h('p', {}, 'Die Daten bleiben verschlüsselt auf diesem Gerät und gehen nur an deinen Anbieter.'));

  return { el: h('div', { class: 'login' }, form, testcard()), enter: () => server.focus() };
}
