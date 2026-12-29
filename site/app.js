import { buildMatcher, findBrands, pickCategory, buildReceipt, priceLinks, annotate, genrankUrl } from './analyze.js';
import { createBrowse, linkList } from './browse.js';
import { renderReceipt, drawReceipt } from './receipt.js';
import { renderQuiz, renderFindings } from './quiz.js';

const $ = (id) => document.getElementById(id);
const answer = $('answer');

let data;
let matcher;
let chosenCategory = null; // 사용자가 직접 고른 분야
const added = new Set();
const removed = new Set();
let receipt = null;
let browse;
// 분야 페이지에서 넘어온 주소(?c=분야)만 찾기 화면으로 연다.
let mode = new URLSearchParams(location.search).has('c') ? 'browse' : 'check';

async function loadData() {
  for (const url of ['data/data.json', 'data/demo.json']) {
    const res = await fetch(url, { cache: 'no-cache' });
    if (res.ok) return res.json();
    if (res.status !== 404) break;
  }
  throw new Error('data');
}

function option(value, label) {
  const node = document.createElement('option');
  node.value = value;
  node.textContent = label;
  return node;
}

function item(child, className) {
  const li = document.createElement('li');
  if (className) li.className = className;
  li.append(child);
  return li;
}

// 답변 원문 위에 빨간펜 메모를 그린다. 붙여넣은 글은 textContent로만 넣는다.
function proofread({ parts, missing, missingSlug, red }) {
  const el = (tag, content, className) => {
    const node = document.createElement(tag);
    node.textContent = content;
    if (className) node.className = className;
    return node;
  };
  // 메모를 누르면 그 값이 나온 GenRank.com 페이지가 열린다.
  const note = (content, className, slug) => {
    if (!slug || data.demo) return el('span', content, className);
    const link = el('a', content, className);
    link.href = genrankUrl('e', slug);
    link.target = '_blank';
    link.rel = 'noopener';
    return link;
  };
  const paper = el('div', '', 'paper');
  paper.append(...parts.flatMap((p) => {
    if (!p.brand) return [p.text];
    const word = el('mark', p.text, p.red ? 'weak' : '');
    return p.note ? [word, note(p.note, p.red ? 'note red' : 'note', p.slug)] : [word];
  }));
  if (missing) {
    const insert = el('p', '', 'insert');
    insert.append(note(missing, '', missingSlug));
    paper.append(insert);
  }
  const measured = data.demo ? '' : `${data.weekStart ? `${data.weekStart} 주 측정 · ` : ''}출처: GenRank.com · 메모를 누르면 원본이 열려요.`;
  $('proof').replaceChildren(
    el('h2', red ? `빨간펜 ${red}곳 — 결제 전에 여기를 다시 보세요` : '빨간펜을 칠 곳은 없었어요'),
    paper,
    el('p', measured, 'hint'),
  );
}

function reset() {
  chosenCategory = null;
  added.clear();
  removed.clear();
}

