// Xtream-Codes-Client für alle Plattformen. Kennt weder Electron noch Android, `fetchImpl` wird hereingereicht.

export class XtreamError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'XtreamError';
    this.code = code;
  }
}

const HTTPS_PORTS = new Set(['443', '8443', '2053', '2083', '2087', '2096']);

/** Macht aus allem, was Anbieter so verschicken, Server + ggf. Benutzer/Passwort. */
export function parseServerInput(input) {
  let raw = String(input ?? '').trim();
  if (!raw) throw new XtreamError('input', 'Die Server-URL fehlt.');
  let assumedScheme = false;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(raw)) {
    const port = raw.match(/^[^/?#]+:(\d+)/)?.[1];
    raw = `${port && HTTPS_PORTS.has(port) ? 'https' : 'http'}://${raw}`;
    assumedScheme = true;
  }
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new XtreamError('input', 'Die Server-URL ist unvollständig. Sie sieht meist so aus: http://server.example:8080');
  }
  if (!/^https?:$/.test(url.protocol)) {
    throw new XtreamError('input', 'Die Server-URL muss mit http:// oder https:// beginnen.');
  }
  const username = url.searchParams.get('username') || '';
  const password = url.searchParams.get('password') || '';
  // Bekannte Endpunkte abschneiden, einen echten Unterordner aber behalten.
  const path = url.pathname
    .replace(/\/(player_api|panel_api|get|xmltv)\.php.*$/i, '')
    .replace(/\/c\/?$/i, '')
    .replace(/\/+$/, '');
  return { base: `${url.protocol}//${url.host}${path}`, username, password, assumedScheme };
}

