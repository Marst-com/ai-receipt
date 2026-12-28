import test from 'node:test';
import assert from 'node:assert/strict';
import { parseProducts, cheapest, addOffers } from '../scripts/shop.mjs';

const product = (name, price, host = 'www.11st.co.kr') => `<Product><ProductName><![CDATA[${name}]]></ProductName>
<SalePrice>${price}</SalePrice><ProductImage>http://cdn.011st.com/a.jpg</ProductImage>
<DetailPageUrl><![CDATA[http://${host}/products/1?a=1&b=2]]></DetailPageUrl></Product>`;

test('액세서리, 미끼 가격, 다른 주소는 빼고 가장 싼 본품을 고른다', () => {
  const xml = [
    product('에어팟 프로 3 케이스', 5000),
    product('에어팟 프로 3 호환 이어팁', 3000),
    product('에어팟 프로 3 옵션선택', 1000),
    product('애플 에어팟 프로 3 정품', 300000),
    product('Apple 에어팟프로3', 290000),
    product('에어팟 프로 3 특가', 100000, 'evil.example'),
    product('에어팟 프로 3 새상품', 310000),
  ].join('');
  const offer = cheapest(parseProducts(xml), ['에어팟 프로 3']);
  assert.equal(offer.price, 290000);
  assert.match(offer.url, /^https:\/\/www\.11st\.co\.kr\/products\/1\?a=1&b=2$/);
  assert.equal(offer.image, 'https://cdn.011st.com/a.jpg');
  assert.equal(cheapest(parseProducts(xml), ['버즈']), null);
});

test('키가 거절되면 멈춘다', async () => {
  let calls = 0;
  const data = { categories: [{ key: 'products-x', brands: [{ id: 'a' }, { id: 'b' }] }], brands: { a: { name: 'A' }, b: { name: 'B' } } };
  const body = new TextEncoder().encode('<ErrorResponse><ErrorCode>013</ErrorCode></ErrorResponse>');
  await addOffers(data, { key: 'k', wait: async () => {}, log: () => {}, fetchImpl: async () => {
    calls++;
    return { ok: true, arrayBuffer: async () => body.buffer };
  } });
  assert.equal(calls, 1);
});
