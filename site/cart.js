// 상황별 장바구니: 상황마다 필요한 것을 GenRank가 AI에게 실제로 물은 질문에 잇고,
// 가장 많은 AI가 꼽은 것을 담는다. 산 것 체크, 후보 바꾸기, 본 가격 합계, 다음 주 변화까지.
import { genrankUrl, priceLinks, WARNING } from './analyze.js';

export const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const won = (n) => `${n.toLocaleString('ko-KR')}원`;

const HOME = 'products-home-appliances-small';
const VAC = 'products-home-vacuums';
const POWER = 'products-electronics-power';
const AUDIO = 'products-electronics-audio';
const SUN = 'products-beauty-suncare';

// 항목은 [분야, 질문에 들어 있는 말, 장바구니에 적는 이름].
export const SITUATIONS = [
  { key: 'home', name: '자취 시작', hint: '첫 독립에 필요한 것', items: [
    [HOME, '1인 가구', '음식물처리기'], [HOME, 'IH 압력밥솥', '밥솥'], [HOME, '5만원 이하', '에어프라이어'],
    [VAC, '가성비 좋은 청소기', '청소기'], ['products-home-mattresses', '가성비 좋은 매트리스', '매트리스'],
    ['services-telecom-mvno', '요금제 괜찮은', '알뜰폰'],
  ] },
  { key: 'campus', name: '새 학기', hint: '대학생 준비물', items: [
    ['products-electronics-computers', '대학생 노트북', '노트북'], ['software-productivity-notes', '노트 필기', '필기 앱'],
    ['products-electronics-phones', '가성비 좋은 태블릿', '태블릿'], [AUDIO, '가성비 좋은 블루투스', '이어폰'],
    [POWER, '가장 좋은 보조배터리', '보조배터리'], ['software-entertainment-musicstreaming', '가성비 좋은 음악', '음악 앱'],
  ] },
  { key: 'parents', name: '부모님 선물', hint: '효도폰부터 영양제까지', items: [
    ['products-electronics-phones', '효도폰', '휴대폰'], ['services-telecom-mvno', '부모님 쓰실', '알뜰폰'],
    ['products-health-vitamins', '중장년층', '영양제'], ['products-health-vitamins', '오메가3', '오메가3'],
    [VAC, '올인원 로봇청소기', '로봇청소기'],
  ] },
  { key: 'desk', name: '재택 책상', hint: '집에서 일하는 자리', items: [
    ['products-home-furniture', '사무용 의자', '의자'], ['products-electronics-tvs', '사무용 모니터', '모니터'],
    ['products-electronics-peripherals', '기계식 키보드', '키보드'], ['products-electronics-peripherals', '버티컬', '버티컬 마우스'],
    ['software-productivity-notes', '바탕화면', '메모 프로그램'],
  ] },
  { key: 'running', name: '러닝 입문', hint: '처음 달리는 사람', items: [
    ['products-sports-running', '입문자', '러닝화'], ['products-electronics-wearables', '러닝용 스마트워치', '러닝 워치'],
    [AUDIO, '운동할 때', '운동용 이어폰'], [SUN, '선스틱', '선스틱'],
  ] },
  { key: 'dog', name: '강아지 식구', hint: '데려오기 전에', items: [
    ['products-pets-dog-food', '믿을 만한', '사료'], ['products-home-air', '펫 공기청정기', '공기청정기'],
    [VAC, '흡입력', '무선청소기'], [VAC, '침구 청소기', '침구 청소기'],
  ] },
  { key: 'camping', name: '첫 캠핑', hint: '장비 처음 살 때', items: [
    ['products-sports-camping', '텐트 브랜드', '텐트'], ['products-sports-camping', '가성비 좋은 캠핑', '캠핑 장비'],
    ['products-electronics-speakers', '휴대용 블루투스', '스피커'], [POWER, '가장 좋은 보조배터리', '보조배터리'],
    [SUN, '선스틱', '선스틱'],
  ] },
  { key: 'trip', name: '긴 여행', hint: '짐 싸기 전에', items: [
    ['products-fashion-luggage', '28인치', '28인치 캐리어'], [AUDIO, '노이즈 캔슬링 헤드폰', '헤드폰'],
    [POWER, '마그네틱', '무선 보조배터리'], [SUN, '가장 좋은 선크림', '선크림'],
    ['products-fashion-shoes', '만 보', '워킹화'],
  ] },
];

// 상황 없이 아무것이나 담는 장바구니.
export const MINE = { key: 'my', name: '내 장바구니', hint: '아무거나 골라 담기', items: [] };
export const MAX_ITEMS = 30;

