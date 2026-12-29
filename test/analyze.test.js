import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildMatcher, findBrands, pickCategory, buildReceipt, VERDICT, priceLinks, maskNoise, annotate } from '../site/analyze.js';
import { findCategories } from '../site/analyze.js';

const brands = {
  a: { name: '모카랩', aliases: ['MochaLab'] },
  b: { name: '모카랩 프로', aliases: [] },
  c: { name: '하루빈', aliases: [] },
  d: { name: 'Bean', aliases: [] },
};
const matcher = buildMatcher(brands);
const ids = (text) => findBrands(text, matcher).map((m) => m.ids[0]);

test('조사가 붙어도 인식한다', () => {
  assert.deepEqual(ids('모카랩은 좋고, 하루빈이에요. 모카랩에서는'), ['a', 'c', 'a']);
});

test('긴 이름부터 맞춘다', () => {
  assert.deepEqual(ids('모카랩 프로를 추천해요'), ['b']);
});

test('다른 낱말 속의 이름은 잡지 않는다', () => {
  assert.deepEqual(ids('모카랩스 새하루빈 Beans coolbean'), []);
});

test('영어는 단어 경계를 보고 대소문자를 가리지 않는다', () => {
  assert.deepEqual(ids('**mochalab**, BEAN은 괜찮아요 (Bean)'), ['a', 'd', 'd']);
});

const category = (key, list) => ({ key, name: key, models: 6, brands: list });
const entry = (id, rank, previousRank, agree) => ({ id, rank, previousRank, agree });

function data(list) {
  return {
    rules: { rankMove: 3 },
    brands,
    categories: [category('coffee', list)],
  };
}

test('분야가 동률이면 고르지 않는다', () => {
  const categories = [category('x', [entry('a', 1, 1, 6)]), category('y', [entry('c', 1, 1, 6)])];
  const picked = pickCategory(findBrands('모카랩과 하루빈', matcher), categories);
  assert.equal(picked.key, null);
  assert.deepEqual(picked.tied, ['x', 'y']);
});

test('모두 과반 추천이고 변동이 없으면 단서 일치', () => {
  const receipt = buildReceipt(data([entry('a', 1, 3, 4)]), 'coffee', ['a']);
  assert.equal(receipt.verdict, VERDICT.match);
  assert.deepEqual(receipt.reasons, []);
});

test('절반 추천, 3계단 변동, 이전 순위 없음은 더 확인', () => {
  for (const item of [entry('a', 1, 1, 3), entry('a', 1, 4, 6), entry('a', 1, null, 6)]) {
    const receipt = buildReceipt(data([item]), 'coffee', ['a']);
    assert.equal(receipt.verdict, VERDICT.check);
    assert.equal(receipt.reasons.length, 1);
  }
});

test('인식한 브랜드가 없으면 판단할 데이터 없음', () => {
  assert.equal(buildReceipt(data([entry('a', 1, 1, 6)]), 'coffee', []).verdict, VERDICT.none);
});

test('빠진 후보는 상위 3개 중 글에 없는 브랜드', () => {
  const list = [entry('a', 1, 1, 6), entry('b', 2, 2, 6), entry('c', 3, 3, 6), entry('d', 4, 4, 6)];
  const receipt = buildReceipt(data(list), 'coffee', ['b']);
  assert.deepEqual(receipt.sections[2].rows.map((r) => r.label), ['모카랩', '하루빈']);
});

test('1위가 빠지면 첫 줄과 다시 물을 질문에 이름이 나온다', () => {
  const list = [entry('a', 1, 1, 6), entry('c', 2, 2, 6)];
  const receipt = buildReceipt(data(list), 'coffee', ['c']);
  assert.equal(receipt.headline, '이 답변에 빠진 1위: 모카랩');
  assert.match(receipt.question, /모카랩\(분야 1위\)가 상위인데 왜 빠졌는지/);
});

test('인식한 브랜드가 없으면 첫 줄과 질문이 비어 있다', () => {
  const receipt = buildReceipt(data([entry('a', 1, 1, 6)]), 'coffee', []);
  assert.equal(receipt.headline, '');
  assert.equal(receipt.question, '');
});

test('대표 이름은 다른 항목의 별칭보다 우선하고, 일상 낱말은 잡지 않는다', () => {
  const list = buildMatcher({
    s: { name: 'Spotify', aliases: ['캐리어', '갤럭시'] },
    f: { name: 'Spotify Free', aliases: ['Spotify'] },
  });
  assert.deepEqual(findBrands('Spotify 좋아요', list).map((m) => m.ids), [['s']]);
  assert.deepEqual(findBrands('캐리어랑 갤럭시', list), []);
});

