// 한 편만 더: AI가 추천한 드라마를 오늘 밤 몇 편 보면 몇 시에 자는지 보여 준다.
import {
  DAY, CHUNK, FILTERS, askedFor, bedtime, bingeFact, clock, dateText, factText, findShows, finish, genrankUrl, homeHtml,
  measured, paceForSunday, questionsOf, readClock, readHash, seasonName, seasonOf, seasonTotal, span, startAt, sum, tonight,
} from './shows.js';

const $ = (id) => document.getElementById(id);

function el(tag, content = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = content;
  if (className) node.className = className;
  return node;
}
function button(label, className, onClick) {
  const node = el('button', label, className);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}
function out(label, url) {
  const a = el('a', label);
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener';
  return a;
}

// 저장소를 막아 둔 브라우저에서도 쓸 수 있게 한다.
const store = {
  get(key) {
    try { return JSON.parse(localStorage.getItem(`onemore:${key}`)); } catch { return null; }
  },
  set(key, value) {
    try { localStorage.setItem(`onemore:${key}`, JSON.stringify(value)); } catch { /* 이번 방문 동안만 */ }
  },
};

// 하늘은 "다 보고 난 시각"의 색이다. 그러데이션 없이 단색으로 바뀐다.
const SKY = [[300, 'deep'], [360, 'first'], [420, 'dawn'], [540, 'morning'], [1050, 'day'], [1170, 'dusk'], [1440, 'night']];
const skyAt = (minutes) => SKY.find(([until]) => ((minutes % DAY) + DAY) % DAY < until)[1];
// 이웃집 불빛은 배경 그림이다. 늦을수록 꺼진다.
const NEIGHBORS = { night: 0.6, deep: 0.1, first: 0.2, dawn: 0.35, morning: 0, day: 0, dusk: 0.45 };