function analyze() {
  if (!data) return;
  const text = answer.value.normalize('NFC');
  const matches = findBrands(text, matcher);
  const blank = !text.trim();

  $('intro').hidden = !blank;
  $('unsupported').hidden = blank || matches.length > 0;
  $('found').hidden = blank || matches.length === 0;
  $('result').hidden = true;
  $('status').hidden = true;
  receipt = null;
  if (blank || !matches.length) return;

  const picked = pickCategory(matches, data.categories);
  const categoryKey = chosenCategory ?? picked.key;
  $('category').replaceChildren(
    ...(categoryKey ? [] : [option('', '분야를 골라 주세요')]),
    ...data.categories.map((c) => option(c.key, c.name)),
  );
  $('category').value = categoryKey ?? '';

  if (!categoryKey) {
    const names = picked.tied.map((key) => data.categories.find((c) => c.key === key).name);
    $('status').textContent = `어느 분야인지 골라 주세요: ${names.join(', ')}`;
    $('status').hidden = false;
  }

  const category = data.categories.find((c) => c.key === categoryKey);
  const inCategory = new Set((category?.brands ?? []).map((b) => String(b.id)));
  const recognized = new Set(matches.flatMap((m) => m.ids));
  const selected = [...inCategory].filter((id) => (recognized.has(id) || added.has(id)) && !removed.has(id));

  $('chips').replaceChildren(...selected.map((id) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = `${data.brands[id].name} ×`;
    button.setAttribute('aria-label', `${data.brands[id].name} 빼기`);
    button.addEventListener('click', () => {
      added.delete(id);
      removed.add(id);
      analyze();
    });
    return item(button, 'removable');
  }));

  const rest = [...inCategory].filter((id) => !selected.includes(id));
  $('add').replaceChildren(
    option('', rest.length ? '브랜드 선택' : '더 추가할 브랜드가 없어요'),
    ...rest.map((id) => option(id, data.brands[id].name)),
  );
  $('add').disabled = !rest.length;

  if (!category) return;
  show(buildReceipt(data, categoryKey, selected));
  if (selected.length) proofread(annotate(data, categoryKey, text, matches, selected));
  showPrices(categoryKey, selected);
}

function show(next) {
  receipt = next;
  $('result').hidden = !next;
  if (!next) return;
  renderReceipt($('receipt'), next);
  $('copied').textContent = '';
  $('proof').replaceChildren();
  $('prices').replaceChildren();
  $('save').hidden = $('ask').hidden = !next.question;
  $('intro').hidden = true;
  $('share').hidden = !next.question || !canShare;
}

function showPrices(categoryKey, ids) {
  // 답변에 빠진 1위를 맨 앞에 둬서, 결과를 본 자리에서 바로 확인할 수 있게 한다.
  const top = data.categories.find((c) => c.key === categoryKey)?.brands.find((b) => b.rank === 1);
  const missing = ids.length && top && !ids.includes(String(top.id)) ? [String(top.id)] : [];
  const rows = [...missing, ...ids].map((id) => ({
    name: missing.includes(id) ? `빠진 1위 · ${data.brands[id].name}` : data.brands[id].name,
    links: priceLinks(categoryKey, data.brands[id].name),
  }))
    .filter((row) => row.links.length);
  if (!rows.length) return;
  const title = document.createElement('h2');
  title.textContent = '더 알아보러 가기';
  $('prices').replaceChildren(title, ...rows.flatMap(({ name, links }) => {
    const label = document.createElement('p');
    label.textContent = name;
    return [label, linkList(links)];
  }));
}

function setMode(next) {
  mode = next;
  for (const name of ['check', 'browse']) {
    $(`tab-${name}`).setAttribute('aria-pressed', name === mode);
    $(name).hidden = name !== mode;
  }
  if (mode === 'browse') {
    $('found').hidden = true;
    show(null);
  } else {
    analyze();
  }
}
$('tab-check').addEventListener('click', () => setMode('check'));
$('tab-browse').addEventListener('click', () => setMode('browse'));
$('home').addEventListener('click', () => setMode('check'));

const canShare = Boolean(navigator.canShare?.({ files: [new File([''], 'a.png', { type: 'image/png' })] }));

// 붙여넣기처럼 한 번에 결과가 나온 때만 영수증을 인쇄하듯 보여준다.
function present() {
  reset();
  analyze();
  if ($('result').hidden) return;
  const node = $('receipt');
  const start = $('proof').firstChild ? $('proof') : node;
  node.classList.remove('print');
  void node.offsetWidth;
  node.classList.add('print');
  start.scrollIntoView({ block: 'start' });
}

const receiptImage = () =>
  new Promise((resolve) => drawReceipt(receipt).toBlob(resolve, 'image/png'));

