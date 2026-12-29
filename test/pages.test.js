import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPages, ogImage, stamp, sampleHtml } from '../scripts/pages.mjs';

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
  assert.ok(!page.includes('<b>모카'));
});

test('첫 화면의 결과 예시는 빠진 1등을 근거 링크, 측정 주와 함께 보여 준다', () => {
  const brand = (id, rank, agree) => ({ id, rank, previousRank: rank, agree });
  const html = sampleHtml({
    weekStart: '2026-12-27',
    rules: { rankMove: 3 },
    brands: { x: { name: '가나', slug: 'gana' }, y: { name: '다라', slug: 'dara' }, z: { name: '마바', slug: 'maba' } },
    categories: [{ key: 'products-coffee', name: '커피', models: 6, brands: [brand('x', 1, 6), brand('y', 2, 5), brand('z', 3, 1)] }],
  });
  assert.match(html, /빠졌어요! 1등은 가나/);
  assert.match(html, /genrank\.com\/ko-kr\/e\/gana/);
  assert.match(html, /2026-12-27 주 측정/);
  assert.match(html, /답 글만 보여 드리려고 미리 써 두었어요/);
  assert.equal(sampleHtml({ demo: true }), '');
});

test('공유 그림은 PNG다', () => {
  assert.equal(ogImage().subarray(1, 4).toString(), 'PNG');
});

test('배포할 때 코드와 스타일 주소에 버전을 붙인다', () => {
  assert.equal(stamp('<script type="module" src="app.js"></script><link href="../../style.css">', 'ab12'),
    '<script type="module" src="app.js?v=ab12"></script><link href="../../style.css?v=ab12">');
  assert.equal(stamp("import { a } from './quiz.js';", 'ab12'), "import { a } from './quiz.js?v=ab12';");
  assert.equal(stamp('<a href="https://x.example/a.js">', 'ab12'), '<a href="https://x.example/a.js">');
});