const pidOf = (id) => String(id).slice(0, 8);

// 직접 담은 항목은 질문 글에서 만든 짧은 번호로 기억한다.
export function qidOf(text) {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
  return `q${(h >>> 0).toString(36)}`.slice(0, 8);
}

export const questionsOf = (data) => data.categories.flatMap((category) => (category.questions ?? [])
  .filter((q) => q.picks.length)
  .map((question) => ({ qid: qidOf(question.text), category, question })));

// 질문, 분야 이름, 답에 나온 이름에서 띄어쓰기와 대소문자를 가리지 않고 찾는다.
export function findQuestions(data, query, limit = 8) {
  const plain = (t) => t.toLowerCase().replace(/\s+/g, '');
  const word = plain(query ?? '');
  if (!word) return [];
  const rank = ({ category, question }) => (plain(question.text).includes(word) ? 0 : plain(category.name).includes(word) ? 1
    : question.picks.some((p) => plain(p.name).includes(word)) ? 2 : -1);
  return questionsOf(data).map((q) => [rank(q), q]).filter(([r]) => r >= 0).sort((a, b) => a[0] - b[0]).slice(0, limit).map(([, q]) => q);
}

function extraItem(data, qid) {
  const found = questionsOf(data).find((q) => q.qid === qid);
  if (!found) return null;
  const { category, question } = found;
  return { i: qid, label: category.name, category, question, extra: true, options: optionsFor(data, category, question) };
}

export function addItem(data, cart, qid) {
  if (cart.items.length >= MAX_ITEMS || cart.items.some((i) => i.i === qid || (i.question && qidOf(i.question.text) === qid))) return null;
  const item = extraItem(data, qid);
  if (!item) return null;
  const chosen = item.options[0];
  const added = { ...item, chosen, done: false, skip: false, price: null, seen: chosen.count, change: '' };
  cart.items.push(added);
  return added;
}

// 오늘부터 목표일까지 남은 날. 오늘이면 0, 지났으면 음수.
export function dday(due, now = new Date()) {
  if (!due) return null;
  const [y, m, d] = due.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())) / 86400000);
}

export const ddayText = (n) => (n == null ? '' : n > 0 ? `D-${n}` : n === 0 ? 'D-day' : `D+${-n}`);

export function budgetText(budget, sum) {
  if (!budget) return '';
  return sum > budget ? `예산 ${won(budget)}보다 ${won(sum - budget)} 넘었어요` : `예산 ${won(budget)} 중 ${won(budget - sum)} 남음`;
}

// 한 항목의 후보들. 많이 꼽힌 순서이고, 같으면 분야 순위가 높은 것이 앞이다.
export function optionsFor(data, category, question) {
  const rankOf = new Map(category.brands.map((b) => [b.id, b]));
  const make = (id, name, count, models) => {
    const entry = rankOf.get(id);
    return {
      pid: pidOf(id), name, count, models,
      slug: data.brands[id]?.slug ?? null,
      description: data.brands[id]?.description ?? '',
      rank: entry?.rank ?? null, previousRank: entry?.previousRank ?? null,
    };
  };
  if (question) {
    return question.picks
      .map((p) => make(p.id, p.name, p.count, question.models))
      .sort((a, b) => b.count - a.count || (a.rank ?? 999) - (b.rank ?? 999));
  }
  return [...category.brands].sort((a, b) => a.rank - b.rank).slice(0, 5)
    .map((b) => make(b.id, data.brands[b.id].name, b.agree ?? 0, category.models));
}

// 상황의 항목 목록. 분야가 없으면 빼고, 이번 주에 그 질문이 없으면 분야 순위에서 담는다.
export function itemsFor(data, situation) {
  return situation.items.map(([key, match, label], i) => {
    const category = data.categories.find((c) => c.key === key);
    if (!category) return null;
    const question = (category.questions ?? []).find((q) => q.text.includes(match) && q.picks.length) ?? null;
    const options = optionsFor(data, category, question);
    return options.length ? { i, label, category, question, options } : null;
  }).filter(Boolean);
}

export const situationsFor = (data) => SITUATIONS
  .map((s) => ({ ...s, list: itemsFor(data, s) }))
  .filter((s) => s.list.length >= 2);

