import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPages, iconImage, stamp } from '../scripts/pages.mjs';

const data = {
  weekStart: '2026-12-27',
  rules: { rankMove: 3 },
  brands: { a: { name: '<b>모카</b>', slug: '모카-랩', sourceTypes: [] }, b: { name: '하루', slug: '../x' } },
  categories: [{
    key: 'products-coffee', name: '커피', models: 6,
    brands: [{ id: 'a', rank: 1, previousRank: 1, agree: 4 }, { id: 'b', rank: 2, previousRank: null, agree: null }],
    questions: [{ slug: 'coffee-best', text: '커피 추천', models: 6, picks: [{ id: 'a', name: '모카', count: 5 }], sites: [] }],
  }],
};

test('분야·브랜드·질문 페이지에 내용, 출처, GenRank 링크가 들어간다', () => {
  const files = buildPages(data, 'https://x.example/');
  assert.deepEqual([...files.keys()].sort(), ['c/products-coffee/index.html', 'e/모카-랩/index.html', 'q/coffee-best/index.html']);
  const page = files.get('c/products-coffee/index.html');
  assert.match(page, /출처: <a href="https:\/\/www\.genrank\.com\/ko-kr"/);
  assert.match(page, /genrank\.com\/ko-kr\/c\/products-coffee/);
  assert.match(page, /2026-12-27 주 측정/);
  assert.match(page, /href="\.\.\/\.\.\/"/);
  assert.ok(!page.includes('<b>모카'));
});

test('홈 화면 아이콘은 PNG다', () => {
  assert.equal(iconImage(192).subarray(1, 4).toString(), 'PNG');
  assert.equal(iconImage(192).readUInt32BE(16), 192);
});

test('배포할 때 코드와 스타일 주소에 버전을 붙인다', () => {
  assert.equal(stamp('<script type="module" src="app.js"></script><link href="../../style.css">', 'ab12'),
    '<script type="module" src="app.js?v=ab12"></script><link href="../../style.css?v=ab12">');
  assert.equal(stamp("import { a } from './court.js';", 'ab12'), "import { a } from './court.js?v=ab12';");
  assert.equal(stamp('<a href="https://x.example/a.js">', 'ab12'), '<a href="https://x.example/a.js">');
});

test('후보가 둘인 질문 페이지는 법정으로 이어지고, 설명에 배심원 표가 나온다', () => {
  const picks = [{ id: 'a', name: '모카', count: 4 }, { id: 'b', name: '하루', count: 3 }];
  const files = buildPages({ ...data, categories: [{ ...data.categories[0], questions: [{ slug: 'q2', text: '원두 추천', models: 6, picks, sites: [] }] }] }, 'https://x.example/');
  const page = files.get('q/q2/index.html');
  assert.match(page, /AI 추천 모카 4표 대 하루 3표/);
  assert.match(page, /href="\.\.\/\.\.\/#vs=products-coffee&#38;a=a&#38;b=b&#38;q=q\w+">이 사건 재판 열기/);
  assert.match(page, /og:image" content="https:\/\/x\.example\/og\/main\.png"/);
  assert.match(page, /href="\.\.\/\.\.\/vs\//);
  const versus = [...files.keys()].find((k) => k.startsWith('vs/'));
  assert.match(files.get(versus), /질문 1개 합계/);
  assert.match(files.get(versus), /#vs=products-coffee&#38;a=a&#38;b=b">/);
});