function start(data) {
  const shows = data.shows;
  const now = new Date();
  const fact = bingeFact(data);
  // 하룻밤에 끝나는지 세는 질문을 맨 앞에 둔다.
  const questions = questionsOf(data).sort((a, b) => (b.slug === fact?.question.slug) - (a.slug === fact?.question.slug));
  const saved = store.get('state');
  const linked = readHash(location.hash, data);
  const first = fact?.question ?? questions[0];
  const state = { show: shows[first.picks[0].id], season: null, from: 0, count: 1, start: startAt(now), live: true, wake: 420, cut: null, pace: 2 };
  if (saved && Number.isFinite(saved.wake)) state.wake = saved.wake;
  if (saved && shows[saved.id]) Object.assign(state, { show: shows[saved.id], season: saved.season, from: saved.from, cut: saved.cut ?? null, pace: saved.pace ?? 2 });
  if (linked && linked.show !== state.show) Object.assign(state, { from: 0, cut: null });
  if (linked) Object.assign(state, { show: linked.show, season: linked.season, pace: linked.pace ?? state.pace });
  state.season = seasonOf(state.show, state.season).n;
  let asked = questions.find((q) => q.picks.some((p) => p.id === state.show.id)) ?? first;
  let filter = 'all';
  let every = false;

  const minutes = () => seasonOf(state.show, state.season).minutes;
  const clamp = () => {
    state.from = Math.max(0, Math.min(Number(state.from) || 0, minutes().length - 1));
    state.count = Math.max(0, Math.min(state.count, minutes().length - state.from));
  };
  const save = () => store.set('state', { id: state.show.id, season: state.season, from: state.from, wake: state.wake, cut: state.cut, pace: state.pace });
  const night = (count = state.count) => tonight({ minutes: minutes(), from: state.from, count, start: state.start, wake: state.wake, cut: state.cut });
  const link = (extra = '') => `${location.origin}${location.pathname}#d=${state.show.id}&s=${state.season}${extra}`;

  $('fact').textContent = factText(fact);
  if (fact && !data.demo) $('fact').append(' ', out('질문 보기', genrankUrl('q', fact.question.slug)));
  if (!$('list').firstElementChild) $('list').innerHTML = homeHtml(data); // 값은 homeHtml에서 모두 이스케이프한다.

  // ── 밤 풍경 ──
  const town = $('town');
  for (let i = 0; i < 60; i++) town.append(el('i'));

  function drawNight() {
    clamp();
    const { end, left } = night();
    const sky = skyAt(end);
    document.body.dataset.sky = sky;
    [...town.children].forEach((n, i) => n.classList.toggle('on', ((i * 37) % 60) / 60 < NEIGHBORS[sky]));
    const to = state.from + state.count;
    $('until').textContent = state.count ? `${to}화까지 보면` : '지금 끄면';
    $('end').textContent = clock(end);
    $('left').textContent = left >= 0 ? `일어날 ${clock(state.wake)}까지 ${span(left)} 남아요` : `일어날 시각을 ${span(left)} 넘겨요`;
    $('left').classList.toggle('over', left < 0);
    const done = to >= minutes().length;
    $('more').textContent = done ? `${seasonName(state.season)} 끝까지 봤어요` : '한 편 더';
    $('more').disabled = done;
    $('less').disabled = state.count === 0;
    $('promise').textContent = `${to}화까지만 보기로 약속`;
    $('promise').disabled = state.count === 0;

    const base = Math.floor(state.from / CHUNK) * CHUNK;
    const upto = Math.max(base + CHUNK, Math.ceil(to / 6) * 6);
    $('windows').replaceChildren(...minutes().slice(base, upto).map((m, i) => {
      const n = base + i + 1;
      const kind = n <= state.from ? 'seen' : n <= to ? 'on' : '';
      const node = button(String(n), kind, () => {
        if (n <= state.from) return;
        state.count = n - state.from;
        drawNight();
      });
      node.setAttribute('aria-label', kind === 'seen' ? `${n}화, 본 회차` : `${n}화까지, ${state.cut ?? m}분`);
      node.setAttribute('aria-pressed', kind === 'on');
      return node;
    }));
  }

  // ── 고른 작품 ──
  function drawShow() {
    clamp();
    save();
    const { show } = state;
    const list = minutes();
    const total = sum(list.map((m) => state.cut ?? m));
    $('title').textContent = show.name;
    $('length').textContent = `${seasonName(state.season)} · ${list.length}화 · 다 보면 ${span(total)}`;
    $('seasons').replaceChildren(...(show.seasons.length > 1 ? show.seasons.map((s) => {
      const chip = button(seasonName(s.n), 'chip', () => {
        Object.assign(state, { season: s.n, from: 0, count: 1 });
        draw();
      });
      chip.setAttribute('aria-pressed', s.n === state.season);
      return chip;
    }) : []));
    $('from').textContent = `${state.from + 1}화부터`;
    $('from-less').disabled = state.from === 0;
    $('from-more').disabled = state.from >= list.length - 1;
    $('cut').textContent = `한 편 ${state.cut ?? Math.round(sum(list) / list.length)}분`;
    $('cut-note').textContent = show.aired && state.cut == null ? '방송 편성 시간이라 광고가 들어 있을 수 있어요. 실제로 짧으면 줄이세요.' : '';

    const plan = finish({ minutes: list, from: state.from, pace: state.pace, today: new Date() });
    const daily = Math.min(state.pace, plan.rest) * (state.cut ?? sum(list) / list.length);
    $('pace').textContent = `하루 ${state.pace}편`;
    $('pace-less').disabled = state.pace <= 1;
    $('pace-more').disabled = state.pace >= 8;
    $('finish').textContent = plan.days <= 1 ? '오늘 다 끝나요' : `${dateText(plan.date)}에 끝나요`;
    const sunday = paceForSunday(plan.rest, new Date());
    $('finish-note').textContent = plan.days <= 1 ? `${span(daily)}이면 돼요.` : `${plan.days}일 동안 매일 ${span(daily)}. 이번 일요일까지 끝내려면 하루 ${sunday.pace}편이에요.`;

    const reasons = askedFor(data, show.id);
    const top = reasons.find((q) => q.slug === asked.slug) ?? reasons[0];
    $('reason').replaceChildren(`AI ${top.models}곳 중 ${top.count}곳이 `, data.demo ? top.text : out(`“${top.text}”`, genrankUrl('q', top.slug)), `에 추천 · ${measured(data)}`);
    $('why').replaceChildren(...reasons.map((q) => {
      const li = el('li');
      li.append(data.demo ? el('b', q.text) : out(q.text, genrankUrl('q', q.slug)), el('span', `AI ${q.models}곳 중 ${q.count}곳이 추천 · 길이를 말해 준 곳은 ${q.told}곳`));
      return li;
    }));
    const links = $('links');
    links.replaceChildren(measured(data));
    if (!data.demo) {
      if (show.slug) links.append(' · ', out('GenRank에서 보기', genrankUrl('e', show.slug)));
      links.append(' · 회차 길이 ', out('TVmaze', show.url));
    }
    $('watch').href = `https://search.naver.com/search.naver?query=${encodeURIComponent(`${show.name} 다시보기 OTT`)}`;
  }

  // ── 다른 작품 고르기 ──
  function drawPicker() {
    $('questions').replaceChildren(...questions.map((q) => {
      const chip = button(q.text.replace(/\s*(추천해 줘|뭐야\??|뭐 있어\??)$/, ''), 'chip', () => {
        asked = q;
        drawPicker();
      });
      chip.setAttribute('aria-pressed', q.slug === asked.slug);
      return chip;
    }));
    $('filters').replaceChildren(...FILTERS.map((f) => {
      const chip = button(f.label, 'chip', () => {
        filter = f.key;
        drawPicker();
      });
      chip.setAttribute('aria-pressed', f.key === filter);
      return chip;
    }));
    const word = $('search').value.trim();
    const room = night(0).left;
    const pool = word ? findShows(data, word).map((show) => ({ show })) : asked.picks.map((p) => ({ show: shows[p.id], count: p.count }));
    const rows = pool.map((r) => ({ ...r, total: seasonTotal(r.show) })).filter((r) => word || FILTERS.find((f) => f.key === filter).fits(r.total, room));
    const shown = every || word ? rows : rows.slice(0, 8);
    $('all').hidden = shown.length === rows.length;
    $('all').textContent = `${rows.length}편 전부 보기`;
    $('results').replaceChildren(...shown.map(({ show, count, total }) => {
      const li = el('li');
      const pick = button('', 'row', () => {
        Object.assign(state, { show, season: show.seasons[0].n, from: 0, count: 1, cut: null });
        $('search').value = '';
        draw();
        scrollTo({ top: 0 });
      });
      pick.append(el('b', show.name), el('em', span(total)),
        el('span', `${show.seasons.length > 1 ? `${seasonName(show.seasons[0].n)} ` : ''}${show.seasons[0].minutes.length}화 · 하루 2편이면 ${Math.ceil(show.seasons[0].minutes.length / 2)}일${count ? ` · AI ${asked.models}곳 중 ${count}곳` : ''}`));
      pick.setAttribute('aria-pressed', show === state.show);
      li.append(pick);
      return li;
    }));
    if (!rows.length) $('results').append(el('li', word ? '이번 주 AI 답에 없거나 길이를 찾지 못한 작품이에요.' : `이 질문에는 ${filter === 'night' ? `${span(Math.max(0, room))} 안에` : '이틀 안에'} 끝나는 작품이 없어요.`, 'none'));
  }

  function draw() {
    drawNight();
    drawShow();
    drawPicker();
  }

  // ── 지난번 약속 ──
  function drawPromise() {
    const last = store.get('promise');
    const box = $('last');
    const show = last && shows[last.id];
    if (!show || Date.now() - last.at < 5 * 3600000) return;
    const list = seasonOf(show, last.season).minutes;
    let real = Math.min(last.to, list.length);
    const text = el('p', '', 'big');
    const say = () => { text.textContent = `${real}화까지 봤어요`; };
    const step = el('div', '', 'step');
    step.append(button('−', '', () => { real = Math.max(last.from, real - 1); say(); }), text, button('+', '', () => { real = Math.min(list.length, real + 1); say(); }));
    say();
    box.replaceChildren(el('h2', `지난번엔 ${show.name} ${last.to}화까지만 보기로 했죠`), step, button('맞아요, 이어 볼래요', 'solid', () => {
      const log = store.get('log') ?? { kept: 0, broke: 0 };
      log[real > last.to ? 'broke' : 'kept']++;
      store.set('log', log);
      store.set('promise', null);
      const over = real >= list.length;
      Object.assign(state, { show, season: last.season, from: over ? 0 : real, count: 1 });
      const next = show.seasons.find((s) => s.n > last.season);
      if (over && next) state.season = next.n;
      box.replaceChildren(el('p', `${over ? `${seasonName(last.season)} 끝! ` : ''}약속 지킨 밤 ${log.kept}번, 넘긴 밤 ${log.broke}번이에요.`, 'big'));
      draw();
    }));
    box.hidden = false;
  }

  const on = (id, run) => $(id).addEventListener('click', run);
  on('more', () => { state.count++; drawNight(); });
  on('less', () => { state.count--; drawNight(); });
  on('from-less', () => { state.from--; draw(); });
  on('from-more', () => { state.from++; draw(); });
  const cut = (by) => { state.cut = Math.max(5, Math.min(240, (state.cut ?? Math.round(sum(minutes()) / minutes().length)) + by)); draw(); };
  on('cut-less', () => cut(-5));
  on('cut-more', () => cut(5));
  on('pace-less', () => { state.pace--; drawShow(); });
  on('pace-more', () => { state.pace++; drawShow(); });
  on('all', () => { every = true; drawPicker(); });
  on('other', () => $('picker').scrollIntoView());
  on('promise', () => {
    const { end } = night();
    const to = state.from + state.count;
    store.set('promise', { id: state.show.id, season: state.season, from: state.from, to, at: Date.now() });
    const file = document.createElement('a');
    file.href = URL.createObjectURL(new Blob([bedtime({ show: state.show, season: state.season, to, end, url: link() })], { type: 'text/calendar' }));
    file.download = 'one-more.ics';
    file.click();
    setTimeout(() => URL.revokeObjectURL(file.href), 1000);
    $('note').textContent = `${clock(end)} 알림 파일을 받았어요. 열어서 캘린더에 넣으세요. 다음에 오면 약속을 지켰는지 물어볼게요.`;
  });
  on('share', async () => {
    const plan = finish({ minutes: minutes(), from: 0, pace: state.pace, today: new Date() });
    const text = `${state.show.name} ${seasonName(state.season)} 같이 볼래? 하루 ${state.pace}편이면 ${dateText(plan.date)}에 끝나.\n${link(`&p=${state.pace}&w=1`)}`;
    try {
      if (navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        $('share-note').textContent = '복사했어요. 같이 볼 사람에게 붙여넣어 보내세요.';
      }
    } catch (error) {
      if (error.name !== 'AbortError') $('share-note').textContent = text;
    }
  });
  $('search').addEventListener('input', drawPicker);
  const time = (id, key) => {
    $(id).value = clock(state[key]);
    $(id).addEventListener('change', () => {
      const value = readClock($(id).value);
      if (value == null) return;
      state[key] = value;
      if (key === 'start') state.live = false;
      draw();
    });
  };
  time('start', 'start');
  time('wake', 'wake');
  // 밤에 켜 두면 시계가 함께 간다.
  setInterval(() => {
    const at = startAt(new Date());
    if (!state.live || at === state.start || document.hidden) return;
    state.start = at;
    $('start').value = clock(at);
    drawNight();
  }, 20000);
  addEventListener('hashchange', () => location.reload());

  if (linked?.friend) {
    const plan = finish({ minutes: minutes(), from: 0, pace: state.pace, today: new Date() });
    $('last').replaceChildren(el('h2', `${state.show.name}, 같이 보재요`), el('p', `오늘부터 하루 ${state.pace}편이면 ${dateText(plan.date)}에 끝나요.`, 'big'));
    $('last').hidden = false;
  } else drawPromise();
  draw();
  $('app').hidden = false;
}

