// 둘러보기: 분야를 고르면 상위 항목 카드를 보여주고, 고른 것으로 영수증을 만든다.
import { buildReceipt, rankChange, priceLinks } from './analyze.js';

// 분야 이름에 없는 흔한 검색어.
const KEYWORDS = {
  'products-electronics-audio': '이어폰 헤드폰 무선이어폰',
  'products-electronics-phones': '휴대폰 핸드폰 스마트폰 태블릿',
  'products-electronics-wearables': '워치 스마트워치 반지',
  'products-home-air': '공기청정기 에어컨 난방',
  'products-home-mattresses': '매트리스 침대',
  'products-beauty-suncare': '선크림 썬크림 자외선',
  'products-fashion-luggage': '캐리어 여행가방',
  'products-pets-dog-food': '강아지 사료 간식',
  'software-entertainment-videostreaming': 'ott 영상 드라마',
  'software-entertainment-musicstreaming': '음악 노래',
  'software-productivity-notes': '메모 노트',
  'software-education-languages': '영어 일본어 외국어 공부',
  'software-ecommerce-shopping': '쇼핑 오픈마켓',
  'services-telecom-mvno': '알뜰폰 요금제 통신',
};

export function linkList(links) {
  const box = document.createElement('div');
  box.className = 'links';
  box.append(...links.map(({ label, url }) => {
    const a = document.createElement('a');
    a.textContent = label;
    a.href = url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    return a;
  }));
  return box;
}

export function createBrowse(data, onReceipt) {
  const $ = (id) => document.getElementById(id);
  let key = null;
  let picked = new Set();

  const matches = (category, query) => {
    const words = [category.name, KEYWORDS[category.key] ?? '', ...category.brands.flatMap((b) =>
      [data.brands[b.id].name, ...(data.brands[b.id].aliases ?? [])])];
    return words.join(' ').toLowerCase().includes(query);
  };

  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function update() {
    onReceipt(key ? buildReceipt(data, key, [...picked], { browse: true }) : null);
  }

  function card(category, entry) {
    const id = String(entry.id);
    const li = el('li', null, 'card');
    const agree = entry.agree == null ? 'AI 동의 데이터 없음'
      : `AI ${category.models}개 중 ${entry.agree}개가 자주 추천`;
    const toggle = el('button', null, 'plain');
    toggle.type = 'button';
    const paint = () => {
      const on = picked.has(id);
      toggle.textContent = on ? '✓ 영수증에 담음' : '영수증에 담기';
      toggle.setAttribute('aria-pressed', on);
      li.classList.toggle('picked', on);
    };
    toggle.addEventListener('click', () => {
      if (!picked.delete(id)) picked.add(id);
      paint();
      update();
    });
    paint();
    li.append(
      el('h3', `${entry.rank}위 ${data.brands[id].name}`),
      el('p', `${agree} · ${rankChange(entry, data.rules.rankMove).text}`),
      toggle,
      linkList(priceLinks(category.key, data.brands[id].name)),
    );
    return li;
  }

  function choose(next) {
    key = next;
    const category = data.categories.find((c) => c.key === key);
    const ordered = [...(category?.brands ?? [])].sort((a, b) => a.rank - b.rank);
    picked = new Set(ordered.slice(0, 3).map((e) => String(e.id)));
    $('cards').replaceChildren(...ordered.slice(0, 10).map((e) => card(category, e)));
    renderCategories();
    update();
  }

  function renderCategories() {
    const query = $('search').value.trim().toLowerCase();
    const list = data.categories.filter((c) => !query || matches(c, query));
    $('no-category').hidden = list.length > 0;
    $('cats').replaceChildren(...list.map((c) => {
      const button = el('button', c.name);
      button.type = 'button';
      button.setAttribute('aria-pressed', c.key === key);
      button.addEventListener('click', () => {
        choose(c.key);
        $('cards').scrollIntoView({ block: 'start' });
      });
      const li = el('li', null, 'removable');
      li.append(button);
      return li;
    }));
  }

  $('search').addEventListener('input', renderCategories);
  renderCategories();
  return { refresh: update };
}
