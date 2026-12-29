import { test } from 'node:test';
import assert from 'node:assert/strict';
import { priceLinks, rankChange, genrankUrl } from '../site/analyze.js';

test('제품은 가격비교 링크, 앱·서비스는 요금 검색 링크', () => {
  assert.equal(priceLinks('products-coffee', 'illy').length, 6);
  assert.equal(priceLinks('services-telecom-mvno', '모요').length, 1);
  assert.deepEqual(priceLinks('demo-coffee', '달빛원두'), []);
});

test('순위 변동 문구와 GenRank 주소', () => {
  assert.equal(rankChange({ previousRank: 9, rank: 2 }, 3).status, 'moved');
  assert.equal(rankChange({ previousRank: null, rank: 2 }, 3).status, 'unknown');
  assert.equal(genrankUrl('e', '모카'), 'https://www.genrank.com/ko-kr/e/%EB%AA%A8%EC%B9%B4');
});
