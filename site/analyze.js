// 화면, 정적 페이지, 테스트가 함께 쓰는 것.

export function rankChange(entry, rankMove) {
  if (entry.previousRank == null) return { status: 'unknown', text: '지난주 기록 없음' };
  const diff = entry.previousRank - entry.rank;
  const path = `${entry.previousRank}위 → ${entry.rank}위`;
  return Math.abs(diff) >= rankMove
    ? { status: 'moved', text: `크게 바뀜 (${path})` }
    : { status: 'steady', text: `비슷해요 (${path})` };
}

export const SOURCE_LABELS = {
  portal: '포털', social: '소셜', community: '커뮤니티', directory: '디렉터리', shopping: '쇼핑',
  media: '언론', reference: '백과·자료', public: '공공', other: '기타',
};

export const WARNING = 'AI끼리 동의해도 사실이 아닐 수 있어요. 결제 전에 공식 정보를 확인하세요.';

// 앱은 가격을 모으지 않는다. 누르면 해당 사이트의 검색 결과가 열린다.
export function priceLinks(categoryKey, name) {
  if (categoryKey.startsWith('demo-')) return [];
  if (categoryKey.startsWith('products-')) {
    const q = encodeURIComponent(name);
    return [
      { label: '네이버 가격비교', url: `https://search.shopping.naver.com/search/all?query=${q}` },
      { label: '다나와', url: `https://search.danawa.com/dsearch.php?query=${q}` },
      { label: '에누리', url: `https://price.enuri.com/search?keyword=${q}` },
      { label: '쿠팡', url: `https://www.coupang.com/np/search?q=${q}` },
      { label: '11번가', url: `https://search.11st.co.kr/pc/total-search?kwd=${q}` },
      { label: 'G마켓', url: `https://www.gmarket.co.kr/n/search?keyword=${q}` },
    ];
  }
  const paid = /^(services-telecom|software-entertainment|software-education)/.test(categoryKey);
  const q = encodeURIComponent(paid ? `${name} 요금` : name);
  const label = paid ? '네이버에서 요금 찾아보기' : '네이버에서 찾아보기';
  return [{ label, url: `https://search.naver.com/search.naver?query=${q}` }];
}

// 보여주는 데이터가 나온 GenRank.com 페이지. type: c(분야), e(브랜드), q(질문)
export const genrankUrl = (type, id) => `https://www.genrank.com/ko-kr/${type}/${encodeURIComponent(id)}`;
