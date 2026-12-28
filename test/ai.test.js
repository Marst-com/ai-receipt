import test from 'node:test';
import assert from 'node:assert/strict';
import { addAnalyses, textOf } from '../scripts/ai.mjs';

const data = () => ({
  categories: [1, 2].map((n) => ({ name: `분야${n}`, models: 6, brands: [{ id: 'a', rank: 1, previousRank: 2, agree: 4 }] })),
  brands: { a: { name: '모카랩' } },
});
const reply = (text) => ({
  ok: true,
  json: async () => ({ steps: [{ type: 'thought', content: [{ text: '생각' }] }, { type: 'model_output', content: [{ text }] }] }),
});
const run = (d, fetchImpl) => addAnalyses(d, { key: 'k', model: 'm', fetchImpl, wait: async () => {}, log: () => {} });

test('AI 분석은 모델이 낸 글만 담고, 금지어가 있으면 버린다', async () => {
  const replies = [reply('**모카랩**은 6개 중 4개가 추천해요.'), reply('이게 정답이에요.')];
  const result = await run(data(), async () => replies.shift());
  assert.equal(result.categories[0].analysis, '모카랩은 6개 중 4개가 추천해요.');
  assert.equal(result.categories[1].analysis, undefined);
});

test('키가 거절되면 한 번만 부르고 수집은 이어진다', async () => {
  let calls = 0;
  const result = await run(data(), async () => { calls++; return { ok: false, status: 403 }; });
  assert.equal(calls, 1);
  assert.equal(result.categories.length, 2);
  assert.equal(textOf({}), '');
});
