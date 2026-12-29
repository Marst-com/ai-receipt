// data.json으로 분야·브랜드·질문마다 따로 열리는 정적 페이지를 만든다(검색엔진용).
// 내용은 첫 HTML에 그대로 들어가고, 모든 값은 이스케이프한다.
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { deflateSync, crc32 } from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { genrankUrl, rankChange, priceLinks, SOURCE_LABELS } from '../site/analyze.js';
import { homeHtml, flipsHtml, casesOf, catalogOf, trialOf, tally, flipText, encodeTrial, docketStats, statsText } from '../site/court.js';

const root = new URL('../site/', import.meta.url);
const esc = (v) => String(v).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const safe = (slug) => typeof slug === 'string' && /^[^/\\?#%:*"<>|]{1,120}$/.test(slug) && !/^\.+$/.test(slug);
const ext = (url, label) => `<a href="${esc(url)}" rel="noopener">${esc(label)}</a>`;

function page({ title, description, path, base, depth, body, week, image = 'og/main.png' }) {
  const up = '../'.repeat(depth);
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} | 살까 말까 재판</title>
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
<p><a href="${up}">살까 말까 재판</a></p>
${body}
<footer><p>${week ? `${esc(week)} 주 측정 · ` : ''}출처: ${ext('https://www.genrank.com/ko-kr', 'GenRank.com')} · 사건 구성과 집계는 이 앱의 계산이에요. AI끼리 동의해도 사실이 아닐 수 있어요.</p></footer>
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
  // 후보가 둘 이상인 질문은 법정으로 잇는다.
  const cases = new Map(casesOf(data).map((c) => [c.question, c]));
  const trial = (c) => `../../#${encodeTrial({ key: c.category.key, a: c.picks[0].pid, b: c.picks[1].pid, q: [c.qid] })}`;

  // 같은 답에 나온 상위 두 곳은 "A vs B"로 많이 찾으므로 비교 페이지를 따로 둔다.
  const catalog = catalogOf(data);
  const versus = new Map();
  for (const c of cases.values()) {
    const [x, y] = c.picks.slice(0, 2).map((p) => p.pid).sort();
    const found = safe(c.category.key) && trialOf(catalog, c.category.key, x, y);
    if (!found) continue;
    const { a, b, rows } = found;
    const slugs = `${a.slug}-vs-${b.slug}`;
    const path = `vs/${safe(a.slug) && safe(b.slug) && safe(slugs) ? slugs : `${c.category.key}-${x}-${y}`}/`;
    versus.set(c.question, { path, title: `${a.name} vs ${b.name}` });
    if (files.has(`${path}index.html`)) continue;
    const all = rows.map((r) => r.qid);
    const sum = tally(rows, all);
    const flip = flipText(found, sum, '아래 질문을 합치면');
    const side = (p) => {
      const links = priceLinks(c.category.key, p.name).map((l) => ext(l.url, l.label)).join(' · ');
      return `<h2>${p.slug ? ext(genrankUrl('e', p.slug), p.name) : esc(p.name)}</h2>
${p.rank == null ? '' : `<p>${esc(c.category.name)} 분야 ${p.rank}위</p>`}${p.description ? `<p>${esc(p.description)}</p>` : ''}
${links ? `<p>가격 확인: ${links}</p>` : ''}`;
    };
    add(path, {
      title: `${a.name} vs ${b.name}: AI는 누구를 더 추천할까`,
      description: `질문 ${sum.n}개에서 AI 추천 ${a.name} ${sum.a}표, ${b.name} ${sum.b}표. 어떤 상황에 누가 더 추천받는지 확인하세요.`,
      body: `<h1>${esc(a.name)} vs ${esc(b.name)}</h1>
<p><strong>질문 ${sum.n}개 합계: ${esc(a.name)} ${sum.a}표, ${esc(b.name)} ${sum.b}표</strong> (질문마다 AI ${c.question.models}개)</p>
${flip ? `<p>${esc(flip)}</p>` : ''}
<p><a href="${esc(`../../#${encodeTrial({ key: c.category.key, a: x, b: y })}`)}">내 쓰임새와 값을 넣고 재판하기</a></p>
<ul>${rows.map((r) => `<li>${ext(genrankUrl('q', r.question.slug), r.question.text)}: ${esc(a.name)} ${r.va}표, ${esc(b.name)} ${r.vb}표</li>`).join('')}</ul>
${side(a)}
${side(b)}`,
    });
  }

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
          description: cases.has(q) ? `AI 추천 ${cases.get(q).picks.slice(0, 2).map((c) => `${c.name} ${c.count}표`).join(' 대 ')}. 당신의 판결은?` : `"${q.text}"에 AI가 답한 이름: ${q.picks.map((p) => p.name).join(', ')}`,
          body: `<h1>${esc(q.text)}</h1><ol>${picks}</ol><p>${ext(genrankUrl('q', q.slug), 'GenRank.com에서 이 질문 보기')}</p><p><a href="../../c/${esc(category.key)}/">${esc(category.name)} 전체</a></p>${cases.has(q) ? `<p><a href="${esc(trial(cases.get(q)))}">이 사건 재판 열기</a></p>` : ''}${versus.has(q) ? `<p><a href="../../${esc(encodeURI(versus.get(q).path))}">${esc(versus.get(q).title)} 비교</a></p>` : ''}`,
        });
      }
      return `<li>${own ? `<a href="../../${esc(encodeURI(own))}">${esc(q.text)}</a>` : esc(q.text)}</li>`;
    }).join('');
    add(`c/${category.key}/`, {
      title: `${category.name} AI 추천`,
      description: `${category.name}에서 AI가 많이 추천한 곳: ${top}`,
      body: `<h1>${esc(category.name)} AI 추천</h1>
<p><a href="../../">살까 말까 재판 열기</a> · ${ext(genrankUrl('c', category.key), 'GenRank.com 순위 원본')}</p>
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

const night = [23, 19, 16];
const brass = [207, 168, 98];
const seal = [200, 54, 43];

// 홈 화면 아이콘: 어두운 바탕에 의사봉.
export const iconImage = (size) => png(size, size, (rect) => {
  const at = (n) => Math.round((n / 100) * size);
  const box = (x, y, w, h, color) => rect(at(x), at(y), at(w), at(h), color);
  box(0, 0, 100, 100, night);
  box(22, 22, 56, 24, brass);
  box(30, 18, 6, 32, brass);
  box(64, 18, 6, 32, brass);
  box(46, 46, 8, 30, brass);
  box(24, 78, 52, 8, seal);
});

async function main() {
  const [owner, repo] = (process.env.GITHUB_REPOSITORY ?? '').split('/');
  const base = repo ? `https://${owner.toLowerCase()}.github.io/${repo}/` : 'http://localhost:4180/';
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
    const stats = statsText(docketStats(casesOf(data)));
    await writeFile(index, html.replace('<!--flips-->', () => flipsHtml(data)).replace('<!--cases-->', () => found).replace('<!--stats-->', () => esc(stats)).replace('<!--categories-->', `<details class="all"><summary>${esc(summary)}</summary><nav aria-label="분야별 페이지"><ul>${list}</ul></nav></details>`));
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