const str = (v) => (v === null || v === undefined || v === false ? '' : String(v).trim());
const num = (v) => {
  const n = Number.parseFloat(v);
  return Number.isFinite(n) ? n : 0;
};
const unix = (v) => {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
};
const list = (v) => (Array.isArray(v) ? v : v && typeof v === 'object' ? Object.values(v) : []);
const httpUrl = (v) => (/^https?:\/\//i.test(str(v)) ? str(v) : '');

function categoryIds(row) {
  const ids = list(row.category_ids).map(str).filter(Boolean);
  const main = str(row.category_id);
  if (main && !ids.includes(main)) ids.unshift(main);
  return ids;
}

const normalizeCategories = (rows) =>
  list(rows)
    .map((r) => ({ id: str(r.category_id), name: str(r.category_name) || 'Ohne Namen' }))
    .filter((c) => c.id);

const normalizeLive = (rows) =>
  list(rows)
    .filter((r) => r && r.stream_id !== undefined && r.stream_id !== null)
    .map((r) => ({
      id: str(r.stream_id),
      num: str(r.num),
      name: str(r.name) || `Sender ${str(r.stream_id)}`,
      icon: httpUrl(r.stream_icon),
      cats: categoryIds(r),
      epg: Boolean(str(r.epg_channel_id)),
    }));

const normalizeMovies = (rows) =>
  list(rows)
    .filter((r) => r && r.stream_id !== undefined && r.stream_id !== null)
    .map((r) => ({
      id: str(r.stream_id),
      name: str(r.name) || str(r.title) || `Film ${str(r.stream_id)}`,
      icon: httpUrl(r.stream_icon) || httpUrl(r.cover),
      cats: categoryIds(r),
      ext: safeExt(r.container_extension),
      rating: num(r.rating),
      added: unix(r.added) ?? 0,
    }));

const normalizeSeries = (rows) =>
  list(rows)
    .filter((r) => r && r.series_id !== undefined && r.series_id !== null)
    .map((r) => ({
      id: str(r.series_id),
      name: str(r.name) || str(r.title) || `Serie ${str(r.series_id)}`,
      icon: httpUrl(r.cover) || httpUrl(r.stream_icon),
      cats: categoryIds(r),
      rating: num(r.rating),
      added: unix(r.last_modified) ?? unix(r.added) ?? 0,
    }));

function safeExt(ext) {
  const e = str(ext).toLowerCase().replace(/^\./, '');
  return /^[a-z0-9]{2,5}$/.test(e) ? e : 'mp4';
}

function details(info) {
  const i = info && !Array.isArray(info) && typeof info === 'object' ? info : {};
  const backdrops = Array.isArray(i.backdrop_path) ? i.backdrop_path : [i.backdrop_path];
  const date = str(i.releasedate) || str(i.releaseDate) || str(i.release_date);
  return {
    plot: str(i.plot) || str(i.description),
    cast: str(i.cast) || str(i.actors),
    director: str(i.director),
    genre: str(i.genre),
    year: date.match(/\d{4}/)?.[0] ?? str(i.year),
    rating: num(i.rating),
    duration: unix(i.duration_secs) ?? 0,
    cover: httpUrl(i.cover_big) || httpUrl(i.movie_image) || httpUrl(i.cover),
    backdrop: backdrops.map(httpUrl).find(Boolean) ?? '',
  };
}

export function normalizeSeriesInfo(data) {
  const names = new Map(list(data?.seasons).map((s) => [str(s?.season_number), str(s?.name)]));
  const seasons = new Map();
  const groups = data?.episodes && typeof data.episodes === 'object' ? Object.entries(data.episodes) : [];
  for (const [key, rows] of groups) {
    for (const e of list(rows)) {
      if (!e || e.id === undefined || e.id === null) continue;
      const season = str(e.season) || str(key);
      if (!seasons.has(season)) seasons.set(season, []);
      const info = e.info && !Array.isArray(e.info) ? e.info : {};
      seasons.get(season).push({
        id: str(e.id),
        num: Number.parseInt(e.episode_num, 10) || seasons.get(season).length + 1,
        name: str(e.title) || `Folge ${str(e.episode_num)}`,
        ext: safeExt(e.container_extension),
        plot: str(info.plot),
        icon: httpUrl(info.movie_image),
        duration: unix(info.duration_secs) ?? 0,
      });
    }
  }
  return {
    ...details(data?.info),
    seasons: [...seasons.entries()]
      .sort((a, b) => Number(a[0]) - Number(b[0]))
      .map(([id, episodes]) => ({
        id,
        name: names.get(id) || (id === '0' ? 'Extras' : `Staffel ${id}`),
        episodes: episodes.sort((a, b) => a.num - b.num),
      })),
  };
}

/** EPG-Texte kommen base64-kodiert, manche Server liefern sie trotzdem im Klartext. */
export function decodeText(v) {
  const s = str(v);
  if (!s || s.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(s)) return s;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0)));
    return /[\u0000-\u0008]/.test(text) ? s : text.trim();
  } catch {
    return s; // kein gültiger Text, also war es doch Klartext
  }
}

export const normalizeEpg = (data) =>
  list(data?.epg_listings)
    .map((e) => ({
      title: decodeText(e.title) || 'Ohne Titel',
      text: decodeText(e.description),
      start: unix(e.start_timestamp),
      end: unix(e.stop_timestamp),
    }))
    .filter((e) => e.start && e.end)
    .sort((a, b) => a.start - b.start);

export function normalizeAccount(data, base) {
  const u = data?.user_info ?? {};
  const s = data?.server_info ?? {};
  return {
    status: str(u.status) || 'Unbekannt',
    trial: str(u.is_trial) === '1',
    created: unix(u.created_at),
    expires: unix(u.exp_date), // null = unbegrenzt
    activeConnections: Number.parseInt(u.active_cons, 10) || 0,
    maxConnections: Number.parseInt(u.max_connections, 10) || 0,
    formats: list(u.allowed_output_formats).map(str),
    message: str(u.message),
    timezone: str(s.timezone),
    secure: base.startsWith('https://'),
    checkedAt: Math.floor(Date.now() / 1000),
  };
}

