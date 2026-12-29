import test from 'node:test';
import assert from 'node:assert/strict';
import { summarizeResult, collectQuestions } from '../scripts/questions.mjs';

const answer = (ids, status = 'ok') => ({
  status,
  response_text: '원문은 남기지 않는다',
  entities: ids.map((id, i) => ({ id, name: id.toUpperCase(), rank: i + 1 })),
  citations: [{ domain: 'a.example' }, { domain: 'a.example' }],
});

test('질문 결과는 답한 모델 수와 이름별 횟수만 남긴다', () => {
  const summary = summarizeResult({ responses: [answer(['x', 'y']), answer(['y']), answer(['z'], 'failed')] });
  assert.equal(summary.models, 2);
  assert.deepEqual(summary.picks.map((p) => [p.name, p.count]), [['Y', 2], ['X', 1]]);
  assert.deepEqual(summary.sites, ['a.example']);
  assert.ok(!JSON.stringify(summary).includes('원문'));
});

test('검색이 많은 질문부터 고르고 끝난 질문은 뺀다', async () => {
  const replies = {
    '/categories/c/questions': { questions: [
      { slug: 'low', text: '낮음', status: 'active', signals: { google: 1 } },
      { slug: 'old', text: '끝남', status: 'retired', signals: { google: 99 } },
      { slug: 'high', text: '높음', status: 'active', signals: { naver_pc: 10 } },
    ] },
    '/questions/results': { results: ['low', 'high'].map((slug) => ({ question: { slug }, responses: [answer(['x'])] })) },
  };
  const result = await collectQuestions({ get: async (path) => replies[path] }, 'c');
  assert.deepEqual(result.map((q) => q.text), ['높음', '낮음']);
});
