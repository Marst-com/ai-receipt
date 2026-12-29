// "AI 6곳은 뭘 골랐을까?" 맞히기와, 질문 데이터를 세어 찾은 발견.
// 계산(findings, quizRounds, weeklyReminder)은 화면 없이 테스트한다.
import { genrankUrl, priceLinks } from './analyze.js';
import { linkList } from './browse.js';

// 같은 주에는 누구에게나 같은 문제가 같은 순서로 나오도록 글자로 순서를 정한다.
function order(text) {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
  return h >>> 0;
}

const questionsOf = (data) => data.categories.flatMap((category) =>
  (category.questions ?? []).filter((q) => q.picks.length && q.models > 1).map((q) => ({ ...q, category: category.name, key: category.key })));

// split: 어떤 이름도 AI 절반을 넘기지 못한 질문. weak: 분야 1위인데 AI 절반 이하만 자주 추천하는 분야.
export function findings(data) {
  const questions = questionsOf(data);
  const split = questions.filter((q) => q.picks[0].count * 2 <= q.models);
  const weak = data.categories.flatMap((c) => {
    const top = c.brands.find((b) => b.rank === 1);
    return top && top.agree != null && top.agree * 2 <= c.models
      ? [{ key: c.key, category: c.name, id: top.id, agree: top.agree, models: c.models }]
      : [];
  });
  return { total: questions.length, split, categories: data.categories.length, weak };
}

// 1등이 하나로 정해지는 질문만 문제로 낸다. 분야마다 한 문제.
// first: 친구가 보낸 주소(?quiz=)의 문제. 맨 앞에 낸다.
export function quizRounds(data, count = 5, first = null) {
  const key = (q) => (q.slug === first ? -1 : order(`${data.weekStart ?? ''}|${q.slug}`));
  const used = new Set();
  return questionsOf(data)
    .filter((q) => q.picks.length >= 3 && q.picks[0].count > q.picks[1].count)
    .sort((a, b) => key(a) - key(b))
    .filter((q) => !used.has(q.category) && used.add(q.category))
    .slice(0, count)
    .map((q) => ({
      slug: q.slug,
      text: q.text,
      category: q.category,
      key: q.key,
      models: q.models,
      top: q.picks[0].id,
      options: q.picks.slice(0, 4).sort((a, b) => order(q.slug + a.id) - order(q.slug + b.id)),
    }));
}

// 친구에게 보내는 글. 맞힌 문제는 ●, 아닌 문제는 ○라서 답은 드러나지 않는다.
export function shareText(models, results, url) {
  const score = results.filter((r) => r.hit).length;
  return `AI ${models}개가 가장 많이 추천한 건? ${results.map((r) => (r.hit ? '●' : '○')).join('')} ${results.length}문제 중 ${score}개\n${url}`;
}

// 결과를 영수증 그림으로 그린다.
function drawResult(results, week) {
  const canvas = document.createElement('canvas');
  const W = 720;
  canvas.width = W;
  canvas.height = 260 + results.length * 130;
  const ctx = canvas.getContext('2d');
  const text = (content, x, y, size, { bold, color = '#1c1b19', align = 'left', max = W - 80 } = {}) => {
    ctx.font = `${bold ? '800 ' : ''}${size}px system-ui, "Malgun Gothic", sans-serif`;
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.fillText(content, x, y, max);
  };
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, canvas.height);
  text('AI 맞히기 영수증', W / 2, 70, 40, { bold: true, align: 'center' });
  text(`${results.length}문제 중 ${results.filter((r) => r.hit).length}개를 맞혔어요`, W / 2, 118, 28, { align: 'center' });
  results.forEach((r, i) => {
    const y = 160 + i * 130;
    ctx.fillStyle = '#8a867d';
    for (let x = 40; x < W - 40; x += 16) ctx.fillRect(x, y, 8, 2);
    text(r.category, 40, y + 38, 22, { color: '#5f5b53' });
    text(r.hit ? '●' : '○', W - 40, y + 38, 28, { color: '#c8321e', align: 'right' });
    text(`내 선택  ${r.mine}`, 40, y + 74, 26);
    text(`AI 추천 1등  ${r.top} (AI ${r.count}개)`, 40, y + 108, 26, { bold: true });
  });
  text(`${week ? `${week} 주 측정 · ` : ''}출처: GenRank.com`, W / 2, canvas.height - 36, 22, { color: '#5f5b53', align: 'center' });
  return canvas;
}

