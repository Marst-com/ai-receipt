// 살까 말까 재판: 고민 중인 두 가지를 법정에 세운다.
// GenRank가 AI에게 실제로 물은 질문 가운데 내 쓰임새를 골라 표를 다시 세고, 값을 적어 비교한 뒤 직접 선고한다.
import { genrankUrl, priceLinks, WARNING } from './analyze.js';

export const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function hash(text) {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
  return h >>> 0;
}

export const qidOf = (text) => `q${hash(text).toString(36)}`.slice(0, 8);

const pidOf = (id) => String(id).slice(0, 8);

const plain = (text) => String(text).toLowerCase().replace(/[\s\-‑_]+/g, '');

// 이름으로 찾을 수 있는 모든 것. 분야 순위에 있는 곳과 질문 답에 나온 곳을 합친다.
export function catalogOf(data) {
  return data.categories.flatMap((category) => {
    const found = new Map();
    const add = (id, name, entry) => {
      const pid = pidOf(id);
      if (found.has(pid)) return;
      const brand = data.brands[id];
      const shown = brand?.name ?? name;
      if (!shown) return;
      found.set(pid, {
        key: category.key, category, id, pid, name: shown,
        words: [shown, ...(brand?.aliases ?? [])].map(plain),
        slug: brand?.slug ?? null,
        description: brand?.description ?? '',
        official: typeof brand?.officialShare === 'number' ? brand.officialShare : null,
        rank: entry?.rank ?? null, previousRank: entry?.previousRank ?? null,
        asked: (category.questions ?? []).filter((q) => q.picks.some((p) => p.id === id)).length,
      });
    };
    for (const entry of category.brands) add(entry.id, null, entry);
    for (const question of category.questions ?? []) for (const pick of question.picks) add(pick.id, pick.name, null);
    return [...found.values()];
  });
}

const byFame = (a, b) => b.asked - a.asked || (a.rank ?? 999) - (b.rank ?? 999);

// 별칭까지 뒤진다. 앞글자가 맞는 것, AI 답에 자주 나온 것부터.
export function findProducts(catalog, query, { key, exclude, limit = 6 } = {}) {
  const word = plain(query ?? '');
  if (!word) return [];
  const score = (p) => (p.words.some((w) => w.startsWith(word)) ? 0 : p.words.some((w) => w.includes(word)) ? 1 : -1);
  return catalog.filter((p) => (!key || p.key === key) && p !== exclude)
    .map((p) => [score(p), p]).filter(([s]) => s >= 0)
    .sort((a, b) => a[0] - b[0] || byFame(a[1], b[1])).slice(0, limit).map(([, p]) => p);
}

// 같은 질문의 답에 함께 나온 적이 많은 상대부터 권한다.
export function rivalsOf(catalog, product, limit = 4) {
  const together = (other) => (product.category.questions ?? [])
    .filter((q) => q.picks.some((p) => p.id === product.id) && q.picks.some((p) => p.id === other.id)).length;
  return catalog.filter((p) => p.key === product.key && p !== product)
    .map((p) => [together(p), p]).sort((a, b) => b[0] - a[0] || byFame(a[1], b[1])).slice(0, limit).map(([, p]) => p);
}

// 두 후보의 사건 기록: 같은 분야의 질문 가운데 둘 중 하나라도 답에 나온 것.
export function trialOf(catalog, key, aPid, bPid) {
  const find = (pid) => catalog.find((p) => p.key === key && p.pid === pid);
  const [a, b] = [find(aPid), find(bPid)];
  if (!a || !b || a === b) return null;
  const votes = (question, product) => question.picks.find((p) => p.id === product.id)?.count ?? 0;
  const rows = (a.category.questions ?? [])
    .map((question) => ({ qid: qidOf(question.text), question, va: votes(question, a), vb: votes(question, b) }))
    .filter((row) => row.va || row.vb)
    .sort((x, y) => Math.min(y.va, y.vb) - Math.min(x.va, x.vb));
  return { category: a.category, a, b, rows };
}

export function tally(rows, selected) {
  return rows.filter((row) => selected.includes(row.qid)).reduce(
    (sum, row) => ({ n: sum.n + 1, a: sum.a + row.va, b: sum.b + row.vb, max: sum.max + row.question.models }),
    { n: 0, a: 0, b: 0, max: 0 },
  );
}

