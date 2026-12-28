// API 응답을 화면에 필요한 최소한의 값으로 줄인다.

// 여러 브랜드가 함께 쓰는 주소. 공식 사이트가 여기면 비중을 계산하지 않는다.
const SHARED_HOSTS = [
  'naver.com', 'instagram.com', 'facebook.com', 'youtube.com', 'x.com', 'twitter.com',
  'tistory.com', 'kakao.com', 'linktr.ee', 'notion.site', 'github.io',
];

export function summarizeAgreement(matrix, threshold) {
  const scored = matrix.surfaces.filter((s) => s.role === 'scored');
  const wanted = new Set((scored.length ? scored : matrix.surfaces).map((s) => s.model_id));
  const measured = new Set();
  for (const row of matrix.rows) {
    for (const cell of row.cells) {
      if (cell.trials > 0 && wanted.has(cell.model_id)) measured.add(cell.model_id);
    }
  }
  const agreement = new Map();
  const rates = [];
  for (const row of matrix.rows) {
    let agree = 0;
    for (const cell of row.cells) {
      if (!measured.has(cell.model_id) || cell.trials <= 0) continue;
      const rate = cell.mentions / cell.trials;
      rates.push(rate);
      if (rate >= threshold) agree++;
    }
    agreement.set(row.id, agree);
  }
  return { models: measured.size, agreement, rates };
}

export function hostOf(value) {
  if (!value) return null;
  try {
    const url = new URL(value.includes('://') ? value : `https://${value}`);
    return url.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }
}

const sameSite = (host, site) => host === site || host.endsWith(`.${site}`);

export function summarizeSources(sources = [], website = null) {
  const byType = {};
  let total = 0;
  let official = 0;
  let site = hostOf(website);
  if (site && SHARED_HOSTS.some((shared) => sameSite(site, shared))) site = null;

  for (const source of sources) {
    const weight = source.answers || 0;
    total += weight;
    byType[source.type] = (byType[source.type] || 0) + weight;
    const host = hostOf(source.domain);
    if (site && host && sameSite(host, site)) official += weight;
  }
  if (!total) return { sourceTypes: [], officialShare: null };
  return {
    sourceTypes: Object.entries(byType)
      .map(([type, weight]) => [type, Math.round((weight / total) * 100)])
      .sort((a, b) => b[1] - a[1]),
    officialShare: site ? Math.round((official / total) * 100) : null,
  };
}

// 상세 화면에 쓸 설명과 공식 사이트. 둘 다 없을 수 있다.
export function summarizeProfile(entity = {}) {
  const description = (entity.description ?? '').replace(/\s+/g, ' ').trim();
  const site = hostOf(entity.website);
  return {
    ...(description && { description: description.length > 300 ? `${description.slice(0, 300)}…` : description }),
    ...(site && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(site) && { site }),
  };
}

// "삼성전자 (Samsung)" 같은 이름은 괄호 안팎을 따로 별칭으로 둔다.
export function aliasList(name, aliases = [], config = {}, id = null) {
  const raw = [name, ...aliases, ...(config.extraAliases?.[name] ?? config.extraAliases?.[id] ?? [])];
  const paren = name.match(/^(.+?)\s*\((.+)\)\s*$/);
  if (paren) raw.push(paren[1], paren[2]);
  const blocked = new Set((config.aliasBlocklist ?? []).map((a) => a.toLowerCase()));
  const seen = new Map();
  for (const alias of raw) {
    const clean = alias.normalize('NFC').trim();
    const key = clean.toLowerCase();
    if (clean.length >= 2 && !blocked.has(key) && !seen.has(key)) seen.set(key, clean);
  }
  return [...seen.values()];
}
