'use strict';
// Nachbau eines Xtream-Servers mit erfundenen Inhalten, für Tests und Vorführung ohne echten Zugang.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const DAY = 86400;

function library({ channels, movies, series }) {
  const liveCats = ['DE | Vollprogramm', 'DE | Nachrichten', 'DE | Doku & Wissen', 'DE | Kinder', 'DE | Musik', 'AT | Österreich', 'CH | Schweiz', 'TR | Ulusal', 'UK | Entertainment', 'Radio'];
  const movieCats = ['Neu im Programm', 'Drama', 'Komödie', 'Krimi & Thriller', 'Science-Fiction', 'Dokumentarfilm', 'Animation', 'Klassiker'];
  const seriesCats = ['Deutsche Serien', 'Krimiserien', 'Miniserien', 'Dokureihen', 'Kinderserien'];
  const cat = (names, base) => names.map((n, i) => ({ category_id: String(base + i), category_name: n, parent_id: 0 }));
  const station = ['Hafenkanal', 'Nordlicht TV', 'Studio Elf', 'Rundblick', 'Kanal Süd', 'Tagwerk', 'Morgenrot', 'Weitwinkel', 'Bergfunk', 'Stadtfenster', 'Querformat', 'Fernlicht'];
  const suffix = ['HD', 'FHD', '4K', 'SD'];
  const titleA = ['Der letzte', 'Das stille', 'Die lange', 'Ein kurzer', 'Jenseits vom', 'Unter dem', 'Hinter dem', 'Zwischen'];
  const titleB = ['Leuchtturm', 'Haus am Deich', 'Nacht in Triest', 'Sommer', 'Meer', 'Asphalt', 'Vorhang', 'Gleis 9', 'Winterquartier', 'Kometen'];
  const live = Array.from({ length: channels }, (_, i) => ({
    num: i + 1,
    name: i % 60 === 0 ? `##### ${liveCats[Math.floor(i / 60) % liveCats.length]} #####` : `${station[i % station.length]} ${i > 11 ? Math.floor(i / 12) + 1 : ''} ${suffix[i % 4]}`.replace('  ', ' '),
    stream_type: 'live',
    stream_id: 1000 + i,
    stream_icon: i % 5 === 4 ? '' : `__BASE__/logo/${i}.svg`,
    epg_channel_id: i % 7 === 6 ? null : `ch${i}`,
    category_id: String(1 + (Math.floor(i / 60) % liveCats.length)),
  }));
  const vod = Array.from({ length: movies }, (_, i) => ({
    num: i + 1,
    name: `${titleA[i % titleA.length]} ${titleB[(i * 3) % titleB.length]}${i > 79 ? ` ${Math.floor(i / 80) + 1}` : ''} (${1968 + ((i * 7) % 58)})`,
    stream_id: 50000 + i,
    stream_icon: i % 11 === 10 ? '__BASE__/logo/fehlt' : `__BASE__/poster/${i}.svg`,
    rating: ((i * 13) % 60) / 10 + 4,
    added: String(1760000000 - i * 9000),
    category_id: String(101 + (i % movieCats.length)),
    container_extension: 'mkv',
  }));
  const shows = Array.from({ length: series }, (_, i) => ({
    num: i + 1,
    name: `${['Revier', 'Küste', 'Akte', 'Station', 'Haus'][i % 5]} ${['Nordkai', 'Ostwind', 'Falkenberg', 'Lindenhof', 'Zwölf', 'Morgental'][(i * 5) % 6]}${i > 29 ? ` ${Math.floor(i / 30) + 1}` : ''}`,
    series_id: 900 + i,
    cover: `__BASE__/poster/${i + 400}.svg`,
    rating: '7.4',
    last_modified: String(1760000000 - i * 20000),
    category_id: String(201 + (i % seriesCats.length)),
  }));
  return { liveCats: cat(liveCats, 1), movieCats: cat(movieCats, 101), seriesCats: cat(seriesCats, 201), live, vod, shows };
}

