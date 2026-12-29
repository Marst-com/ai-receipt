// 내 물건 채점: 지금 쓰는 것을 누르면 AI 6개도 그걸 추천하는지 영수증에 찍는다.
// 고른 것은 저장하거나 전송하지 않고 주소의 # 뒤에만 담는다(서버로 가지 않는다).
import { genrankUrl, priceLinks, WARNING } from './analyze.js';
import { linkList } from './browse.js';
import { drawReceipt } from './receipt.js';
import { weeklyReminder } from './quiz.js';

// 목록(분야 상위 24개)에 없는 것을 쓰는 경우.
export const OTHER = 'other';

export function encodePicks(picks) {
  return [...picks].map(([key, id]) => `${key}:${id}`).join(',');
}

export function decodePicks(text, data) {
  const keys = new Set(data.categories.map((c) => c.key));
  const picks = new Map();
  for (const part of String(text ?? '').split(',')) {
    const [key, id] = part.split(':');
    // 모르는 분야나 브랜드는 버린다. 주소는 누구나 바꿀 수 있다.
    if (keys.has(key) && id && (id === OTHER || Object.hasOwn(data.brands, id))) picks.set(key, id);
  }
  return picks;
}

export function judge(data, key, id) {
  const category = data.categories.find((c) => c.key === key);
  const entry = category.brands.find((b) => String(b.id) === id);
  const first = category.brands.find((b) => b.rank === 1);
  const models = category.models;
  const base = { key, id, category: category.name, models };
  const better = (agree) => (first && String(first.id) !== id && (first.agree ?? 0) > agree
    ? { id: String(first.id), name: data.brands[first.id].name, slug: data.brands[first.id].slug, agree: first.agree }
    : null);
  if (!entry) {
    // 골랐던 것이 이번 주 상위 목록에서 빠진 경우도 여기로 온다.
    const name = id === OTHER ? '목록에 없는 것' : data.brands[id].name;
    return { ...base, name, agree: 0, diff: null, gone: false, move: 'AI 추천 상위 24위 밖', better: better(0) };
  }
  const diff = entry.previousRank == null ? null : entry.previousRank - entry.rank;
  const move = diff == null ? `${entry.rank}위 · 지난주 기록 없음`
    : diff > 0 ? `${entry.rank}위 · 지난주보다 ${diff}계단 올랐어요`
      : diff < 0 ? `${entry.rank}위 · 지난주보다 ${-diff}계단 내렸어요` : `${entry.rank}위 · 지난주와 같아요`;
  return {
    ...base, name: data.brands[id].name, slug: data.brands[id].slug,
    agree: entry.agree ?? null, diff, gone: false, move, better: better(entry.agree ?? 0),
  };
}

// 고른 물건마다 "추천한 AI 수 / 전체 AI 수"를 구해 평균한 100점 만점 점수.
export function score(rows) {
  const known = rows.filter((r) => r.agree != null && r.models > 0);
  if (!known.length) return null;
  return Math.round((100 * known.reduce((sum, r) => sum + r.agree / r.models, 0)) / known.length);
}

export function title(points) {
  if (points >= 80) return 'AI와 취향이 똑같아요';
  if (points >= 55) return 'AI와 꽤 통해요';
  if (points >= 30) return '반은 내 갈 길';
  return 'AI가 모르는 취향';
}

export function mineReceipt(data, rows) {
  const points = score(rows);
  return {
    categoryName: '내가 쓰는 물건',
    weekStart: data.weekStart,
    demo: Boolean(data.demo),
    partial: `${rows.length}개를 채점했어요`,
    headline: points == null ? '' : `AI 픽 점수 ${points}점`,
    sections: [{
      title: 'AI 몇 개가 내 것을 자주 추천하나',
      rows: rows.map((r) => ({
        label: r.name,
        value: r.agree == null ? '자료 없음' : `${r.models}개 중 ${r.agree}개`,
        flag: r.agree != null && r.agree <= r.models / 2,
      })),
    }],
    verdict: points == null ? '자료 없음' : title(points),
    reasons: [],
  };
}

