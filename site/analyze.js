// 브랜드 인식과 판정. AI 호출 없이 고정된 규칙만 쓴다. 브라우저와 테스트가 함께 쓴다.

// 한국어 별칭 뒤에 붙어도 되는 조사·어미. 이 밖의 한글이 이어지면 다른 낱말로 본다.
const PARTICLES = [
  '은', '는', '이', '가', '을', '를', '의', '에', '도', '만', '와', '과', '로', '으로', '랑', '이랑',
  '나', '이나', '에서', '에게', '한테', '께', '부터', '까지', '처럼', '보다', '마다', '조차', '마저',
  '밖에', '뿐', '든', '이든', '라도', '이라도', '라', '이라', '라는', '이라는', '라고', '이라고',
  '며', '이며', '고', '이고', '요', '이요', '예요', '이에요', '입니다', '인', '인데', '이다', '다',
  '죠', '이죠', '지만', '이지만', '들', '등', '측', '사', '앱', '쪽', '서',
];
const PARTICLE_TAIL = new RegExp(`^(?:${PARTICLES.join('|')})*(?![가-힣A-Za-z0-9])`);
const LATIN = /[a-z0-9]/;
const HANGUL = /[가-힣]/;

// 위치가 밀리지 않도록 글자 수가 그대로인 소문자 변환만 한다.
const fold = (text) => text.replace(/[A-Z]/g, (c) => c.toLowerCase());

// 데이터의 별칭에 섞여 있지만 일상 낱말이라 브랜드로 볼 수 없는 것.
const BLOCKED = new Set([
  '갤럭시', '네이버', '캐리어', 'carrier', '알리', '지니', 'genie', '에이스', 'ace', 'keep', 'disney',
  '부수', 'pro max', '18 pro max', '18 프로 맥스', '2nd gen', 'se 3', 's70', 'a17', '1080 v15',
  'kt', 'skt', 'sk', 'lg u+', 'lgu+', 'u+', '올레', '케이티', '유플러스', // 통신망 설명에 쓰인다
  '서비스', '강아지용', '제로 s', '와우', '맥스', 'max', '나우', '산타', '분포', '케이크', '케익', 'cake',
  '크림', 'mem', 'reflect', 'garmin', '가민', '애플워치',
  '브랜드', // "SODA (브랜드)" 같은 별칭
  '듀얼', '트리플', '스마트 반지', '하우스 블렌드', '윤기코팅 프리즘오일', '오리지널 슈퍼 매트 왁스',
]);

// 혼자 쓰이면 브랜드가 아닌 이름은 빼고, 뜻이 분명한 표현으로 바꿔 넣는다.
for (const word of ['내셔널지오그래픽', '내셔널 지오그래픽']) BLOCKED.add(word);
const EXTRA = {
  '앤커 사운드코어 리버티5': ['앤커 사운드코어 Liberty 5', '사운드코어 Liberty 5'],
  '산타': ['산타토익', '산타 토익'],
  'AirPods Max 2': ['에어팟 맥스', 'AirPods Max'],
  'National Geographic luggage brand': ['내셔널지오그래픽 캐리어', '내셔널 지오그래픽 캐리어'],
};

// 답변에 딸려 온 링크 주소, 사진 설명, 출처 표시는 추천이 아니다.
// 원문 위치가 밀리지 않도록 같은 길이의 공백으로 가린다.
const LINK = /\[(?:[^\[\]]|\[(?:[^\[\]]|\[[^\[\]]*\])*\])*\]\((https?:\/\/(?:[^()\s]|\([^()\s]*\))*)\)/g;
const IMAGE_URL = /images\.openai\.com|purpose=inline|\.(?:png|jpe?g|webp|svg)(?:\?|$)/i;
const BARE_URL = /https?:\/\/[^\s)\]]+/g;
const SOURCE_CHIP = /^[^\n]{1,24}\+\d{1,2}[ \t\r]*$/gm;
const blank = (s) => s.replace(/[^\n]/g, ' ');

