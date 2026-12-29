// data.json으로 작품·질문·분야마다 따로 열리는 정적 페이지를 만든다(검색엔진용).
// 내용은 첫 HTML에 그대로 들어가고, 모든 값은 이스케이프한다.
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { deflateSync, crc32 } from 'node:zlib';
import { pathToFileURL } from 'node:url';
import {
  askedFor, bingeFact, clock, esc, factText, genrankUrl, homeHtml, seasonName, seasonTotal, span, sum,
} from '../site/shows.js';

const root = new URL('../site/', import.meta.url);
const safe = (slug) => typeof slug === 'string' && /^[^/\\?#%:*"<>|]{1,120}$/.test(slug) && !/^\.+$/.test(slug);
const ext = (url, label) => `<a href="${esc(url)}" rel="noopener">${esc(label)}</a>`;
const BEDTIME = 23 * 60;

function page({ title, description, path, base, body, week }) {
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} | 한 편만 더</title>
<meta name="description" content="${esc(description)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="website">
<meta property="og:url" content="${esc(base + encodeURI(path))}">
<meta property="og:image" content="${esc(`${base}og/main.png`)}">
<link rel="canonical" href="${esc(base + encodeURI(path))}">
<link rel="icon" href="../../icon-192.png">
<link rel="stylesheet" href="../../style.css">
</head>
<body class="sheet">
<main class="wrap doc">
<p><a href="../../">한 편만 더</a></p>
${body}
<footer><p>${week ? `${esc(week)} 주 측정 · ` : ''}출처: ${ext('https://www.genrank.com/ko-kr', 'GenRank.com')} · 회차 길이: ${ext('https://www.tvmaze.com', 'TVmaze')}(CC BY-SA). 시각과 날짜는 이 앱의 계산이에요. AI끼리 동의해도 사실이 아닐 수 있어요.</p></footer>
</main>
</body>
</html>
`;
}

// 주소 → HTML. 파일로 쓰기 전의 결과라 테스트할 수 있다.
export function buildPages(data, base) {
  const files = new Map();
  const add = (path, options) => files.set(`${path}index.html`, page({ ...options, path, base, week: data.weekStart }));
  const showPath = (show) => (safe(show.slug) ? `e/${show.slug}/` : null);
  const showLink = (show) => (showPath(show) ? `<a href="../../${esc(encodeURI(showPath(show)))}">${esc(show.name)}</a>` : esc(show.name));

  for (const show of Object.values(data.shows)) {
    const path = showPath(show);
    if (!path) continue;
    const { n, minutes } = show.seasons[0];
    const total = sum(minutes);
    let at = BEDTIME;
    const nights = minutes.slice(0, 6).map((m, i) => `<tr><td>${i + 1}화까지</td><td>${clock(at += m)}</td></tr>`).join('');
    const paces = [1, 2, 3, 4].map((d) => `<tr><td>하루 ${d}편</td><td>${Math.ceil(minutes.length / d)}일</td></tr>`).join('');
    add(path, {
      title: `${show.name} 정주행 시간: ${minutes.length}화 ${span(total)}`,
      description: `${show.name} ${seasonName(n)}은 ${minutes.length}화, 다 보면 ${span(total)}. 하루 2편이면 ${Math.ceil(minutes.length / 2)}일. 밤 11시에 시작하면 1화는 ${clock(BEDTIME + minutes[0])}에 끝나요.`,
      body: `<h1>${esc(show.name)}, 다 보는 데 ${span(total)}</h1>
<p>${seasonName(n)} ${minutes.length}화 기준이에요.${show.aired ? ' 방송 편성 시간이라 광고가 들어 있을 수 있어요.' : ''}</p>
<a class="go" href="../../#d=${show.id}">오늘 밤 몇 시에 잘지 보기</a>
<h2>밤 11시에 시작하면</h2><table>${nights}</table>
<h2>며칠이면 다 볼까</h2><table>${paces}</table>
${show.seasons.length > 1 ? `<h2>시즌마다</h2><table>${show.seasons.map((s) => `<tr><td>${seasonName(s.n)} ${s.minutes.length}화</td><td>${span(sum(s.minutes))}</td></tr>`).join('')}</table>` : ''}
<h2>AI가 이 작품을 꺼낸 질문</h2><ul>${askedFor(data, show.id).map((q) => `<li>${safe(q.slug) ? `<a href="../../q/${esc(encodeURI(q.slug))}/">${esc(q.text)}</a>` : esc(q.text)} AI ${q.models}곳 중 ${q.count}곳 · ${ext(genrankUrl('q', q.slug), 'GenRank')}</li>`).join('')}</ul>
<p>${ext(genrankUrl('e', show.slug), 'GenRank.com에서 이 작품 보기')} · ${ext(show.url, 'TVmaze 회차 정보')}</p>`,
    });
  }

  for (const category of data.categories) {
    for (const q of category.questions.filter((x) => safe(x.slug))) {
      const rows = q.picks.map((p) => ({ ...p, show: data.shows[p.id], total: seasonTotal(data.shows[p.id]) })).sort((a, b) => a.total - b.total);
      add(`q/${q.slug}/`, {
        title: `${q.text} 짧은 것부터`,
        description: `AI가 답한 ${rows.length}편을 다 보는 시간 순서로. 가장 짧은 건 ${rows[0].show.name} ${span(rows[0].total)}, 가장 긴 건 ${rows.at(-1).show.name} ${span(rows.at(-1).total)}.`,
        body: `<h1>${esc(q.text)}</h1>
<p>AI ${q.models}곳이 답한 ${rows.length}편을 짧은 것부터 늘어놓았어요. 시간은 첫 시즌을 다 보는 시간이고, 길이를 말해 준 AI는 ${q.told}곳이에요.</p>
<table><tr><th>작품</th><th>다 보는 시간</th></tr>${rows.map((r) => `<tr><td>${showLink(r.show)}<br><small>AI ${q.models}곳 중 ${r.count}곳</small></td><td>${span(r.total)}</td></tr>`).join('')}</table>
<p>${ext(genrankUrl('q', q.slug), 'GenRank.com에서 이 질문 보기')} · <a href="../../c/${esc(category.key)}/">${esc(category.name)} 질문 전체</a></p>`,
      });
    }
    if (!safe(category.key)) continue;
    const ids = [...new Set(category.questions.flatMap((q) => q.picks.map((p) => p.id)))];
    const shortest = ids.map((id) => data.shows[id]).sort((a, b) => seasonTotal(a) - seasonTotal(b));
    add(`c/${category.key}/`, {
      title: `${category.name} 정주행 시간`,
      description: `AI가 추천한 ${category.name} ${ids.length}편을 다 보는 데 걸리는 시간. 가장 짧은 건 ${shortest[0].name} ${span(seasonTotal(shortest[0]))}.`,
      body: `<h1>${esc(category.name)}, 다 보는 데 몇 시간?</h1>
<p>${ext(genrankUrl('c', category.key), 'GenRank.com 순위 원본')}</p>
<table>${shortest.map((s) => `<tr><td>${showLink(s)}</td><td>${span(seasonTotal(s))}</td></tr>`).join('')}</table>
<h2>AI에게 물은 질문</h2><ul>${category.questions.map((q) => `<li>${safe(q.slug) ? `<a href="../../q/${esc(encodeURI(q.slug))}/">${esc(q.text)}</a>` : esc(q.text)}</li>`).join('')}</ul>`,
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

const night = [28, 33, 31];
const block = [15, 18, 17];
const off = [58, 66, 62];
const lamp = [255, 210, 87];

// 홈 화면 아이콘: 밤 아파트에 창문 하나만 켜져 있다.
export const iconImage = (size) => png(size, size, (rect) => {
  const at = (n) => Math.round((n * size) / 100);
  rect(0, 0, size, size, night);
  rect(at(20), at(18), at(60), size - at(18), block);
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 2; col++) rect(at(28 + col * 24), at(27 + row * 23), at(20), at(16), row === 1 && col === 1 ? lamp : off);
  }
});

async function main() {
  const [owner, repo] = (process.env.GITHUB_REPOSITORY ?? '').split('/');
  const base = repo ? `https://${owner.toLowerCase()}.github.io/${repo}/` : 'http://localhost:4180/';
  for (const size of [180, 192, 512]) await writeFile(new URL(`icon-${size}.png`, root), iconImage(size));
  let data;
  try {
    data = JSON.parse(await readFile(new URL('data/data.json', root), 'utf8'));
  } catch {
    console.log('data.json이 없어 작품별 페이지는 만들지 않습니다.');
    return;
  }
  const files = buildPages(data, base);
  const encoded = [...files.keys()].map((p) => p.split('/').map(encodeURIComponent).join('/'));
  for (const [i, html] of [...files.values()].entries()) {
    const target = new URL(encoded[i], root);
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

  // 첫 HTML에도 내용이 보이게 한다. 저장소의 파일은 바꾸지 않도록 배포할 때만 쓴다.
  if (repo) {
    const index = new URL('index.html', root);
    const html = await readFile(index, 'utf8');
    await writeFile(index, html.replace('<!--fact-->', () => esc(factText(bingeFact(data)))).replace('<!--list-->', () => homeHtml(data)));
  }
  const version = process.env.GITHUB_SHA?.slice(0, 8);
  if (repo && version) {
    const names = (await readdir(root)).filter((n) => n.endsWith('.js') || n === 'index.html');
    for (const name of [...names, ...encoded]) {
      const file = new URL(name, root);
      await writeFile(file, stamp(await readFile(file, 'utf8'), version));
    }
  }
  console.log(`페이지 ${files.size}개를 만들었습니다.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
