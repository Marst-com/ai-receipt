// 찾기: 찾는 것을 쓰거나 분야를 고르면 상위 항목 카드를 보여주고, 고른 것으로 영수증을 만든다.
import { buildReceipt, rankChange, priceLinks, findBrands, findCategories, SOURCE_LABELS, lowestLink, matchQuestion, genrankUrl } from './analyze.js';

const IMAGES = new Set([
  'products-electronics-audio', 'products-electronics-phones', 'products-electronics-wearables',
  'products-electronics-computers', 'products-electronics-tvs', 'products-electronics-gaming',
  'products-electronics-power', 'products-electronics-peripherals', 'products-electronics-speakers',
  'products-home-air', 'products-home-mattresses', 'products-home-vacuums',
  'products-home-furniture', 'products-home-appliances-small', 'products-beauty-suncare',
  'products-beauty-skincare', 'products-beauty-haircare', 'products-fashion-luggage',
  'products-fashion-shoes', 'products-food-coffee', 'products-health-vitamins',
  'products-pets-dog-food', 'products-sports-running', 'products-sports-camping',
  'software-entertainment-videostreaming', 'software-entertainment-musicstreaming',
  'software-productivity-notes', 'software-education-languages',
  'software-ecommerce-shopping', 'services-telecom-mvno',
]);

const SORTS = {
  rank: (a, b) => a.rank - b.rank,
  agree: (a, b) => (b.agree ?? -1) - (a.agree ?? -1) || a.rank - b.rank,
  rise: (a, b) => rise(b) - rise(a) || a.rank - b.rank,
};
const rise = (e) => (e.previousRank == null ? 0 : e.previousRank - e.rank);
const PAGE = 10;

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

// 데이터가 나온 GenRank.com 페이지로 가는 링크.
const source = (type, id) => {
  const box = linkList([{ label: 'GenRank.com 원본 보기', url: genrankUrl(type, id) }]);
  box.className = 'origin';
  return box;
};

