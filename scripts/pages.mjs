// data.json으로 분야·브랜드·질문마다 따로 열리는 정적 페이지를 만든다(검색엔진용).
// 내용은 첫 HTML에 그대로 들어가고, 모든 값은 이스케이프한다.
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { deflateSync, crc32 } from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { genrankUrl, rankChange, priceLinks, SOURCE_LABELS } from '../site/analyze.js';
import { homeHtml, SITUATIONS, situationsFor, findingsHtml } from '../site/cart.js';

const root = new URL('../site/', import.meta.url);
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const safe = (slug) => typeof slug === 'string' && /^[^/\\?#%:*"<>|]{1,120}$/.test(slug) && !/^\.+$/.test(slug);
const ext = (url, label) => `<a href="${esc(url)}" rel="noopener">${esc(label)}</a>`;

function page({ title, description, path, base, depth, body, week, image = 'og.png' }) {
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
<meta property="og:image" content="${esc(base + image)}">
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
  // 이 분야가 담기는 장바구니로 잇는다.
  const cartLinks = (key) => {
    const found = SITUATIONS.filter((s) => s.items.some(([k]) => k === key));
    return found.length
      ? found.map((s) => `<a href="../../#s=${s.key}">${esc(s.name)} 장바구니</a>`).join(' · ')
      : '<a href="../../">상황별 장바구니</a>';
  };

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
          body: `<h1>${esc(q.text)}</h1><ol>${picks}</ol><p>${ext(genrankUrl('q', q.slug), 'GenRank.com에서 이 질문 보기')}</p><p><a href="../../c/${esc(category.key)}/">${esc(category.name)} 전체</a></p><p>${cartLinks(category.key)}</p>`,
        });
      }
      return `<li>${own ? `<a href="../../${esc(encodeURI(own))}">${esc(q.text)}</a>` : esc(q.text)}</li>`;
    }).join('');
    add(`c/${category.key}/`, {
      title: `${category.name} AI 추천`,
      description: `${category.name}에서 AI가 많이 추천한 곳: ${top}`,
      body: `<h1>${esc(category.name)} AI 추천</h1>
<p>${cartLinks(category.key)} · ${ext(genrankUrl('c', category.key), 'GenRank.com 순위 원본')}</p>
<ol>${ordered.map((e) => `<li>${brandLink(e.id, data.brands[e.id].name)}${e.agree == null ? '' : ` — AI ${category.models}개 중 ${e.agree}개가 자주 추천`}, ${esc(rankChange(e, data.rules.rankMove).text)}</li>`).join('')}</ol>
${questions ? `<h2>AI에게 물은 질문</h2><ul>${questions}</ul>` : ''}`,
    });
  }

  // 상황 장바구니마다 주소와 미리보기가 따로 있는 페이지.
  for (const s of situationsFor(data)) {
    const rows = s.list.map((item) => {
      const top = item.options[0];
      const source = item.question ? genrankUrl('q', item.question.slug) : genrankUrl('c', item.category.key);
      const name = top.slug ? ext(genrankUrl('e', top.slug), top.name) : esc(top.name);
      return `<li>${esc(item.label)}: ${name} — ${ext(source, `AI ${top.models}개 중 ${top.count}개`)}${item.question ? `<br><small>“${esc(item.question.text)}”</small>` : ''}</li>`;
    }).join('');
    add(`s/${s.key}/`, {
      title: `${s.name} 장바구니: 살 것 ${s.list.length}가지`,
      description: s.list.map((i) => `${i.label} ${i.options[0].name}`).join(', ').slice(0, 150),
      image: `og/${s.key}.png`,
      body: `<h1>${esc(s.name)} 장바구니</h1>
<p><a href="../../#s=${s.key}">이 장바구니 열고 체크하기</a></p>
${findingsHtml(data, s.list)}
<h2>담기는 것</h2>
<ul>${rows}</ul>
<p>${week ? `${esc(week)} 주 측정 · ` : ''}출처: GenRank.com</p>`,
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

// GitHub Pages는 파일을 10분간 캐시한다. 배포 직후 옛 화면과 새 코드가 섞이면 멈추므로,
// 코드와 스타일 주소에 배포 버전을 붙인다.
export const stamp = (text, version) => text.replace(/((?:src|href)="(?:\.\.\/)*|from '\.\/)([\w-]+\.(?:js|css))(?=["'])/g, `$1$2?v=${version}`);

// 사각형만으로 PNG를 만든다. 글꼴이 필요 없다.
function png(W, H, draw) {
  const raw = Buffer.alloc((W * 3 + 1) * H);
  const rect = (x, y, w, h, [r, g, b]) => {
    for (let j = y; j < y + h; j++) {
      for (let i = x; i < x + w; i++) raw.set([r, g, b], j * (W * 3 + 1) + 1 + i * 3);
    }
  };
  draw(rect);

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

const ink = [28, 27, 25];
const red = [200, 50, 30];

// 공유 그림: 영수증 모양.
export const ogImage = () => png(1200, 630, (rect) => {
  rect(0, 0, 1200, 630, [241, 238, 230]);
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
});

// 홈 화면 아이콘: 빨간 바탕에 영수증과 체크 줄.
export const iconImage = (size) => png(size, size, (rect) => {
  const at = (n) => Math.round((n / 100) * size);
  const box = (x, y, w, h, color) => rect(at(x), at(y), at(w), at(h), color);
  box(0, 0, 100, 100, red);
  box(24, 16, 52, 68, [255, 255, 255]);
  for (const y of [30, 46, 62]) {
    box(32, y, 8, 8, red);
    box(46, y + 2, 22, 4, ink);
  }
});

async function main() {
  const [owner, repo] = (process.env.GITHUB_REPOSITORY ?? '').split('/');
  const base = repo ? `https://${owner.toLowerCase()}.github.io/${repo}/` : 'http://localhost:4180/';
  await writeFile(new URL('og.png', root), ogImage());
  for (const size of [180, 192, 512]) await writeFile(new URL(`icon-${size}.png`, root), iconImage(size));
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
    const found = homeHtml(data);
    await writeFile(index, html.replace('<!--carts-->', () => found).replace('<!--categories-->', `<details class="all"><summary>${esc(summary)}</summary><nav aria-label="분야별 페이지"><ul>${list}</ul></nav></details>`));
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
