import { h, icon, art, duration, timecode, pulse } from '../ui.js';

export function detailView(app, { area, id, episode, autoplay }) {
  const movie = area === 'movies';
  const item = app.lists[area]?.byId?.get(id);
  const el = h('div', { class: `detail ${movie ? '' : 'show'}`, 'data-area': area });
  const body = h('div', { class: 'body' });
  const actions = h('div', { class: 'actions' });
  const [, name, yearInName] = item?.name.match(/^(.*?)(?:\s*[([](\d{4})[)\]])?$/) ?? [];
  let info = null;
  let season = null;
  let playing = null;
  let alive = true;

  const progress = (key) => app.user.progress[key];
  const episodes = () => info?.seasons?.flatMap((s) => s.episodes) ?? [];

  const favorite = () => {
    const on = app.isFavorite(area, id);
    return h('button', { class: 'button', 'aria-pressed': String(on), onclick: () => app.toggleFavorite(area, id) }, icon('star'), on ? 'In Favoriten' : 'Zu Favoriten');
  };

  const playMovie = (resume) => app.play({ kind: 'movie', id, ext: item.ext, title: item.name, icon: item.icon, resume, mode: 'full' });

  function playEpisode(e, resume = true) {
    const all = episodes();
    const i = all.indexOf(e);
    const s = info.seasons.find((x) => x.episodes.includes(e));
    playing = e;
    season = s;
    app.play({ kind: 'episode', id: e.id, ext: e.ext, title: item.name, subtitle: `${s.name}, Folge ${e.num}`, icon: item.icon, seriesId: id, hasPrev: i > 0, hasNext: i < all.length - 1, resume, mode: 'full' });
  }

  /** Die angefangene Folge, sonst die nächste nach der zuletzt gesehenen, sonst die erste. */
  function upNext() {
    const all = episodes();
    const seen = all.findLastIndex((e) => progress(`episode:${e.id}`));
    if (seen < 0) return all[0];
    return progress(`episode:${all[seen].id}`).done ? all[seen + 1] ?? all[0] : all[seen];
  }

  function drawActions() {
    if (movie) {
      const p = progress(`movie:${id}`);
      const started = p && !p.done;
      actions.replaceChildren(
        h('button', { class: 'button primary', onclick: () => playMovie(true) }, icon('play'), started ? `Weiter ab ${timecode(p.pos)}` : 'Abspielen'),
        ...(started ? [h('button', { class: 'button', onclick: () => playMovie(false) }, 'Von vorn')] : []),
        favorite());
      return;
    }
    const next = upNext();
    const s = next && info.seasons.find((x) => x.episodes.includes(next));
    actions.replaceChildren(...(next ? [h('button', { class: 'button primary', onclick: () => playEpisode(next) }, icon('play'), `${s.name}, Folge ${next.num}`)] : []), favorite());
  }

  function seasonList() {
    const tabs = h('div', { class: 'seasons' });
    const rows = h('div', { class: 'episodes scroll' });
    const draw = () => {
      tabs.replaceChildren(...info.seasons.map((s) => h('button', { 'aria-current': String(s === season), onclick: () => { season = s; draw(); } }, s.name)));
      rows.replaceChildren(...season.episodes.map((e) => {
        const p = progress(`episode:${e.id}`);
        return h('button', { onclick: () => playEpisode(e) },
          h('span', { class: 'no' }, e.num),
          h('span', { style: { minWidth: 0 } }, h('b', {}, e.name), e.plot && h('p', {}, e.plot)),
          h('span', { class: 'time' }, p?.done ? 'Gesehen' : p ? `Weiter ab ${timecode(p.pos)}` : e.duration ? duration(e.duration) : ''));
      }));
    };
    draw();
    return [tabs, rows];
  }

  function draw() {
    const facts = info && [
      info.year || yearInName,
      info.duration ? duration(info.duration) : '',
      !movie && info.seasons.length ? (info.seasons.length === 1 ? '1 Staffel' : `${info.seasons.length} Staffeln`) : '',
      info.genre,
      info.rating ? `Bewertung ${info.rating.toLocaleString('de-DE')}` : '',
    ].filter(Boolean).join(', ');
    drawActions();
    el.classList.toggle('long', name.length > 34);
    body.replaceChildren(
      h('button', { class: 'back', onclick: () => app.back() }, icon('left'), 'Zurück'),
      h('h1', {}, name),
      ...(info ? [
        facts && h('p', { class: 'meta' }, facts),
        h('p', { class: 'plot' }, info.plot || 'Der Anbieter liefert keine Beschreibung.'),
        actions,
      ] : [h('p', { class: 'meta' }, pulse()), movie && actions]).filter(Boolean));
    if (!info) return;
    if (movie) {
      const credits = [['Regie', info.director], ['Besetzung', info.cast]].filter(([, v]) => v);
      body.append(h('dl', { class: 'credits' }, credits.map(([k, v]) => [h('dt', {}, k), h('dd', {}, v)])));
    } else if (info.seasons.length) {
      body.append(...seasonList());
    } else {
      body.append(h('p', { class: 'plot' }, 'Für diese Serie hat der Anbieter keine Folgen hinterlegt.'));
    }
  }

  return {
    el,
    async enter() {
      if (!item) {
        app.say('Diesen Titel gibt es beim Anbieter nicht mehr, oder die Liste lädt noch.');
        app.back();
        return;
      }
      el.replaceChildren(body, art(item.icon, item.name, 'big'));
      draw();
      if (autoplay) playMovie(true);
      try {
        info = await app.call(movie ? 'info:movie' : 'info:series', id);
      } catch (err) {
        app.say(err.message);
        info = { plot: '', seasons: [] };
      }
      if (!alive) return;
      if (!movie) {
        const wanted = episodes().find((e) => e.id === episode) ?? upNext();
        season = info.seasons.find((s) => s.episodes.includes(wanted)) ?? info.seasons[0];
        draw();
        if (episode && wanted?.id === episode) playEpisode(wanted);
      } else {
        draw();
      }
    },
    leave() { alive = false; },
    onUser: drawActions,
    onPlayer(snapshot, before) { if (before && !snapshot.now && info) draw(); },
    onZap(direction) {
      const all = episodes();
      const target = all[all.indexOf(playing) + (direction === 'next' ? 1 : -1)];
      if (target) playEpisode(target);
    },
    onFinished() {
      const all = episodes();
      const next = playing && all[all.indexOf(playing) + 1];
      if (next) playEpisode(next);
      else app.call('player:stop');
    },
  };
}
