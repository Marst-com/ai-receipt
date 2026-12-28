// 11번가 상품검색 API로 제품마다 가장 싼 상품(가격·사진·상품 페이지)을 찾는다. 수집할 때만 부른다.
// 키는 환경 변수로만 받고 출력하지 않는다.
const BASE = 'https://openapi.11st.co.kr/openapi/OpenApiService.tmall';
// 본품이 아닌 것. 액세서리가 늘 가장 싸서 거르지 않으면 최저가가 엉뚱해진다.
const NOT_ITEM = /케이스|커버|필름|거치대|받침|충전|케이블|이어팁|이어패드|스트랩|밴드|키링|파우치|보관함|부품|필터|호환|전용|중고|리퍼|렌탈|대여|사은품|스티커|네임택|보호/;

const squash = (text) => text.toLowerCase().replace(/[^0-9a-z가-힣]+/g, '');
const decode = (text) => text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').trim();

export function parseProducts(xml) {
  return [...xml.matchAll(/<Product>([\s\S]*?)<\/Product>/g)].map(([, body]) => {
    const tag = (...names) => {
      for (const name of names) {
        const found = body.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
        if (found) return decode(found[1]);
      }
      return '';
    };
    // 안내 문서의 표와 예시가 서로 다른 이름을 써서 둘 다 읽는다.
    return {
      title: tag('ProductName'),
      price: Number(tag('SalePrice') || tag('ProductPrice')),
      url: tag('DetailPageUrl', 'ProductDetailUrl'),
      image: tag('ProductImage', 'ImageUrl', 'ProductImage300'),
    };
  });
}

// 주소는 11번가 것만, https로 바꿔서 쓴다.
function safe(address) {
  try {
    const url = new URL(address);
    if (!/(^|\.)(11st\.co\.kr|011st\.com)$/.test(url.hostname)) return null;
    url.protocol = 'https:';
    return url.href;
  } catch {
    return null;
  }
}

export function cheapest(products, names) {
  const wanted = names.map((n) => n.toLowerCase().split(/[^0-9a-z가-힣]+/).filter(Boolean)).filter((t) => t.length);
  const usable = products.filter((p) => {
    const title = squash(p.title);
    const name = wanted.find((tokens) => tokens.every((t) => title.includes(t)));
    return name && p.price > 0 && safe(p.url) && !(NOT_ITEM.test(p.title) && !NOT_ITEM.test(name.join(' ')));
  }).sort((a, b) => a.price - b.price);
  if (!usable.length) return null;
  // 가운데 값보다 한참 싼 것은 액세서리나 옵션 미끼로 본다.
  const median = usable[Math.floor(usable.length / 2)].price;
  const best = usable.find((p) => p.price >= median * 0.4);
  const image = safe(best.image);
  return { shop: '11번가', title: best.title, price: best.price, url: safe(best.url), ...(image && { image }) };
}

export async function addOffers(data, { key, fetchImpl = fetch, wait, gap = 500, log = console.log }) {
  const sleep = wait ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  const seen = new Set();
  let found = 0;
  for (const category of data.categories.filter((c) => c.key.startsWith('products-'))) {
    for (const { id } of category.brands) {
      if (seen.has(id)) continue;
      seen.add(id);
      const brand = data.brands[id];
      const url = new URL(BASE);
      url.search = new URLSearchParams({ key, apiCode: 'ProductSearch', keyword: brand.name, pageSize: '200' });
      try {
        if (seen.size > 1) await sleep(gap);
        const res = await fetchImpl(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const xml = new TextDecoder('euc-kr').decode(await res.arrayBuffer());
        const code = xml.match(/<(?:ErrorCode|code)>\s*(\d+)\s*</i)?.[1];
        // 키 문제나 하루 한도 초과는 더 불러도 같다.
        if (code && ['003', '004', '005', '013'].includes(code.padStart(3, '0'))) {
          log(`11번가 검색을 멈춥니다: 오류 ${code}`);
          break;
        }
        const offer = cheapest(parseProducts(xml), [brand.name, ...(brand.aliases ?? [])]);
        if (offer) {
          brand.offer = offer;
          found++;
        }
      } catch (error) {
        // 주소에 키가 들어 있으므로 오류 내용은 찍지 않는다.
        log(`11번가 검색 실패: ${brand.name}`);
      }
    }
  }
  log(`11번가 최저가: ${found}/${seen.size}개 제품`);
  return data;
}
