// 회차 길이로 시각과 날짜를 셈한다. 화면(app.js)과 정적 페이지(scripts/pages.mjs)가 함께 쓴다.
export const DAY = 1440;
export const NIGHT = 480; // "하룻밤"은 8시간으로 잡는다.
export const CHUNK = 24; // 한 화면에 켜 둘 창문 수

export const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const sum = (list) => list.reduce((a, b) => a + b, 0);
export const genrankUrl = (type, id) => `https://www.genrank.com/ko-kr/${type}/${encodeURIComponent(id)}`;
export const plain = (text) => String(text).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

export function clock(minutes) {
  const m = ((Math.round(minutes) % DAY) + DAY) % DAY;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

export function span(minutes) {
  const m = Math.round(Math.abs(minutes));
  const [h, r] = [Math.floor(m / 60), m % 60];
  return [h ? `${h}시간` : '', r || !h ? `${r}분` : ''].filter(Boolean).join(' ');
}

export const readClock = (text) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(text ?? '') ? Number(text.slice(0, 2)) * 60 + Number(text.slice(3)) : null);

// 저녁부터 새벽까지는 지금, 낮에는 오늘 밤 11시에 시작한다고 본다.
export const startAt = (now) => (now.getHours() >= 18 || now.getHours() < 5 ? now.getHours() * 60 + now.getMinutes() : 23 * 60);

export const seasonOf = (show, n) => show.seasons.find((s) => s.n === n) ?? show.seasons[0];
export const seasonName = (n) => (n > 1900 ? `${n}년` : `시즌 ${n}`);
export const seasonTotal = (show, n) => sum(seasonOf(show, n).minutes);

// 몇 화부터 몇 편을 보면 몇 시에 끝나고, 일어날 때까지 얼마나 남는가.
export function tonight({ minutes, from, count, start, wake, cut }) {
  const seen = minutes.slice(from, from + count).map((m) => cut ?? m);
  const end = start + sum(seen);
  const up = wake + (wake <= start % DAY ? DAY : 0) + Math.floor(start / DAY) * DAY;
  return { end, watched: sum(seen), left: up - end };
}

export function finish({ minutes, from, pace, today }) {
  const rest = minutes.length - from;
  const days = Math.ceil(rest / pace);
  const date = new Date(today);
  date.setDate(date.getDate() + Math.max(0, days - 1));
  return { rest, days, date };
}

export const dateText = (date) => `${date.getMonth() + 1}월 ${date.getDate()}일(${'일월화수목금토'[date.getDay()]})`;

// 일요일까지 끝내려면 하루에 몇 편인가. 일요일이면 오늘 하루다.
export function paceForSunday(rest, today) {
  const days = ((7 - today.getDay()) % 7) + 1;
  return { days, pace: Math.ceil(rest / days) };
}

export const questionsOf = (data) => data.categories.flatMap((category) => category.questions.map((question) => ({ ...question, category })));
export const askedFor = (data, id) => questionsOf(data).flatMap((q) => {
  const pick = q.picks.find((p) => p.id === id);
  return pick ? [{ ...q, count: pick.count }] : [];
}).sort((a, b) => b.count / b.models - a.count / a.models);

export const FILTERS = [
  { key: 'all', label: '전부', fits: () => true },
  { key: 'night', label: '오늘 밤 안에 끝', fits: (total, room) => total <= room },
  { key: 'weekend', label: '주말 이틀이면 끝', fits: (total) => total <= 16 * 60 },
];

export function findShows(data, query, limit = 8) {
  const word = plain(query);
  if (!word) return [];
  return Object.values(data.shows).filter((s) => [s.name, ...s.also].some((n) => plain(n).includes(word)))
    .sort((a, b) => plain(b.name).startsWith(word) - plain(a.name).startsWith(word) || a.name.length - b.name.length).slice(0, limit);
}

// "밤새 정주행할" 질문의 답이 정말 하룻밤에 끝나는지 센다. 시즌이 여럿이면 가장 짧게 봐 첫 시즌만 잰다.
export function bingeFact(data) {
  const all = questionsOf(data);
  const question = all.find((q) => /밤새/.test(q.text)) ?? all.find((q) => /정주행|몰아/.test(q.text));
  if (!question) return null;
  const totals = question.picks.map((p) => ({ show: data.shows[p.id], total: seasonTotal(data.shows[p.id]) }));
  return {
    question, asked: totals.length,
    done: totals.filter((t) => t.total <= NIGHT).length,
    longest: totals.reduce((a, b) => (b.total > a.total ? b : a)),
    answers: sum(all.map((q) => q.models)), told: sum(all.map((q) => q.told)),
  };
}

export function factText(fact) {
  return fact ? `AI에게 “${fact.question.text}”라고 물어 나온 ${fact.asked}편 중 ${fact.asked - fact.done}편은, 하룻밤 8시간으로는 다 못 봐요.` : '';
}

export const measured = (data) => (data.demo ? '예시 데이터' : `${data.weekStart} 주 측정 · 출처: GenRank.com`);

// 주소의 값은 누구나 바꿀 수 있으므로 모르는 것은 버린다.
export function readHash(text, data) {
  const params = new URLSearchParams(String(text ?? '').replace(/^#/, ''));
  const show = data.shows[params.get('d')];
  if (!show) return null;
  const n = Number(params.get('s'));
  const pace = Number(params.get('p'));
  return { show, season: seasonOf(show, n).n, pace: Number.isInteger(pace) && pace > 0 && pace < 9 ? pace : null, friend: params.get('w') === '1' };
}

export function bedtime({ show, season, to, end, now = new Date(), url }) {
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  day.setMinutes(end);
  const two = (n) => String(n).padStart(2, '0');
  const at = `${day.getFullYear()}${two(day.getMonth() + 1)}${two(day.getDate())}T${two(day.getHours())}${two(day.getMinutes())}00`;
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//one-more//KO', 'BEGIN:VEVENT',
    `UID:${at}-${show.id}@one-more`, `DTSTAMP:${now.toISOString().replace(/[-:]|\.\d+/g, '')}`, `DTSTART:${at}`, 'DURATION:PT5M',
    `SUMMARY:${show.name.replace(/[,;\\]/g, '\\$&')} ${seasonName(season)} ${to}화 끝. 이제 끄기로 했어요`, `URL:${url}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:이제 끄기로 했어요', 'TRIGGER:PT0M', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
}

// 첫 HTML에도 내용이 보이게 문자열로 만든다. 모든 값은 이스케이프한다.
export function homeHtml(data) {
  const row = (q) => {
    const names = q.picks.slice(0, 3).map((p) => `${data.shows[p.id].name} ${span(seasonTotal(data.shows[p.id]))}`).join(', ');
    return `<li><a href="q/${esc(q.slug)}/">${esc(q.text)}</a><span>${esc(names)} · ${data.demo ? '예시' : `<a href="${esc(genrankUrl('q', q.slug))}" target="_blank" rel="noopener">GenRank</a>`}</span></li>`;
  };
  return `<h2>질문마다 전부 재 두었어요</h2>${data.categories.map((c) => `<details><summary><b>${esc(c.name)}</b> 질문 ${c.questions.length}개</summary><ul>${c.questions.map(row).join('')}</ul></details>`).join('')}<p class="fine">${esc(measured(data))} · 시간은 첫 시즌 기준</p>`;
}
