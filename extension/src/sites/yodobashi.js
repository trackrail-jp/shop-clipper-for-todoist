// sites/yodobashi.js - ヨドバシ.com.
// Selectors measured on two live product pages:
//   /product/100000001001099348/ (サーレS) と /product/100000001009510449/ (ほほえみ)
// The label is only added when the user turns on 「サイト別のラベル」 in the
// settings (settings.siteLabels).

import { collapse } from '../lib.js';

const CODE_RE = /^\d{18}$/;
// Only the product page itself. /community/product/<code>/… (レビュー) and
// /ec/product/stock/<code>/ carry the same digits but none of the product DOM,
// so match the path from its start instead of searching the whole URL.
const PRODUCT_PATH_RE = /^\/product\/(\d{18})(?:\/|$)/;

export const yodobashi = {
  id: 'yodobashi',
  displayName: 'ヨドバシ.com',
  hostSuffixes: ['yodobashi.com'],
  urlPatterns: ['https://www.yodobashi.com/*', 'https://yodobashi.com/*'],
  label: 'Shopping_ヨドバシ',
  codeName: '商品コード',
  codeLabel: '【商品コード】',
  sourceLabel: 'Chrome拡張（ヨドバシ.com商品ページ）',

  isValidCode(value) {
    return typeof value === 'string' && CODE_RE.test(value);
  },

  codeFromUrl(url) {
    if (!url) return null;
    let path;
    try {
      path = new URL(url).pathname;
    } catch {
      path = String(url); // already a path, or not a URL at all
    }
    const m = PRODUCT_PATH_RE.exec(path);
    return m ? m[1] : null;
  },

  canonicalUrl(code) {
    return `https://www.yodobashi.com/product/${code}/`;
  },

  // "ヨドバシ.com - ブランド 商品名 通販【全品無料配達】" -> "ブランド 商品名"
  cleanPageTitle(title) {
    return collapse(
      collapse(title)
        .replace(/^ヨドバシ\.com\s*[-‐―ー－]\s*/i, '')
        .replace(/\s*通販【[^】]*】\s*$/, ''),
    );
  },

  // ⚠ Plain data only (handed to extractProductInfo through chrome.scripting).
  extractSpec: {
    // h1#products_maintitle is <span itemprop="brand">ブランド<br></span> plus
    // <span itemprop="name">商品名</span>, and its textContent glues the two
    // together with no space ("ティービーケー鼻洗浄器用…"), so read the two spans
    // and join them. The bare h1 stays as a fallback if that markup changes.
    // ⚠ [itemprop="name"] alone would also match the breadcrumbs - keep the
    // #products_maintitle scope.
    titleSelectors: [
      ['#products_maintitle [itemprop="brand"]', '#products_maintitle [itemprop="name"]'],
      '#products_maintitle',
    ],
    priceSelectors: ['#js_scl_unitPrice', '.productPrice'],
    // <span itemprop="price" content="926"> - digits only, hence `currency`.
    priceAttrSelectors: [{ sel: '[itemprop="price"]', attr: 'content' }],
    currency: '￥',
    // The code only ever comes from the URL here; there is no DOM field for it.
    codeAttrSelectors: [],
    // ヨドバシ has no <link rel="canonical">; og:url carries the /product/ URL.
    canonicalAttrSelectors: [
      { sel: 'link[rel="canonical"]', attr: 'href' },
      { sel: 'meta[property="og:url"]', attr: 'content' },
    ],
  },
};