test('회사 이름만으로는 제품 분야를 밀어내지 않는다', () => {
  const list = buildMatcher({ co: { name: '삼성' }, p: { name: 'S26 울트라' } });
  const categories = [category('vacuum', [entry('co', 1, 1, 0)]), category('phone', [entry('p', 1, 1, 6)])];
  assert.equal(pickCategory(findBrands('삼성의 S26 울트라', list), categories).key, 'phone');
});

test('제품은 가격비교 링크, 앱·서비스는 요금 검색 링크', () => {
  assert.equal(priceLinks('products-electronics-audio', 'A & B').length, 6);
  assert.match(priceLinks('products-food-coffee', 'A & B')[0].url, /query=A%20%26%20B$/);
  assert.equal(priceLinks('services-telecom-mvno', '모요').length, 1);
  assert.deepEqual(priceLinks('demo-coffee', '달빛원두'), []);
});

test('둘러보기 영수증은 고른 것을 기준으로 말한다', () => {
  const receipt = buildReceipt(data([entry('a', 1, 1, 6), entry('c', 2, 2, 1)]), 'coffee', ['a', 'c'], { browse: true });
  assert.equal(receipt.headline, '고른 2개 중 1개를 AI 과반이 추천해요');
  assert.equal(receipt.partial, '고른 것만 검사했어요.');
});

test('링크 주소, 사진 설명, 출처 표시 속의 이름은 잡지 않는다', () => {
  const text = [
    '[모카랩 사진](https://images.openai.com/a?purpose=inline)',
    '[공식 홈](https://www.mochalab.com/x)',
    'https://MochaLab.example/y',
    '하루빈 SHOP+3',
    '[모카랩](https://example.com/z) 추천',
  ].join('\n');
  assert.equal(maskNoise(text).length, text.length);
  const found = findBrands(text, matcher).map((m) => text.slice(m.start, m.end));
  assert.deepEqual(found, ['모카랩']);
});

test('LG U+의 LG는 LG전자가 아니다', () => {
  const list = buildMatcher({ lg: { name: 'LG전자', aliases: ['LG'] } });
  assert.deepEqual(findBrands('LG U+ 계열, LG유플러스', list), []);
  assert.equal(findBrands('LG 제품', list).length, 1);
});

test('크기 표기와 통신망 이름은 브랜드가 아니다', () => {
  const list = buildMatcher({ x: { name: '브라이튼 셀본 (24인치)', aliases: ['24인치', 'SKT', '서비스'] } });
  assert.deepEqual(findBrands('24인치 캐리어, SKT 망 서비스', list), []);
});

test('찾는 말로 분야를 고른다', () => {
  const categories = [
    { key: 'products-electronics-audio', name: '오디오 및 헤드폰', brands: [{ id: 1 }] },
    { key: 'software-productivity-notes', name: '메모 및 노트 앱', brands: [{ id: 2 }] },
  ];
  const keys = (query, ids) => findCategories(categories, query, ids).map((c) => c.key);
  assert.deepEqual(keys('가벼운 무선 이어폰 추천해줘'), ['products-electronics-audio']);
  assert.deepEqual(keys('이어'), ['products-electronics-audio']);
  assert.deepEqual(keys('노트북'), []);
  assert.deepEqual(keys('소니 어때', [1]), ['products-electronics-audio']);
  assert.equal(keys('').length, 2);
});

test('빨간펜: 처음 나온 자리에만 메모하고 빠진 1위를 적는다', () => {
  const data = {
    rules: { rankMove: 3 },
    brands: { a: { name: '가나' }, b: { name: '다라' } },
    categories: [{ key: 'products-x', models: 6, brands: [
      { id: 'b', rank: 1, previousRank: 1, agree: 4 }, { id: 'a', rank: 2, previousRank: 9, agree: 1 },
    ] }],
  };
  const text = '**가나** 추천. 가나 좋아요';
  const matches = findBrands(text, buildMatcher(data.brands));
  const result = annotate(data, 'products-x', text, matches, ['a']);
  const notes = result.parts.filter((p) => p.note);
  assert.equal(notes.length, 1);
  assert.match(notes[0].note, /6개 중 1개만 자주 추천 · 순위 9위→2위/);
  assert.match(result.missing, /빠진 1위: 다라/);
  assert.equal(result.red, 2);
  assert.equal(result.parts.map((p) => p.text).join(''), '가나 추천. 가나 좋아요');
});

test('"브랜드"라는 낱말은 브랜드로 보지 않는다', () => {
  const matcher = buildMatcher({ s: { name: 'SODA', aliases: ['브랜드'] } });
  assert.equal(findBrands('인기 브랜드를 추천해요', matcher).length, 0);
});
