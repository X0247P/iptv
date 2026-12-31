'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { XtreamClient, parseServerInput, normalizeEpg, normalizeSeriesInfo, normalizeAccount, decodeText, explainFailure } = require('../src/shared/xtream.mjs');
const { createServer } = require('./mock-server');

async function withServer(options, run) {
  const server = createServer({ channels: 130, movies: 30, series: 6, ...options });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await run((extra) => new XtreamClient({ base, username: 'demo', password: 'geheim', fetchImpl: fetch, ...extra }), base);
  } finally {
    server.closeAllConnections();
    server.close();
  }
}

test('Server-Eingabe: alle üblichen Schreibweisen', () => {
  const base = (s) => parseServerInput(s).base;
  assert.equal(base('http://tv.example:8080'), 'http://tv.example:8080');
  assert.equal(base('  http://tv.example:8080/c/ '), 'http://tv.example:8080');
  assert.equal(base('tv.example:8080'), 'http://tv.example:8080');
  assert.equal(base('tv.example:8443'), 'https://tv.example:8443');
  assert.equal(base('http://tv.example/player_api.php?username=a'), 'http://tv.example');
  assert.equal(base('http://tv.example/iptv/get.php'), 'http://tv.example/iptv');
  const link = parseServerInput('http://tv.example:80/get.php?username=ich&password=a%26b&type=m3u_plus&output=ts');
  assert.deepEqual([link.base, link.username, link.password], ['http://tv.example', 'ich', 'a&b']);
  assert.throws(() => parseServerInput(''), { code: 'input' });
  assert.throws(() => parseServerInput('ftp://tv.example'), { code: 'input' });
});

test('Anmeldung liefert die Lizenzdaten', () => withServer({}, async (client) => {
  const a = await client().account();
  const days = (a.expires - Date.now() / 1000) / 86400;
  assert.ok(days > 142 && days <= 143);
  assert.equal(a.status, 'Active');
  assert.equal(a.maxConnections, 1);
  assert.equal(a.trial, false);
}));

test('Unbegrenzte Lizenz hat kein Ablaufdatum', () => {
  assert.equal(normalizeAccount({ user_info: { auth: 1, exp_date: null } }, 'http://x').expires, null);
  assert.equal(normalizeAccount({ user_info: { auth: 1, exp_date: '' } }, 'http://x').expires, null);
});

test('Falsches Passwort und falsche Adresse werden unterschieden', () => withServer({}, async (client, base) => {
  await assert.rejects(client({ password: 'falsch' }).account(), { code: 'auth' });
  await assert.rejects(client({ base: `${base}/nichtda` }).account(), { code: 'http' });
  await assert.rejects(client({ base: 'http://127.0.0.1:1' }).account(), (e) => e.code === 'network' && !e.message.includes('geheim'));
}));

test('Listen werden geladen und vereinheitlicht', () => withServer({}, async (client) => {
  const [live, movies, series] = await Promise.all(['live', 'movies', 'series'].map((k) => client().library(k)));
  assert.equal(live.items.length, 130);
  assert.equal(live.categories.length, 10);
  assert.equal(typeof live.items[0].id, 'string');
  assert.equal(movies.items[0].ext, 'mkv');
  assert.equal(series.items.length, 6);
}));

test('Serien: Staffeln als Objekt, als Liste und leer', () => {
  const ep = (id, season, n) => ({ id, season, episode_num: n, title: `E${n}`, container_extension: 'mp4' });
  const asObject = normalizeSeriesInfo({ episodes: { 2: [ep('b', 2, 1)], 1: [ep('a2', 1, 2), ep('a1', 1, 1)] } });
  assert.deepEqual(asObject.seasons.map((s) => s.name), ['Staffel 1', 'Staffel 2']);
  assert.deepEqual(asObject.seasons[0].episodes.map((e) => e.id), ['a1', 'a2']);
  assert.equal(normalizeSeriesInfo({ episodes: [[ep('x', 1, 1)]] }).seasons[0].episodes.length, 1);
  assert.deepEqual(normalizeSeriesInfo({ info: [], episodes: [] }).seasons, []);
});

test('Programmtexte: base64 und Klartext', () => {
  assert.equal(decodeText(Buffer.from('Wetter für Österreich').toString('base64')), 'Wetter für Österreich');
  assert.equal(decodeText('Die Sendung mit dem Hund'), 'Die Sendung mit dem Hund');
  assert.equal(decodeText('News'), 'News');
  assert.deepEqual(normalizeEpg({ epg_listings: [] }), []);
});

test('Stream-Adressen maskieren Sonderzeichen', () => {
  const c = new XtreamClient({ base: 'http://x', username: 'a/b', password: 'p#1', fetchImpl: fetch });
  assert.equal(c.streamUrl('live', '7', 'ts'), 'http://x/live/a%2Fb/p%231/7.ts');
  assert.equal(c.streamUrl('episode', '7', '../x'), 'http://x/series/a%2Fb/p%231/7.mp4');
});

test('Wiedergabefehler werden verständlich', () => {
  assert.match(explainFailure('http: HTTP error 403 Forbidden', 'live'), /anderen Gerät/);
  assert.match(explainFailure('HTTP error 404', 'movie'), /nicht mehr vorhanden/);
  assert.match(explainFailure('', 'live'), /kein Signal/);
});
