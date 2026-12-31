'use strict';

/**
 * Lässt nur zwei Dinge nach draußen: Anfragen an den eigenen IPTV-Server und Bilder
 * (Senderlogos, Poster), die dieser Server verlinkt. Alles andere wird abgebrochen.
 * Führt Buch, damit die Einstellungen zeigen können, wohin die App Kontakt hatte.
 */
class NetworkGuard {
  constructor(session) {
    this.allowed = new Set();
    this.hosts = new Map();
    session.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] }, (details, done) => {
      const { host } = new URL(details.url);
      const image = details.resourceType === 'image';
      const ok = image || this.allowed.has(host);
      this.record(host, ok ? (image ? 'Bilder' : 'Zugang und Listen') : 'Blockiert');
      done({ cancel: !ok });
    });
  }

  allow(url) {
    this.allowed.add(new URL(url).host);
  }

  record(host, purpose) {
    const entry = this.hosts.get(host) ?? { host, purposes: {}, last: 0 };
    entry.purposes[purpose] = (entry.purposes[purpose] ?? 0) + 1;
    entry.last = Date.now();
    this.hosts.set(host, entry);
  }

  report() {
    return [...this.hosts.values()].sort((a, b) => b.last - a.last);
  }

  reset() {
    this.allowed.clear();
    this.hosts.clear();
  }
}

module.exports = { NetworkGuard };