// 매주 월요일 아침에 반복되는 일정 파일. 서버에 아무것도 남기지 않는 알림이다.
export function weeklyReminder(url, now = new Date(), summary = 'AI 퀴즈 이번 주 새 문제') {
  const next = new Date(now);
  next.setDate(next.getDate() + (((8 - next.getDay()) % 7) || 7));
  const day = `${next.getFullYear()}${String(next.getMonth() + 1).padStart(2, '0')}${String(next.getDate()).padStart(2, '0')}`;
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ai-receipt//KO', 'BEGIN:VEVENT',
    `UID:weekly-${summary.length}-${url.length}@ai-receipt`, `DTSTAMP:${stamp}`, `DTSTART:${day}T090000`, 'DURATION:PT5M',
    'RRULE:FREQ=WEEKLY;BYDAY=MO', `SUMMARY:${summary}`, `DESCRIPTION:${url}`, `URL:${url}`,
    'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
}

function el(tag, content = '', className = '') {
  const node = document.createElement(tag);
  node.textContent = content;
  if (className) node.className = className;
  return node;
}

function outside(href, label) {
  const a = el('a', label);
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener';
  return a;
}

function button(label, className, onClick) {
  const node = el('button', label, className);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

export function renderQuiz(box, data) {
  const asked = new URLSearchParams(location.search).get('quiz');
  const rounds = quizRounds(data, 5, asked);
  box.hidden = !rounds.length;
  let index = 0;
  let results = [];
  const week = data.demo ? '' : data.weekStart ?? '';
  const source = () => (data.demo ? '' : `${week ? `${week} 주 측정 · ` : ''}출처: GenRank.com`);
  const home = () => location.origin + location.pathname;
  // ?quiz가 있어야 받은 사람에게 퀴즈 화면이 먼저 열린다.
  const quizHome = () => `${home()}?quiz=${encodeURIComponent(rounds[0].slug)}`;

  // 휴대폰에서는 보내기 창을, 그 밖에서는 복사를 쓴다.
  async function send(text, status) {
    try {
      if (navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        status.textContent = '복사했어요. 붙여넣어 보내세요.';
      }
    } catch (error) {
      if (error.name !== 'AbortError') status.textContent = text;
    }
  }

  function status() {
    const node = el('p', '', 'hint');
    node.setAttribute('role', 'status');
    return node;
  }

  // 지금까지의 결과를 동그라미로 보여 준다.
  function progress(category) {
    const head = el('p', '', 'step');
    const dots = el('span', rounds.map((_, i) => (results[i] ? (results[i].hit ? '●' : '○') : '·')).join(' '), 'dots');
    dots.setAttribute('aria-label', `${rounds.length}문제 중 ${results.length}문제를 풀었어요`);
    head.append(el('span', `${index + 1} / ${rounds.length} · ${category}`), dots);
    return head;
  }

  function ask() {
    const round = rounds[index];
    const list = el('div', '', 'options');
    list.append(...round.options.map((p) => button(p.name, 'option', () => reveal(round, p))));
    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', '보기');
    box.replaceChildren(
      progress(round.category),
      el('p', 'AI에게 이렇게 물었어요', 'label'),
      el('h3', round.text, 'bubble'),
      el('p', `AI ${round.models}개가 가장 많이 추천한 것은? 하나를 누르세요.`, 'how'),
      list,
    );
    // 앞 문제의 답이 길어 아래로 내려와 있으면, 새 문제의 처음으로 올린다.
    if (box.getBoundingClientRect().top < 0) box.scrollIntoView({ block: 'start' });
  }

  function reveal(round, chosen) {
    const top = round.options.find((p) => p.id === round.top);
    const hit = chosen.id === round.top;
    results[index] = { hit, category: round.category, mine: chosen.name, top: top.name, count: top.count, models: round.models };
    const bars = el('ul', '', 'bars');
    bars.append(...[...round.options].sort((a, b) => b.count - a.count).map((p) => {
      const li = el('li', '', p.id === round.top ? 'first' : '');
      const slug = data.brands[p.id]?.slug;
      const name = slug && !data.demo ? outside(genrankUrl('e', slug), p.name) : el('span', p.name);
      const meter = document.createElement('meter');
      meter.max = round.models;
      meter.value = p.count;
      li.append(name, meter, el('b', `AI ${p.count}개가 추천${p.id === chosen.id ? ' · 내 선택' : ''}`));
      return li;
    }));
    const more = el('p', '', 'hint');
    if (!data.demo) more.append(outside(genrankUrl('q', round.slug), 'GenRank.com에서 이 질문의 답 보기'), ` · ${source()}`);
    // 결과를 본 자리에서 바로 살 곳을 확인하거나 비교하러 간다.
    const next = el('div', '', 'next');
    const links = priceLinks(round.key, top.name);
    if (links.length) next.append(el('p', `${top.name} 가격 확인`), linkList(links));
    const compare = el('a', `${round.category} 전체 비교하기`);
    compare.href = `?c=${encodeURIComponent(round.key)}`;
    next.append(compare);
    const last = index === rounds.length - 1;
    const note = status();
    box.replaceChildren(
      progress(round.category),
      el('h3', round.text),
      el('p', hit ? '맞혔어요! AI가 가장 많이 추천한 답이에요.' : `아쉬워요. 가장 많이 추천받은 건 ${top.name}`, 'verdict'),
      el('p', top.count * 2 <= round.models ? `그런데 1등도 AI ${round.models}개 중 ${top.count}개만 추천했어요. AI마다 답이 달라요.` : '', 'hint'),
      bars,
      more,
      button(last ? '결과 영수증 뽑기' : '다음 문제', 'ask', () => { if (last) return done(); index++; ask(); }),
      button('이 문제 친구에게 내기', 'plain', () => send(`AI ${round.models}개가 가장 많이 추천한 건? "${round.text}"\n${home()}?quiz=${encodeURIComponent(round.slug)}`, note)),
      note,
      next,
    );
    box.querySelector('button.ask').focus({ preventScroll: true });
  }

  function done() {
    const score = results.filter((r) => r.hit).length;
    const note = status();
    const paper = el('div', '', 'receipt print');
    const lines = el('dl');
    lines.append(...results.map((r) => {
      const line = el('div', '', 'line');
      line.append(el('dt', `${r.hit ? '●' : '○'} ${r.category}`), el('dd', `내 선택 ${r.mine}\nAI 추천 1등 ${r.top} (AI ${r.count}개)`));
      return line;
    }));
    paper.append(
      el('h2', 'AI 맞히기 영수증'),
      el('p', source(), 'meta'),
      el('p', `${rounds.length}문제 중 ${score}개를 맞혔어요`, 'fact'),
      lines,
    );
    box.replaceChildren(
      paper,
      el('p', '문제는 매주 월요일에 새 측정으로 바뀌어요.', 'hint'),
      button('친구에게 결과 보내기', 'ask', () => send(shareText(rounds[0].models, results, quizHome()), note)),
      button('영수증 이미지로 저장', 'plain', () => drawResult(results, week).toBlob((blob) => download(blob, 'ai-quiz-receipt.png'))),
      button('월요일 알림을 캘린더에 넣기', 'plain', () => download(new Blob([weeklyReminder(quizHome())], { type: 'text/calendar' }), 'ai-quiz-monday.ics')),
      button('처음부터 다시', 'plain', () => { index = 0; results = []; ask(); }),
      note,
    );
    box.scrollIntoView({ block: 'start' });
  }

  if (rounds.length) ask();
}

function download(blob, name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function renderFindings(box, data) {
  const { total, split, categories, weak } = findings(data);
  box.hidden = !total;
  if (!total) return;
  const list = (items) => {
    const ul = el('ul');
    ul.append(...items.map((child) => {
      const li = el('li');
      li.append(...child);
      return li;
    }));
    return ul;
  };
  const evidence = (label, items) => {
    const details = el('details');
    details.append(el('summary', label), list(items));
    return details;
  };
  const link = (type, slug, label) => (slug && !data.demo ? outside(genrankUrl(type, slug), label) : el('span', label));
  box.replaceChildren(
    el('h2', '알고 있었나요? AI는 생각보다 답이 달라요'),
    el('p', `질문 ${total}개 중 ${split.length}개는, AI 6개 중 4개 이상이 똑같이 추천한 답이 하나도 없었어요.`, 'fact'),
    evidence(`근거: 그런 질문 ${split.length}개 보기`, split.map((q) => [link('q', q.slug, q.text), ` — 1등도 AI ${q.picks[0].count}개만 추천`])),
    el('p', `분야 ${categories}개 중 ${weak.length}개는, 1위 브랜드도 AI 6개 중 3개 이하만 자주 추천해요.`, 'fact'),
    evidence(`근거: 그런 분야 ${weak.length}개 보기`, weak.map((w) => [link('c', w.key, w.category), ` — 1위 ${data.brands[w.id].name}, AI ${w.agree}개가 자주 추천`])),
    el('p', `${data.weekStart ? `${data.weekStart} 주 측정 · ` : ''}출처: GenRank.com · 세는 것은 이 앱의 계산이에요. 이름이 조금만 달라도 따로 셉니다.`, 'hint'),
  );
}
