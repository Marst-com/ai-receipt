// GenRank API에서 화면에 필요한 값만 모아 site/data/data.json을 만든다.
// 원본 응답은 디스크에 쓰지 않는다. API 키는 환경 변수로만 받고 출력하지 않는다.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { addAnalyses } from './ai.mjs';
import { collectQuestions, PER_CATEGORY } from './questions.mjs';
import { summarizeAgreement, summarizeSources, summarizeProfile, aliasList } from './summarize.mjs';

const BASE = 'https://www.genrank.com/api/v2';
const GAP_MS = 2500; // 분당 24번 (대회 키 한도 30)
const root = new URL('../', import.meta.url);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createClient(key, { fetchImpl = fetch, wait = sleep, gap = GAP_MS } = {}) {
  let calls = 0;
  let quota = null;
  async function get(path, params = {}) {
    const url = new URL(BASE + path);
    for (const [k, v] of Object.entries({ language: 'ko', ...params })) url.searchParams.set(k, v);
    for (let attempt = 1; ; attempt++) {
      if (calls > 0) await wait(gap);
      calls++;
      const res = await fetchImpl(url, { headers: { Authorization: `Bearer ${key}` } });
      const header = (name) => res.headers.get(name);
      if (header('x-quota-remaining') !== null) {
        quota = {
          perMinute: Number(header('x-ratelimit-limit')),
          perDay: Number(header('x-quota-limit')),
          remaining: Number(header('x-quota-remaining')),
        };
      }
      if (res.ok) return res.json();
      const body = await res.json().catch(() => ({}));
      // 하루·월 한도를 다 쓴 경우에는 기다리지 않고 멈춘다.
      const retriable =
        (res.status === 429 && body.code !== 'QUOTA_EXCEEDED') || res.status === 503;
      if (!retriable || attempt >= 4) {
        throw new Error(`${path} 실패: ${res.status} ${body.code ?? ''}`.trim());
      }
      await wait((Number(res.headers.get('retry-after')) || 60) * 1000);
    }
  }
  return { get, get calls() { return calls; }, get quota() { return quota; } };
}

// 하루 한도에서 빠지는 최대 횟수: 순위·행렬·질문 목록 + 브랜드 상세 + 질문 결과(질문마다 1번)
export const quotaNeed = (config) => config.categories.length * (3 + config.topBrands + PER_CATEGORY);

export async function collect(client, config, log = console.log) {
  const categories = [];
  const brands = {};

  for (const key of config.categories) {
    const id = encodeURIComponent(key);
    const ranking = await client.get(`/categories/${id}/rankings`, { limit: config.topBrands });
    const matrix = await client.get(`/categories/${id}/matrix`, { limit: config.topBrands });
    const { models, agreement, rates } = summarizeAgreement(matrix, config.mentionThreshold);

    const entries = [];
    for (const item of ranking.rankings) {
      if (!brands[item.id]) {
        const { entity, sources } = await client.get(`/entities/${encodeURIComponent(item.id)}/overview`);
        brands[item.id] = {
          name: item.name,
          ...(entity.slug && { slug: entity.slug }),
          aliases: aliasList(item.name, entity.aliases, config, item.id),
          ...summarizeSources(sources, entity.website),
          ...summarizeProfile(entity),
        };
      }
      entries.push({
        id: item.id,
        rank: item.rank,
        previousRank: item.previous_rank ?? null,
        agree: agreement.get(item.id) ?? null,
      });
    }
    const name = ranking.category.name_ko ?? key;
    // 질문 수집이 실패해도 순위는 배포한다.
    const questions = await collectQuestions(client, key).catch((error) => {
      log(`질문 수집 실패(${key}): ${error.message}`);
      return [];
    });
    categories.push({ key, name, models, brands: entries, questions });

    const majority = entries.filter((e) => e.agree !== null && e.agree > models / 2).length;
    const over = rates.filter((r) => r >= config.mentionThreshold).length;
    log(`${name}: 브랜드 ${entries.length}, 모델 ${models}, 과반 추천 ${majority}, ` +
      `기준 이상 칸 ${over}/${rates.length}, 질문 ${questions.length}`);
  }

  return {
    demo: false,
    weekStart: null,
    collectedAt: new Date().toISOString(),
    rules: { mentionThreshold: config.mentionThreshold, rankMove: config.rankMove },
    categories,
    brands,
  };
}

async function main() {
  const key = process.env.GENRANK_API_KEY;
  const config = JSON.parse(await readFile(new URL('config.json', root), 'utf8'));

  if (process.argv.includes('--list')) {
    if (!key) throw new Error('GENRANK_API_KEY 환경 변수가 필요합니다.');
    const { categories } = await createClient(key).get('/categories');
    const lines = categories.map(
      (c) => `${c.key}\t${c.name_ko}\t브랜드 ${c.brands}\t단계 ${c.level}\t상위 ${c.parent_key ?? '-'}`,
    );
    await writeFile(new URL('categories.tsv', root), `${lines.join('\n')}\n`);
    console.log(`분야 ${lines.length}개를 categories.tsv에 저장했습니다.`);
    return;
  }
  if (!key || config.categories.length === 0) {
    console.log('API 키나 분야 설정이 없어 수집을 건너뜁니다. 화면은 예시 데이터를 씁니다.');
    return;
  }

  const client = createClient(key);
  let weekStart = null;
  const spy = {
    get: async (...args) => {
      const json = await client.get(...args);
      if (client.calls === 1 && client.quota) {
        const need = quotaNeed(config);
        const { perMinute, perDay, remaining } = client.quota;
        console.log(`키 한도: 분당 ${perMinute}, 하루 ${perDay}, 오늘 남은 ${remaining} / 필요 최대 ${need}`);
        if (remaining < need) throw new Error('오늘 남은 호출이 부족해서 멈췄습니다.');
      }
      weekStart ??= json.meta?.week_start ?? null;
      return json;
    },
  };
  const data = await collect(spy, config);
  data.weekStart = weekStart;
  if (process.env.GEMINI_API_KEY) {
    await addAnalyses(data, { key: process.env.GEMINI_API_KEY, model: config.aiModel });
  } else {
    console.log('GEMINI_API_KEY가 없어 AI 분석은 건너뜁니다.');
  }

  await mkdir(new URL('site/data/', root), { recursive: true });
  await writeFile(new URL('site/data/data.json', root), JSON.stringify(data));
  console.log(`완료: 분야 ${data.categories.length}, 브랜드 ${Object.keys(data.brands).length}, 호출 ${client.calls}번`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
