import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assemble, collect, createClient, latestWeek, merge, ruleFor, staleKeys, tellsLength } from '../scripts/collect.mjs';
import { allowed, createShows, readTitle, seasonsOf } from '../scripts/shows.mjs';

const json = (status, body, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers });

test('429면 Retry-After만큼 기다렸다가 다시 부른다', async () => {
  const waits = [];
  const replies = [json(429, { code: 'RATE_LIMITED' }, { 'retry-after': '7' }), json(200, { ok: 1 })];
  const client = createClient('k', {
    fetchImpl: async () => replies.shift(),
    wait: async (ms) => waits.push(ms),
    gap: 1,
  });
  assert.deepEqual(await client.get('/categories'), { ok: 1 });
  assert.ok(waits.includes(7000));
});

test('하루 한도를 다 쓰면 바로 멈춘다', async () => {
  const client = createClient('k', {
    fetchImpl: async () => json(429, { code: 'QUOTA_EXCEEDED' }),
    wait: async () => {},
  });
  await assert.rejects(client.get('/categories'), /QUOTA_EXCEEDED/);
  assert.equal(client.calls, 1);
});

test('제목에서 괄호와 시즌 표시를 떼고 연도를 읽는다', () => {
  assert.deepEqual(readTitle('괴물 (2021년 드라마)'), { titles: ['괴물'], year: 2021 });
  assert.deepEqual(readTitle('약사의 혼잣말 3기').titles, ['약사의 혼잣말']);
  assert.deepEqual(readTitle('굿 플레이스 (The Good Place)').titles, ['굿 플레이스', 'The Good Place']);
});

test('방송한 정규 회차만 시즌별로 남기고, 길이를 모르면 버린다', () => {
  const episode = (season, airdate, runtime) => ({ season, airdate, runtime });
  const show = { averageRuntime: 50, _embedded: { episodes: [episode(1, '2026-01-01', 60), episode(1, '2026-01-02', null), episode(2, '2099-01-01', 60)] } };
  assert.deepEqual(seasonsOf(show, '2026-12-29'), [{ n: 1, minutes: [60, 50] }]);
  assert.deepEqual(seasonsOf({ _embedded: { episodes: [episode(1, '2026-01-01', null)] } }, '2026-12-29'), []);
});

test('분야의 언어와 형식이 맞는 작품만 잇는다', () => {
  assert.equal(allowed({ languages: ['Japanese'], type: 'Animation' }, { language: 'Japanese', type: 'Scripted' }), false);
  assert.equal(allowed({ not: ['Korean'] }, { language: 'English', type: 'Scripted' }), true);
});

test('질문에 적힌 말이 분야보다 먼저 언어를 정한다', () => {
  const words = [{ word: '미드|영국', languages: ['English'] }];
  assert.deepEqual(ruleFor({ first: 'Korean' }, words, '의학 미드 추천해 줘'), { languages: ['English'] });
  assert.equal(ruleFor({ first: 'Korean' }, words, '역대 최고의 드라마는?').first, 'Korean');
  assert.equal(ruleFor({ type: 'Documentary' }, words, '영국 다큐 추천해 줘').type, 'Documentary');
});

test('이름이 같은 작품이 여럿이면 먼저 볼 언어를 고르고, 없으면 널리 알려진 것을 고른다', async () => {
  const languages = { 1: 'Danish', 2: 'Korean' };
  const row = (id, links) => ({ n: { value: '킹덤' }, imdb: { value: `tt${id}` }, tvm: { value: String(id) }, links: { value: String(links) } });
  const fetchImpl = async (url) => {
    if (String(url).includes('wikidata')) return json(200, { results: { bindings: [row(1, 30), row(2, 20)] } });
    const id = Number(String(url).match(/shows\/(\d+)/)[1]);
    return json(200, { id, name: 'Kingdom', language: languages[id], premiered: '2019-01-01', _embedded: { episodes: [{ season: 1, airdate: '2019-01-01', runtime: 60 }] } });
  };
  const id = async (rule) => (await createShows({ fetchImpl, wait: async () => {} }).match([{ name: '킹덤', rule }])).get('킹덤').id;
  assert.equal(await id({ first: 'Korean' }), 2);
  assert.equal(await id({}), 1);
  assert.equal(await id({ first: 'Chinese' }), 1);
});

