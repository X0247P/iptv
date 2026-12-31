import { day } from './ui.js';

const DAY = 86400;

/** Rechnet die Laufzeit so aus, wie sie angezeigt wird. */
export function license(account) {
  if (!account) return { word: true, big: 'Unbekannt', unit: '', line: 'Der Server hat noch nicht geantwortet.', share: 0, low: false };
  const now = Date.now() / 1000;
  const { expires, created, status } = account;
  if (/banned|disabled/i.test(status)) {
    return { word: true, big: 'Gesperrt', unit: '', line: 'Der Anbieter hat diesen Zugang gesperrt.', share: 0, low: true };
  }
  if (!expires) {
    return { word: true, big: 'Unbegrenzt', unit: '', line: 'Der Anbieter hat kein Ablaufdatum hinterlegt.', share: 1, low: false };
  }
  if (expires <= now || /expired/i.test(status)) {
    return { word: true, big: 'Abgelaufen', unit: '', line: `Gültig war sie bis zum ${day(expires)}.`, share: 0, low: true };
  }
  // Kalendertage: Die Zahl passt zum angezeigten Datum und wechselt nur um Mitternacht.
  const midnight = (unix) => new Date(unix * 1000).setHours(0, 0, 0, 0) / 1000;
  const days = Math.round((midnight(expires) - midnight(now)) / DAY);
  return {
    word: days === 0,
    big: days === 0 ? 'Heute' : String(days),
    unit: days === 0 ? '' : days === 1 ? 'Tag' : 'Tage',
    line: days === 0 ? 'Läuft heute ab' : `Gültig bis ${day(expires)}`,
    share: created && created < expires ? Math.max(0.02, Math.min(1, (expires - now) / (expires - created))) : null,
    low: days <= 14,
  };
}

export const statusText = (status) =>
  ({ active: 'Aktiv', expired: 'Abgelaufen', banned: 'Gesperrt', disabled: 'Deaktiviert' })[status.toLowerCase()] ?? status;
