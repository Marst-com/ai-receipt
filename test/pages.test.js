import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPages, iconImage, stamp } from '../scripts/pages.mjs';

const data = {
  weekStart: '2026-12-27',
  shows: {
    1: { id: 1, name: '<b>모카', slug: '모카', also: [], aired: true, url: 'https://www.tvmaze.com/shows/1', seasons: [{ n: 1, minutes: [60, 70] }] },
    2: { id: 2, name: '하루', slug: '../x', also: [], url: 'https://www.tvmaze.com/shows/2', seasons: [{ n: 1, minutes: [30] }] },
  },
  categories: [{ key: 'tv', name: '드라마', questions: [{ slug: 'binge', text: '정주행 추천', models: 6, told: 0, picks: [{ id: 1, count: 4 }, { id: 2, count: 2 }] }] }],
};

test('작품·질문·분야 페이지에 시간, 출처, 원본 링크가 들어간다', () => {
  const files = buildPages(data, 'https://x.example/');
  assert.deepEqual([...files.keys()].sort(), ['c/tv/index.html', 'e/모카/index.html', 'q/binge/index.html']);
  const show = files.get('e/모카/index.html');
  assert.match(show, /다 보는 데 2시간 10분/);
  assert.match(show, /1화까지<\/td><td>00:00/);
  assert.match(show, /href="\.\.\/\.\.\/#d=1"/);
  assert.match(show, /genrank\.com\/ko-kr\/q\/binge/);
  assert.ok(!show.includes('<b>모카'));
  const question = files.get('q/binge/index.html');
  assert.ok(question.indexOf('하루') < question.lastIndexOf('모카'));
  for (const html of files.values()) {
    assert.match(html, /2026-12-27 주 측정 · 출처: <a href="https:\/\/www\.genrank\.com\/ko-kr"/);
    assert.match(html, /og:image" content="https:\/\/x\.example\/og\/main\.png"/);
  }
});

test('홈 화면 아이콘은 PNG다', () => {
  assert.equal(iconImage(192).subarray(1, 4).toString(), 'PNG');
  assert.equal(iconImage(192).readUInt32BE(16), 192);
});

test('배포할 때 코드와 스타일 주소에 버전을 붙인다', () => {
  assert.equal(stamp('<script type="module" src="app.js"></script><link href="../../style.css">', 'ab12'),
    '<script type="module" src="app.js?v=ab12"></script><link href="../../style.css?v=ab12">');
  assert.equal(stamp("import { a } from './shows.js';", 'ab12'), "import { a } from './shows.js?v=ab12';");
  assert.equal(stamp('<a href="https://x.example/a.js">', 'ab12'), '<a href="https://x.example/a.js">');
});
