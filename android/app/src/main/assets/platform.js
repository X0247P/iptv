// Verbindet die gemeinsame Oberfläche mit dem Android-Teil (window.Native, siehe Bridge in MainActivity.kt).
import { XtreamError } from './xtream.mjs';

const native = window.Native;
const info = JSON.parse(native.info());
const waiting = new Map();
let serial = 0;

/** Lässt den Android-Teil anfragen und wartet auf Status oder Problem. */
function ask(url, probe, signal) {
  signal?.throwIfAborted?.();
  const id = ++serial;
  return new Promise((resolve, reject) => {
    signal?.addEventListener('abort', () => {
      native.cancel(id);
      waiting.delete(id);
      reject(signal.reason ?? new DOMException('abgebrochen', 'AbortError'));
    }, { once: true });
    waiting.set(id, { resolve, reject });
    native.request(id, url, probe);
  });
}

function answered({ id, status, problem }) {
  const entry = waiting.get(id);
  waiting.delete(id);
  if (!entry) return native.cancel(id); // inzwischen abgebrochen
  if (problem === 'timeout') entry.reject(new DOMException('timeout', 'TimeoutError'));
  else if (problem?.startsWith('redirect ')) {
    entry.reject(new XtreamError('redirect', `Der Server leitet auf ${problem.slice(9)} weiter. Trage diese Adresse als Server-URL ein.`));
  } else if (problem) entry.reject(new TypeError(problem));
  else entry.resolve({ id, status });
}

export const platform = {
  device: info.device, // phone, tablet oder tv
  version: info.version,
  onEvent: null,

  allow: (host) => native.allow(host),
  contacts: () => JSON.parse(native.contacts()),
  setUserAgent: (value) => native.setUserAgent(value),
  loadSecret: () => JSON.parse(native.loadSecret() || 'null'),
  saveSecret: (secret) => {
    if (!native.saveSecret(JSON.stringify(secret))) throw new Error('Das Gerät stellt gerade keine Verschlüsselung bereit, der Zugang wird nicht gespeichert.');
  },
  clearSecret: () => native.clearSecret(),

  /** Verhält sich wie fetch(), geht aber durch die Netzwerksperre im Android-Teil. */
  fetch: async (url, { signal } = {}) => {
    const { id, status } = await ask(String(url), false, signal);
    const body = await fetch(`/api?id=${id}`, { signal, cache: 'no-store' });
    return new Response(status === 204 || status === 304 ? null : body.body, { status });
  },
  /** HTTP-Status einer Stream-Adresse, 0 wenn der Server nicht antwortet. */
  probe: (url) => ask(url, true).then(({ status }) => status, () => 0),
  image: (url) => `/bild?u=${encodeURIComponent(url)}`,

  load: (request) => native.load(JSON.stringify(request)),
  stop: () => native.stop(),
  pause: (paused) => native.pause(paused),
  seek: (seconds) => native.seek(seconds),
  audio: (id) => native.audio(id),
  subtitle: (id) => native.subtitle(id),
  arrange: (layout) => native.arrange(JSON.stringify(layout)),
  showKeyboard: () => native.showKeyboard(),
  exit: () => native.exit(),
};

window.__event = (event, data) => (event === 'answer' ? answered(data) : platform.onEvent?.(event, data));
