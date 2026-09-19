// sites/amazon.js - Amazon.co.jp.
// Everything Amazon-specific lives here. lib / core / background stay
// site-agnostic, so adding a shop means adding a file next to this one and one
// line in index.js. ⚠ manifest.json host_permissions is the one place that can
// NOT be generated from here - see README「対応サイトを追加する手順」.

import { collapse } from '../lib.js';

const ASIN_RE = /^[A-Z0-9]{10}$/;
const ASIN_URL_RE =
  /\/(?:dp|gp\/product|gp\/aw\/d|exec\/obidos\/ASIN|o\/ASIN)\/([A-Z0-9]{10})(?=[/?#]|$)/;

export const amazon = {
  id: 'amazon',
  displayName: 'Amazon',
  hostSuffixes: ['amazon.co.jp'],
  urlPatterns: ['https://www.amazon.co.jp/*', 'https://amazon.co.jp/*'],
  label: 'Shopping_Amazon',
  codeName: 'ASIN',
  codeLabel: '【ASIN】',
  sourceLabel: 'Chrome拡張（Amazon商品ページ）',

  isValidCode(value) {
    return typeof value === 'string' && ASIN_RE.test(value);
  },

  // Matched against the whole URL, not just the path: the canonical link puts a
  // Japanese slug before /dp/, and search-result links add /ref=... after it.
  codeFromUrl(url) {
    if (!url) return null;
    const m = ASIN_URL_RE.exec(String(url));
    return m ? m[1] : null;
  },

  canonicalUrl(code) {
    return `https://www.amazon.co.jp/dp/${code}`;
  },

  // "Amazon.co.jp: 商品名 : カテゴリ" / "Amazon | 商品名 | ブランド | カテゴリ" -> "商品名"
  cleanPageTitle(title) {
    let t = collapse(title);
    const colon = /^Amazon\.co\.jp\s*[:：]\s*/i;
    const pipe = /^Amazon(?:\.co\.jp)?\s*[|｜]\s*/i;
    if (colon.test(t)) {
      t = t.replace(colon, '');
      const parts = t.split(' : ');
      if (parts.length > 1) t = parts.slice(0, -1).join(' : ');
    } else if (pipe.test(t)) {
      t = t.replace(pipe, '').split(/\s[|｜]\s/)[0];
    }
    return collapse(t);
  },

  // ⚠ Plain data only: this object is handed to extractProductInfo as a
  // chrome.scripting argument, so a RegExp or a function would not survive.
  extractSpec: {
    titleSelectors: ['#productTitle', '#ebooksProductTitle', '#title'],
    priceSelectors: [
      '#corePriceDisplay_desktop_feature_div .priceToPay .a-offscreen',
      '#corePriceDisplay_desktop_feature_div .a-price .a-offscreen',
      '#corePrice_desktop .a-price .a-offscreen',
      '#corePrice_feature_div .a-price .a-offscreen',
      '#apex_desktop .a-price .a-offscreen',
      '#tp_price_block_total_price_ww .a-offscreen',
      '#price_inside_buybox',
      '#newBuyBoxPrice',
      '#kindle-price',
      '#priceblock_dealprice',
      '#priceblock_ourprice',
    ],
    // .a-offscreen can hold whitespace only; fall back to the visible parts.
    priceWholeSelectors: [
      '#corePriceDisplay_desktop_feature_div .a-price-whole',
      '#corePrice_feature_div .a-price-whole',
    ],
    priceSymbolSelectors: ['.a-price-symbol'],
    codeAttrSelectors: [{ sel: '#ASIN, input[name="ASIN"]', attr: 'value' }],
    canonicalAttrSelectors: [{ sel: 'link[rel="canonical"]', attr: 'href' }],
  },
};
