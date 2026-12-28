import { buildMatcher, findBrands, pickCategory, buildReceipt, priceLinks } from './analyze.js';
import { createBrowse, linkList } from './browse.js';
import { renderReceipt, drawReceipt } from './receipt.js';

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

function mark(text, matches) {
  const parts = [];
  let last = 0;
  for (const m of matches) {
    const highlight = document.createElement('mark');
    highlight.textContent = text.slice(m.start, m.end);
    parts.push(text.slice(last, m.start), highlight);
    last = m.end;
  }
  parts.push(text.slice(last));
  $('marked').replaceChildren(...parts);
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

  $('unsupported').hidden = blank || matches.length > 0;
  $('found').hidden = blank || matches.length === 0;
  $('result').hidden = true;
  $('status').hidden = true;
  receipt = null;
  if (blank || !matches.length) return;

  mark(text, matches);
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
  showPrices(categoryKey, selected);
}

function show(next) {
  receipt = next;
  $('result').hidden = !next;
  if (!next) return;
  renderReceipt($('receipt'), next);
  $('copied').textContent = '';
  $('prices').replaceChildren();
  $('save').hidden = $('ask').hidden = !next.question;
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
    browse?.refresh();
  } else {
    analyze();
  }
}
$('tab-check').addEventListener('click', () => setMode('check'));
$('tab-browse').addEventListener('click', () => setMode('browse'));
// 검색창과 제목은 위에 늘 있으므로, 쓰거나 누르면 찾기 화면으로 온다.
for (const [id, type] of [['search', 'focus'], ['home', 'click']]) {
  $(id).addEventListener(type, () => mode !== 'browse' && setMode('browse'));
}

const canShare = Boolean(navigator.canShare?.({ files: [new File([''], 'a.png', { type: 'image/png' })] }));

// 붙여넣기처럼 한 번에 결과가 나온 때만 영수증을 인쇄하듯 보여준다.
function present() {
  reset();
  analyze();
  if ($('result').hidden) return;
  const node = $('receipt');
  node.classList.remove('print');
  void node.offsetWidth;
  node.classList.add('print');
  node.scrollIntoView({ block: 'start' });
}

const receiptImage = () =>
  new Promise((resolve) => drawReceipt(receipt).toBlob(resolve, 'image/png'));

function exampleText() {
  // 과반 추천이 가장 많은 분야에서 1위를 뺀 두 곳을 골라, 빠진 후보가 보이게 한다.
  const majority = (c) => c.brands.filter((b) => b.agree > c.models / 2).length;
  const category = data.categories.reduce((best, c) => (majority(c) > majority(best) ? c : best));
  const [first, second] = [category.brands[1], category.brands[Math.min(4, category.brands.length - 1)]].map((b) => data.brands[b.id].name);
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
try {
  data = await loadData();
  matcher = buildMatcher(data.brands);
  $('status').hidden = true;
  $('demo-banner').hidden = !data.demo;
  $('category-list').replaceChildren(...data.categories.map((c) => item(c.name)));
  $('example').disabled = false;
  browse = createBrowse(data, matcher, (next) => mode === 'browse' && show(next));
  setMode(mode);
} catch {
  $('status').textContent = '데이터를 불러오지 못했어요. 잠시 뒤 새로고침해 주세요.';
  $('status').hidden = false;
}