test('위키데이터에 없으면 TVmaze에서 별칭이 정확히 같은 것만 받는다', async () => {
  const show = { id: 7, name: 'Unnatural', language: 'Korean', status: 'Ended', premiered: '2026-01-01', url: 'u', network: {} };
  const replies = (url) => {
    if (url.includes('wikidata')) return { results: { bindings: [] } };
    if (url.includes('/search/')) return [{ show }];
    if (url.includes('/akas')) return [{ name: '언내추럴' }];
    return { ...show, _embedded: { episodes: [{ season: 1, airdate: '2026-01-01', runtime: 60 }] } };
  };
  const shows = createShows({ fetchImpl: async (url) => json(200, replies(url)), wait: async () => {}, today: '2026-12-29' });
  const rule = { languages: ['Korean'] };
  const found = await shows.match([{ name: '언내추럴', rule }, { name: '언내추', rule }]);
  assert.deepEqual([...found.keys()], ['언내추럴']);
  assert.equal(found.get('언내추럴').aired, true);
});

test('연결이 끊기면 다시 시도한다', async () => {
  let calls = 0;
  const fetchImpl = async (url) => {
    if (++calls === 1) throw new TypeError('fetch failed');
    return json(200, String(url).includes('wikidata') ? { results: { bindings: [] } } : []);
  };
  const shows = createShows({ fetchImpl, wait: async () => {} });
  assert.equal((await shows.match([{ name: '없는 작품', rule: {} }])).size, 0);
  assert.equal(calls, 3);
});

test('답이 길이를 말했는지 알아본다', () => {
  for (const text of ['총 16부작이에요', '8화 완결', '정주행에 약 14시간']) assert.ok(tellsLength(text), text);
  for (const text of ['밤 11시에 시작', '2026년 방영', undefined]) assert.ok(!tellsLength(text), text);
});

test('같은 작품의 다른 이름은 답 하나에서 한 번만 센다', () => {
  const show = { id: 1, title: 'Flower of Evil', ko: null, seasons: [{ n: 1, minutes: [60] }] };
  const answers = [[{ name: '악의 꽃', slug: 'a' }, { name: 'Flower of Evil', slug: 'b' }], [{ name: 'Flower of Evil', slug: 'b' }, { name: '넷플릭스', slug: 'n' }]];
  const out = assemble([{ key: 'k', name: '드라마', questions: [{ slug: 'q', text: '추천', models: 2, told: 0, answers }] }], new Map([['k|악의 꽃', show], ['k|Flower of Evil', show]]));
  assert.deepEqual(out.categories[0].questions[0].picks, [{ id: 1, count: 2 }]);
  assert.equal(out.shows[1].name, '악의 꽃');
  assert.equal(out.shows[1].slug, 'b');
  assert.equal(out.unknown, 1);
});

test('한 분야가 실패해도 나머지로 자료를 만들고, 답 원문은 남기지 않는다', async () => {
  const client = { get: async (path) => {
    if (path.includes('bad')) throw new Error('503');
    if (path.startsWith('/categories')) return { category: { name_ko: '드라마' }, questions: [{ slug: 'q', text: '추천', status: 'active' }] };
    return { results: [{ question: { slug: 'q' }, week_start: '2026-12-27', responses: [{ status: 'ok', response_text: '비밀 16부작', entities: [{ id: 'x', name: '가', slug: 'ga' }] }] }] };
  } };
  const shows = { match: async () => new Map([['가', { id: 1, title: '가', ko: null, seasons: [{ n: 1, minutes: [60] }] }]]) };
  const data = await collect(client, shows, { categories: [{ key: 'bad' }, { key: 'good' }] }, () => {});
  assert.equal(data.weekStart, '2026-12-27');
  assert.equal(data.categories[0].questions[0].told, 1);
  assert.ok(!JSON.stringify(data).includes('비밀'));
});

test('한국 시각의 가장 최근 일요일을 찾는다', () => {
  assert.equal(latestWeek(new Date('2026-12-29T09:00:00Z')), '2026-12-27');
  assert.equal(latestWeek(new Date('2027-01-02T16:00:00Z')), '2027-01-03');
});

test('못 받은 분야는 지난 자료를 지키고, 다음에 그 분야만 다시 받는다', () => {
  const category = (key, week, id) => ({ key, week, questions: [{ slug: key, picks: [{ id, count: 1 }] }] });
  const config = { categories: [{ key: 'a' }, { key: 'b' }, { key: 'c' }] };
  const previous = { weekStart: '2026-12-20', categories: [category('a', '2026-12-20', 1), category('b', '2026-12-20', 2)], shows: { 1: { name: '옛' }, 2: { name: '지킴' } } };
  const data = merge(previous, { categories: [category('a', '2026-12-27', 1)], shows: { 1: { name: '새' } } }, config);
  assert.deepEqual(data.categories.map((c) => [c.key, c.week]), [['a', '2026-12-27'], ['b', '2026-12-20']]);
  assert.deepEqual([data.shows[1].name, data.shows[2].name, data.weekStart], ['새', '지킴', '2026-12-20']);
  assert.deepEqual(staleKeys(data, config, '2026-12-27'), ['b', 'c']);
  assert.deepEqual(staleKeys(null, config, '2026-12-27'), ['a', 'b', 'c']);
});
