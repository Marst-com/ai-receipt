// GenRank API에서 "AI가 추천한 드라마"를 받고, 회차 길이를 붙여 site/data/data.json을 만든다.
// 답 원문은 길이를 말했는지 세는 데만 쓰고 저장하지 않는다. API 키는 환경 변수로만 받고 출력하지 않는다.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createShows, readTitle } from './shows.mjs';

const BASE = 'https://www.genrank.com/api/v2';
const GAP_MS = 2500; // 분당 24번 (대회 키 한도 30)
const PER_CATEGORY = 12;
const BATCH = 10;
const MIN_SHOWS = 20; // 이보다 적게 이어지면 연결이 깨진 것이니 지난 자료를 그대로 둔다.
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
      const remaining = res.headers.get('x-quota-remaining');
      if (remaining !== null) quota = Number(remaining);
      if (res.ok) return res.json();
      const body = await res.json().catch(() => ({}));
      // 하루·월 한도를 다 쓴 경우에는 기다리지 않고 멈춘다.
      const retriable = (res.status === 429 && body.code !== 'QUOTA_EXCEEDED') || res.status === 503;
      if (!retriable || attempt >= 4) throw new Error(`${path} 실패: ${res.status} ${body.code ?? ''}`.trim());
      await wait((Number(res.headers.get('retry-after')) || 60) * 1000);
    }
  }
  return { get, get calls() { return calls; }, get quota() { return quota; } };
}

const demand = (q) => (q.signals?.naver_pc ?? 0) + (q.signals?.naver_mobile ?? 0) + (q.signals?.google ?? 0);

// 답이 몇 부작인지, 다 보는 데 몇 시간인지 말했는가.
export const tellsLength = (text) => /\d+\s*부작|총\s*\d+\s*(부|화|회|편|개?\s*에피소드|시간)|\d+\s*(화|회|에피소드)\s*(완결|분량|구성|짜리)|(전체|다 보는 데|정주행)[^.\n]{0,15}\d+\s*시간/.test(text ?? '');

export async function readQuestions(client, key) {
  const list = await client.get(`/categories/${encodeURIComponent(key)}/questions`, { limit: 100 });
  const chosen = (list.questions ?? []).filter((q) => q.status === 'active').sort((a, b) => demand(b) - demand(a)).slice(0, PER_CATEGORY);
  const results = [];
  for (let i = 0; i < chosen.length; i += BATCH) {
    const page = await client.get('/questions/results', { slugs: chosen.slice(i, i + BATCH).map((q) => q.slug).join(',') });
    results.push(...(page.results ?? []));
  }
  const bySlug = new Map(results.map((r) => [r.question.slug, r]));
  const questions = chosen.flatMap((q) => {
    const result = bySlug.get(q.slug);
    const answers = (result?.responses ?? []).filter((r) => r.status === 'ok');
    if (!answers.length) return [];
    return [{
      slug: q.slug, text: q.text, models: answers.length,
      told: answers.filter((r) => tellsLength(r.response_text)).length,
      answers: answers.map((r) => (r.entities ?? []).map(({ id, name, slug }) => ({ id, name, slug }))),
      week: result.week_start ?? null,
    }];
  });
  return { name: list.category?.name_ko ?? key, week: questions.map((q) => q.week).filter(Boolean).sort().at(-1) ?? null, questions };
}

// 질문에 "미드", "일드"가 적혀 있으면 분야보다 그 말이 정한 언어를 따른다.
export function ruleFor(category, words, text) {
  const { word, ...rest } = (words ?? []).find((w) => new RegExp(w.word).test(text)) ?? {};
  return { ...(category.type && { type: category.type }), ...(word ? rest : { languages: category.languages, first: category.first, not: category.not }) };
}

const hangul = (text) => /[가-힣]/.test(text ?? '');

// 같은 작품이 여러 이름으로 나와도 답 하나에서는 한 번만 센다.
export function assemble(categories, matches) {
  const shows = {};
  const unknown = new Set();
  const out = categories.map(({ key, name, week, questions }) => ({
    key, name, week,
    questions: questions.map(({ slug, text, models, told, answers, scope = key }) => {
      const picks = new Map();
      for (const answer of answers) {
        const seen = new Set();
        for (const entity of answer) {
          const found = matches.get(`${scope}|${entity.name}`);
          if (!found) { unknown.add(entity.name); continue; }
          const show = shows[found.id] ??= { ...found, names: {} };
          const label = show.names[entity.name] ??= { count: 0, slug: entity.slug };
          label.count++;
          if (!seen.has(found.id)) picks.set(found.id, (picks.get(found.id) ?? 0) + 1);
          seen.add(found.id);
        }
      }
      return { slug, text, models, told, picks: [...picks].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count) };
    }).filter((q) => q.picks.length),
  })).filter((c) => c.questions.length);
  for (const show of Object.values(shows)) {
    const names = Object.entries(show.names).sort((a, b) => b[1].count - a[1].count);
    const best = names.find(([n]) => hangul(n)) ?? names[0];
    show.name = hangul(best[0]) || !show.ko ? readTitle(best[0]).titles[0] ?? best[0] : show.ko;
    show.slug = (names.find(([, v]) => v.slug) ?? names[0])[1].slug ?? null;
    show.also = [...new Set([show.title, ...names.map(([n]) => n)])].filter((n) => n !== show.name);
    delete show.names;
    delete show.ko;
    delete show.title;
  }
  return { categories: out, shows, unknown: unknown.size };
}

