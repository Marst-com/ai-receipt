// data.json으로 분야·브랜드·질문마다 따로 열리는 정적 페이지를 만든다(검색엔진용).
// 내용은 첫 HTML에 그대로 들어가고, 모든 값은 이스케이프한다.
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { deflateSync, crc32 } from 'node:zlib';
import { pathToFileURL } from 'node:url';
import {
  genrankUrl, rankChange, priceLinks, SOURCE_LABELS, WARNING,
  buildMatcher, findBrands, pickCategory, annotate, exampleText,
} from '../site/analyze.js';
import { findings } from '../site/quiz.js';

const root = new URL('../site/', import.meta.url);
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const safe = (slug) => typeof slug === 'string' && /^[^/\\?#%:*"<>|]{1,120}$/.test(slug) && !/^\.+$/.test(slug);
const ext = (url, label) => `<a href="${esc(url)}" rel="noopener">${esc(label)}</a>`;

function page({ title, description, path, base, depth, body, week }) {
  const up = '../'.repeat(depth);
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} | AI 추천 영수증</title>
<meta name="description" content="${esc(description)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="website">
<meta property="og:url" content="${esc(base + path)}">
<meta property="og:image" content="${esc(base)}og.png">
<link rel="canonical" href="${esc(base + path)}">
<link rel="icon" href="data:,">
<link rel="stylesheet" href="${up}style.css">
</head>
<body>
<main class="wrap doc">
<p><a href="${up}">AI 추천 영수증</a></p>
${body}
<footer><p>${week ? `${esc(week)} 주 측정 · ` : ''}출처: ${ext('https://www.genrank.com/ko-kr', 'GenRank.com')} · 합계와 판정은 이 앱의 계산이에요. AI끼리 동의해도 사실이 아닐 수 있어요.</p></footer>
</main>
</body>
</html>
`;
}

// 주소(slug) → HTML. 파일로 쓰기 전의 결과라 테스트할 수 있다.
export function buildPages(data, base) {
  const files = new Map();
  const week = data.weekStart;
  const add = (path, options) => files.set(`${path}index.html`, page({ ...options, path, base, week, depth: 2 }));
  const brandPath = (id) => (safe(data.brands[id]?.slug) ? `e/${data.brands[id].slug}/` : null);
  const brandLink = (id, name) => (brandPath(id) ? `<a href="../../${esc(encodeURI(brandPath(id)))}">${esc(name)}</a>` : esc(name));
  const rankings = new Map();

  for (const category of data.categories) {
    if (!safe(category.key)) continue;
    const ordered = [...category.brands].sort((a, b) => a.rank - b.rank);
    const top = ordered.slice(0, 3).map((e) => data.brands[e.id].name).join(', ');
    for (const entry of ordered) {
      if (!rankings.has(entry.id)) rankings.set(entry.id, []);
      rankings.get(entry.id).push({ category, entry });
    }
    const questions = (category.questions ?? []).map((q) => {
      const picks = q.picks.map((p) => `<li>${brandLink(p.id, p.name)} — AI ${q.models}개 중 ${p.count}개</li>`).join('');
      const own = safe(q.slug) ? `q/${q.slug}/` : null;
      if (own) {
        add(own, {
          title: q.text,
          description: `"${q.text}"에 AI가 답한 이름: ${q.picks.map((p) => p.name).join(', ')}`,
          body: `<h1>${esc(q.text)}</h1><ol>${picks}</ol><p>${ext(genrankUrl('q', q.slug), 'GenRank.com에서 이 질문 보기')}</p><p><a href="../../c/${esc(category.key)}/">${esc(category.name)} 전체</a></p>`,
        });
      }
      return `<li>${own ? `<a href="../../${esc(encodeURI(own))}">${esc(q.text)}</a>` : esc(q.text)}</li>`;
    }).join('');
    add(`c/${category.key}/`, {
      title: `${category.name} AI 추천`,
      description: `${category.name}에서 AI가 많이 추천한 곳: ${top}`,
      body: `<h1>${esc(category.name)} AI 추천</h1>
<p><a href="../../?c=${esc(category.key)}">비교하고 영수증 만들기</a> · ${ext(genrankUrl('c', category.key), 'GenRank.com 순위 원본')}</p>
<ol>${ordered.map((e) => `<li>${brandLink(e.id, data.brands[e.id].name)}${e.agree == null ? '' : ` — AI ${category.models}개 중 ${e.agree}개가 자주 추천`}, ${esc(rankChange(e, data.rules.rankMove).text)}</li>`).join('')}</ol>
${questions ? `<h2>AI에게 물은 질문</h2><ul>${questions}</ul>` : ''}`,
    });
  }

  for (const [id, list] of rankings) {
    const brand = data.brands[id];
    const path = brandPath(id);
    if (!path) continue;
    const mix = (brand.sourceTypes ?? []).slice(0, 3).map(([t, s]) => `${SOURCE_LABELS[t] ?? '기타'} ${s}%`).join(' · ');
    const links = priceLinks(list[0].category.key, brand.name).map((l) => ext(l.url, l.label)).join(' · ');
    add(path, {
      title: `${brand.name} AI 추천 현황`,
      description: list.map(({ category, entry }) => `${category.name} ${entry.rank}위`).join(', '),
      body: `<h1>${esc(brand.name)}</h1>
${brand.description ? `<p>${esc(brand.description)}</p>` : ''}
<ul>${list.map(({ category, entry }) => `<li><a href="../../c/${esc(category.key)}/">${esc(category.name)}</a> ${entry.rank}위${entry.agree == null ? '' : `, AI ${category.models}개 중 ${entry.agree}개가 자주 추천`}</li>`).join('')}</ul>
${mix ? `<p>AI가 근거로 든 출처: ${esc(mix)}</p>` : ''}
${links ? `<p>가격 확인: ${links}</p>` : ''}
<p>${ext(genrankUrl('e', brand.slug), 'GenRank.com에서 보기')}</p>`,
    });
  }
  return files;
}

// 첫 화면의 발견을 자바스크립트 없이도 읽히게 HTML로 만든다.
export function findingsHtml(data) {
  const { total, split, categories, weak } = findings(data);
  if (!total) return '';
  const week = data.weekStart ? `${esc(data.weekStart)} 주 측정 · ` : '';
  const questions = split.map((q) => `<li>${ext(genrankUrl('q', q.slug), q.text)} — 1등도 AI ${q.picks[0].count}개만 추천</li>`).join('');
  const weakest = weak.map((w) => `<li>${ext(genrankUrl('c', w.key), w.category)} — 1위 ${esc(data.brands[w.id].name)}, AI ${w.agree}개가 자주 추천</li>`).join('');
  return `<h2>알고 있었나요? AI는 생각보다 답이 달라요</h2>
<p class="fact">질문 ${total}개 중 ${split.length}개는, AI 6개 중 4개 이상이 똑같이 추천한 답이 하나도 없었어요.</p>
<details><summary>근거: 그런 질문 ${split.length}개 보기</summary><ul>${questions}</ul></details>
<p class="fact">분야 ${categories}개 중 ${weak.length}개는, 1위 브랜드도 AI 6개 중 3개 이하만 자주 추천해요.</p>
<details><summary>근거: 그런 분야 ${weak.length}개 보기</summary><ul>${weakest}</ul></details>
<p class="hint">${week}출처: GenRank.com · 세는 것은 이 앱의 계산이에요.</p>`;
}

// 첫 화면에서 붙여넣기 전에 결과가 어떤 모습인지 보여 준다. 답변은 예시로 지은 글이고,
// 표시와 숫자는 화면과 같은 규칙으로 이번 주 데이터에서 계산한다.
export function sampleHtml(data) {
  if (data.demo) return '';
  const text = exampleText(data);
  const matches = findBrands(text, buildMatcher(data.brands));
  const { key } = pickCategory(matches, data.categories);
  const category = data.categories.find((c) => c.key === key);
  if (!category) return '';
  const found = new Set(matches.flatMap((m) => m.ids));
  const selected = category.brands.map((b) => String(b.id)).filter((id) => found.has(id));
  const { parts, missing, missingSlug, red } = annotate(data, key, text, matches, selected);
  const note = (content, slug, className) => (slug
    ? `<a class="${className}" href="${esc(genrankUrl('e', slug))}" rel="noopener">${esc(content)}</a>`
    : `<span class="${className}">${esc(content)}</span>`);
  const paper = parts.map((p) => {
    if (!p.brand) return esc(p.text);
    const word = `<mark${p.red ? ' class="weak"' : ''}>${esc(p.text)}</mark>`;
    return p.note ? word + note(p.note, p.slug, p.red ? 'note red' : 'note') : word;
  }).join('');
  const insert = missing ? `<p class="insert">${note(missing, missingSlug, '')}</p>` : '';
  const week = data.weekStart ? `${esc(data.weekStart)} 주 측정 · ` : '';
  return `<h2>이렇게 표시해 드려요</h2>
<p class="hint">빨간 표시, 숫자, 링크는 모두 이번 주 GenRank.com 실제 데이터예요. 답 글만 보여 드리려고 미리 써 두었어요.</p>
<div class="paper">${paper}${insert}</div>
<p class="hint">사기 전에 다시 볼 곳 ${red}개 · ${week}출처: GenRank.com · ${ext(genrankUrl('c', category.key), `${category.name} 순위 원본`)}</p>
<p class="hint">${esc(WARNING)}</p>`;
}

// 첫 화면에 자바스크립트 없이도 이번 주 실제 값과 근거 링크가 보이게 한다.
export function mineHtml(data) {
  if (data.demo) return '';
  const rows = data.categories.slice(0, 6).map((c) => {
    const first = c.brands.find((b) => b.rank === 1);
    if (!first || first.agree == null) return '';
    const brand = data.brands[first.id];
    return `<li>${ext(genrankUrl('c', c.key), c.name)}: AI ${c.models}개 중 ${first.agree}개가 ${ext(genrankUrl('e', brand.slug), brand.name)} 추천</li>`;
  }).join('');
  const week = data.weekStart ? `${esc(data.weekStart)} 주 측정 · ` : '';
  return `<details class="all"><summary>이번 주 AI들의 1등 먼저 보기</summary><ul>${rows}</ul><p class="hint">${week}출처: GenRank.com</p></details>`;
}

// GitHub Pages는 파일을 10분간 캐시한다. 배포 직후 옛 화면과 새 코드가 섞이면 멈추므로,
// 코드와 스타일 주소에 배포 버전을 붙인다.
export const stamp = (text, version) => text.replace(/((?:src|href)="(?:\.\.\/)*|from '\.\/)([\w-]+\.(?:js|css))(?=["'])/g, `$1$2?v=${version}`);

// 공유 그림: 영수증 모양. 글꼴 없이 사각형만으로 그린다.
export function ogImage() {
  const W = 1200;
  const H = 630;
  const raw = Buffer.alloc((W * 3 + 1) * H);
  const rect = (x, y, w, h, [r, g, b]) => {
    for (let j = y; j < y + h; j++) {
      for (let i = x; i < x + w; i++) raw.set([r, g, b], j * (W * 3 + 1) + 1 + i * 3);
    }
  };
  const ink = [28, 27, 25];
  const red = [200, 50, 30];
  rect(0, 0, W, H, [241, 238, 230]);
  rect(390, 50, 420, 580, [255, 255, 255]);
  rect(470, 110, 260, 28, ink);
  for (let k = 0; k < 6; k++) {
    rect(430, 190 + k * 48, 150 + ((k * 53) % 90), 14, ink);
    rect(690, 190 + k * 48, 80, 14, ink);
  }
  for (let x = 430; x < 770; x += 24) rect(x, 480, 12, 4, ink);
  rect(500, 515, 200, 8, red);
  rect(500, 587, 200, 8, red);
  rect(500, 515, 8, 80, red);
  rect(692, 515, 8, 80, red);
  rect(535, 545, 130, 20, red);

  const chunk = (type, body) => {
    const head = Buffer.alloc(4);
    head.writeUInt32BE(body.length);
    const data = Buffer.concat([Buffer.from(type), body]);
    const tail = Buffer.alloc(4);
    tail.writeUInt32BE(crc32(data));
    return Buffer.concat([head, data, tail]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

async function main() {
  const [owner, repo] = (process.env.GITHUB_REPOSITORY ?? '').split('/');
  const base = repo ? `https://${owner.toLowerCase()}.github.io/${repo}/` : 'http://localhost:4180/';
  await writeFile(new URL('og.png', root), ogImage());
  let data;
  try {
    data = JSON.parse(await readFile(new URL('data/data.json', root), 'utf8'));
  } catch {
    console.log('data.json이 없어 분야별 페이지는 만들지 않습니다.');
    return;
  }
  const files = buildPages(data, base);
  for (const [path, html] of files) {
    const target = new URL(path.split('/').map(encodeURIComponent).join('/'), root);
    await mkdir(new URL('./', target), { recursive: true });
    await writeFile(target, html);
  }
  const urls = ['', ...[...files.keys()].map((p) => p.replace(/index\.html$/, ''))];
  await writeFile(new URL('sitemap.xml', root), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((p) => `<url><loc>${esc(base + encodeURI(p))}</loc></url>`).join('\n')}
</urlset>
`);
  await writeFile(new URL('robots.txt', root), `User-agent: *\nAllow: /\nSitemap: ${base}sitemap.xml\n`);

  // 첫 HTML에도 분야와 1위가 보이게 한다. 저장소의 파일은 바꾸지 않도록 배포할 때만 쓴다.
  if (repo) {
    const index = new URL('index.html', root);
    const list = data.categories.filter((c) => safe(c.key)).map((c) => {
      const first = c.brands.find((b) => b.rank === 1);
      const slug = first && data.brands[first.id].slug;
      const top = first ? esc(`1위 ${data.brands[first.id].name}`) : '';
      return `<li><a href="c/${esc(c.key)}/">${esc(c.name)} AI 추천</a>${first ? ` — ${slug ? ext(genrankUrl('e', slug), `1위 ${data.brands[first.id].name}`) : top}` : ''}</li>`;
    }).join('');
    const html = await readFile(index, 'utf8');
    const summary = `분야별 페이지 ${data.categories.length}개${data.weekStart ? ` · ${data.weekStart} 주 측정` : ''} · 출처: GenRank.com`;
    const found = findingsHtml(data);
    const shown = found ? html.replace('id="findings" class="findings" hidden><!--findings-->', () => `id="findings" class="findings">${found}`) : html;
    const sample = sampleHtml(data);
    const mine = mineHtml(data);
    await writeFile(index, shown.replace('<!--mine-->', () => mine).replace('<!--sample-->', () => sample).replace('<!--categories-->', `<details class="all"><summary>${esc(summary)}</summary><nav aria-label="분야별 페이지"><ul>${list}</ul></nav></details>`));
  }
  const version = process.env.GITHUB_SHA?.slice(0, 8);
  if (repo && version) {
    const names = (await readdir(root)).filter((n) => n.endsWith('.js') || n === 'index.html');
    for (const name of [...names, ...[...files.keys()].map((p) => p.split('/').map(encodeURIComponent).join('/'))]) {
      const file = new URL(name, root);
      await writeFile(file, stamp(await readFile(file, 'utf8'), version));
    }
  }
  console.log(`페이지 ${files.size}개를 만들었습니다.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
