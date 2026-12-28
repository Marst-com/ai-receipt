import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collect, createClient, quotaNeed } from '../scripts/collect.mjs';
import { summarizeSources, aliasList } from '../scripts/summarize.mjs';

const json = (status, body, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers });

test('429면 Retry-After만큼 기다렸다가 다시 부른다', async () => {
  const waits = [];
  const replies = [json(429, { code: 'RATE_LIMITED' }, { 'retry-after': '7' }), json(200, { ok: 1 })];
  const client = createClient('k', {
    fetchImpl: async () => replies.shift(),
    wait: async (ms) => waits.push(ms),
    gap: 1,
  });
  assert.deepEqual(await client.get('/categories'), { ok: 1 });
  assert.ok(waits.includes(7000));
});

test('하루 한도를 다 쓰면 바로 멈춘다', async () => {
  const client = createClient('k', {
    fetchImpl: async () => json(429, { code: 'QUOTA_EXCEEDED' }),
    wait: async () => {},
  });
  await assert.rejects(client.get('/categories'), /QUOTA_EXCEEDED/);
  assert.equal(client.calls, 1);
});

test('응답에서 필요한 값만 남긴다', async () => {
  const replies = {
    rankings: {
      category: { name_ko: '커피' },
      rankings: [{ id: 'e1', name: '모카랩', rank: 1, previous_rank: null, score: 9 }],
    },
    matrix: {
      surfaces: [
        { model_id: 'm1', role: 'scored' },
        { model_id: 'm2', role: 'scored' },
        { model_id: 'm3', role: 'observed' },
      ],
      rows: [{ id: 'e1', cells: [
        { model_id: 'm1', trials: 10, mentions: 2 },
        { model_id: 'm2', trials: 10, mentions: 1 },
        { model_id: 'm3', trials: 10, mentions: 9 },
      ] }],
    },
    overview: {
      entity: { aliases: ['MochaLab'], website: 'https://www.mochalab.example', description: ' 원두를  볶는 곳 ' },
      sources: [
        { domain: 'shop.mochalab.example', type: 'shopping', answers: 1 },
        { domain: 'news.example', type: 'media', answers: 3 },
      ],
    },
  };
  replies.questions = { questions: [] };
  const client = { get: async (path) => replies[path.split('/').at(-1)] };
  const config = { categories: ['coffee'], topBrands: 10, mentionThreshold: 0.2, rankMove: 3 };
  const result = await collect(client, config, () => {});

  assert.deepEqual(result.categories[0].brands, [{ id: 'e1', rank: 1, previousRank: null, agree: 1 }]);
  assert.equal(result.categories[0].models, 2);
  assert.deepEqual(result.brands.e1.sourceTypes, [['media', 75], ['shopping', 25]]);
  assert.equal(result.brands.e1.officialShare, 25);
  assert.equal(result.brands.e1.description, '원두를 볶는 곳');
  assert.equal(result.brands.e1.site, 'mochalab.example');
});

test('공용 플랫폼 주소는 공식 사이트 비중을 계산하지 않는다', () => {
  const sources = [{ domain: 'blog.naver.com', type: 'social', answers: 2 }];
  assert.equal(summarizeSources(sources, 'https://blog.naver.com/somebrand').officialShare, null);
});

test('괄호 이름을 나누고 막은 별칭은 뺀다', () => {
  assert.deepEqual(
    aliasList('모카랩 (MochaLab)', ['랩'], { aliasBlocklist: [] }),
    ['모카랩 (MochaLab)', '모카랩', 'MochaLab'],
  );
  assert.deepEqual(aliasList('모카랩', ['모카'], { aliasBlocklist: ['모카'] }), ['모카랩']);
});

test('한 번 수집이 대회 키의 하루 한도 1,000번 안에 들어온다', async () => {
  const { readFile } = await import('node:fs/promises');
  const config = JSON.parse(await readFile(new URL('../config.json', import.meta.url), 'utf8'));
  assert.equal(quotaNeed({ categories: ['a', 'b'], topBrands: 10 }), 36);
  assert.ok(quotaNeed(config) <= 980, String(quotaNeed(config)));
});
