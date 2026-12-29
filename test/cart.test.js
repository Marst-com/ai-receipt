import test from 'node:test';
import assert from 'node:assert/strict';
import { itemsFor, situationsFor, buildCart, total, encodeCart, decodeCart, shareText, homeHtml, weeklyReminder, SITUATIONS, MINE, qidOf, findQuestions, addItem, dday, ddayText, budgetText, findings, findingsHtml } from '../site/cart.js';

const id = (n) => `${n}${n}${n}${n}${n}${n}${n}${n}-0000`;
const data = (week, picks) => ({
  weekStart: week,
  brands: { [id('a')]: { name: '<가>', slug: 'ga' }, [id('b')]: { name: '나', slug: 'na' } },
  categories: [
    { key: 'products-home-appliances-small', name: '주방가전', models: 6,
      brands: [{ id: id('b'), rank: 1, previousRank: 3, agree: 5 }],
      questions: [{ slug: 'solo-ko', text: '1인 가구용 음식물처리기 추천해 줘', models: 6, sites: ['a.example'], picks }] },
    { key: 'products-home-vacuums', name: '청소기', models: 6, brands: [{ id: id('a'), rank: 1, previousRank: 1, agree: 2 }], questions: [] },
  ],
});
const pick = (n, name, count) => ({ id: id(n), name, count });
const first = data('2026-12-20', [pick('c', '다', 2), pick('a', '<가>', 4)]);
const home = SITUATIONS.find((s) => s.key === 'home');

test('질문에서 가장 많이 꼽힌 것을 담고, 질문이 없으면 분야 순위에서 담는다', () => {
  const items = itemsFor(first, home);
  const solo = items.find((i) => i.label === '음식물처리기');
  assert.equal(solo.options[0].name, '<가>');
  assert.equal(solo.options[0].count, 4);
  const vac = items.find((i) => i.label === '청소기');
  assert.equal(vac.question, null);
  assert.equal(vac.options[0].name, '<가>');
  assert.deepEqual(situationsFor({ categories: [], brands: {} }), []);
});

test('산 것, 뺀 것, 본 가격이 합계에 반영되고 주소로 되읽는다', () => {
  const cart = buildCart(first, home, null);
  cart.items[0].done = true;
  cart.items[0].price = 59000;
  const t = total(cart);
  assert.deepEqual([t.bought, t.priced, t.sum], [1, 1, 59000]);
  const state = decodeCart(`#${encodeCart(cart, 60000000)}`);
  assert.equal(state.key, 'home');
  assert.equal(state.at, 1000);
  const again = buildCart(first, home, state);
  assert.deepEqual([again.items[0].done, again.items[0].price], [true, 59000]);
  assert.match(shareText(cart, 'https://x.example/'), /☑ /);
});

test('주소의 모르는 값은 버린다', () => {
  assert.equal(decodeCart('#s=nope&c=0.aaaaaaaa.1.o.'), null);
  const state = decodeCart('#s=home&w=bad&c=x.y.z_0.<script>.1.d.5_1.aaaaaaaa.1.d.-3');
  assert.equal(state.week, '');
  assert.deepEqual(Object.keys(state.items), ['1']);
  assert.equal(state.items['1'].price, null);
});

test('새 측정 뒤에는 달라진 것을 알리고, 산 것은 알리지 않는다', () => {
  const state = decodeCart(encodeCart(buildCart(first, home, null)));
  const next = data('2026-12-27', [pick('c', '다', 5), pick('a', '<가>', 3)]);
  const cart = buildCart(next, home, state);
  const solo = cart.items.find((i) => i.label === '음식물처리기');
  assert.equal(solo.chosen.name, '<가>');
  assert.match(solo.change, /다/);
  assert.equal(cart.week, '2026-12-20');
  // 확인하기 전에 다시 저장해도 지난 값을 지킨다.
  assert.equal(decodeCart(encodeCart(cart)).items[solo.i].n, 4);
  state.items[solo.i].done = true;
  assert.equal(buildCart(next, home, state).items.find((i) => i.i === solo.i).change, '');
});

test('첫 HTML의 목록은 근거 링크와 측정 주를 달고, 값은 이스케이프한다', () => {
  const html = homeHtml(first);
  assert.match(html, /genrank\.com\/ko-kr\/q\/solo-ko/);
  assert.match(html, /genrank\.com\/ko-kr\/e\/ga/);
  assert.match(html, /2026-12-20 주 측정/);
  assert.ok(!html.includes('<가>'));
});

test('아무거나 찾아 담고, 주소로 되읽는다', () => {
  const [hit] = findQuestions(first, '음식물 처리기');
  assert.equal(hit.question.slug, 'solo-ko');
  assert.deepEqual(findQuestions(first, ''), []);
  const cart = buildCart(first, MINE, null);
  assert.equal(addItem(first, cart, hit.qid).chosen.name, '<가>');
  assert.equal(addItem(first, cart, hit.qid), null);
  cart.due = '2027-01-05';
  cart.budget = 100000;
  const state = decodeCart(encodeCart(cart));
  const again = buildCart(first, MINE, state);
  assert.deepEqual([again.items.length, again.due, again.budget, again.lost], [1, '2027-01-05', 100000, 0]);
  assert.equal(buildCart({ ...first, categories: [] }, MINE, state).lost, 1);
  assert.match(qidOf('가'), /^q[0-9a-z]{1,7}$/);
});

test('남은 날과 예산을 말한다', () => {
  const now = new Date('2026-12-29T23:00:00');
  assert.deepEqual(['2027-01-05', '2026-12-29', '2026-12-28'].map((d) => ddayText(dday(d, now))), ['D-7', 'D-day', 'D+1']);
  assert.match(budgetText(100000, 30000), /70,000원 남음/);
  assert.match(budgetText(100000, 130000), /30,000원 넘었어요/);
  assert.match(weeklyReminder('u', '내', now, '2027-01-05'), /DTSTART;VALUE=DATE:20270105/);
});

test('상황 전체에서 답이 갈리는 칸과 함께 쓰인 근거를 센다', () => {
  const item = (label, count, sites) => ({ label, question: { slug: label, sites }, options: [{ count, models: 6 }] });
  const items = [item('가', 3, ['a.example', 'b.example']), item('<나>', 5, ['a.example', '<x>']), { label: '다', question: null }];
  const found = findings(items);
  assert.deepEqual([found.total, found.split.length, found.agreed.length], [2, 1, 1]);
  assert.deepEqual(found.sites, [['a.example', 2]]);
  const html = findingsHtml({}, items);
  assert.match(html, /2가지 중 1가지/);
  assert.match(html, /genrank\.com\/ko-kr\/q\//);
  assert.ok(!html.includes('<나>'));
});

test('알림은 매주 월요일에 반복된다', () => {
  const ics = weeklyReminder('https://x.example/#s=home', '자취 시작', new Date('2026-12-29T10:00:00'));
  assert.match(ics, /DTSTART:20270104T090000/);
  assert.match(ics, /BYDAY=MO/);
});
