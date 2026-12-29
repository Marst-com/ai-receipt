import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPages, ogImage, iconImage, stamp } from '../scripts/pages.mjs';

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

test('공유 그림은 PNG다', () => {
  assert.equal(ogImage().subarray(1, 4).toString(), 'PNG');
  assert.equal(iconImage(192).readUInt32BE(16), 192);
});

test('배포할 때 코드와 스타일 주소에 버전을 붙인다', () => {
  assert.equal(stamp('<script type="module" src="app.js"></script><link href="../../style.css">', 'ab12'),
    '<script type="module" src="app.js?v=ab12"></script><link href="../../style.css?v=ab12">');
  assert.equal(stamp("import { a } from './cart.js';", 'ab12'), "import { a } from './cart.js?v=ab12';");
  assert.equal(stamp('<a href="https://x.example/a.js">', 'ab12'), '<a href="https://x.example/a.js">');
});

test('상황 장바구니는 주소, 설명, 공유 그림이 따로 있다', () => {
  const q = (text) => ({ slug: 'q1', text, models: 6, picks: [{ id: 'a', name: '모카', count: 4 }], sites: [] });
  const files = buildPages({
    ...data,
    categories: [{ key: 'products-home-appliances-small', name: '주방', models: 6, brands: data.categories[0].brands, questions: [q('1인 가구용'), q('IH 압력밥솥')] }],
  }, 'https://x.example/');
  const page = files.get('s/home/index.html');
  assert.match(page, /<title>자취 시작 장바구니: 살 것 3가지/);
  assert.match(page, /og:image" content="https:\/\/x\.example\/og\/home\.png"/);
  assert.match(page, /href="\.\.\/\.\.\/#s=home"/);
});
