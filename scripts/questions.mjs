// 분야별로 AI에게 실제로 던진 질문과, 그 답에 나온 이름을 모은다.
// 답변 원문(response_text)은 읽지도 저장하지도 않는다. 모델별 구분 없이 횟수만 센다.
export const PER_CATEGORY = 5;
const demand = (q) => (q.signals?.naver_pc ?? 0) + (q.signals?.naver_mobile ?? 0) + (q.signals?.google ?? 0);

export function summarizeResult(result) {
  const answered = (result.responses ?? []).filter((r) => r.status === 'ok');
  const picks = new Map();
  const sites = new Map();
  for (const response of answered) {
    const seen = new Set();
    for (const e of response.entities ?? []) {
      if (seen.has(e.id)) continue;
      seen.add(e.id);
      const pick = picks.get(e.id) ?? { id: e.id, name: e.name, count: 0, rankSum: 0 };
      pick.count++;
      pick.rankSum += e.rank ?? 99;
      picks.set(e.id, pick);
    }
    for (const domain of new Set((response.citations ?? []).map((c) => c.domain).filter(Boolean))) {
      sites.set(domain, (sites.get(domain) ?? 0) + 1);
    }
  }
  return {
    models: answered.length,
    picks: [...picks.values()]
      .sort((a, b) => b.count - a.count || a.rankSum / a.count - b.rankSum / b.count)
      .slice(0, 5)
      .map(({ id, name, count }) => ({ id, name, count })),
    sites: [...sites].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([domain]) => domain),
  };
}

// 사람들이 많이 검색하는 질문부터 고른다.
// 한도 차감: 질문 목록 1번, 결과는 요청 1번이어도 돌려받는 질문 수만큼.
export async function collectQuestions(client, key) {
  const { questions = [] } = await client.get(`/categories/${encodeURIComponent(key)}/questions`, { limit: 100 });
  const chosen = questions.filter((q) => q.status === 'active').sort((a, b) => demand(b) - demand(a))
    .slice(0, PER_CATEGORY);
  if (!chosen.length) return [];
  const { results = [] } = await client.get('/questions/results', { slugs: chosen.map((q) => q.slug).join(',') });
  const bySlug = new Map(results.map((r) => [r.question.slug, r]));
  return chosen.flatMap((q) => {
    const summary = bySlug.has(q.slug) ? summarizeResult(bySlug.get(q.slug)) : null;
    return summary?.picks.length ? [{ slug: q.slug, text: q.text, ...summary }] : [];
  });
}
