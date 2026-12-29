import test from 'node:test';
import assert from 'node:assert/strict';
import { judge, score, title, encodePicks, decodePicks, mineReceipt, OTHER, search, movement, swapped, duel } from '../site/mine.js';
import { mineHtml } from '../scripts/pages.mjs';

const data = {
  weekStart: '2026-12-27',
  brands: { x: { name: '가나', slug: 'gana' }, y: { name: '다라', slug: 'dara' } },
  categories: [{ key: 'products-a', name: '휴대폰', models: 6, brands: [
    { id: 'x', rank: 1, previousRank: 2, agree: 6 }, { id: 'y', rank: 2, previousRank: null, agree: 3 },
  ] }],
};

test('순위와 추천한 AI 비율로 점수를 매기고, 더 많이 꼽힌 1위를 알려 준다', () => {
  const row = judge(data, 'products-a', 'y');
  assert.equal(score([row]), 50);
  assert.equal(row.better.name, '가나');
  assert.equal(judge(data, 'products-a', 'x').better, null);
  assert.match(judge(data, 'products-a', 'x').move, /1계단 올랐/);
  // 순위 밖은 0점이 아니라 점수에서 뺀다.
  assert.equal(score([judge(data, 'products-a', OTHER)]), null);
  assert.equal(score([row, judge(data, 'products-a', OTHER)]), 50);
  assert.equal(score([]), null);
  assert.equal(title(100), 'AI와 취향이 똑같아요');
  assert.equal(mineReceipt(data, [row]).headline, 'AI 픽 점수 50점');
});

test('이름으로 찾고, 주간 변동과 바꿨을 때 점수, 친구와의 승패를 센다', () => {
  assert.deepEqual(search(data, '가 나').map((h) => h.id), ['x']);
  assert.deepEqual(search(data, '가'), []);
  const mine = [judge(data, 'products-a', 'y')];
  const theirs = [judge(data, 'products-a', 'x')];
  assert.deepEqual(movement(theirs), { up: 1, down: 0 });
  assert.equal(swapped(mine, 'products-a'), 100);
  assert.deepEqual(duel(mine, theirs), { win: 0, lose: 1, draw: 0 });
});

test('주소에 담은 물건을 되읽고, 모르는 값은 버린다', () => {
  const picks = decodePicks('products-a:y,products-a:zzz,nope:x,__proto__:x', data);
  assert.deepEqual([...picks], [['products-a', 'y']]);
  assert.equal(encodePicks(picks), 'products-a:y');
});

test('첫 HTML에 실제 1위와 근거 링크, 측정 주가 들어간다', () => {
  const html = mineHtml(data);
  assert.match(html, /genrank\.com\/ko-kr\/e\/gana/);
  assert.match(html, /2026-12-27 주 측정/);
});