async function load() {
  for (const url of ['data/data.json', 'data/demo.json']) {
    // 끝없이 기다리지 않고, 15초가 지나면 오류를 알리고 다시 불러오기를 보여 준다.
    const res = await fetch(url, { cache: 'no-cache', signal: AbortSignal.timeout(15000) });
    if (res.ok) return res.json();
    if (res.status !== 404) break;
  }
  throw new Error('data');
}

const slow = setTimeout(() => { $('status').textContent = '회차 길이를 받는 데 시간이 걸리고 있어요. 조금만 기다려 주세요.'; }, 4000);
$('retry').addEventListener('click', () => location.reload());
try {
  const data = await load();
  clearTimeout(slow);
  $('status').hidden = true;
  // 주간 수집이 실패하면 지난 측정이 남는다. 그 사실을 알린다.
  const old = !data.demo && Date.now() - Date.parse(data.collectedAt) > 9 * 86400000;
  $('stale').textContent = data.demo ? '키 없이 실행해서 지어낸 작품으로 만든 예시를 보여 드려요.' : old ? `새 주 자료를 아직 받지 못했어요. ${data.weekStart} 주 측정이에요.` : '';
  $('stale').hidden = !$('stale').textContent;
  if (Object.keys(data.shows).length) start(data);
  else {
    $('status').textContent = '이번 주에는 길이를 잴 수 있는 작품이 없어요. 다음 측정 뒤에 다시 와 주세요.';
    $('status').hidden = false;
  }
} catch {
  clearTimeout(slow);
  $('status').textContent = '자료를 불러오지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.';
  $('status').hidden = false;
  $('retry').hidden = false;
}