// 상황 전체를 묶어야 보이는 사실: 어느 칸에서 AI 답이 갈리는지, 여러 칸의 답이 같은 곳에서 오는지.
export function findings(items) {
  const asked = items.filter((i) => i.question);
  const split = asked.filter((i) => i.options[0].count * 2 <= i.options[0].models);
  const count = new Map();
  for (const item of asked) {
    for (const site of new Set(item.question.sites ?? [])) {
      if (/^[a-z0-9.-]+$/i.test(site)) count.set(site, (count.get(site) ?? 0) + 1);
    }
  }
  const sites = [...count].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3);
  return { total: asked.length, split, agreed: asked.filter((i) => !split.includes(i)), sites };
}

export function findingsHtml(data, items) {
  const { total, split, agreed, sites } = findings(items);
  if (!total) return '';
  const link = (url, label) => (data.demo ? esc(label) : `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(label)}</a>`);
  const names = (list) => list.map((i) => link(genrankUrl('q', i.question.slug), i.label)).join(', ');
  const lines = [];
  if (split.length) lines.push(`<p><b>${total}가지 중 ${split.length}가지</b>는 AI 과반이 같은 것을 고르지 않았어요. 견줘 보고 사세요: ${names(split)}</p>`);
  else lines.push(`<p><b>${total}가지 모두</b> AI 과반이 같은 것을 골랐어요.</p>`);
  if (split.length && agreed.length) lines.push(`<p>AI 과반이 같은 것을 고른 칸: ${names(agreed)}</p>`);
  if (sites.length) lines.push(`<p>여러 칸의 답에 근거로 쓰인 곳: ${sites.map(([s, n]) => `${link(`https://${s}`, s)} ${n}칸`).join(' · ')}</p>`);
  return `<h3>사기 전에 알아 둘 것</h3>${lines.join('')}`;
}

// 저장된 상태를 지금 데이터에 얹는다.
export function buildCart(data, situation, state) {
  const week = data.weekStart ?? '';
  const older = Boolean(state?.week && week && state.week < week);
  const extras = Object.keys(state?.items ?? {}).filter((k) => k.startsWith('q'));
  const added = extras.map((qid) => extraItem(data, qid)).filter(Boolean);
  const items = [...itemsFor(data, situation), ...added].map((item) => {
    const saved = state?.items?.[item.i];
    const found = saved ? item.options.find((o) => o.pid === saved.pid) : null;
    const chosen = found ?? item.options[0];
    const top = item.options[0];
    // 지난 주에 담은 뒤 새 측정이 나왔을 때만 달라진 점을 알린다. 이미 산 것과 뺀 것은 알리지 않는다.
    let change = '';
    if (older && saved && !saved.done && !saved.skip) {
      if (!found) change = `담아 둔 후보가 이번 주 답에 없어 지금 1순위를 담았어요.`;
      else if (top.pid !== chosen.pid && top.count > chosen.count) change = `지금 더 많이 꼽히는 것: ${top.name} (AI ${top.models}개 중 ${top.count}개)`;
      else if (saved.n !== chosen.count) change = `꼽은 AI가 ${saved.n}개에서 ${chosen.count}개가 됐어요.`;
    }
    return { ...item, chosen, done: saved?.done ?? false, skip: saved?.skip ?? false, price: saved?.price ?? null, seen: older && saved ? saved.n : chosen.count, change };
  });
  return { key: situation.key, name: situation.name, week: older ? state.week : week, measured: week, items, lost: extras.length - added.length, due: state?.due ?? '', budget: state?.budget ?? null };
}

export function total(cart) {
  const live = cart.items.filter((i) => !i.skip);
  const priced = live.filter((i) => i.price);
  return { need: live.length, bought: live.filter((i) => i.done).length, priced: priced.length, sum: priced.reduce((n, i) => n + i.price, 0) };
}

// 장바구니는 주소와 이 기기에만 남는다. 항목: 번호.후보.꼽은수.상태.가격
export function encodeCart(cart, at = Date.now()) {
  const c = cart.items.map((i) => [i.i, i.chosen.pid, i.seen, i.done ? 'd' : i.skip ? 's' : 'o', i.price ?? ''].join('.')).join('_');
  const params = new URLSearchParams({ s: cart.key, w: cart.week, t: String(Math.floor(at / 60000)), c });
  if (cart.due) params.set('d', cart.due);
  if (cart.budget) params.set('b', String(cart.budget));
  return params.toString();
}