function posterSvg(i) {
  const hues = [18, 205, 340, 45, 160, 268, 95, 230];
  const h = hues[i % hues.length];
  const y = 200 + ((i * 53) % 160);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 450"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="hsl(${h} 55% ${30 + (i % 4) * 9}%)"/><stop offset="1" stop-color="hsl(${(h + 40) % 360} 60% 12%)"/></linearGradient></defs><rect width="300" height="450" fill="url(#g)"/><circle cx="${60 + ((i * 37) % 180)}" cy="${y - 80}" r="${36 + (i % 5) * 12}" fill="hsl(${(h + 180) % 360} 70% 70%)" opacity=".85"/><path d="M0 ${y}L90 ${y - 60}L170 ${y + 20}L300 ${y - 90}V450H0Z" fill="hsl(${h} 50% 14%)"/><path d="M0 ${y + 80}L120 ${y + 10}L300 ${y + 90}V450H0Z" fill="hsl(${(h + 20) % 360} 45% 8%)"/></svg>`;
}
const logoSvg = (i) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 72"><rect x="8" y="10" width="104" height="52" rx="${(i % 4) * 8}" fill="hsl(${(i * 47) % 360} 65% 48%)"/><circle cx="${30 + (i % 3) * 20}" cy="36" r="14" fill="#fff"/></svg>`;

function createServer(options = {}) {
  const o = { username: 'demo', password: 'geheim', media: null, channels: 1200, movies: 900, series: 140, expiresInDays: 143, maxConnections: 1, status: 'Active', ...options };
  const lib = library(o);
  const requests = [];
  let failNextStreams = 0;

  const server = http.createServer((req, res) => {
    const base = `http://${req.headers.host}`;
    const url = new URL(req.url, base);
    requests.push({ path: url.pathname, action: url.searchParams.get('action'), ua: req.headers['user-agent'], range: req.headers.range });
    const json = (data) => {
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify(data).replaceAll('__BASE__', base));
    };
    if (/^\/(poster|logo)\/\d+\.svg$/.test(url.pathname)) {
      const i = Number(url.pathname.match(/\d+/)[0]);
      res.setHeader('content-type', 'image/svg+xml');
      return res.end(url.pathname.startsWith('/poster') ? posterSvg(i) : logoSvg(i));
    }
    if (url.pathname === '/player_api.php') return api(url.searchParams, json);
    const stream = url.pathname.match(/^\/(live|movie|series)\/([^/]+)\/([^/]+)\/(\d+)\.(\w+)$/);
    if (!stream || !o.media) return res.writeHead(404).end();
    if (decodeURIComponent(stream[2]) !== o.username || decodeURIComponent(stream[3]) !== o.password) return res.writeHead(403).end();
    if (stream[4] === '1002') return res.writeHead(403).end();
    if (failNextStreams > 0) {
      failNextStreams -= 1;
      return res.writeHead(502).end();
    }
    if (stream[5] === 'm3u8') {
      res.setHeader('content-type', 'application/vnd.apple.mpegurl');
      return res.end(`#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:60\n#EXTINF:60,\n${url.pathname.replace(/m3u8$/, 'ts')}\n#EXT-X-ENDLIST\n`);
    }
    if (stream[1] === 'live') return sendLive(res, path.join(o.media, 'live.ts'));
    return sendFile(req, res, path.join(o.media, 'movie.mkv'));
  });

  function api(q, json) {
    const now = Math.floor(Date.now() / 1000);
    if (q.get('username') !== o.username || q.get('password') !== o.password) return json({ user_info: { auth: 0 } });
    switch (q.get('action')) {
      case null:
        return json({
          user_info: { username: o.username, auth: 1, status: o.status, exp_date: o.expiresInDays === null ? null : String(now + o.expiresInDays * DAY), is_trial: '0', active_cons: '0', created_at: String(now - 222 * DAY), max_connections: String(o.maxConnections), allowed_output_formats: ['m3u8', 'ts'] },
          server_info: { url: 'localhost', port: '80', timezone: 'Europe/Berlin', timestamp_now: now },
        });
      case 'get_live_categories': return json(lib.liveCats);
      case 'get_vod_categories': return json(lib.movieCats);
      case 'get_series_categories': return json(lib.seriesCats);
      case 'get_live_streams': return json(lib.live);
      case 'get_vod_streams': return json(lib.vod);
      case 'get_series': return json(lib.shows);
      case 'get_short_epg': {
        const names = ['Mittagsmagazin', 'Die Werkstatt', 'Hafenrundfahrt', 'Nachrichten', 'Wetter vor acht', 'Der Freitagskrimi', 'Nachtjournal', 'Weltreise in 40 Minuten'];
        const slot = now - (now % 2700);
        return json({ epg_listings: names.map((t, i) => ({ id: String(i), title: b64(t), description: b64(`${t}: Beiträge, Gespräche und Hintergründe aus der Region.`), start_timestamp: String(slot + i * 2700), stop_timestamp: String(slot + (i + 1) * 2700) })) });
      }
      case 'get_vod_info': {
        const i = Number(q.get('vod_id')) - 50000;
        return json({ info: { plot: 'Als der alte Wärter den Dienst quittiert, bleibt eine Lampe an der Küste dunkel. Seine Enkelin kehrt zurück und findet im Logbuch einen Eintrag, der nie hätte geschrieben werden dürfen.', cast: 'Mara Lindqvist, Jonas Ebert, Selin Aydın', director: 'Hanne Voss', genre: 'Drama, Krimi', releasedate: '2019-10-04', rating: '7.8', duration_secs: 6840, movie_image: `__BASE__/poster/${i}.svg`, backdrop_path: [`__BASE__/poster/${i + 3}.svg`] }, movie_data: { stream_id: i } });
      }
      case 'get_series_info': {
        const episodes = {};
        for (const s of [1, 2, 3]) {
          episodes[s] = Array.from({ length: 8 }, (_, e) => ({ id: String(Number(q.get('series_id')) * 1000 + s * 100 + e), episode_num: e + 1, title: `${['Ankunft', 'Der Zeuge', 'Ebbe', 'Alte Rechnungen', 'Nachtschicht', 'Das Boot', 'Schweigen', 'Abfahrt'][e]}`, container_extension: 'mkv', season: s, info: { duration_secs: 2640, plot: 'Ein Anruf am frühen Morgen stellt die Ermittlungen auf den Kopf.', movie_image: `__BASE__/poster/${s * 10 + e}.svg` } }));
        }
        return json({ seasons: [], info: { plot: 'Ein kleines Team, ein großer Hafen und Fälle, die niemand haben will.', cast: 'Tarek Hoss, Lena Brandt', genre: 'Krimi', releaseDate: '2021-01-10', rating: '8.1', cover: '__BASE__/poster/402.svg', backdrop_path: [] }, episodes });
      }
      default: return json([]);
    }
  }

  function sendLive(res, file) {
    res.writeHead(200, { 'content-type': 'video/mp2t' });
    const data = fs.readFileSync(file);
    const chunk = 188 * 400;
    let offset = 0;
    const timer = setInterval(() => {
      if (res.writableNeedDrain) return;
      res.write(data.subarray(offset, offset + chunk));
      offset = offset + chunk >= data.length ? 0 : offset + chunk;
    }, 100);
    res.on('close', () => clearInterval(timer));
  }

  function sendFile(req, res, file) {
    const { size } = fs.statSync(file);
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '');
    const start = m ? Number(m[1]) : 0;
    const end = m && m[2] ? Number(m[2]) : size - 1;
    if (start >= size) return res.writeHead(416, { 'content-range': `bytes */${size}` }).end();
    res.writeHead(m ? 206 : 200, { 'content-type': 'video/x-matroska', 'accept-ranges': 'bytes', 'content-length': end - start + 1, ...(m && { 'content-range': `bytes ${start}-${end}/${size}` }) });
    fs.createReadStream(file, { start, end }).on('error', () => res.destroy()).pipe(res);
  }

  server.requests = requests;
  server.failStreams = (n) => { failNextStreams = n; };
  return server;
}

module.exports = { createServer };

if (require.main === module) {
  const port = Number(process.argv[2] ?? 8099);
  createServer({ media: process.argv[3] ?? null }).listen(port, '127.0.0.1', () => console.log(`Testserver: http://127.0.0.1:${port}  Benutzer: demo  Passwort: geheim`));
}