export function maskNoise(text) {
  return text
    .replace(LINK, (whole, url) => {
      if (IMAGE_URL.test(url)) return blank(whole);
      const label = whole.indexOf('](') + 1;
      return whole.slice(0, label) + blank(whole.slice(label));
    })
    .replace(BARE_URL, blank)
    .replace(SOURCE_CHIP, blank);
}

// 여러 분야에 걸치는 회사 이름. 분야를 고를 때는 제품 이름보다 약하게 센다.
const COMPANIES = new Set([
  '삼성', '삼성전자', '삼성 전자', 'samsung electronics', 'lg', 'lg전자', 'lg electronics',
]);

// "24인치"처럼 크기나 용량만 적힌 별칭은 브랜드가 아니다.
const SPEC_ONLY = /^\d+(?:\.\d+)?\s?(?:인치|형|세대|ml|g|kg|gb|l)?$/;

export function buildMatcher(brands) {
  const byAlias = new Map();
  const names = new Map(); // 대표 이름은 다른 항목의 별칭보다 우선한다.
  for (const [id, brand] of Object.entries(brands)) {
    const name = fold(brand.name.normalize('NFC').trim());
    names.set(name, [...(names.get(name) ?? []), id]);
    for (const alias of [brand.name, ...(brand.aliases ?? []), ...(EXTRA[brand.name] ?? [])]) {
      const key = fold(alias.normalize('NFC').trim());
      if (key.length < 2 || BLOCKED.has(key) || SPEC_ONLY.test(key)) continue;
      if (!byAlias.has(key)) byAlias.set(key, new Set());
      byAlias.get(key).add(id);
    }
  }
  return [...byAlias]
    .map(([alias, ids]) => ({ alias, ids: names.get(alias) ?? [...ids] }))
    .sort((a, b) => b.alias.length - a.alias.length);
}

function boundaryOk(text, start, alias) {
  const before = text[start - 1] ?? '';
  const after = text[start + alias.length] ?? '';
  if (LATIN.test(alias[0])) {
    if (LATIN.test(before)) return false;
  } else if (LATIN.test(before) || HANGUL.test(before)) {
    return false;
  }
  // "LG U+"는 통신사 이름이지 LG전자가 아니다.
  if (alias === 'lg' && /^\s?(?:u\+|유플러스)/.test(text.slice(start + 2, start + 8))) return false;
  if (LATIN.test(alias.at(-1))) return !LATIN.test(after);
  return PARTICLE_TAIL.test(text.slice(start + alias.length, start + alias.length + 12));
}