export class XtreamClient {
  constructor({ base, username, password, fetchImpl }) {
    this.base = base;
    this.username = username;
    this.password = password;
    this.fetch = fetchImpl;
  }

  async call(params = {}, timeout = 25_000) {
    const query = new URLSearchParams({ username: this.username, password: this.password, ...params });
    let res;
    let body;
    try {
      res = await this.fetch(`${this.base}/player_api.php?${query}`, { signal: AbortSignal.timeout(timeout) });
      body = await res.text();
    } catch (err) {
      if (err instanceof XtreamError) throw err;
      // Die Originalmeldung kann die URL samt Passwort enthalten und wird deshalb nicht durchgereicht.
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
        throw new XtreamError('timeout', 'Der Server antwortet nicht rechtzeitig. Versuch es gleich noch einmal.');
      }
      throw new XtreamError('network', 'Der Server ist nicht erreichbar. Prüfe Adresse und Port sowie deine Internetverbindung.');
    }
    if (res.status === 401 || res.status === 403) {
      throw new XtreamError('auth', 'Der Server lehnt den Zugang ab. Prüfe Benutzername und Passwort.');
    }
    if (!res.ok) throw new XtreamError('http', `Der Server meldet einen Fehler (HTTP ${res.status}).`);
    try {
      return JSON.parse(body.replace(/^\uFEFF/, ''));
    } catch {
      throw new XtreamError('format', 'Unter dieser Adresse antwortet kein Xtream-Server. Prüfe die Server-URL und den Port.');
    }
  }

  async account() {
    const data = await this.call();
    if (!data?.user_info || String(data.user_info.auth) === '0') {
      throw new XtreamError('auth', 'Benutzername oder Passwort stimmen nicht.');
    }
    return normalizeAccount(data, this.base);
  }

  async library(kind) {
    const spec = {
      live: ['get_live_categories', 'get_live_streams', normalizeLive],
      movies: ['get_vod_categories', 'get_vod_streams', normalizeMovies],
      series: ['get_series_categories', 'get_series', normalizeSeries],
    }[kind];
    const categories = normalizeCategories(await this.call({ action: spec[0] }, 60_000));
    const items = spec[2](await this.call({ action: spec[1] }, 180_000));
    return { categories, items, loadedAt: Math.floor(Date.now() / 1000) };
  }

  async movieInfo(id) {
    return details((await this.call({ action: 'get_vod_info', vod_id: id }))?.info);
  }

  async seriesInfo(id) {
    return normalizeSeriesInfo(await this.call({ action: 'get_series_info', series_id: id }));
  }

  async epg(id) {
    return normalizeEpg(await this.call({ action: 'get_short_epg', stream_id: id, limit: '12' }));
  }

  streamUrl(kind, id, ext) {
    const folder = { live: 'live', movie: 'movie', episode: 'series' }[kind];
    if (!folder) throw new XtreamError('input', 'Unbekannte Art von Stream.');
    const parts = [folder, this.username, this.password, `${id}.${safeExt(ext)}`].map(encodeURIComponent);
    return `${this.base}/${parts.join('/')}`;
  }
}

/** Übersetzt Meldungen des Players in etwas, womit man etwas anfangen kann. */
export function explainFailure(detail, kind) {
  const http = detail.match(/HTTP error (\d{3})/)?.[1];
  const thing = kind === 'live' ? 'Dieser Sender' : 'Dieser Titel';
  if (http === '401' || http === '403') {
    return 'Der Server verweigert die Wiedergabe. Oft läuft der Zugang gerade schon auf einem anderen Gerät.';
  }
  if (http === '404') return `${thing} ist beim Anbieter nicht mehr vorhanden. Lade die Listen in den Einstellungen neu.`;
  if (http) return `Der Server meldet einen Fehler (HTTP ${http}). Versuch es in ein paar Minuten noch einmal.`;
  if (/timed out|timeout/i.test(detail)) return 'Der Server antwortet nicht. Versuch es gleich noch einmal.';
  return `${thing} sendet gerade kein Signal.`;
}