export function decodeCart(text) {
  const params = new URLSearchParams(String(text ?? '').replace(/^#/, ''));
  const key = params.get('s');
  // 주소는 누구나 바꿀 수 있으므로 모르는 값은 버린다.
  if (key !== MINE.key && !SITUATIONS.some((s) => s.key === key)) return null;
  const week = /^\d{4}-\d{2}-\d{2}$/.test(params.get('w') ?? '') ? params.get('w') : '';
  const items = {};
  for (const part of (params.get('c') ?? '').split('_').slice(0, MAX_ITEMS)) {
    const [i, pid, n, flag, price] = part.split('.');
    if (!/^(\d{1,2}|q[0-9a-z]{1,7})$/.test(i ?? '') || !/^[\w-]{1,8}$/.test(pid ?? '')) continue;
    const value = Number(price);
    items[i] = {
      pid, n: /^\d{1,2}$/.test(n ?? '') ? Number(n) : 0, done: flag === 'd', skip: flag === 's',
      price: Number.isInteger(value) && value > 0 && value <= 1e8 ? value : null,
    };
  }
  const due = /^20\d{2}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(params.get('d') ?? '') ? params.get('d') : '';
  const budget = Number(params.get('b'));
  return { key, week, at: Number(params.get('t')) || 0, items, due, budget: Number.isInteger(budget) && budget > 0 && budget <= 1e9 ? budget : null };
}

export function shareText(cart, url) {
  const t = total(cart);
  const lines = cart.items.filter((i) => !i.skip).map((i) => `${i.done ? '☑' : '☐'} ${i.label}: ${i.chosen.name}${i.price ? ` (${won(i.price)})` : ''}`);
  const sum = t.sum ? `\n적어 둔 가격 ${won(t.sum)}` : '';
  const heading = cart.key === MINE.key ? cart.name : `${cart.name} 장바구니`;
  return `${heading} (${t.need}개 중 ${t.bought}개 삼)\n${lines.join('\n')}${sum}\n${url}`;
}

// 매주 월요일 아침에 반복되는 일정 파일. 주소에 장바구니가 들어 있어 어느 기기에서 열어도 이어진다.
export function weeklyReminder(url, name, now = new Date(), due = '') {
  const next = new Date(now);
  next.setDate(next.getDate() + (((8 - next.getDay()) % 7) || 7));
  const day = `${next.getFullYear()}${String(next.getMonth() + 1).padStart(2, '0')}${String(next.getDate()).padStart(2, '0')}`;
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ai-receipt//KO', 'BEGIN:VEVENT',
    `UID:cart-${day}@ai-receipt`, `DTSTAMP:${stamp}`, `DTSTART:${day}T090000`, 'DURATION:PT5M',
    'RRULE:FREQ=WEEKLY;BYDAY=MO', `SUMMARY:${name} 장바구니 다시 보기`, `DESCRIPTION:${url}`, `URL:${url}`,
    'END:VEVENT',
    ...(due ? ['BEGIN:VEVENT', `UID:due-${due}@ai-receipt`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${due.replace(/-/g, '')}`, `SUMMARY:${name} 장바구니 목표일`, `URL:${url}`, 'END:VEVENT'] : []),
    'END:VCALENDAR', '',
  ].join('\r\n');
}

const measuredText = (data) => (data.demo ? '예시 데이터' : `${data.weekStart ? `${data.weekStart} 주 측정 · ` : ''}출처: GenRank.com`);
const nameUrl = (item, option) => (option.slug ? genrankUrl('e', option.slug) : item.question ? genrankUrl('q', item.question.slug) : genrankUrl('c', item.category.key));
const sourceUrl = (item) => (item.question ? genrankUrl('q', item.question.slug) : genrankUrl('c', item.category.key));

// 첫 HTML에도 같은 내용이 들어가도록 문자열로 만든다. 모든 값은 이스케이프한다.
export function homeHtml(data) {
  const list = situationsFor(data);
  if (!list.length) return '';
  const link = (url, label) => (data.demo ? esc(label) : `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(label)}</a>`);
  const blocks = list.map((s) => `<details><summary>${esc(s.name)} <small>${s.list.length}가지</small></summary><ul>${s.list.map((item) => {
    const top = item.options[0];
    return `<li><span>${esc(item.label)}</span> ${link(nameUrl(item, top), top.name)} <small>${link(sourceUrl(item), `AI ${top.models}개 중 ${top.count}개`)}</small></li>`;
  }).join('')}</ul><p><a href="s/${s.key}/">${esc(s.name)} 장바구니 페이지</a></p></details>`).join('');
  return `<h2>이번 주에 담기는 것</h2>${blocks}<p class="hint">${esc(measuredText(data))}</p>`;
}

// ── 화면 ────────────────────────────────────────────────

function el(tag, content = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = content;
  if (className) node.className = className;
  return node;
}

function button(label, className, onClick) {
  const node = el('button', label, className);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

function outLink(label, url, className = '') {
  const a = el('a', label, className);
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener';
  return a;
}

function icon(key) {
  const img = el('img');
  img.src = `img/${key}.svg`;
  img.alt = '';
  img.width = img.height = 40;
  return img;
}

function download(blob, name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

// 저장소를 막아 둔 브라우저에서도 장바구니는 되게 한다.
const store = {
  get(key) {
    try { return localStorage.getItem(`cart:${key}`); } catch { return null; }
  },
  set(key, value) {
    try { localStorage.setItem(`cart:${key}`, value); } catch { /* 주소에는 남는다 */ }
  },
};

function drawImage(data, cart) {
  const canvas = document.createElement('canvas');
  const W = 1080;
  const rows = cart.items.filter((i) => !i.skip);
  canvas.width = W;
  canvas.height = 540 + rows.length * 124;
  const x = canvas.getContext('2d');
  x.fillStyle = '#fff';
  x.fillRect(0, 0, W, canvas.height);
  const text = (value, px, py, size, color = '#1c1b19', align = 'left') => {
    x.font = `800 ${size}px system-ui, "Malgun Gothic", sans-serif`;
    x.fillStyle = color;
    x.textAlign = align;
    x.fillText(value, px, py);
  };
  const t = total(cart);
  text(cart.key === MINE.key ? cart.name : `${cart.name} 장바구니`, W / 2, 110, 64, '#1c1b19', 'center');
  text(measuredText(data), W / 2, 165, 28, '#55524b', 'center');
  rows.forEach((item, i) => {
    const y = 270 + i * 124;
    text(item.done ? '☑' : '☐', 60, y + 30, 48, item.done ? '#c8321e' : '#1c1b19');
    text(item.label, 140, y, 28, '#55524b');
    const name = item.chosen.name;
    text(name.length > 24 ? `${name.slice(0, 23)}…` : name, 140, y + 46, 38);
    text(item.price ? won(item.price) : `AI ${item.chosen.count}/${item.chosen.models}`, W - 60, y + 46, 30, '#55524b', 'right');
  });
  const end = 270 + rows.length * 124;
  text(`${t.need}개 중 ${t.bought}개 삼`, 60, end + 40, 40, '#c8321e');
  if (t.sum) text(won(t.sum), W - 60, end + 40, 40, '#1c1b19', 'right');
  const plan = [ddayText(dday(cart.due)), budgetText(cart.budget, t.sum)].filter(Boolean).join(' · ');
  if (plan) text(plan, W / 2, end + 190, 30, '#1c1b19', 'center');
  text('결제 전에 공식 정보를 확인하세요.', W / 2, end + 130, 28, '#55524b', 'center');
  return canvas;
}

export function renderCart({ intro, app, list }, data) {
  const situations = situationsFor(data);
  const all = [...situations, MINE];
  if (!questionsOf(data).length && !situations.length) {
    app.replaceChildren(el('p', '지금은 장바구니를 만들 데이터가 없어요. 다음 측정 뒤에 다시 와 주세요.', 'banner'));
    return;
  }
  // 배포본은 첫 HTML에 이미 들어 있다. 값은 homeHtml에서 모두 이스케이프한다.
  if (!list.firstElementChild) list.innerHTML = homeHtml(data);

  const home = () => `${location.origin}${location.pathname}`;
  const linkOf = (cart) => `${home()}#${encodeCart(cart)}`;
  const save = (cart) => {
    const value = encodeCart(cart);
    store.set(cart.key, value);
    history.replaceState(null, '', `#${value}`);
  };
  // 주소(공유, 알림)와 이 기기에 남은 것 중 나중에 고친 것을 쓴다.
  const stateFor = (key) => {
    const linked = decodeCart(location.hash);
    const saved = decodeCart(store.get(key));
    if (linked?.key !== key || !Object.keys(linked.items).length) return saved;
    return saved && saved.at > linked.at ? saved : linked;
  };

  function showHome() {
    intro.hidden = false;
    list.hidden = false;
    const resume = all.map((s) => {
      const state = decodeCart(store.get(s.key));
      if (!state) return null;
      const cart = buildCart(data, s, state);
      const t = total(cart);
      // 열어 보기만 하고 아무것도 하지 않은 장바구니는 올리지 않는다.
      if (!cart.items.some((i) => i.done || i.skip || i.price || i.extra || i.change) && !cart.due && !cart.budget) return null;
      const changed = cart.items.filter((i) => i.change).length;
      const facts = [
        t.need - t.bought ? `${t.need - t.bought}개 남음` : '다 샀어요',
        cart.budget ? budgetText(cart.budget, t.sum) : '',
        changed ? `바뀐 것 ${changed}개` : '',
      ].filter(Boolean).join(' · ');
      const node = button('', 'resume', () => open(s.key));
      const head = el('b', s.name);
      if (cart.due) head.append(el('em', ddayText(dday(cart.due))));
      node.append(head, el('span', facts));
      return node;
    }).filter(Boolean);
    const own = button('', 'own', () => open(MINE.key));
    own.append(el('b', '＋ 살 것 직접 담기'), el('span', '이어폰, 선크림, 노트북… 무엇이든'));
    const menu = el('ul', '', 'menu');
    menu.append(...situations.map((s) => {
      const li = el('li');
      const node = button('', '', () => open(s.key));
      const name = el('span', '', 'what');
      name.append(el('b', s.name), el('small', s.hint));
      const { split } = findings(s.list);
      const count = el('span', '', 'how');
      count.append(el('b', `${s.list.length}가지`), el('small', split.length ? `${split.length}가지는 답이 갈려요` : '답이 모였어요'));
      node.append(icon(s.list[0].category.key), name, count);
      li.append(node);
      return li;
    }));
    app.replaceChildren(...resume, own, menu, el('p', measuredText(data), 'hint'), el('p', '브라우저 메뉴의 “홈 화면에 추가”를 누르면 앱처럼 바로 열려요.', 'hint'));
  }

  function showCart(situation) {
    intro.hidden = true;
    list.hidden = true;
    const cart = buildCart(data, situation, stateFor(situation.key));
    save(cart);

    const receipt = el('article', '', 'receipt');
    const summary = el('div', '', 'summary');
    const note = el('p', '', 'hint');
    note.setAttribute('role', 'status');

    function drawSummary() {
      const t = total(cart);
      const left = dday(cart.due);
      const bar = el('p', '', 'bar');
      bar.setAttribute('aria-hidden', 'true');
      bar.append(...Array.from({ length: t.need }, (_, i) => el('i', '', i < t.bought ? 'on' : '')));
      const line = el('p', t.need ? `${t.need}개 중 ${t.bought}개 샀어요` : '아직 담은 것이 없어요', 'headline');
      line.setAttribute('aria-live', 'polite');
      summary.replaceChildren(bar, line);
      if (left != null) summary.prepend(el('p', ddayText(left), 'dday'));
      if (t.sum) summary.append(el('p', `적어 둔 가격 ${t.priced}개 합계 ${won(t.sum)}`, 'sum'));
      if (cart.budget) summary.append(el('p', budgetText(cart.budget, t.sum), t.sum > cart.budget ? 'budget over' : 'budget'));
    }

    const persist = () => { save(cart); drawSummary(); };

    function drawItem(item) {
      const row = el('li', '', `item${item.done ? ' done' : ''}${item.skip ? ' skip' : ''}`);
      const redraw = (focus) => {
        const next = drawItem(item);
        row.replaceWith(next);
        persist();
        if (focus) next.querySelector(focus)?.focus();
      };
      if (item.skip) {
        row.append(el('p', `${item.label}: 뺐어요`, 'hint'), button('다시 담기', 'plain small', () => { item.skip = false; redraw(); }));
        return row;
      }
      const c = item.chosen;
      const head = el('div', '', 'head');
      const title = el('div');
      title.append(el('p', item.label, 'label'), data.demo ? el('b', c.name, 'name') : outLink(c.name, nameUrl(item, c), 'name'));
      head.append(icon(item.category.key), title);

      const agree = el('p', '', 'agree');
      const count = `AI ${c.models}개 중 ${c.count}개가 추천${c.count * 2 <= c.models ? ' · AI마다 답이 달라요' : ''}`;
      agree.append(el('span', '●'.repeat(c.count) + '○'.repeat(Math.max(0, c.models - c.count)), 'dots'), ' ', data.demo ? count : outLink(count, sourceUrl(item)));
      row.append(head, agree);
      if (c.description) row.append(el('p', c.description, 'desc'));
      if (item.change) row.append(el('p', item.change, 'change'));

      // 가장 자주 하는 두 가지: 가격 보기와 샀다고 표시하기.
      const links = priceLinks(item.category.key, c.name);
      const actions = el('div', '', 'actions');
      if (links.length) {
        const word = item.category.key.startsWith('products-') ? '가격 비교' : links[0].label.includes('요금') ? '요금 보기' : '찾아보기';
        const price = outLink(word, links[0].url, 'price');
        price.setAttribute('aria-label', `${c.name} ${word}`);
        actions.append(price);
      }
      const check = button(item.done ? '✓ 샀어요' : '샀어요', 'check', () => {
        item.done = !item.done;
        navigator.vibrate?.(30);
        redraw('.check');
      });
      check.setAttribute('aria-pressed', item.done);
      check.setAttribute('aria-label', `${item.label} 샀어요`);
      actions.append(check, button('빼기', 'plain small', () => {
        if (item.extra) {
          cart.items.splice(cart.items.indexOf(item), 1);
          row.remove();
          persist();
          drawResults();
          return;
        }
        item.skip = true;
        item.done = false;
        redraw();
      }));
      row.append(actions);

      const price = el('input');
      price.type = 'number';
      price.inputMode = 'numeric';
      price.min = '0';
      price.step = '1';
      price.value = item.price ?? '';
      price.placeholder = '예: 59000';
      price.addEventListener('change', () => {
        const value = Math.round(Number(price.value));
        item.price = value > 0 && value <= 1e8 ? value : null;
        persist();
      });
      const priceLabel = el('label', item.done ? '얼마에 샀어요? 적으면 합계가 나와요 (원)' : '본 가격 적어 두기 (원)', 'paid');
      priceLabel.append(price);
      // 산 뒤에는 값을 바로 적을 수 있게 꺼내 둔다.
      if (item.done) row.append(priceLabel);

      const more = el('details');
      more.append(el('summary', `다른 후보 ${item.options.length - 1}개 · 자세히`));
      const others = el('ul', '', 'others');
      others.append(...item.options.filter((o) => o.pid !== c.pid).map((o) => {
        const li = el('li');
        li.append(
          data.demo ? el('b', o.name) : outLink(o.name, nameUrl(item, o)),
          el('span', `AI ${o.models}개 중 ${o.count}개`),
          button('이걸로', 'plain small', () => {
            item.chosen = o;
            item.seen = o.count;
            item.price = null;
            item.change = '';
            redraw('summary');
          }),
        );
        return li;
      }));
      more.append(others);
      if (links.length > 1) {
        const shop = el('p', '', 'shop');
        shop.append(...links.slice(1).map((l) => outLink(l.label, l.url)));
        more.append(shop);
      }
      if (!item.done) more.append(priceLabel);
      const why = el('p', '', 'why');
      why.append(item.question ? 'AI에게 물은 말: ' : '이번 주에는 맞는 질문이 없어 분야 순위에서 담았어요. ');
      const asked = item.question ? `“${item.question.text}”` : `${item.category.name} 순위`;
      why.append(data.demo ? asked : outLink(asked, sourceUrl(item)));
      if (c.rank) {
        const place = `분야 ${c.rank}위${c.previousRank && c.previousRank !== c.rank ? ` (지난주 ${c.previousRank}위)` : ''}`;
        why.append(' · ', data.demo ? place : outLink(place, genrankUrl('c', item.category.key)));
      }
      more.append(why);
      if (item.question?.sites.length && !data.demo) {
        const sites = el('p', 'AI가 읽은 곳: ', 'why');
        item.question.sites.filter((s) => /^[a-z0-9.-]+$/i.test(s)).slice(0, 3)
          .forEach((s, i) => sites.append(i ? ', ' : '', outLink(s, `https://${s}`)));
        more.append(sites);
      }
      row.append(more);
      return row;
    }

    const rows = el('ul', '', 'items');
    rows.append(...cart.items.map(drawItem));
    drawSummary();

    const plan = el('details', '', 'plan');
    plan.append(el('summary', '목표일 · 예산 정하기'));
    const due = el('input');
    due.type = 'date';
    due.value = cart.due;
    due.addEventListener('change', () => {
      cart.due = /^\d{4}-\d{2}-\d{2}$/.test(due.value) ? due.value : '';
      persist();
    });
    const budget = el('input');
    budget.type = 'number';
    budget.inputMode = 'numeric';
    budget.min = '0';
    budget.value = cart.budget ?? '';
    budget.placeholder = '예: 500000';
    budget.addEventListener('change', () => {
      const value = Math.round(Number(budget.value));
      cart.budget = value > 0 && value <= 1e9 ? value : null;
      persist();
    });
    const dueLabel = el('label', '언제까지 사나요');
    dueLabel.append(due);
    const budgetLabel = el('label', '예산 (원)');
    budgetLabel.append(budget);
    plan.append(dueLabel, budgetLabel);

    const adder = el('details', '', 'adder');
    adder.open = !cart.items.length;
    const search = el('input');
    search.type = 'search';
    search.placeholder = '예: 이어폰, 선크림, 노트북';
    search.setAttribute('aria-label', '담을 것 찾기');
    const found = el('ul', '', 'found');
    const chips = el('div', '', 'chips');
    let picked = null;
    const held = (qid) => cart.items.some((i) => i.i === qid || (i.question && qidOf(i.question.text) === qid));
    function drawResults() {
      const list = search.value.trim() ? findQuestions(data, search.value)
        : picked ? questionsOf(data).filter((q) => q.category.key === picked) : [];
      found.replaceChildren(...list.map(({ qid, question }) => {
        const top = optionsFor(data, data.categories.find((c) => c.questions?.includes(question)), question)[0];
        const li = el('li');
        const add = button(held(qid) ? '담김' : '담기', 'plain small', () => {
          const item = addItem(data, cart, qid);
          if (!item) return;
          rows.append(drawItem(item));
          persist();
          drawResults();
        });
        add.disabled = held(qid) || cart.items.length >= MAX_ITEMS;
        add.setAttribute('aria-label', `${question.text} 담기`);
        li.append(data.demo ? el('b', question.text) : outLink(question.text, genrankUrl('q', question.slug)), el('span', `${top.name} · AI ${top.models}개 중 ${top.count}개`), add);
        return li;
      }));
      if (search.value.trim() && !list.length) found.append(el('li', '맞는 질문이 없어요. 아래에서 분야를 눌러 보세요.'));
    }
    search.addEventListener('input', drawResults);
    chips.append(...data.categories.filter((c) => c.questions?.length).map((c) => {
      const chip = button(c.name, 'plain small', () => {
        picked = c.key;
        search.value = '';
        chips.querySelectorAll('button').forEach((n) => n.setAttribute('aria-pressed', n === chip));
        drawResults();
        found.scrollIntoView({ block: 'nearest' });
      });
      chip.setAttribute('aria-pressed', 'false');
      return chip;
    }));
    adder.append(el('summary', '＋ 담을 것 더하기'), search, found, chips);
    if (cart.lost) adder.prepend(el('p', `직접 담은 것 중 ${cart.lost}개는 이번 주 질문에 없어 빠졌어요.`, 'hint'));

    const changed = cart.items.filter((i) => i.change).length;
    const news = [];
    if (changed) {
      const box = el('div', '', 'banner');
      box.append(
        el('p', `${cart.week} 주에 담은 뒤 ${changed}개가 달라졌어요. 아래 빨간 줄을 확인하세요.`),
        button('확인했어요', 'plain small', () => {
          cart.week = cart.measured;
          cart.items.forEach((i) => { i.seen = i.chosen.count; i.change = ''; });
          save(cart);
          showCart(situation);
        }),
      );
      news.push(box);
    }

    async function send() {
      const value = shareText(cart, linkOf(cart));
      try {
        if (navigator.share) await navigator.share({ text: value });
        else {
          await navigator.clipboard.writeText(value);
          note.textContent = '복사했어요. 가족이나 친구에게 붙여넣어 보내세요.';
        }
      } catch (error) {
        if (error.name !== 'AbortError') note.textContent = value;
      }
    }

    const heading = cart.key === MINE.key ? cart.name : `${cart.name} 장바구니`;
    const facts = el('section', '', 'facts');
    // 값은 findingsHtml에서 모두 이스케이프한다.
    facts.innerHTML = findingsHtml(data, cart.items);
    receipt.append(el('h2', heading), el('p', measuredText(data), 'meta'), summary, facts, plan, rows, adder, el('p', WARNING, 'warning'));
    app.replaceChildren(
      button('← 다른 상황 고르기', 'plain small back', () => {
        history.pushState(null, '', location.pathname);
        showHome();
        scrollTo(0, 0);
      }),
      ...news,
      receipt,
      button('가족·친구에게 보내기', 'go', send),
      button('그림으로 저장', 'plain wide', () => drawImage(data, cart).toBlob((blob) => download(blob, 'cart.png'))),
      button('월요일마다 바뀐 것 알림 (캘린더)', 'plain wide', () => {
        download(new Blob([weeklyReminder(linkOf(cart), cart.name, new Date(), cart.due)], { type: 'text/calendar' }), 'cart-monday.ics');
      }),
      note,
    );
  }

  function open(key) {
    history.pushState(null, '', `#s=${key}`);
    route();
    scrollTo(0, 0);
  }

  function route() {
    const key = new URLSearchParams(location.hash.slice(1)).get('s');
    const situation = all.find((s) => s.key === key);
    if (situation) showCart(situation);
    else showHome();
  }

  addEventListener('popstate', route);
  // 첫 HTML 목록이나 분야 페이지의 링크처럼 주소만 바뀌는 경우.
  addEventListener('hashchange', route);
  route();
}