// text는 NFC로 정규화한 문자열이어야 한다.
export function findBrands(text, matcher) {
  const haystack = fold(maskNoise(text));
  const taken = new Uint8Array(haystack.length);
  const found = [];
  for (const { alias, ids } of matcher) {
    for (let at = haystack.indexOf(alias); at !== -1; at = haystack.indexOf(alias, at + 1)) {
      const end = at + alias.length;
      if (taken.subarray(at, end).some(Boolean) || !boundaryOk(haystack, at, alias)) continue;
      taken.fill(1, at, end);
      found.push({ start: at, end, ids, weak: COMPANIES.has(alias) });
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

// 인식한 브랜드가 가장 많이 속한 분야를 고른다. 동률이면 key는 null이다.
export function pickCategory(matches, categories) {
  const weight = new Map();
  for (const m of matches) {
    for (const id of m.ids) weight.set(id, Math.max(weight.get(id) ?? 0, m.weak ? 0.5 : 1));
  }
  const scores = categories
    .map((c) => ({ key: c.key, count: c.brands.reduce((sum, b) => sum + (weight.get(String(b.id)) ?? 0), 0) }))
    .filter((s) => s.count > 0)
    .sort((a, b) => b.count - a.count);
  if (!scores.length) return { key: null, tied: [] };
  const tied = scores.filter((s) => s.count === scores[0].count).map((s) => s.key);
  return { key: tied.length === 1 ? tied[0] : null, tied };
}

export function rankChange(entry, rankMove) {
  if (entry.previousRank == null) return { status: 'unknown', text: '지난주 기록 없음' };
  const diff = entry.previousRank - entry.rank;
  const path = `${entry.previousRank}위 → ${entry.rank}위`;
  return Math.abs(diff) >= rankMove
    ? { status: 'moved', text: `크게 바뀜 (${path})` }
    : { status: 'steady', text: `비슷해요 (${path})` };
}

export const SOURCE_LABELS = {
  portal: '포털', social: '소셜', community: '커뮤니티', directory: '디렉터리', shopping: '쇼핑',
  media: '언론', reference: '백과·자료', public: '공공', other: '기타',
};

export const VERDICT = { match: '걸리는 점 없음', check: '더 확인하세요', none: '확인할 자료 없음' };
export const WARNING = 'AI끼리 동의해도 사실이 아닐 수 있어요. 결제 전에 공식 정보를 확인하세요.';

// 앱은 가격을 모으지 않는다. 누르면 해당 사이트의 검색 결과가 열린다.
export function priceLinks(categoryKey, name) {
  if (categoryKey.startsWith('demo-')) return [];
  if (categoryKey.startsWith('products-')) {
    const q = encodeURIComponent(name);
    return [
      { label: '네이버 가격비교', url: `https://search.shopping.naver.com/search/all?query=${q}` },
      { label: '다나와', url: `https://search.danawa.com/dsearch.php?query=${q}` },
      { label: '에누리', url: `https://price.enuri.com/search?keyword=${q}` },
      { label: '쿠팡', url: `https://www.coupang.com/np/search?q=${q}` },
      { label: '11번가', url: `https://search.11st.co.kr/pc/total-search?kwd=${q}` },
      { label: 'G마켓', url: `https://www.gmarket.co.kr/n/search?keyword=${q}` },
    ];
  }
  const paid = /^(services-telecom|software-entertainment|software-education)/.test(categoryKey);
  const q = encodeURIComponent(paid ? `${name} 요금` : name);
  const label = paid ? '네이버에서 요금 찾아보기' : '네이버에서 찾아보기';
  return [{ label, url: `https://search.naver.com/search.naver?query=${q}` }];
}

// 가격 자료가 없으므로, 여러 판매처를 모으는 가격비교를 낮은 가격순으로 연다.
export function lowestLink(categoryKey, name) {
  if (!categoryKey.startsWith('products-')) return null;
  const url = `https://search.shopping.naver.com/search/all?query=${encodeURIComponent(name)}&sort=price_asc`;
  return { label: '최저가 보기', url };
}

export function buildReceipt(data, categoryKey, selectedIds, { browse = false } = {}) {
  const category = data.categories.find((c) => c.key === categoryKey);
  const selected = new Set(selectedIds.map(String));
  const entries = (category?.brands ?? []).filter((e) => selected.has(String(e.id)));
  const nameOf = (entry) => data.brands[entry.id].name;
  const reasons = [];

  const agreement = entries.map((e) => {
    const known = e.agree != null && category.models > 0;
    const majority = known && e.agree > category.models / 2;
    if (!known) reasons.push(`${nameOf(e)}: 몇 개의 AI가 추천하는지 자료가 없어요`);
    else if (!majority) reasons.push(`${nameOf(e)}: AI ${category.models}개 중 ${e.agree}개만 추천해요`);
    const dots = known ? '●'.repeat(e.agree) + '○'.repeat(Math.max(0, category.models - e.agree)) : '';
    return {
      label: nameOf(e),
      value: known ? `${dots}\n${category.models}개 중 ${e.agree}개` : '데이터 없음',
      flag: !majority,
    };
  });

  const ranks = entries.map((e) => {
    const change = rankChange(e, data.rules.rankMove);
    if (change.status === 'moved') reasons.push(`${nameOf(e)}: 지난주보다 순위가 크게 바뀌었어요`);
    if (change.status === 'unknown') reasons.push(`${nameOf(e)}: 지난주 순위와 비교할 수 없어요`);
    return { label: nameOf(e), value: change.text, flag: change.status !== 'steady' };
  });

  const missing = (category?.brands ?? [])
    .filter((e) => e.rank <= 3 && !selected.has(String(e.id)))
    .sort((a, b) => a.rank - b.rank)
    .map((e) => ({ label: nameOf(e), value: `분야 ${e.rank}위` }));

  const sources = entries.map((e) => {
    const { sourceTypes = [], officialShare } = data.brands[e.id];
    const mix = sourceTypes
      .slice(0, 3)
      .map(([type, share]) => `${SOURCE_LABELS[type] ?? '기타'} ${share}%`)
      .join(' · ');
    const official = officialShare == null ? '' : `\n공식 사이트 ${officialShare}%`;
    return { label: nameOf(e), value: mix ? `${mix}${official}` : '자료 없음' };
  });

  const verdict = !entries.length ? VERDICT.none : reasons.length ? VERDICT.check : VERDICT.match;

  const top = (category?.brands ?? [])
    .find((e) => e.rank === 1 && !selected.has(String(e.id)));
  const minority = agreement.filter((r) => r.flag).length;
  let headline = '';
  if (entries.length) {
    if (top) headline = `1등이 빠졌어요: ${nameOf(top)}`;
    else if (missing.length) headline = `인기 상위 3곳 중 ${missing.length}곳이 답에 없어요`;
    else if (minority) headline = `${minority}곳은 AI 절반 이하만 추천해요`;
    else if (reasons.length) headline = '지난주보다 순위가 바뀐 곳이 있어요';
    else headline = '인기 상위가 다 있고, AI 절반 넘게 추천해요';
  }

  // 같은 AI에게 이어서 물어볼 질문. 브랜드 이름은 데이터에 있는 것만 쓴다.
  const question = !entries.length ? '' : [
    '방금 추천에 대해 확인하고 싶어.',
    missing.length && `AI 추천 순위(GenRank.com)에서 ${missing.map((r) => `${r.label}(${r.value})`).join(', ')}가 상위인데 왜 빠졌는지 알려줘.`,
    `다음 곳을 추천한 근거를 출처 링크와 함께 알려줘: ${entries.map(nameOf).join(', ')}`,
    '가격과 조건은 어느 공식 페이지에서 확인할 수 있는지 알려줘. 모르면 모른다고 말해줘.',
  ].filter(Boolean).join('\n');

  if (browse && entries.length) {
    headline = `고른 ${entries.length}개 중 ${entries.length - minority}개를 AI 절반 넘게 추천해요`;
  }

  return {
    headline,
    question: browse && question ? [
      `${category.name} 중에서 비교하고 있어: ${entries.map(nameOf).join(', ')}`,
      '각각의 장단점을 출처 링크와 함께 알려줘.',
      '가격과 조건은 어느 공식 페이지에서 확인할 수 있는지 알려줘. 모르면 모른다고 말해줘.',
    ].join('\n') : question,
    partial: browse
      ? '고른 것만 검사했어요.'
      : `답에서 알아본 브랜드 ${entries.length}개를 확인했어요. 자료에 없는 이름은 뺐어요.`,
    demo: Boolean(data.demo),
    categoryName: category?.name ?? '',
    genrank: category && !data.demo ? genrankUrl('c', category.key) : '',
    weekStart: data.weekStart,
    sections: [
      { title: 'AI 몇 개가 추천했나', rows: agreement },
      { title: '지난주와 순위', rows: ranks },
      {
        title: browse ? '담지 않은 인기 후보' : '답에서 빠진 인기 후보',
        rows: missing,
        empty: browse ? '상위 3개를 모두 담았어요' : '인기 상위 3개가 모두 답에 있어요',
      },
      { title: 'AI가 참고한 글', rows: sources },
    ],
    verdict,
    reasons: verdict === VERDICT.check ? reasons : [],
  };
}

// 분야 이름에 없는 흔한 검색어.
const KEYWORDS = {
  'products-electronics-audio': '이어폰 헤드폰 무선이어폰',
  'products-electronics-phones': '휴대폰 핸드폰 스마트폰 태블릿',
  'products-electronics-wearables': '워치 스마트워치 반지',
  'products-home-air': '공기청정기 에어컨 난방',
  'products-home-mattresses': '매트리스 침대',
  'products-beauty-suncare': '선크림 썬크림 자외선',
  'products-fashion-luggage': '캐리어 여행가방',
  'products-pets-dog-food': '강아지 사료 간식',
  'software-entertainment-videostreaming': 'ott 영상 드라마',
  'software-entertainment-musicstreaming': '음악 노래',
  'software-productivity-notes': '메모 노트',
  'software-education-languages': '영어 일본어 외국어 공부',
  'software-ecommerce-shopping': '쇼핑 오픈마켓',
  'services-telecom-mvno': '알뜰폰 요금제 통신',
  'products-electronics-computers': '노트북 컴퓨터 데스크탑',
  'products-electronics-tvs': '티비 tv 모니터 텔레비전',
  'products-electronics-gaming': '게이밍 게임기',
  'products-electronics-power': '충전기 보조배터리',
  'products-electronics-peripherals': '키보드 마우스',
  'products-electronics-speakers': '스피커 블루투스스피커',
  'products-home-vacuums': '청소기 로봇청소기',
  'products-home-furniture': '가구 소파 책상 의자',
  'products-home-appliances-small': '에어프라이어 믹서기 전기밥솥',
  'products-beauty-skincare': '스킨케어 화장품 기초',
  'products-beauty-haircare': '샴푸 헤어',
  'products-fashion-shoes': '신발 운동화 스니커즈',
  'products-food-coffee': '커피 원두',
  'products-health-vitamins': '비타민 영양제 유산균',
  'products-sports-running': '러닝화 런닝화 러닝',
  'products-sports-camping': '캠핑 텐트 등산',
};

// "가벼운 무선 이어폰 추천해줘" 같은 말에서 분야를 찾는다. 찾는 말이 없으면 전부.
export function findCategories(categories, query, brandIds = []) {
  const text = query.toLowerCase().trim();
  if (!text) return categories;
  // "노트북"을 메모 앱의 "노트"로 읽지 않는다.
  const textFor = (c) => (c.key === 'software-productivity-notes' ? text.replaceAll('노트북', ' ') : text);
  const wordsOf = (c) => `${c.name} ${KEYWORDS[c.key] ?? ''}`.toLowerCase().split(/[\s·]+/)
    .filter((w) => w.length > 1);
  const named = categories.filter((c) => wordsOf(c).some((w) => textFor(c).includes(w)));
  if (named.length) return named;
  const ids = new Set(brandIds.map(String));
  const branded = categories.filter((c) => c.brands.some((b) => ids.has(String(b.id))));
  if (branded.length) return branded;
  // 쓰는 중인 말("이어")도 걸리게 한다.
  return categories.filter((c) => textFor(c).trim() && wordsOf(c).some((w) => w.includes(textFor(c).trim())));
}

// 쓴 말과 가장 겹치는 AI 질문의 순번. 겹치는 말이 없으면 -1.
const FILLER = new Set(['추천', '추천해', '추천해줘', '알려줘', '좋은', '뭐가', '있어', '골라줘']);
export function matchQuestion(questions = [], query = '') {
  const words = query.toLowerCase().split(/[\s,?!.]+/).filter((w) => w.length > 1 && !FILLER.has(w));
  let best = -1;
  let score = 0;
  questions.forEach((q, i) => {
    const text = q.text.toLowerCase();
    const hit = words.filter((w) => text.includes(w)).length;
    if (hit > score) [best, score] = [i, hit];
  });
  return best;
}

// '예시로 해보기'와 첫 HTML의 결과 예시가 함께 쓰는 답변. 지금 데이터의 이름으로 만든다.
export function exampleText(data) {
  // 과반 추천이 가장 많은 분야에서 1위를 뺀 두 곳을 골라, 빠진 후보가 보이게 한다.
  const majority = (c) => c.brands.filter((b) => b.agree > c.models / 2).length;
  const category = data.categories.reduce((best, c) => (majority(c) > majority(best) ? c : best));
  // 일부 AI만 추천한 곳을 하나 섞어 빨간 표시가 어떻게 보이는지 드러낸다.
  const others = category.brands.filter((b) => b.rank > 1);
  const weakest = [...others].sort((a, b) => (a.agree ?? 0) - (b.agree ?? 0))[0];
  const [first, second] = [others.find((b) => b !== weakest), weakest].map((b) => data.brands[b.id].name);
  return `${category.name} 추천해 드릴게요.\n\n1. ${first}: 처음 써보기에 무난해요.\n2. ${second}도 많이들 고르는 선택이에요.`;
}

// 답변 원문을 조각내고, 브랜드가 처음 나온 자리에 빨간펜 메모를 단다. 데이터에 있는 값만 적는다.
export function annotate(data, categoryKey, text, matches, selectedIds) {
  const category = data.categories.find((c) => c.key === categoryKey);
  const selected = new Set(selectedIds.map(String));
  // 링크 주소·사진·출처 표시는 가려서 읽기 쉽게 한다. 길이가 같아 위치는 그대로다.
  const clean = maskNoise(text);
  const tidy = (s) => s.replace(/\[([^\]\n]*)\]/g, '$1').replace(/\*\*|^#{1,6} */gm, '')
    .replace(/[ \t]{2,}/g, ' ').replace(/\n\s*\n\s*/g, '\n\n');
  const noted = new Set();
  const parts = [];
  let last = 0;
  let red = 0;
  for (const m of matches) {
    const id = m.ids.find((x) => selected.has(String(x)));
    const entry = category?.brands.find((b) => String(b.id) === String(id));
    if (!entry) continue;
    parts.push({ text: tidy(clean.slice(last, m.start)) });
    last = m.end;
    const part = { text: clean.slice(m.start, m.end), brand: true };
    if (!noted.has(String(id))) {
      noted.add(String(id));
      const known = entry.agree != null && category.models > 0;
      const majority = known && entry.agree > category.models / 2;
      const change = rankChange(entry, data.rules.rankMove);
      const notes = [!known ? '추천 자료 없음'
        : majority ? `AI ${category.models}개 중 ${entry.agree}개가 추천`
          : entry.agree ? `AI ${category.models}개 중 ${entry.agree}개만 추천` : 'AI가 거의 추천 안 해요'];
      if (change.status === 'moved') notes.push(`지난주 ${entry.previousRank}위→${entry.rank}위`);
      part.note = notes.join(' · ');
      part.red = !majority || change.status === 'moved';
      part.slug = data.brands[id].slug;
      if (part.red) red += 1;
    }
    parts.push(part);
  }
  parts.push({ text: tidy(clean.slice(last)).trimEnd() });
  const top = category?.brands.find((b) => b.rank === 1);
  let missing = '';
  let missingSlug;
  if (top && noted.size && !selected.has(String(top.id))) {
    const count = top.agree == null || !category.models ? '' : ` (AI ${category.models}개 중 ${top.agree}개가 추천)`;
    missing = `빠졌어요! 1등은 ${data.brands[top.id].name}${count}`;
    missingSlug = data.brands[top.id].slug;
    red += 1;
  }
  return { parts, missing, missingSlug, red };
}

// 보여주는 데이터가 나온 GenRank.com 페이지. type: c(분야), e(브랜드), q(질문)
export const genrankUrl = (type, id) => `https://www.genrank.com/ko-kr/${type}/${encodeURIComponent(id)}`;