// 가장 최근 일요일(한국 시각). GenRank는 일요일마다 새로 잰다.
export function latestWeek(now = new Date()) {
  const day = new Date(now.getTime() + 9 * 3600e3);
  day.setUTCDate(day.getUTCDate() - day.getUTCDay());
  return day.toISOString().slice(0, 10);
}

// 아직 못 받았거나 지난주에 머문 분야.
export const staleKeys = (previous, config, week) => config.categories.map((c) => c.key)
  .filter((key) => !(previous?.categories?.find((c) => c.key === key)?.week >= week));

// 이번에 받지 못한 분야는 지난 자료를 그대로 둔다. 측정 주는 가장 오래된 분야에 맞춰 적는다.
export function merge(previous, fresh, config) {
  const categories = config.categories.flatMap(({ key }) => fresh.categories.find((c) => c.key === key) ?? previous?.categories?.find((c) => c.key === key) ?? []);
  const shows = {};
  for (const id of categories.flatMap((c) => c.questions.flatMap((q) => q.picks.map((p) => p.id)))) shows[id] = fresh.shows[id] ?? previous.shows[id];
  const weeks = categories.map((c) => c.week ?? previous?.weekStart).filter(Boolean).sort();
  return { ...fresh, weekStart: weeks[0] ?? null, categories, shows };
}

export async function collect(client, shows, config, log = console.log) {
  const raw = [];
  let failure = null;
  for (const rule of config.categories) {
    try {
      raw.push({ key: rule.key, rule, ...(await readQuestions(client, rule.key)) });
    } catch (error) {
      failure = error; // 한 분야가 실패해도 나머지는 배포한다.
      log(`::warning::${rule.key} 수집 실패: ${error.message}`);
      if (/QUOTA_EXCEEDED|401|403/.test(error.message)) break;
    }
  }
  if (!raw.length) throw failure ?? new Error('받은 질문이 없습니다.');
  const matches = new Map();
  for (const { key, rule, questions } of raw) {
    const scopes = new Map();
    for (const q of questions) {
      const use = ruleFor(rule, config.words, q.text);
      q.scope = `${key}|${JSON.stringify(use)}`;
      if (!scopes.has(q.scope)) scopes.set(q.scope, { use, names: new Set() });
      for (const entity of q.answers.flat()) scopes.get(q.scope).names.add(entity.name);
    }
    let asked = 0;
    let linked = 0;
    for (const [scope, { use, names }] of scopes) {
      const found = await shows.match([...names].map((name) => ({ name, rule: use })));
      for (const [name, show] of found) matches.set(`${scope}|${name}`, show);
      asked += names.size;
      linked += found.size;
    }
    log(`${key}: 질문 ${questions.length}, 이름 ${asked}, 길이를 찾은 이름 ${linked}`);
  }
  const weeks = raw.flatMap((c) => c.questions.map((q) => q.week)).filter(Boolean).sort();
  return { demo: false, weekStart: weeks.at(-1) ?? null, collectedAt: new Date().toISOString(), ...assemble(raw, matches) };
}

async function main() {
  const key = process.env.GENRANK_API_KEY;
  if (!key) {
    console.log('API 키가 없어 수집을 건너뜁니다. 화면은 예시 데이터를 씁니다.');
    return;
  }
  if (process.argv.includes('--list')) {
    const { categories } = await createClient(key).get('/categories');
    await writeFile(new URL('categories.tsv', root), `${categories.map((c) => `${c.key}\t${c.name_ko}\t브랜드 ${c.brands}`).join('\n')}\n`);
    console.log(`분야 ${categories.length}개를 categories.tsv에 저장했습니다.`);
    return;
  }
  const config = JSON.parse(await readFile(new URL('config.json', root), 'utf8'));
  const client = createClient(key);
  const file = new URL('site/data/data.json', root);
  const previous = await readFile(file, 'utf8').then(JSON.parse).catch(() => null);
  const need = process.env.COLLECT_ALL === 'true' ? config.categories.map((c) => c.key) : staleKeys(previous, config, latestWeek());
  if (!need.length) {
    console.log('모든 분야가 이번 주 자료라 새로 받지 않습니다.');
    return;
  }
  const fresh = await collect(client, createShows(), { ...config, categories: config.categories.filter((c) => need.includes(c.key)) });
  const data = merge(previous, fresh, config);
  const count = Object.keys(data.shows).length;
  if (count < MIN_SHOWS) throw new Error(`길이를 찾은 작품이 ${count}편뿐이라 저장하지 않았습니다.`);
  await mkdir(new URL('site/data/', root), { recursive: true });
  await writeFile(file, JSON.stringify(data));
  console.log(`완료: 분야 ${data.categories.length}, 작품 ${count}편, 길이를 못 찾은 이름 ${data.unknown}개, GenRank 호출 ${client.calls}번, 오늘 남은 한도 ${client.quota ?? '모름'}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