export function createBrowse(data, matcher, onReceipt) {
  // 이름을 누르면 GenRank.com의 그 브랜드 페이지가 열린다. 주소가 없으면 글자만 둔다.
  const named = (tag, id, text, className) => {
    const node = document.createElement(tag);
    if (className) node.className = className;
    const slug = data.brands[id]?.slug;
    if (!slug || data.demo) {
      node.textContent = text;
      return node;
    }
    const a = document.createElement('a');
    a.textContent = text;
    a.href = genrankUrl('e', slug);
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.title = 'GenRank.com에서 보기';
    node.append(a);
    return node;
  };
  const $ = (id) => document.getElementById(id);
  let key = null;
  let picked = new Set();
  let sort = 'rank';
  let shown = PAGE;
  let asked = 0; // 펼쳐 둔 AI 질문

  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  // 담은 것을 나란히 놓는다. AI 모델별이 아니라 추천한 모델 수만 견준다.
  function renderCompare() {
    const category = data.categories.find((c) => c.key === key);
    const entries = [...(category?.brands ?? [])]
      .filter((e) => picked.has(String(e.id)))
      .sort((a, b) => a.rank - b.rank);
    $('compare').hidden = entries.length < 2;
    if (entries.length < 2) return $('compare').replaceChildren();

    const best = Math.max(...entries.map((e) => e.agree ?? -1));
    const table = el('table');
    const row = (label, cell) => {
      const tr = el('tr');
      const th = el('th', label);
      th.scope = 'row';
      tr.append(th, ...entries.map((e) => cell(e, data.brands[e.id])));
      table.append(tr);
    };
    row('상품', (e, brand) => {
      const th = named('th', e.id, brand.name);
      th.scope = 'col';
      return th;
    });
    row('AI 추천', (e) => {
      if (e.agree == null) return el('td', '데이터 없음');
      const td = el('td', null, e.agree === best ? 'best' : null);
      td.append(el('strong', `${e.agree}/${category.models}`),
        el('span', '●'.repeat(e.agree) + '○'.repeat(Math.max(0, category.models - e.agree)), 'dots'));
      return td;
    });
    row('추천 순위', (e) => el('td', `${e.rank}위`));
    row('지난주 대비', (e) => el('td', rankChange(e, data.rules.rankMove).text));
    row('주요 근거', (e, brand) => {
      const [top] = brand.sourceTypes ?? [];
      return el('td', top ? `${SOURCE_LABELS[top[0]] ?? '기타'} ${top[1]}%` : '데이터 없음');
    });
    row('공식 사이트 근거', (e, brand) =>
      el('td', brand.officialShare == null ? '계산할 수 없음' : `${brand.officialShare}%`));

    const scroll = el('div', null, 'scroll');
    scroll.append(table);
    $('compare').replaceChildren(el('h3', `AI 비교 · ${entries.length}개`), scroll);
  }

  function update() {
    renderCompare();
    onReceipt(key ? buildReceipt(data, key, [...picked], { browse: true }) : null);
  }

  // 상품 사진은 데이터에 없어서, 직접 그린 분야 그림을 쓴다.
  function picture(key, size) {
    const img = el('img');
    img.src = `img/${IMAGES.has(key) ? key : 'default'}.svg`;
    img.alt = '';
    img.width = img.height = size;
    return img;
  }

  function meter(category, entry) {
    if (entry.agree == null) return el('p', 'AI 동의 데이터 없음', 'meter-text');
    const box = el('div', null, 'agree');
    // 영수증과 같은 점 표시. 점 하나가 AI 모델 하나다.
    const bar = el('span', '●'.repeat(entry.agree) + '○'.repeat(Math.max(0, category.models - entry.agree)), 'dots');
    bar.setAttribute('aria-hidden', 'true');
    box.append(
      el('small', 'AI 추천도'),
      el('strong', `${Math.round((entry.agree / category.models) * 100)}%`),
      bar,
      el('span', `AI ${category.models}개 중 ${entry.agree}개가 자주 추천`),
    );
    return box;
  }

  // 설명과 출처, 공식 사이트. 데이터에 있는 것만 보여준다.
  function detail(entry) {
    const brand = data.brands[entry.id];
    const box = el('details');
    box.append(el('summary', '상세 정보'));
    box.append(el('p', brand.description ?? '등록된 설명이 없어요.', 'desc'));
    const mix = (brand.sourceTypes ?? []).slice(0, 3)
      .map(([type, share]) => `${SOURCE_LABELS[type] ?? '기타'} ${share}%`).join(' · ');
    if (mix) box.append(el('h4', 'AI가 근거로 든 출처'), el('p', mix));
    if (brand.site) {
      box.append(el('h4', '공식 사이트'), linkList([{ label: brand.site, url: `https://${brand.site}` }]));
    }
    if (brand.slug && !data.demo) box.append(source('e', brand.slug));
    return box;
  }

  function card(category, entry) {
    const id = String(entry.id);
    const name = data.brands[id].name;
    const li = el('li', null, 'card');

    const thumb = el('div', null, 'thumb');
    thumb.append(picture(category.key, 96), el('b', String(entry.rank)));

    const change = rankChange(entry, data.rules.rankMove);
    const info = el('div', null, 'info');
    info.append(named('h3', id, `${entry.rank}위 ${name}`));
    if (data.brands[id].description) info.append(el('p', data.brands[id].description, 'summary-line'));
    info.append(meter(category, entry), el('p', change.text, 'meter-text'), detail(entry));

    const buy = el('div', null, 'buy');
    const links = priceLinks(category.key, name);
    const lowest = lowestLink(category.key, name);
    if (lowest) {
      const red = linkList([lowest]);
      red.className = 'lowest';
      buy.append(red);
    }
    if (links.length > 1) buy.append(el('small', '판매처에서 가격 보기'));
    if (links.length) buy.append(linkList(links));
    const check = el('label', null, 'keep');
    const box = el('input');
    box.type = 'checkbox';
    box.checked = picked.has(id);
    li.classList.toggle('picked', box.checked);
    box.addEventListener('change', () => {
      if (box.checked) picked.add(id);
      else picked.delete(id);
      li.classList.toggle('picked', box.checked);
      update();
    });
    check.append(box, ' AI 비교에 담기');
    buy.append(check);

    li.append(thumb, info, buy);
    return li;
  }

  // AI에게 실제로 던진 질문. 하나를 고르면 답에 나온 이름을 횟수순으로 보여준다.
  function renderQuestions() {
    const category = data.categories.find((c) => c.key === key);
    const list = category?.questions ?? [];
    $('questions').hidden = !list.length;
    if (!list.length) return $('questions').replaceChildren();
    const current = list[asked] ?? list[0];

    const chips = el('div', null, 'asks');
    chips.append(...list.map((q) => {
      const button = el('button', q.text);
      button.type = 'button';
      button.setAttribute('aria-pressed', q === current);
      button.addEventListener('click', () => {
        asked = list.indexOf(q);
        renderQuestions();
      });
      return button;
    }));

    const picks = el('ol');
    picks.append(...current.picks.map((pick) => {
      const li = el('li');
      const links = lowestLink(category.key, pick.name);
      li.append(named('strong', pick.id, pick.name), el('span', `AI ${current.models}개 중 ${pick.count}개가 답에 넣음`));
      if (links) li.append(linkList([links]));
      return li;
    }));

    $('questions').replaceChildren(
      el('h3', 'AI에게 이렇게 물었어요'), chips,
      el('p', `"${current.text}"`, 'asked'), picks,
    );
    if (current.slug && !data.demo) $('questions').append(source('q', current.slug));
    if (current.sites.length) {
      $('questions').append(el('small', `답이 많이 참고한 곳: ${current.sites.join(', ')}`));
    }
  }

  function renderCards() {
    const category = data.categories.find((c) => c.key === key);
    const ordered = [...(category?.brands ?? [])].sort(SORTS[sort]);
    $('cards').replaceChildren(...ordered.slice(0, shown).map((e) => card(category, e)));
    $('cards-title').textContent = category ? `${category.name} · AI 추천 순위` : '';
    $('toolbar').hidden = !category;
    $('measured').hidden = !category || data.demo;
    if (category && !data.demo) {
      $('measured').replaceChildren(
        el('span', data.weekStart ? `${data.weekStart} 주 측정 · 출처: GenRank.com` : '출처: GenRank.com'),
        source('c', category.key),
      );
    }
    $('analysis').hidden = !category?.analysis;
    $('analysis').replaceChildren(...(category?.analysis ? [
      el('h3', 'AI 분석'),
      el('p', category.analysis),
      el('small', 'AI(Gemini)가 추천 집계를 보고 쓴 글이에요. 틀릴 수 있어요.'),
    ] : []));
    $('more').hidden = !category || shown >= ordered.length;
    for (const button of $('toolbar').querySelectorAll('[data-sort]')) {
      button.setAttribute('aria-pressed', button.dataset.sort === sort);
    }
  }

  function choose(next) {
    key = next;
    sort = 'rank';
    shown = PAGE;
    asked = 0;
    $('result').hidden = true; // 다른 분야로 가면 영수증은 접는다.
    const category = data.categories.find((c) => c.key === key);
    const ordered = [...(category?.brands ?? [])].sort(SORTS.rank);
    picked = new Set(ordered.slice(0, 3).map((e) => String(e.id)));
    $('browse').classList.toggle('open', Boolean(category));
    renderQuestions();
    renderCards();
    renderCategories();
    update();
  }

  const search = () => {
    const query = $('search').value.normalize('NFC');
    const ids = findBrands(query, matcher).flatMap((m) => m.ids);
    return findCategories(data.categories, query, ids);
  };

  // 분야가 하나로 좁혀지면 누르지 않아도 바로 보여준다.
  function type() {
    const list = search();
    const only = $('search').value.trim() && list.length === 1 ? list[0].key : null;
    if (only && only !== key) choose(only);
    const found = matchQuestion(data.categories.find((c) => c.key === key)?.questions, $('search').value);
    if (found >= 0 && found !== asked) {
      asked = found;
      renderQuestions();
    }
    if (only) return;
    if (!list.some((c) => c.key === key) && key) return choose(null);
    renderCategories();
  }

  // 고르기 전에는 분야별 1위를 보여주는 첫 화면, 고른 뒤에는 분야 메뉴.
  function renderCategories() {
    const list = search();
    $('no-category').hidden = list.length > 0;
    $('cats-title').hidden = Boolean(key) || !list.length;
    $('cats-title').replaceChildren('분야별 AI 추천 1위', el('small', data.demo ? '' : `${data.weekStart ? `${data.weekStart} 주 측정 · ` : ''}출처: GenRank.com`));
    $('cats').className = key ? 'strip' : 'tiles';
    $('cats').replaceChildren(...list.map((c) => {
      const button = el('button');
      button.type = 'button';
      button.setAttribute('aria-pressed', c.key === key);
      const first = c.brands.find((b) => b.rank === 1);
      button.append(picture(c.key, 28), el('strong', c.name));
      button.addEventListener('click', () => {
        choose(c.key === key ? null : c.key);
        scrollTo(0, 0);
      });
      const li = el('li');
      li.append(button);
      if (!key && first) li.append(named('small', first.id, `1위 ${data.brands[first.id].name}`));
      return li;
    }));
    if (key) {
      const on = $('cats').querySelector('[aria-pressed="true"]');
      if (on) $('cats').scrollLeft = on.parentElement.offsetLeft - $('cats').offsetLeft;
    }
  }

  $('search').addEventListener('input', type);
  $('search').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && key) $('cards-title').scrollIntoView({ block: 'start' });
  });
  for (const button of $('toolbar').querySelectorAll('[data-sort]')) {
    button.addEventListener('click', () => {
      sort = button.dataset.sort;
      renderCards();
    });
  }
  $('to-receipt').addEventListener('click', () => {
    $('result').hidden = false;
    $('result').scrollIntoView({ block: 'start' });
  });
  $('more').addEventListener('click', () => {
    shown += PAGE;
    renderCards();
  });
  $('home').addEventListener('click', () => {
    $('search').value = '';
    choose(null);
  });
  renderCategories();
  // 분야 페이지에서 넘어온 주소(?c=분야)는 바로 연다.
  const wanted = new URLSearchParams(location.search).get('c');
  if (data.categories.some((c) => c.key === wanted)) choose(wanted);
  return { refresh: update };
}
