import { renderCourt } from './court.js';

const $ = (id) => document.getElementById(id);

async function loadData() {
  for (const url of ['data/data.json', 'data/demo.json']) {
    // 끝없이 기다리지 않고, 15초가 지나면 오류를 알리고 다시 불러오기를 보여 준다.
    const res = await fetch(url, { cache: 'no-cache', signal: AbortSignal.timeout(15000) });
    if (res.ok) return res.json();
    if (res.status !== 404) break;
  }
  throw new Error('data');
}

const slow = setTimeout(() => {
  $('status').textContent = '사건 기록을 받는 데 시간이 걸리고 있어요. 잠시만 기다려 주세요.';
}, 4000);
$('retry').addEventListener('click', () => location.reload());

try {
  const data = await loadData();
  clearTimeout(slow);
  $('status').hidden = true;
  // 예시 문구는 예시 데이터를 쓸 때만 넣는다. 첫 HTML에 있으면 실제 화면도 예시로 읽힌다.
  $('demo-banner').textContent = data.demo ? '지금은 가상의 브랜드로 만든 예시 데이터예요. 실제 판단에 쓰지 마세요.' : '';
  $('demo-banner').hidden = !data.demo;
  // 주간 수집이 실패하면 지난 측정이 남는다. 그 사실을 화면에서 알린다.
  if (!data.demo && Date.now() - Date.parse(data.collectedAt) > 9 * 86400000) {
    $('stale').textContent = `새 주 데이터를 아직 받아 오지 못했어요. ${data.weekStart} 주 측정을 보여 드려요.`;
    $('stale').hidden = false;
  }
  renderCourt({ intro: $('intro'), app: $('app'), list: $('list') }, data);
} catch {
  clearTimeout(slow);
  $('status').textContent = '데이터를 불러오지 못했어요. 인터넷 연결을 확인하고 다시 시도해 주세요.';
  $('status').hidden = false;
  $('retry').hidden = false;
}
