// 영수증을 화면과 이미지로 그린다. 두 곳 모두 buildReceipt의 결과만 받으므로
// 붙여넣은 원문은 이미지에 들어갈 수 없다.
import { WARNING } from './analyze.js';

const SOURCE = '출처: GenRank.com · 합계와 판정은 이 앱의 계산';
const DEMO_SOURCE = '가상의 예시 데이터 · 실제 브랜드가 아니에요';

const metaLine = (r) =>
  [r.categoryName, r.weekStart && `${r.weekStart} 주 데이터`, r.demo && '예시'].filter(Boolean).join(' · ');

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (className) node.className = className;
  return node;
}

export function renderReceipt(target, receipt) {
  target.replaceChildren(el('h2', 'AI 추천 영수증'), el('p', metaLine(receipt), 'meta'),
    el('p', receipt.partial, 'meta'));
  if (receipt.headline) target.append(el('p', receipt.headline, 'headline'));

  for (const section of receipt.sections) {
    const heading = el('h3', section.title);
    if (section.note) heading.append(el('small', ` (${section.note})`));
    const list = el('dl');
    for (const row of section.rows) {
      const line = el('div', null, row.flag ? 'line flag' : 'line');
      line.append(el('dt', row.label), el('dd', row.value));
      list.append(line);
    }
    if (!section.rows.length) list.append(el('div', section.empty ?? '해당 없음'));
    target.append(heading, list);
  }

  target.append(el('h3', '결과'), el('p', receipt.verdict, 'verdict'));
  const reasons = el('ul');
  reasons.append(...receipt.reasons.map((reason) => el('li', reason)));
  target.append(reasons, el('p', WARNING, 'warning'),
    el('p', receipt.demo ? DEMO_SOURCE : SOURCE, 'meta'));
  if (receipt.genrank) {
    const link = el('a', 'GenRank.com에서 이 분야 순위 보기', 'meta');
    link.href = receipt.genrank;
    link.target = '_blank';
    link.rel = 'noopener';
    target.append(link);
  }
}

const WIDTH = 360;
const PAD = 20;
const INNER = WIDTH - PAD * 2;
const FONT = 'system-ui, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';

function wrap(ctx, text, width) {
  const lines = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width <= width) {
        line = next;
        continue;
      }
      if (line) lines.push(line);
      line = '';
      for (const char of word) {
        if (ctx.measureText(line + char).width > width) {
          lines.push(line);
          line = '';
        }
        line += char;
      }
    }
    lines.push(line);
  }
  return lines;
}

// 그리기 명령을 먼저 모아 높이를 정한 뒤 캔버스에 그린다.
export function drawReceipt(receipt) {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const ops = [];
  let y = PAD;

  function text(value, { size = 14, bold = false, align = 'left', x = PAD, width = INNER, gap = 4 } = {}) {
    const font = `${bold ? 700 : 400} ${size}px ${FONT}`;
    ctx.font = font;
    const at = align === 'center' ? WIDTH / 2 : align === 'right' ? WIDTH - PAD : x;
    for (const line of wrap(ctx, value, width)) {
      ops.push({ line, font, align, x: at, y });
      y += Math.round(size * 1.45);
    }
    y += gap;
  }
  function rule() {
    y += 6;
    ops.push({ rule: true, y });
    y += 12;
  }

  text('AI 추천 영수증', { size: 20, bold: true, align: 'center' });
  text(metaLine(receipt), { size: 12, align: 'center' });
  text(receipt.partial, { size: 12, align: 'center' });
  if (receipt.headline) {
    rule();
    text(receipt.headline, { size: 19, bold: true, align: 'center' });
  }
  for (const section of receipt.sections) {
    rule();
    text(section.note ? `${section.title} (${section.note})` : section.title, { bold: true });
    for (const row of section.rows) {
      const top = y;
      text(row.label, { width: INNER * 0.4 });
      const labelEnd = y;
      y = top;
      text(row.flag ? `▲ ${row.value}` : row.value, { bold: row.flag, align: 'right', width: INNER * 0.57 });
      y = Math.max(y, labelEnd);
    }
    if (!section.rows.length) text(section.empty ?? '해당 없음');
  }
  rule();
  text('결과', { bold: true });
  y += 10;
  ctx.font = `700 22px ${FONT}`;
  const stampWidth = ctx.measureText(receipt.verdict).width + 36;
  ops.push({ stamp: true, y: y + 14, width: stampWidth });
  text(receipt.verdict, { size: 22, bold: true, align: 'center', gap: 16 });
  for (const reason of receipt.reasons) text(`· ${reason}`, { size: 13 });
  rule();
  text(WARNING, { size: 12 });
  text(receipt.demo ? DEMO_SOURCE : SOURCE, { size: 11, align: 'center' });

  const height = y + PAD;
  const scale = 3;
  canvas.width = WIDTH * scale;
  canvas.height = height * scale;
  ctx.scale(scale, scale);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, WIDTH, height);
  ctx.fillStyle = ctx.strokeStyle = '#1c1b19';
  ctx.textBaseline = 'top';
  for (const op of ops) {
    if (op.rule) {
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(PAD, op.y);
      ctx.lineTo(WIDTH - PAD, op.y);
      ctx.stroke();
      continue;
    }
    if (op.stamp) {
      ctx.save();
      ctx.setLineDash([]);
      ctx.lineWidth = 3;
      ctx.translate(WIDTH / 2, op.y);
      ctx.rotate(-0.035);
      ctx.strokeRect(-op.width / 2, -22, op.width, 44);
      ctx.restore();
      continue;
    }
    ctx.font = op.font;
    ctx.textAlign = op.align;
    ctx.fillText(op.line, op.x, op.y);
  }
  return canvas;
}