// 후보가 둘 이상인 질문만 오늘의 사건과 사건 목록이 된다.
export function casesOf(data) {
  return data.categories.flatMap((category) => (category.questions ?? [])
    .filter((question) => question.picks.length > 1)
    .map((question) => ({
      qid: qidOf(question.text), category, question,
      picks: question.picks.map((p) => ({ pid: pidOf(p.id), name: p.name, count: p.count, rank: category.brands.find((e) => e.id === p.id)?.rank ?? 999 }))
        .sort((a, b) => b.count - a.count || a.rank - b.rank),
    })));
}

export const margin = (c) => c.picks[0].count - c.picks[1].count;

// 팽팽한 사건: 1, 2위 표차가 한 표 이하이고 1위가 두 표 이상.
export const isClose = (c) => margin(c) <= 1 && c.picks[0].count > 1;

// 같은 날에는 누구에게나 같은 사건이 걸린다.
export function todayCase(cases, date) {
  const close = cases.filter(isClose);
  const pool = close.length ? close : cases;
  return pool.length ? pool[hash(date) % pool.length] : null;
}

export function findCases(cases, query, limit = 12) {
  const word = plain(query ?? '');
  if (!word) return [];
  const where = (c) => (plain(c.question.text).includes(word) ? 0 : plain(c.category.name).includes(word) ? 1
    : c.picks.some((p) => plain(p.name).includes(word)) ? 2 : -1);
  return cases.map((c) => [where(c), c]).filter(([w]) => w >= 0).sort((a, b) => a[0] - b[0]).slice(0, limit).map(([, c]) => c);
}

// 사건은 주소의 # 뒤에만 담긴다: 분야, 두 후보, 고른 쓰임새, 본 값, 보낸 사람의 판결.
export function encodeTrial({ key, a, b, q, pa, pb, v }) {
  const params = new URLSearchParams({ vs: key, a, b });
  if (q?.length) params.set('q', q.join('.'));
  if (pa) params.set('pa', pa);
  if (pb) params.set('pb', pb);
  if (v) params.set('v', v);
  return params.toString();
}

export const toPrice = (value) => {
  const digits = String(value ?? '').replace(/[,\s원]/g, '');
  return /^[1-9]\d{0,8}$/.test(digits) ? Number(digits) : null;
};

