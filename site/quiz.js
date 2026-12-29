// "AI 6곳은 뭘 골랐을까?" 맞히기와, 질문 데이터를 세어 찾은 발견.
// 계산(findings, quizRounds, weeklyReminder)은 화면 없이 테스트한다.
import { genrankUrl } from './analyze.js';

// 같은 주에는 누구에게나 같은 문제가 같은 순서로 나오도록 글자로 순서를 정한다.
function order(text) {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
  return h >>> 0;
}

const questionsOf = (data) => data.categories.flatMap((category) =>
  (category.questions ?? []).filter((q) => q.picks.length && q.models > 1).map((q) => ({ ...q, category: category.name })));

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
export function quizRounds(data, count = 5) {
  const key = (q) => order(`${data.weekStart ?? ''}|${q.slug}`);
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
      models: q.models,
      top: q.picks[0].id,
      options: q.picks.slice(0, 4).sort((a, b) => order(q.slug + a.id) - order(q.slug + b.id)),
    }));
}

// 매주 월요일 아침에 반복되는 일정 파일. 서버에 아무것도 남기지 않는 알림이다.
export function weeklyReminder(url, now = new Date()) {
  const next = new Date(now);
  next.setDate(next.getDate() + (((8 - next.getDay()) % 7) || 7));
  const day = `${next.getFullYear()}${String(next.getMonth() + 1).padStart(2, '0')}${String(next.getDate()).padStart(2, '0')}`;
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ai-receipt//KO', 'BEGIN:VEVENT',
    'UID:weekly-quiz@ai-receipt', `DTSTAMP:${stamp}`, `DTSTART:${day}T090000`, 'DURATION:PT5M',
    'RRULE:FREQ=WEEKLY;BYDAY=MO', 'SUMMARY:AI 6곳은 뭘 골랐을까? 이번 주 새 문제', `DESCRIPTION:${url}`, `URL:${url}`,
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
  const rounds = quizRounds(data);
  box.hidden = !rounds.length;
  let index = 0;
  let score = 0;
  const source = () => (data.demo ? '' : `${data.weekStart ? `${data.weekStart} 주 측정 · ` : ''}출처: GenRank.com`);

  function ask() {
    const round = rounds[index];
    const list = el('div', '', 'options');
    const answer = (chosen) => reveal(round, chosen);
    list.append(...round.options.map((p) => button(p.name, 'option', () => answer(p.id))));
    box.replaceChildren(
      el('p', `${index + 1} / ${rounds.length} · ${round.category}`, 'step'),
      el('h3', round.text),
      el('p', `AI ${round.models}곳에 물었을 때 가장 많이 나온 이름은?`, 'hint'),
      list,
    );
  }

  function reveal(round, chosen) {
    const hit = chosen === round.top;
    if (hit) score++;
    const top = round.options.find((p) => p.id === round.top);
    const bars = el('ul', '', 'bars');
    bars.append(...[...round.options].sort((a, b) => b.count - a.count).map((p) => {
      const li = el('li', '', p.id === round.top ? 'first' : '');
      const slug = data.brands[p.id]?.slug;
      const name = slug && !data.demo ? outside(genrankUrl('e', slug), p.name) : el('span', p.name);
      const meter = document.createElement('meter');
      meter.max = round.models;
      meter.value = p.count;
      li.append(name, meter, el('b', `${round.models}곳 중 ${p.count}곳${p.id === chosen ? ' · 내 선택' : ''}`));
      return li;
    }));
    const more = el('p', '', 'hint');
    if (!data.demo) more.append(outside(genrankUrl('q', round.slug), 'GenRank.com에서 이 질문의 답 보기'), ` · ${source()}`);
    const last = index === rounds.length - 1;
    box.replaceChildren(
      el('p', `${index + 1} / ${rounds.length} · ${round.category}`, 'step'),
      el('h3', round.text),
      el('p', hit ? 'AI들과 같은 걸 골랐어요.' : `AI들이 가장 많이 고른 이름: ${top.name}`, 'verdict'),
      el('p', top.count * 2 <= round.models ? `그래도 ${round.models}곳 중 ${top.count}곳뿐이에요. 절반을 넘긴 이름이 없어요.` : '', 'hint'),
      bars,
      more,
      button(last ? '결과 보기' : '다음 문제', 'ask', () => { if (last) return done(); index++; ask(); }),
    );
    box.querySelector('button.ask').focus();
  }

  function done() {
    const url = location.origin + location.pathname;
    const text = `AI ${rounds[0].models}곳이 뭘 골랐는지 ${rounds.length}문제 중 ${score}개 맞혔어요. ${url}`;
    const status = el('p', '', 'hint');
    status.setAttribute('role', 'status');
    box.replaceChildren(
      el('p', '이번 주 결과', 'step'),
      el('h3', `${rounds.length}문제 중 ${score}개가 AI들과 같았어요`),
      el('p', '문제는 매주 월요일에 새 측정으로 바뀌어요.', 'hint'),
      button('친구에게 문제 보내기', 'ask', async () => {
        try {
          if (navigator.share) await navigator.share({ text });
          else {
            await navigator.clipboard.writeText(text);
            status.textContent = '복사했어요. 붙여넣어 보내세요.';
          }
        } catch (error) {
          if (error.name !== 'AbortError') status.textContent = text;
        }
      }),
      button('월요일 알림을 캘린더에 넣기', 'plain', () => {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(new Blob([weeklyReminder(url)], { type: 'text/calendar' }));
        link.download = 'ai-quiz-monday.ics';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      }),
      button('처음부터 다시', 'plain', () => { index = 0; score = 0; ask(); }),
      status,
    );
  }

  if (rounds.length) ask();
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
    el('h2', '이번 주에 세어 보고 알게 된 것'),
    el('p', `AI에게 물은 질문 ${total}개 중 ${split.length}개는, 절반을 넘는 AI가 똑같이 고른 이름이 하나도 없었어요.`, 'fact'),
    evidence(`근거: 그런 질문 ${split.length}개 보기`, split.map((q) => [link('q', q.slug, q.text), ` — 가장 많은 이름도 ${q.models}곳 중 ${q.picks[0].count}곳`])),
    el('p', `분야 ${categories}곳 중 ${weak.length}곳은, 1위조차 AI 절반 이하만 자주 추천해요.`, 'fact'),
    evidence(`근거: 그런 분야 ${weak.length}곳 보기`, weak.map((w) => [link('c', w.key, w.category), ` — 1위 ${data.brands[w.id].name}, AI ${w.models}곳 중 ${w.agree}곳`])),
    el('p', `${data.weekStart ? `${data.weekStart} 주 측정 · ` : ''}출처: GenRank.com · 세는 것은 이 앱의 계산이에요. 이름이 조금만 달라도 따로 셉니다.`, 'hint'),
  );
}
