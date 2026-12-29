// GenRank 답에 나온 제목을 실제 작품과 잇고, 회차마다 몇 분인지 가져온다.
// 위키데이터(CC0)에서 제목이 똑같은 방송을 찾고, 길이는 TVmaze(CC BY-SA)에서 읽는다. 둘 다 키가 없다.
const AGENT = { 'User-Agent': 'one-more-episode/1.0 (static site build)' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const same = (text) => String(text).normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const CHUNK = 50;

// "괴물 (2021년 드라마)" → 괴물, 2021. "약사의 혼잣말 3기" → 약사의 혼잣말.
export function readTitle(name) {
  const inside = name.match(/\(([^)]*)\)/)?.[1] ?? '';
  const base = name.replace(/\([^)]*\)/g, ' ').replace(/\s+(시즌\s*\d+|\d+기|Season\s*\d+)\s*$/i, '').replace(/\s+/g, ' ').trim();
  const other = inside.replace(/\d{4}년?|드라마|애니메이션|TV|시리즈|anime|series/gi, '').trim();
  return { titles: [...new Set([base, other].filter((t) => same(t).length > 1))], year: Number(inside.match(/\d{4}/)?.[0]) || null };
}

export const allowed = (rule, show) => (!rule.type || rule.type === show.type)
  && (rule.languages ? rule.languages.includes(show.language) : !(rule.not ?? []).includes(show.language));

// 이미 방송한 정규 회차만 시즌별 분 단위 배열로 만든다. 길이를 모르는 회차가 있으면 평균으로 메운다.
export function seasonsOf(show, today) {
  const seasons = new Map();
  for (const episode of show._embedded?.episodes ?? []) {
    if (!episode.airdate || episode.airdate > today) continue;
    const minutes = episode.runtime || show.averageRuntime;
    if (!minutes) return [];
    if (!seasons.has(episode.season)) seasons.set(episode.season, []);
    seasons.get(episode.season).push(minutes);
  }
  return [...seasons].sort((a, b) => a[0] - b[0]).map(([n, minutes]) => ({ n, minutes }));
}

export function createShows({ fetchImpl = fetch, wait = sleep, gap = 520, today = new Date().toISOString().slice(0, 10) } = {}) {
  const loaded = new Map();
  let turn = Promise.resolve();

  // 연결이 끊기거나 붐비면 쉬었다가 다시 부른다. 없는 작품(404)은 null이다.
  async function request(url, options) {
    for (let attempt = 1; ; attempt++) {
      let reason;
      try {
        const res = await fetchImpl(url, { ...options, signal: AbortSignal.timeout(30000) });
        if (res.ok) return await res.json();
        if (res.status === 404) return null;
        reason = res.status;
      } catch (error) {
        reason = error.message;
      }
      if (attempt >= 4) throw new Error(`${new URL(url).host} 실패: ${reason}`);
      await wait(5000 * attempt);
    }
  }

  // TVmaze 한도는 10초에 20번이다. 여럿이 함께 불러도 시작 간격은 지킨다.
  async function tv(path) {
    turn = turn.then(() => wait(gap));
    await turn;
    return request(`https://api.tvmaze.com${path}`, { headers: AGENT });
  }

  async function wikidata(titles) {
    const found = new Map();
    for (let i = 0; i < titles.length; i += CHUNK) {
      const values = titles.slice(i, i + CHUNK).flatMap((t) => [`${JSON.stringify(t)}@ko`, `${JSON.stringify(t)}@en`]).join(' ');
      const query = `SELECT DISTINCT ?n ?imdb ?tvm ?links ?ko WHERE { VALUES ?n { ${values} } ?i rdfs:label|skos:altLabel ?n ; wdt:P345 ?imdb ; wikibase:sitelinks ?links ; wdt:P31/wdt:P279* wd:Q15416 . OPTIONAL { ?i wdt:P8600 ?tvm } OPTIONAL { ?i rdfs:label ?ko FILTER(LANG(?ko) = "ko") } }`;
      const reply = await request('https://query.wikidata.org/sparql', {
        method: 'POST',
        headers: { ...AGENT, Accept: 'application/sparql-results+json', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ query }).toString(),
      });
      for (const row of reply?.results.bindings ?? []) {
        const key = same(row.n.value);
        if (!found.has(key)) found.set(key, []);
        found.get(key).push({ imdb: row.imdb.value, tvm: row.tvm?.value, links: Number(row.links.value), ko: row.ko?.value });
      }
      if (i + CHUNK < titles.length) await wait(1000);
    }
    for (const list of found.values()) list.sort((a, b) => b.links - a.links); // 여러 나라 위키에 있을수록 먼저
    return found;
  }

  function load(id) {
    if (!loaded.has(id)) loaded.set(id, tv(`/shows/${id}?embed=episodes`));
    return loaded.get(id);
  }

  // 이름 → 작품. 제목이 정확히 같고 분야의 언어가 맞을 때만 잇는다. 애매하면 잇지 않는다.
  async function match(items) {
    const wanted = items.map((item) => ({ ...item, ...readTitle(item.name) }));
    const known = await wikidata([...new Set(wanted.flatMap((w) => w.titles))]);
    const result = new Map();
    async function find({ name, rule, titles, year }) {
      const fits = (show) => show && allowed(rule, show) && (!year || Math.abs(Number(show.premiered?.slice(0, 4)) - year) <= 1);
      let hit = null;
      let ko = null;
      const tried = new Set();
      for (const candidate of titles.flatMap((t) => known.get(same(t)) ?? []).slice(0, 5)) {
        if (tried.has(candidate.imdb)) continue;
        tried.add(candidate.imdb);
        const id = candidate.tvm ?? (await tv(`/lookup/shows?imdb=${candidate.imdb}`))?.id;
        const show = id ? await load(Number(id)) : null;
        if (!fits(show)) continue;
        // 이름이 같은 작품이 여럿이면 규칙이 먼저 보라는 언어를 고르고, 없으면 가장 널리 알려진 것을 고른다.
        const wanted = !rule.first || show.language === rule.first;
        if (!hit || wanted) { hit = show; ko = candidate.ko ?? null; }
        if (wanted) break;
      }
      for (const title of hit ? [] : titles) {
        for (const { show } of ((await tv(`/search/shows?q=${encodeURIComponent(title)}`)) ?? []).slice(0, 3)) {
          if (!fits(show)) continue;
          const exact = same(show.name) === same(title)
            || ((await tv(`/shows/${show.id}/akas`)) ?? []).some((aka) => same(aka.name) === same(title));
          if (exact) { hit = await load(show.id); break; }
        }
        if (hit) break;
      }
      const seasons = hit ? seasonsOf(hit, today) : [];
      if (!seasons.length) return;
      result.set(name, {
        id: hit.id, title: hit.name, ko, seasons,
        year: Number(hit.premiered?.slice(0, 4)) || null,
        ended: hit.status === 'Ended',
        aired: Boolean(hit.network), // 방송사 편성이면 광고가 들어간 길이일 수 있다.
        url: hit.url,
      });
    }
    const queue = [...wanted];
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (queue.length) await find(queue.shift());
    }));
    return result;
  }
  return { match };
}