// 이름이나 별칭의 일부로 물건을 찾는다. 띄어쓰기와 대소문자는 가리지 않는다.
export function search(data, query, limit = 8) {
  const fold = (s) => String(s).toLowerCase().replace(/\s+/g, '');
  const wanted = fold(query);
  if (wanted.length < 2) return [];
  const hits = [];
  for (const c of data.categories) {
    for (const entry of c.brands) {
      const brand = data.brands[entry.id];
      if ([brand.name, ...(brand.aliases ?? [])].some((n) => fold(n).includes(wanted))) {
        hits.push({ key: c.key, id: String(entry.id), name: brand.name, category: c.name, rank: entry.rank });
      }
    }
  }
  return hits.sort((a, b) => a.rank - b.rank).slice(0, limit);
}

// 지난주와 견줘 내 물건 중 순위가 오른 것, 내린 것의 수.
export function movement(rows) {
  return {
    up: rows.filter((r) => r.diff > 0).length,
    down: rows.filter((r) => r.diff < 0 || r.gone).length,
  };
}

// 내 것 하나를 AI가 더 많이 꼽는 것으로 바꿨다고 칠 때의 점수.
export function swapped(rows, key) {
  return score(rows.map((r) => (r.key === key && r.better ? { ...r, agree: r.better.agree } : r)));
}

// 둘 다 고른 분야에서 누가 더 많은 AI에게 추천받았는지.
export function duel(mine, theirs) {
  const result = { win: 0, lose: 0, draw: 0 };
  for (const t of theirs) {
    const m = mine.find((r) => r.key === t.key);
    if (!m || m.agree == null || t.agree == null) continue;
    result[m.agree > t.agree ? 'win' : m.agree < t.agree ? 'lose' : 'draw'] += 1;
  }
  return result;
}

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