function exampleText() {
  // 과반 추천이 가장 많은 분야에서 1위를 뺀 두 곳을 골라, 빠진 후보가 보이게 한다.
  const majority = (c) => c.brands.filter((b) => b.agree > c.models / 2).length;
  const category = data.categories.reduce((best, c) => (majority(c) > majority(best) ? c : best));
  // 일부 AI만 추천한 곳을 하나 섞어 빨간펜이 어떻게 보이는지 드러낸다.
  const others = category.brands.filter((b) => b.rank > 1);
  const weakest = [...others].sort((a, b) => (a.agree ?? 0) - (b.agree ?? 0))[0];
  const [first, second] = [others.find((b) => b !== weakest), weakest].map((b) => data.brands[b.id].name);
  return `${category.name} 추천해 드릴게요.\n\n1. ${first}: 처음 써보기에 무난해요.\n2. ${second}도 많이들 고르는 선택이에요.`;
}

answer.addEventListener('input', (e) => {
  if (e.inputType === 'insertFromPaste') return present();
  reset();
  analyze();
});
if (navigator.clipboard?.readText) $('paste').hidden = false;
$('paste').addEventListener('click', async () => {
  try {
    answer.value = await navigator.clipboard.readText();
    present();
  } catch {
    answer.focus();
    $('status').textContent = '입력창을 길게 누르거나 Ctrl+V로 붙여넣어 주세요.';
    $('status').hidden = false;
  }
});
$('example').addEventListener('click', () => {
  answer.value = exampleText();
  present();
});
$('clear').addEventListener('click', () => {
  answer.value = '';
  reset();
  analyze();
  answer.focus();
});
$('category').addEventListener('change', (e) => {
  chosenCategory = e.target.value || null;
  analyze();
});
$('add').addEventListener('change', (e) => {
  if (!e.target.value) return;
  added.add(e.target.value);
  removed.delete(e.target.value);
  analyze();
});
$('save').addEventListener('click', async () => {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(await receiptImage());
  link.download = 'ai-receipt.png';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});
$('share').addEventListener('click', async () => {
  const file = new File([await receiptImage()], 'ai-receipt.png', { type: 'image/png' });
  try {
    await navigator.share({ files: [file] });
  } catch (error) {
    if (error.name !== 'AbortError') $('copied').textContent = '보내지 못했어요. 이미지로 저장해 주세요.';
  }
});
$('ask').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(receipt.question);
    $('copied').textContent = '복사했어요. 추천해 준 AI에게 그대로 붙여넣어 보세요.';
  } catch {
    $('copied').textContent = receipt.question;
  }
});

$('example').disabled = true;
$('jump').addEventListener('click', () => {
  $('answer').scrollIntoView({ block: 'center' });
  answer.focus({ preventScroll: true });
});
$('retry').addEventListener('click', () => location.reload());
try {
  data = await loadData();
  matcher = buildMatcher(data.brands);
  $('status').hidden = true;
  $('demo-banner').hidden = !data.demo;
  // 주간 수집이 실패하면 지난 측정이 남는다. 그 사실을 화면에서 알린다.
  if (!data.demo && Date.now() - Date.parse(data.collectedAt) > 9 * 86400000) {
    $('stale').textContent = `새 주 데이터를 아직 받아 오지 못했어요. ${data.weekStart} 주 측정을 보여 드려요.`;
    $('stale').hidden = false;
  }
  renderQuiz($('quiz'), data);
  renderFindings($('findings'), data);
  $('category-list').replaceChildren(...data.categories.map((c) => item(c.name)));
  $('example').disabled = false;
  // 찾기에서 담은 것을 들고 답변 확인 탭으로 옮겨 영수증을 만든다.
  browse = createBrowse(data, matcher, (categoryKey, ids) => {
    answer.value = '';
    reset();
    setMode('check');
    show(buildReceipt(data, categoryKey, ids, { browse: true }));
    showPrices(categoryKey, ids);
    $('receipt').scrollIntoView({ block: 'start' });
  });
  setMode(mode);
} catch {
  $('status').textContent = '데이터를 불러오지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.';
  $('retry').hidden = false;
  $('status').hidden = false;
}