export function decodeTrial(text, catalog) {
  const params = new URLSearchParams(String(text ?? '').replace(/^#/, ''));
  if (!params.get('vs')) return null;
  // 주소는 누구나 바꿀 수 있으므로 모르는 값은 버린다.
  const trial = trialOf(catalog, params.get('vs'), params.get('a'), params.get('b'));
  if (!trial) return null;
  const asked = (params.get('q') ?? '').split('.');
  const known = trial.rows.filter((row) => asked.includes(row.qid)).map((row) => row.qid);
  return {
    trial,
    q: known.length ? known : trial.rows.map((row) => row.qid),
    pa: toPrice(params.get('pa')), pb: toPrice(params.get('pb')),
    sent: [trial.a, trial.b].find((p) => p.pid === params.get('v')) ?? null,
  };
}

export function gapText(pa, pb, a = '후보 가', b = '후보 나') {
  if (!pa || !pb) return '';
  if (pa === pb) return '적은 값은 같아요.';
  return `${pa > pb ? a : b} 쪽이 ${Math.abs(pa - pb).toLocaleString('ko-KR')}원 더 비싸요.`;
}

export function tallyText(sum, a = '후보 가', b = '후보 나') {
  if (!sum.n) return '따질 상황을 하나 이상 고르세요.';
  if (sum.a === sum.b) return `고른 상황 ${sum.n}개에서 ${sum.a}표 대 ${sum.b}표, 동수예요.`;
  return `고른 상황 ${sum.n}개에서는 ${sum.a > sum.b ? a : b} 쪽이 더 추천받아요 (${Math.max(sum.a, sum.b)}표 대 ${Math.min(sum.a, sum.b)}표).`;
}

// 분야 1위가 답에 나왔는데도 다른 곳이 더 많이 추천받은 질문. 표차가 큰 순.
export function upsetsOf(data) {
  return data.categories.flatMap((category) => {
    const top = category.brands.find((b) => b.rank === 1);
    if (!top) return [];
    return (category.questions ?? []).flatMap((question) => {
      const mine = question.picks.find((p) => p.id === top.id);
      const best = [...question.picks].sort((a, b) => b.count - a.count)[0];
      if (!mine?.count || best.id === top.id || best.count <= mine.count) return [];
      const side = (p) => ({ pid: pidOf(p.id), name: p.name, count: p.count });
      return [{ category, question, qid: qidOf(question.text), leader: side(mine), winner: side(best) }];
    });
  }).sort((x, y) => (y.winner.count - y.leader.count) - (x.winner.count - x.leader.count));
}

// 고른 상황의 표가 분야 순위와 반대일 때만 알린다.
export function flipText({ a, b }, sum, where = '고른 상황에서는') {
  if (!sum.n || sum.a === sum.b || a.rank == null || b.rank == null || a.rank === b.rank) return '';
  const [winner, other] = sum.a > sum.b ? [a, b] : [b, a];
  if (winner.rank < other.rank) return '';
  return `순위와 반대: 분야 순위는 ${other.name} ${other.rank}위, ${winner.name} ${winner.rank}위인데 ${where} ${winner.name} 쪽이 더 추천받아요.`;
}

export function parseRecords(text) {
  try {
    const list = JSON.parse(text);
    if (!Array.isArray(list)) return [];
    return list.filter((r) => r && ['cat', 'a', 'b', 'v', 'name'].every((k) => typeof r[k] === 'string') && Array.isArray(r.q)).slice(0, 100);
  } catch {
    return [];
  }
}

// 판결한 뒤 새 측정에서, 따졌던 상황의 표가 달라진 사건.
export function retrials(records, catalog, week) {
  return records.map((record) => {
    const trial = trialOf(catalog, record.cat, record.a, record.b);
    if (!trial || !week || !(record.week < week)) return null;
    const now = tally(trial.rows, record.q);
    return now.a === record.na && now.b === record.nb ? null : { record, trial, na: now.a, nb: now.b };
  }).filter(Boolean);
}

export function verdictText(trial, choice, url) {
  return `[판결] ${trial.a.name} vs ${trial.b.name}\n나는 ${choice.name}.\n네가 판사라면?\n${url}`;
}

export function retrialReminder(url, title, now = new Date()) {
  const next = new Date(now);
  next.setDate(next.getDate() + (((8 - next.getDay()) % 7) || 7));
  const day = `${next.getFullYear()}${String(next.getMonth() + 1).padStart(2, '0')}${String(next.getDate()).padStart(2, '0')}`;
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ai-receipt//KO', 'BEGIN:VEVENT',
    `UID:retrial-${day}@ai-receipt`, `DTSTAMP:${stamp}`, `DTSTART:${day}T090000`, 'DURATION:PT5M',
    `SUMMARY:재심: ${title.replace(/[,;\\]/g, ' ')}`, `DESCRIPTION:${url}`, `URL:${url}`,
    'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
}

const measuredText = (data) => (data.demo ? '예시 데이터' : `${data.weekStart ? `${data.weekStart} 주 측정 · ` : ''}출처: GenRank.com`);

export function docketStats(cases) {
  return { total: cases.length, close: cases.filter((c) => margin(c) <= 1).length, unanimous: cases.filter((c) => c.picks[0].count === c.question.models).length };
}

export function statsText({ total, close, unanimous }) {
  return `이번 주 질문 ${total}개 중 ${close}개는 1, 2위 표차가 한 표 이하예요. AI 전원이 1위에 동의한 질문은 ${unanimous}개뿐이에요.`;
}

export function flipsHtml(data) {
  const all = upsetsOf(data);
  if (!all.length) return '';
  const source = (u) => (data.demo ? '' : ` · <a href="${esc(genrankUrl('q', u.question.slug))}" target="_blank" rel="noopener">GenRank</a>`);
  const rows = all.slice(0, 4).map((u) => `<li><a href="q/${esc(u.question.slug)}/">“${esc(u.question.text)}”</a><span>${esc(u.winner.name)} ${u.winner.count}표 · 분야 1위 ${esc(u.leader.name)} ${u.leader.count}표${source(u)}</span></li>`).join('');
  return `<section class="all-cases"><h2>분야 1위가 밀린 질문 ${all.length}개</h2><ul>${rows}</ul><p class="fine">${esc(measuredText(data))}</p></section>`;
}

// 첫 HTML에도 같은 내용이 들어가도록 문자열로 만든다. 모든 값은 이스케이프한다.
export function homeHtml(data) {
  const cases = casesOf(data);
  if (!cases.length) return '';
  const link = (url, label) => (data.demo ? esc(label) : `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(label)}</a>`);
  const groups = data.categories.map((category) => {
    const own = cases.filter((c) => c.category === category);
    if (!own.length) return '';
    const rows = own.map((c) => `<li><a href="q/${esc(c.question.slug)}/">${esc(c.question.text)}</a><span>${esc(c.picks[0].name)} ${c.picks[0].count}표 : ${esc(c.picks[1].name)} ${c.picks[1].count}표 · ${link(genrankUrl('q', c.question.slug), 'GenRank')}</span></li>`).join('');
    return `<details><summary>${esc(category.name)} <small>${own.length}건</small></summary><ul>${rows}</ul></details>`;
  }).join('');
  return `<h2>전체 사건 목록</h2><p class="fine">${esc(statsText(docketStats(cases)))}</p>${groups}<p class="fine">${esc(measuredText(data))} · 표는 그 후보를 추천한 AI 수예요</p>`;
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

function input(type, placeholder, label, value = '') {
  const node = el('input');
  node.type = type;
  node.placeholder = placeholder;
  node.value = value;
  node.setAttribute('aria-label', label);
  return node;
}

function download(blob, name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

// 저장소를 막아 둔 브라우저에서도 재판은 되게 한다.
const store = {
  get() {
    try { return localStorage.getItem('court:records'); } catch { return null; }
  },
  set(list) {
    try { localStorage.setItem('court:records', JSON.stringify(list)); } catch { /* 이번 방문 동안만 */ }
  },
};

// 의사봉 두 번. 누른 뒤에만 울리므로 자동 재생 제한에 걸리지 않는다.
function gavel() {
  navigator.vibrate?.([60, 90, 60]);
  try {
    const audio = new (window.AudioContext || window.webkitAudioContext)();
    for (const at of [0, 0.22]) {
      const tone = audio.createOscillator();
      const volume = audio.createGain();
      tone.type = 'triangle';
      tone.frequency.setValueAtTime(190, audio.currentTime + at);
      tone.frequency.exponentialRampToValueAtTime(60, audio.currentTime + at + 0.12);
      volume.gain.setValueAtTime(0.5, audio.currentTime + at);
      volume.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + at + 0.16);
      tone.connect(volume).connect(audio.destination);
      tone.start(audio.currentTime + at);
      tone.stop(audio.currentTime + at + 0.18);
    }
    setTimeout(() => audio.close(), 700);
  } catch { /* 소리를 못 내는 기기에서는 도장만 찍는다 */ }
}

const REASONS = ['내 쓰임새에 맞아서', '설명이 마음에 들어서', '값을 보고', '원래 이걸 원해서'];

function drawVerdict(data, trial, choice, sum, gap, reason) {
  const other = choice === trial.a ? trial.b : trial.a;
  const canvas = document.createElement('canvas');
  canvas.width = 1080;
  canvas.height = 1350;
  const x = canvas.getContext('2d');
  x.fillStyle = '#efe6d2';
  x.fillRect(0, 0, 1080, 1350);
  x.strokeStyle = '#1b1612';
  x.lineWidth = 6;
  x.strokeRect(40, 40, 1000, 1270);
  x.lineWidth = 2;
  x.strokeRect(58, 58, 964, 1234);
  const text = (value, y, size, color = '#1b1612', weight = 800) => {
    x.font = `${weight} ${size}px "Nanum Myeongjo", "Batang", serif`;
    x.fillStyle = color;
    x.textAlign = 'center';
    x.fillText(value, 540, y, 900);
  };
  text('판 결 문', 190, 84);
  text(`${trial.a.name}  vs  ${trial.b.name}`, 300, 38, '#5a4d40', 400);
  text('주문', 440, 40, '#8d2018');
  text(choice.name, 540, 62);
  text('이것으로 정한다.', 630, 40);
  const [mine, theirs] = choice === trial.a ? [sum.a, sum.b] : [sum.b, sum.a];
  text(`따진 상황 ${sum.n}개 · AI 추천 ${mine}표 대 ${theirs}표`, 760, 40);
  text(`상대 후보: ${other.name}`, 830, 34, '#5a4d40', 400);
  if (gap) text(gap, 895, 34, '#5a4d40', 400);
  if (reason) text(`이유: ${reason}`, 960, 36, '#5a4d40', 400);
  x.save();
  x.translate(830, 1070);
  x.rotate(-0.22);
  x.strokeStyle = '#b3261e';
  x.lineWidth = 9;
  x.strokeRect(-120, -70, 240, 140);
  x.font = '800 70px "Batang", serif';
  x.fillStyle = '#b3261e';
  x.textAlign = 'center';
  x.fillText('선고', 0, 25);
  x.restore();
  text(measuredText(data), 1200, 28, '#5a4d40', 400);
  text('결제 전에 공식 정보를 확인하세요.', 1250, 28, '#5a4d40', 400);
  return canvas;
}

export function renderCourt({ intro, app, list }, data) {
  const cases = casesOf(data);
  const catalog = catalogOf(data);
  if (!cases.length) {
    app.replaceChildren(el('p', '지금은 재판할 사건이 없어요. 다음 측정 뒤에 다시 와 주세요.', 'banner'));
    return;
  }
  // 배포본은 첫 HTML에 이미 들어 있다. 값은 homeHtml에서 모두 이스케이프한다.
  if (!list.firstElementChild) list.innerHTML = homeHtml(data);
  const home = () => `${location.origin}${location.pathname}`;
  const today = todayCase(cases, new Date().toLocaleDateString('sv'));
  const finding = intro.querySelector('#finding');
  if (finding) finding.textContent = statsText(docketStats(cases));

  function go(value) {
    history.pushState(null, '', value ? `#${value}` : location.pathname);
    route();
    scrollTo(0, 0);
  }
  const openCase = (c) => go(encodeTrial({ key: c.category.key, a: c.picks[0].pid, b: c.picks[1].pid, q: [c.qid] }));

  function row(title, note, onClick) {
    const node = button('', 'docket-row', onClick);
    node.append(el('b', title), el('span', note));
    const li = el('li');
    li.append(node);
    return li;
  }
  const caseRow = (c) => row(c.question.text, `${c.picks[0].name} ${c.picks[0].count} : ${c.picks[1].count} ${c.picks[1].name}`, () => openCase(c));
  const recordRow = (r, note) => row(`${r.name} 선고`, note, () => go(encodeTrial({ key: r.cat, a: r.a, b: r.b, q: r.q, pa: r.pa, pb: r.pb })));

  // 고민 중인 두 개를 이름으로 올리는 칸.
  function duelBox() {
    const box = el('section', '', 'duelbox');
    let first = null;

    function draw() {
      const search = input('search', first ? '후보 나: 비교할 것' : '후보 가: 예) 에어팟 프로 3', first ? '두 번째 후보' : '첫 번째 후보');
      const results = el('ul', '', 'suggest');
      const choose = (product) => {
        if (!first) {
          first = product;
          draw();
          box.querySelector('input').focus();
        } else go(encodeTrial({ key: product.key, a: first.pid, b: product.pid }));
      };
      const option = (p) => row(p.name, p.category.name, () => choose(p));
      search.addEventListener('input', () => {
        const value = search.value.trim();
        const matches = findProducts(catalog, value, first ? { key: first.key, exclude: first } : {});
        results.replaceChildren(...matches.map(option));
        if (value && !matches.length) {
          const li = el('li', first ? `${first.category.name} 측정에 없는 이름이에요. ` : 'GenRank 측정에 없는 이름이에요. ', 'fine');
          li.append(outLink('네이버에서 찾아보기', `https://search.naver.com/search.naver?query=${encodeURIComponent(value)}`));
          results.append(li);
        }
      });
      const nodes = [el('h2', '고민 중인 두 개를 올리세요')];
      if (first) {
        const chosen = el('p', '후보 가 ', 'picked');
        chosen.append(el('b', first.name), button('바꾸기', 'chip', () => {
          first = null;
          draw();
        }));
        nodes.push(chosen, search, results, el('p', 'AI 답에 함께 나온 상대', 'kicker'));
        const rivals = el('div', '', 'chips');
        rivals.append(...rivalsOf(catalog, first).map((p) => button(p.name, 'chip', () => choose(p))));
        nodes.push(rivals);
      } else nodes.push(search, results);
      box.replaceChildren(...nodes);
    }

    draw();
    return box;
  }

  function showHome() {
    intro.hidden = false;
    list.hidden = false;
    const records = parseRecords(store.get());
    const nodes = [];

    const again = retrials(records, catalog, data.weekStart);
    if (again.length) {
      const box = el('section', '', 'retrial');
      const rows = el('ul', '', 'docket');
      rows.append(...again.map((r) => recordRow(r.record, `재심: AI 추천 표가 ${r.record.na}:${r.record.nb}에서 ${r.na}:${r.nb}로 바뀌었어요`)));
      box.append(el('h2', `다시 볼 사건 ${again.length}건`), rows);
      nodes.push(box);
    }
    nodes.push(duelBox());

    const hero = el('section', '', 'today');
    const versus = el('p', '', 'versus');
    versus.append(el('span', today.picks[0].name), el('i', 'VS'), el('span', today.picks[1].name));
    hero.append(
      el('p', '오늘의 사건', 'kicker'),
      el('h2', `“${today.question.text}”`),
      versus,
      el('p', `AI 추천 ${today.picks[0].count} : ${today.picks[1].count} · ${isClose(today) ? '팽팽해요' : '한쪽이 앞서요'}`, 'fine'),
      button('재판 열기', 'gavel', () => openCase(today)),
    );
    nodes.push(hero);

    const upsets = upsetsOf(data);
    if (upsets.length) {
      const box = el('section', '', 'flips');
      const rows = el('ul', '', 'docket');
      const flipRow = (u) => {
        const li = row(u.question.text, `${u.winner.name} ${u.winner.count}표 · 분야 1위 ${u.leader.name} ${u.leader.count}표`,
          () => go(encodeTrial({ key: u.category.key, a: u.leader.pid, b: u.winner.pid, q: [u.qid] })));
        if (!data.demo) li.append(outLink('GenRank에서 보기', genrankUrl('q', u.question.slug), 'origin'));
        return li;
      };
      rows.append(...upsets.slice(0, 3).map(flipRow));
      box.append(el('h2', `분야 1위가 밀린 질문 ${upsets.length}개`), el('p', '순위 1위가 내 상황에서도 1위는 아닐 수 있어요. 눌러서 붙여 보세요.', 'fine'), rows);
      if (upsets.length > 3) {
        const more = button(`${upsets.length - 3}개 더 보기`, 'plain', () => {
          rows.append(...upsets.slice(3).map(flipRow));
          more.remove();
        });
        box.append(more);
      }
      nodes.push(box);
    }

    const finder = el('section', '', 'finder');
    const search = input('search', '이름을 모를 때: 이어폰, 의자, 선크림…', '상황으로 사건 찾기');
    const found = el('ul', '', 'docket');
    const chips = el('div', '', 'chips');
    let picked = null;
    function results() {
      const value = search.value.trim();
      const matches = value ? findCases(cases, value) : picked ? cases.filter((c) => c.category.key === picked) : [];
      found.replaceChildren(...matches.map(caseRow));
      if (value && !matches.length) found.append(el('li', '맞는 사건이 없어요. 아래 분야를 눌러 보세요.', 'fine'));
    }
    search.addEventListener('input', results);
    chips.append(...data.categories.filter((c) => cases.some((x) => x.category === c)).map((c) => {
      const chip = button(c.name, 'chip', () => {
        picked = c.key;
        search.value = '';
        chips.querySelectorAll('button').forEach((n) => n.setAttribute('aria-pressed', n === chip));
        results();
        found.scrollIntoView({ block: 'nearest' });
      });
      chip.setAttribute('aria-pressed', 'false');
      return chip;
    }));
    finder.append(el('h2', '상황으로 찾기'), search, found, chips);
    nodes.push(finder);

    if (records.length) {
      const mine = el('section', '', 'mine');
      const rows = el('ul', '', 'docket');
      rows.append(...records.slice(0, 8).map((r) => {
        const trial = trialOf(catalog, r.cat, r.a, r.b);
        const price = r.v === r.a ? r.pa : r.pb;
        return trial ? recordRow(r, `${trial.a.name} vs ${trial.b.name}${price ? ` · 본 값 ${price.toLocaleString('ko-KR')}원` : ''}`) : null;
      }).filter(Boolean));
      mine.append(el('h2', `내 판결 기록 ${records.length}건`), rows);
      nodes.push(mine);
    }
    nodes.push(el('p', measuredText(data), 'fine'));
    app.replaceChildren(...nodes);
  }

  function showCase(state) {
    intro.hidden = true;
    list.hidden = true;
    const { trial, sent } = state;
    const { category, a, b, rows } = trial;
    const selected = new Set(state.q);
    const price = { pa: state.pa, pb: state.pb };
    const current = (v) => ({ key: category.key, a: a.pid, b: b.pid, q: [...selected], pa: price.pa, pb: price.pb, v });
    const sum = () => tally(rows, [...selected]);
    const source = rows[0]?.question;
    const nameNode = (c) => {
      const url = c.slug ? genrankUrl('e', c.slug) : genrankUrl('c', category.key);
      return data.demo ? el('b', c.name) : outLink(c.name, url);
    };
    const exhibit = (no, title, ...body) => {
      const node = el('section', '', 'exhibit');
      const head = el('h3');
      head.append(el('em', `증거 ${no}호`), ` ${title}`);
      node.append(head, ...body);
      return node;
    };

    const head = el('header', '', 'case-head');
    const measured = el('p', measuredText(data), 'fine');
    if (!data.demo) measured.append(' · ', outLink('분야 순위', genrankUrl('c', category.key)));
    head.append(el('p', `사건 · ${category.name}`, 'kicker'), el('h2', `${a.name} vs ${b.name}`), measured);

    // 후보 카드: 무엇인지, 지금 얼마인지
    const parties = el('div', '', 'two');
    parties.append(...[[a, 'pa', '후보 가'], [b, 'pb', '후보 나']].map(([c, field, label], i) => {
      const side = el('div', '', i ? 'side b' : 'side a');
      const name = el('p', '', 'party');
      name.append(nameNode(c));
      const rank = c.rank == null ? '' : `분야 ${c.previousRank && c.previousRank !== c.rank ? `${c.previousRank}위 → ` : ''}${c.rank}위`;
      const shops = el('p', '', 'shops');
      shops.append(...priceLinks(category.key, c.name).slice(0, 2).map((l) => outLink(l.label.replace(' 가격비교', ' 최저가'), l.url)));
      const box = input('text', '본 가격(원)', `${label} 가격`, price[field] ? price[field].toLocaleString('ko-KR') : '');
      box.inputMode = 'numeric';
      box.addEventListener('input', () => {
        price[field] = toPrice(box.value);
        update();
      });
      box.addEventListener('change', () => {
        if (price[field]) box.value = price[field].toLocaleString('ko-KR');
      });
      side.append(el('p', label, 'tag'), name, el('p', rank, 'fine'), el('p', c.description || 'GenRank에 설명이 아직 없어요.', 'statement'), shops, box);
      return side;
    }));

    const others = el('details', '', 'swap');
    others.append(el('summary', '상대 바꾸기'));
    others.append(...rivalsOf(catalog, a, 6).filter((p) => p !== b).map((p) => button(`${p.name}와(과) 붙이기`, 'chip', () => go(encodeTrial({ key: category.key, a: a.pid, b: p.pid, pa: price.pa })))));

    // 내 쓰임새를 고르면 표를 다시 센다.
    const situations = el('ul', '', 'situations');
    situations.append(...rows.map((r) => {
      const li = el('li');
      const label = el('label');
      const check = el('input');
      check.type = 'checkbox';
      check.checked = selected.has(r.qid);
      check.addEventListener('change', () => {
        if (check.checked) selected.add(r.qid);
        else selected.delete(r.qid);
        update();
      });
      const votes = el('span', '', 'votes');
      votes.append(el('i', `가 ${r.va}`, r.va > r.vb ? 'win' : ''), el('i', `나 ${r.vb}`, r.vb > r.va ? 'win b' : ''));
      label.append(check, el('span', r.question.text, 'asked'), votes);
      li.append(label);
      if (!data.demo) li.append(outLink('원본', genrankUrl('q', r.question.slug), 'origin'));
      return li;
    }));
    if (!rows.length) situations.append(el('li', '두 후보가 답에 나온 질문이 아직 없어요. 순위와 설명, 값으로 판단하세요.', 'fine'));

    const result = el('div', '', 'tally');
    result.setAttribute('aria-live', 'polite');
    const witnesses = el('p', '', 'witness');

    const bench = el('section', '', 'bench');
    const note = el('p', '', 'fine');
    note.setAttribute('role', 'status');
    let decided = false;

    function update() {
      const s = sum();
      const bar = el('p', '', 'scale');
      bar.setAttribute('aria-hidden', 'true');
      const left = el('i');
      left.style.flexGrow = String(s.a);
      const right = el('i', '', 'b');
      right.style.flexGrow = String(s.b);
      bar.append(left, right);
      const flip = flipText(trial, s);
      result.replaceChildren(el('p', rows.length ? tallyText(s, a.name, b.name) : '', 'sum'), bar, ...(flip ? [el('p', flip, 'flip')] : []), el('p', gapText(price.pa, price.pb, a.name, b.name), 'gap'));

      const sites = [...new Set(rows.filter((r) => selected.has(r.qid)).flatMap((r) => r.question.sites ?? []))].filter((x) => /^[a-z0-9.-]+$/i.test(x)).slice(0, 6);
      witnesses.replaceChildren(...(sites.length ? sites.flatMap((x, i) => [i ? ' · ' : '', data.demo ? x : outLink(x, `https://${x}`)]) : ['기록된 참고 사이트가 없어요.']));

      history.replaceState(null, '', `#${encodeTrial(current(sent?.pid))}`);
      if (decided) openBench();
    }

    function defer() {
      const url = `${home()}#${encodeTrial(current())}`;
      download(new Blob([retrialReminder(url, `${a.name} vs ${b.name}`)], { type: 'text/calendar' }), 'retrial.ics');
      note.textContent = '다음 주 월요일 재심 일정 파일을 받았어요. 캘린더에 넣어 두세요.';
    }

    function openBench() {
      decided = false;
      const choose = el('div', '', 'choose');
      choose.append(
        button(`가: ${a.name}`, 'rule a', () => decide(a)),
        button(`나: ${b.name}`, 'rule b', () => decide(b)),
        button('선고 유예 (다음 주에 다시)', 'plain', defer),
      );
      bench.replaceChildren(el('h3', '판사는 당신입니다'), el('p', sent ? '보낸 사람의 판결은 당신이 선고한 뒤에 열립니다.' : 'AI는 표만 던져요. 고르는 건 당신이에요.', 'fine'), choose);
    }

    function decide(choice) {
      decided = true;
      const s = sum();
      const gap = gapText(price.pa, price.pb, a.name, b.name);
      let reason = '';
      const record = { cat: category.key, a: a.pid, b: b.pid, v: choice.pid, name: choice.name, q: [...selected], na: s.a, nb: s.b, pa: price.pa, pb: price.pb, week: data.weekStart ?? '' };
      store.set([record, ...parseRecords(store.get()).filter((r) => !(r.cat === record.cat && [r.a, r.b].sort().join() === [a.pid, b.pid].sort().join()))]);
      gavel();

      const url = `${home()}#${encodeTrial(current(choice.pid))}`;
      const [mine, theirs] = choice === a ? [s.a, s.b] : [s.b, s.a];
      const ruling = el('article', '', 'ruling');
      ruling.append(
        el('h3', '판 결 문'),
        el('p', '선고', 'seal'),
        el('p', '주문', 'kicker'),
        el('p', `${choice.name}, 이것으로 정한다.`, 'order'),
        el('p', s.n ? `따진 상황 ${s.n}개 · AI 추천 ${mine}표 대 ${theirs}표 · ${mine > theirs ? 'AI 다수와 같은 판결' : mine < theirs ? 'AI 소수 쪽을 고른 판결' : 'AI 동수에서 내린 판결'}` : '표 없이 직접 내린 판결', 'fine'),
      );
      if (gap) ruling.append(el('p', gap, 'fine'));
      if (sent) ruling.append(el('p', sent === choice ? `보낸 사람도 ${sent.name}. 만장일치예요.` : `보낸 사람은 ${sent.name}. 의견이 갈렸어요. 항소할 만해요.`, 'compare'));

      const reasons = el('div', '', 'reasons');
      reasons.append(...REASONS.map((text) => {
        const chip = button(text, 'chip', () => {
          reason = text;
          reasons.querySelectorAll('button').forEach((n) => n.setAttribute('aria-pressed', n === chip));
        });
        chip.setAttribute('aria-pressed', 'false');
        return chip;
      }));
      ruling.append(el('p', '판결 이유', 'kicker'), reasons, el('p', `AI가 더 많이 추천했다고 더 좋은 물건이라는 뜻은 아니에요. ${WARNING}`, 'fine'));

      const buy = el('div', '', 'buy');
      buy.append(...priceLinks(category.key, choice.name).map((l) => outLink(l.label, l.url)));

      async function send() {
        const value = verdictText(trial, choice, url);
        try {
          if (navigator.share) await navigator.share({ text: value });
          else {
            await navigator.clipboard.writeText(value);
            note.textContent = '복사했어요. 친구에게 붙여넣어 보내세요.';
          }
        } catch (error) {
          if (error.name !== 'AbortError') note.textContent = value;
        }
      }

      bench.replaceChildren(
        ruling,
        el('h3', '판결 집행: 어디서 살까'),
        buy,
        button('친구에게 보내 의견 묻기', 'gavel', send),
        button('판결문 그림으로 저장', 'plain', () => drawVerdict(data, trial, choice, s, gap, reason).toBlob((blob) => download(blob, 'verdict.png'))),
        button('다음 주 재심 일정 넣기', 'plain', defer),
        button('다른 사건 재판하기', 'plain', () => go('')),
      );
      ruling.scrollIntoView({ block: 'start' });
    }

    openBench();
    app.replaceChildren(
      button('← 법정 입구', 'plain back', () => go('')),
      head, parties, others,
      exhibit(1, '어떤 때 누가 더 추천받나', el('p', source ? '나한테 해당하는 상황만 체크하세요. 숫자는 AI 6개 중 추천한 수예요.' : '', 'fine'), situations, result),
      exhibit(2, 'AI가 읽은 곳', witnesses),
      bench, note,
    );
    update();
  }

  function route() {
    const state = decodeTrial(location.hash, catalog);
    if (state) showCase(state);
    else showHome();
  }

  addEventListener('popstate', route);
  addEventListener('hashchange', route);
  route();
}