function download(blob, name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function renderMine(box, data) {
  const hash = new URLSearchParams(location.hash.slice(1));
  const picks = decodePicks(hash.get('my'), data);
  const friend = decodePicks(hash.get('vs'), data);
  const rowsOf = (map) => [...map].map(([key, id]) => judge(data, key, id));
  const canShare = Boolean(navigator.canShare?.({ files: [new File([''], 'a.png', { type: 'image/png' })] }));
  let open = null; // 고르는 중인 분야
  let just = null; // 방금 고른 분야(도장 찍는 효과)
  let change = '';
  const week = data.demo ? '' : data.weekStart ?? '';
  const measured = () => (data.demo ? '' : `${week ? `${week} 주 측정 · ` : ''}출처: GenRank.com`);

  const finder = el('input', '', 'finder');
  finder.type = 'search';
  finder.placeholder = '이름으로 바로 찾기: 에어팟, 갤럭시…';
  finder.setAttribute('aria-label', '쓰는 물건 이름으로 찾기');
  finder.autocomplete = 'off';
  const hits = el('div', '', 'hits');
  const bar = button('', 'score-bar', () => paper.scrollIntoView({ block: 'start' }));
  finder.addEventListener('input', () => {
    const found = search(data, finder.value);
    hits.replaceChildren(...found.map((h) => button(`${h.name} · ${h.category}`, 'choice', () => {
      finder.value = '';
      hits.replaceChildren();
      choose(h.key, h.id);
    })));
    if (!found.length && finder.value.trim().length > 1) hits.append(el('p', '이번 주 순위에 없는 이름이에요. 아래에서 분야를 누르고 "여기 없는 걸 써요"를 고르세요.', 'hint'));
  });
  const progress = el('p', '', 'progress');
  progress.setAttribute('role', 'status');
  const tiles = el('div', '', 'things');
  const picker = el('div', '', 'picker');
  const paper = el('div');
  const versus = el('div');
  box.replaceChildren(versus, el('h3', '1. 지금 쓰는 것을 누르세요', 'step-title'), progress, finder, hits, tiles, picker, paper, bar);

  const address = (params) => `${location.origin}${location.pathname}#${new URLSearchParams(params)}`;
  function remember() {
    const params = new URLSearchParams();
    if (friend.size) params.set('vs', encodePicks(friend));
    if (picks.size) params.set('my', encodePicks(picks));
    history.replaceState(null, '', `${location.pathname}${location.search}${params.size ? `#${params}` : ''}`);
  }

  function drawTiles() {
    tiles.replaceChildren(...data.categories.map((c) => {
      const tile = button('', 'thing', () => {
        open = open === c.key ? null : c.key;
        drawTiles();
        drawPicker();
        if (open) picker.scrollIntoView({ block: 'nearest' });
      });
      const icon = el('img');
      icon.src = `img/${c.key}.svg`;
      icon.alt = '';
      icon.width = icon.height = 32;
      tile.append(icon, el('span', c.name));
      if (picks.has(c.key)) {
        const r = judge(data, c.key, picks.get(c.key));
        if (r.agree != null) tile.append(el('b', `${r.agree}/${r.models}`, c.key === just ? 'tile-stamp fresh' : 'tile-stamp'));
      }
      tile.setAttribute('aria-pressed', picks.has(c.key));
      tile.setAttribute('aria-expanded', open === c.key);
      return tile;
    }));
  }

  function choose(key, id) {
    const before = score(rowsOf(picks));
    picks.set(key, id);
    just = key;
    const after = score(rowsOf(picks));
    const r = judge(data, key, id);
    const diff = before == null || after == null ? '' : after === before ? ' · 점수 그대로' : ` · ${after > before ? '+' : ''}${after - before}점`;
    change = `${r.name}: ${r.agree == null ? '자료 없음' : `AI ${r.models}개 중 ${r.agree}개`}${diff}`;
    open = null;
    remember();
    draw();
    paper.querySelector(`[data-key="${key}"]`)?.scrollIntoView({ block: 'center' });
  }

  function drawPicker() {
    const c = data.categories.find((x) => x.key === open);
    picker.hidden = !c;
    if (!c) return picker.replaceChildren();
    const ids = c.brands.map((b) => String(b.id));
    // 순위를 미리 알려 주지 않도록 이름순으로 늘어놓는다.
    ids.sort((a, b) => data.brands[a].name.localeCompare(data.brands[b].name, 'ko'));
    picker.replaceChildren(
      el('p', `${c.name}: 내가 쓰는 것은?`, 'ask-line'),
      ...ids.map((id) => button(data.brands[id].name, 'choice', () => choose(c.key, id))),
      button('여기 없는 걸 써요', 'choice none', () => choose(c.key, OTHER)),
    );
  }

  function row(r) {
    const item = el('li', '', 'owned');
    item.dataset.key = r.key;
    const low = r.agree != null && r.agree <= r.models / 2;
    const remove = button('×', 'remove', () => { picks.delete(r.key); just = null; change = ''; remember(); draw(); });
    remove.setAttribute('aria-label', `${r.category} 빼기`);
    const head = el('p', '', 'owned-head');
    head.append(el('small', r.category), r.slug && !data.demo ? outLink(r.name, genrankUrl('e', r.slug)) : el('b', r.name), remove);
    const dots = r.agree == null ? '' : `${'●'.repeat(r.agree)}${'○'.repeat(Math.max(0, r.models - r.agree))} `;
    item.append(
      head,
      el('p', r.agree == null ? '추천 자료 없음' : `${dots}AI ${r.models}개 중 ${r.agree}개가 자주 추천`, low ? 'stamped low' : 'stamped'),
      el('p', r.move, 'move'),
    );
    if (r.better) {
      const tip = el('div', '', 'better');
      const line = el('p', 'AI는 이걸 더 많이 꼽아요: ');
      line.append(data.demo ? el('b', r.better.name) : outLink(r.better.name, genrankUrl('e', r.better.slug)), ` (${r.models}개 중 ${r.better.agree}개)`);
      tip.append(line);
      const after = swapped(rowsOf(picks), r.key);
      if (after != null) tip.append(el('p', `이걸로 바꾸면 내 점수는 ${score(rowsOf(picks))}점 → ${after}점`, 'what-if'));
      const links = priceLinks(r.key, r.better.name);
      if (links.length) tip.append(linkList(links));
      item.append(tip);
    }
    if (!data.demo) item.append(outLink(`GenRank.com ${r.category} 순위`, genrankUrl('c', r.key), 'origin'));
    return item;
  }

  async function send(text, status) {
    try {
      if (navigator.share) await navigator.share({ text });
      else {
        await navigator.clipboard.writeText(text);
        status.textContent = '복사했어요. 친구에게 붙여넣어 보내세요.';
      }
    } catch (error) {
      if (error.name !== 'AbortError') status.textContent = text;
    }
  }

  function drawPaper() {
    const rows = rowsOf(picks);
    if (!rows.length) {
      bar.hidden = true;
      paper.replaceChildren(el('p', '하나만 눌러도 바로 채점돼요. 고른 것은 저장하거나 전송하지 않아요.', 'hint'));
      return;
    }
    const points = score(rows);
    bar.hidden = false;
    bar.textContent = `${rows.length}개 채점 · ${points ?? '-'}점 · 영수증 보기 ↓`;
    const { up, down } = movement(rows);
    const receipt = el('article', '', 'receipt mine-receipt');
    const list = el('ul', '', 'owned-list');
    list.append(...rows.map(row));
    receipt.append(
      el('h2', '내 물건 AI 영수증'),
      el('p', `${rows.length}개 · ${measured()}`, 'meta'),
      el('p', points == null ? '자료 없음' : `${points}점`, 'points'),
      el('p', points == null ? '' : title(points), 'headline'),
      el('p', data.demo ? '' : `이번 주 내 물건: 순위가 오른 것 ${up}개, 내린 것 ${down}개`, 'weekly'),
      el('p', '점수는 내 물건을 자주 추천한 AI의 비율을 평균한 이 앱의 계산이에요. 좋고 나쁨의 판정은 아니에요.', 'meta'),
      list,
      el('p', WARNING, 'warning'),
    );
    const note = el('p', '', 'hint');
    note.setAttribute('role', 'status');
    const mine = () => address({ vs: encodePicks(picks) });
    paper.replaceChildren(
      el('h3', '2. 내 영수증', 'step-title'),
      receipt,
      button('친구랑 점수 겨루기', 'ask', () => send(`내 물건 AI 픽 점수 ${points ?? '-'}점. 너는 몇 점?\n${mine()}`, note)),
      ...(canShare ? [button('영수증 그림 보내기', 'plain', () => drawReceipt(mineReceipt(data, rows)).toBlob(async (blob) => {
        try {
          await navigator.share({ files: [new File([blob], 'ai-my-things.png', { type: 'image/png' })], text: `너는 몇 점? ${mine()}` });
        } catch (error) {
          if (error.name !== 'AbortError') note.textContent = '보내지 못했어요. 이미지로 저장해 주세요.';
        }
      }))] : []),
      button('영수증 이미지로 저장', 'plain', () => drawReceipt(mineReceipt(data, rows)).toBlob((blob) => download(blob, 'ai-my-things.png'))),
      // 알림에 담긴 주소를 열면 같은 물건을 새 측정으로 다시 채점한다.
      button('월요일마다 내 점수 다시 보기 (캘린더)', 'plain', () => download(new Blob([weeklyReminder(address({ my: encodePicks(picks) }), new Date(), '내 물건 AI 점수 확인')], { type: 'text/calendar' }), 'ai-my-things.ics')),
      note,
    );
  }

  function drawVersus() {
    if (!friend.size) return versus.replaceChildren();
    const theirs = rowsOf(friend);
    const mine = rowsOf(picks);
    const panel = el('div', '', 'versus');
    panel.append(el('p', mine.length ? `친구 ${score(theirs) ?? '-'}점 · 나 ${score(mine) ?? '-'}점` : `친구는 ${score(theirs) ?? '-'}점이에요. 아래에서 내 것을 골라 겨뤄 보세요.`, 'versus-score'));
    const { win, lose, draw: even } = duel(mine, theirs);
    if (win + lose + even) panel.append(el('p', `같은 분야 대결: ${win}승 ${even}무 ${lose}패`, 'versus-score'));
    const list = el('ul');
    list.append(...theirs.map((t) => {
      const me = mine.find((m) => m.key === t.key);
      const text = `${t.category}: 친구 ${t.name} (${t.agree ?? '-'}/${t.models})${me ? ` · 나 ${me.name} (${me.agree ?? '-'}/${me.models})` : ''}`;
      const li = el('li');
      li.append(data.demo ? el('span', text) : outLink(text, genrankUrl('c', t.key)));
      return li;
    }));
    panel.append(list, el('p', measured(), 'hint'));
    versus.replaceChildren(panel);
  }

  function draw() {
    progress.textContent = `${data.categories.length}칸 중 ${picks.size}칸 채움${change ? ` · ${change}` : ''}`;
    drawVersus();
    drawTiles();
    drawPicker();
    drawPaper();
  }
  // 영수증을 보고 있을 때는 따라다니는 단추가 내용을 가리지 않게 숨긴다.
  new IntersectionObserver(([entry]) => bar.classList.toggle('seen', entry.isIntersecting)).observe(paper);
  draw();
}
