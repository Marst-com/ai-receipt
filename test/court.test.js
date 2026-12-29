import test from 'node:test';
import assert from 'node:assert/strict';
import {
  casesOf, todayCase, isClose, findCases, catalogOf, findProducts, rivalsOf, trialOf, tally, tallyText, gapText, toPrice,
  encodeTrial, decodeTrial, upsetsOf, flipText, flipsHtml, parseRecords, retrials, retrialReminder, verdictText, homeHtml, docketStats,
} from '../site/court.js';

const names = { a: '모카', b: '하루', c: '<b>', d: '새벽' };
const q = (slug, text, picks) => ({ slug, text, models: 6, sites: [], picks: Object.entries(picks).map(([id, count]) => ({ id, name: names[id], count })) });
const data = {
  weekStart: '2026-12-27',
  brands: { a: { name: '모카', slug: 'moca', aliases: ['Mocha Lab'] }, b: { name: '하루', slug: 'haru' }, c: { name: '<b>', slug: 'c' }, d: { name: '새벽', slug: 'd' } },
  categories: [{
    key: 'coffee', name: '커피', models: 6,
    brands: [{ id: 'a', rank: 2, previousRank: 3 }, { id: 'b', rank: 1 }, { id: 'd', rank: 3 }],
    questions: [q('q1', '원두 추천', { a: 3, b: 4, c: 1 }), q('q2', '드립백 추천', { a: 6, c: 2 }), q('q3', '혼자만', { a: 5 })],
  }],
};
const cases = casesOf(data);
const catalog = catalogOf(data);
const trial = trialOf(catalog, 'coffee', 'a', 'b');
const all = trial.rows.map((r) => r.qid);

test('후보가 둘 이상인 질문만 사건이 되고, 표가 많은 쪽이 먼저다', () => {
  assert.equal(cases.length, 2);
  assert.deepEqual(cases[0].picks.map((p) => p.name), ['하루', '모카', '<b>']);
  assert.deepEqual(cases.map(isClose), [true, false]);
  assert.deepEqual(docketStats(cases), { total: 2, close: 1, unanimous: 1 });
  assert.equal(todayCase(cases, '2026-12-29'), cases[0]);
  assert.equal(findCases(cases, '드립 백')[0], cases[1]);
});

test('이름과 별칭으로 물건을 찾고, 함께 나온 상대를 권한다', () => {
  assert.equal(catalog.length, 4);
  assert.equal(findProducts(catalog, 'mocha')[0].name, '모카');
  assert.equal(findProducts(catalog, '없는것').length, 0);
  assert.equal(findProducts(catalog, '모카', { exclude: catalog.find((p) => p.pid === 'a') }).length, 0);
  assert.equal(rivalsOf(catalog, catalog.find((p) => p.pid === 'a'))[0].pid, 'c');
});

test('두 후보의 상황별 표를 모으고, 고른 상황만 센다', () => {
  assert.equal(trial.rows.length, 3);
  assert.equal(trial.rows[0].question.text, '원두 추천');
  assert.deepEqual(tally(trial.rows, all), { n: 3, a: 14, b: 4, max: 18 });
  assert.deepEqual(tally(trial.rows, [all[0]]), { n: 1, a: 3, b: 4, max: 6 });
  assert.match(tallyText(tally(trial.rows, [all[0]]), '모카', '하루'), /하루 쪽이 더 추천받아요 \(4표 대 3표\)/);
  assert.match(tallyText(tally(trial.rows, [])), /하나 이상/);
  assert.equal(trialOf(catalog, 'coffee', 'a', 'a'), null);
});

test('값을 읽고 차이를 말한다', () => {
  assert.equal(toPrice('249,000원'), 249000);
  assert.equal(toPrice('0'), null);
  assert.equal(toPrice('<1>'), null);
  assert.equal(gapText(100000, 142000, '모카', '하루'), '하루 쪽이 42,000원 더 비싸요.');
  assert.equal(gapText(100000, null), '');
});

test('사건 주소는 되읽고, 모르는 값은 버린다', () => {
  const got = decodeTrial(`#${encodeTrial({ key: 'coffee', a: 'a', b: 'b', q: [all[0]], pa: 1000, v: 'b' })}`, catalog);
  assert.deepEqual([got.trial.a.pid, got.trial.b.pid, got.q, got.pa, got.pb, got.sent.pid], ['a', 'b', [all[0]], 1000, null, 'b']);
  assert.deepEqual(decodeTrial('#vs=coffee&a=a&b=b&q=zz&v=c', catalog).q, all);
  assert.equal(decodeTrial('#vs=coffee&a=a&b=b&v=c', catalog).sent, null);
  assert.equal(decodeTrial('#vs=coffee&a=a&b=zz', catalog), null);
  assert.equal(decodeTrial('#x=1', catalog), null);
});

test('따진 상황의 표가 달라진 새 측정에서만 재심이 뜬다', () => {
  const record = { cat: 'coffee', a: 'a', b: 'b', v: 'b', name: '하루', q: [all[0]], na: 3, nb: 4, week: '2026-12-20' };
  assert.equal(retrials([record], catalog, data.weekStart).length, 0);
  assert.equal(retrials([{ ...record, na: 5 }], catalog, data.weekStart).length, 1);
  assert.equal(retrials([{ ...record, na: 5, week: data.weekStart }], catalog, data.weekStart).length, 0);
  assert.deepEqual(parseRecords('{'), []);
  assert.equal(parseRecords(JSON.stringify([record, 3, { cat: 'x' }])).length, 1);
});

test('판결 문구와 재심 일정, 첫 HTML', () => {
  assert.match(verdictText(trial, trial.b, 'u'), /모카 vs 하루\n나는 하루\./);
  assert.match(retrialReminder('https://x', '원두, 추천', new Date('2026-12-29T12:00:00')), /DTSTART:20270104T090000[\s\S]*SUMMARY:재심: 원두  추천/);
  const html = homeHtml(data);
  assert.match(html, /전체 사건 목록/);
  assert.match(html, /genrank\.com\/ko-kr\/q\/q1/);
  assert.ok(!html.includes('<b>'));
});

test('분야 1위가 답에 나왔는데 밀린 질문과, 순위와 반대인 표를 찾는다', () => {
  const upsets = upsetsOf(data);
  assert.deepEqual(upsets.map((u) => [u.question.text, u.leader.name, u.winner.name]), []);
  const flipped = { ...data, categories: [{ ...data.categories[0], questions: [q('q9', '선물용', { b: 2, a: 5 })] }] };
  assert.deepEqual(upsetsOf(flipped).map((u) => [u.leader.name, u.winner.name]), [['하루', '모카']]);
  assert.match(flipsHtml(flipped), /분야 1위가 밀린 질문 1개/);
  assert.match(flipText(trial, tally(trial.rows, all)), /하루 1위, 모카 2위인데 .*모카 쪽이/);
  assert.equal(flipText(trial, tally(trial.rows, [all[0]])), '');
});
