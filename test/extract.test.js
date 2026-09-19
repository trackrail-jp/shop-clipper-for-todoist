import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { extractProductInfo } from '../extension/src/extract.js';
import { extractSpecTable } from '../extension/src/sites/index.js';
import { fakeDocument } from './helpers.js';

const TABLE = extractSpecTable();
const URL_DP = 'https://www.amazon.co.jp/dp/B0FPCWWBCH?th=1';
const URL_YODO = 'https://www.yodobashi.com/product/100000001001099348/';

function withPage(map, { title = 'Amazon.co.jp: 商品 : カテゴリ', href = URL_DP } = {}) {
  globalThis.document = fakeDocument(map, title);
  globalThis.location = { href, hostname: new URL(href).hostname };
}

afterEach(() => {
  delete globalThis.document;
  delete globalThis.location;
});

test('Amazon: reads title, primary price, #ASIN and canonical link', () => {
  withPage({
    '#productTitle': { textContent: '\n   USB 3.0 延長ケーブル   3M \n' },
    '#corePriceDisplay_desktop_feature_div .priceToPay .a-offscreen': { textContent: '￥999' },
    '#ASIN, input[name="ASIN"]': { value: 'B0FPCWWBCH' },
    'link[rel="canonical"]': { href: 'https://www.amazon.co.jp/dp/B0FPCWWBCH' },
  });
  assert.deepEqual(extractProductInfo(TABLE), {
    url: URL_DP,
    pageTitle: 'Amazon.co.jp: 商品 : カテゴリ',
    title: 'USB 3.0 延長ケーブル 3M',
    price: '￥999',
    domCode: 'B0FPCWWBCH',
    canonicalUrl: 'https://www.amazon.co.jp/dp/B0FPCWWBCH',
  });
});

test('Amazon: falls back through title and price selectors', () => {
  withPage({
    '#productTitle': { textContent: '   ' },
    '#ebooksProductTitle': { textContent: 'Kindle 本のタイトル' },
    '#kindle-price': { textContent: '￥1,210' },
  });
  const info = extractProductInfo(TABLE);
  assert.equal(info.title, 'Kindle 本のタイトル');
  assert.equal(info.price, '￥1,210');
  assert.equal(info.domCode, '');
  assert.equal(info.canonicalUrl, '');
});

test('Amazon: uses visible symbol + whole when .a-offscreen is empty', () => {
  withPage({
    '#title': { textContent: '古いレイアウトの商品' },
    '#corePriceDisplay_desktop_feature_div .priceToPay .a-offscreen': { textContent: '' },
    '#corePrice_feature_div .a-price-whole': { textContent: '2,480' },
    '.a-price-symbol': { textContent: '¥' },
  });
  const info = extractProductInfo(TABLE);
  assert.equal(info.title, '古いレイアウトの商品');
  assert.equal(info.price, '¥2,480');
});

test('Amazon: defaults the currency symbol and tolerates elements without values', () => {
  withPage({
    '#corePriceDisplay_desktop_feature_div .a-price-whole': { textContent: '500' },
    '#ASIN, input[name="ASIN"]': { value: '' },
    'link[rel="canonical"]': { href: '' },
  });
  const info = extractProductInfo(TABLE);
  assert.equal(info.title, '');
  assert.equal(info.price, '￥500');
  assert.equal(info.domCode, '');
  assert.equal(info.canonicalUrl, '');
});

test('Amazon: live-page structure - whitespace-only .a-offscreen nodes are skipped', () => {
  // As observed on B0FPCWWBCH (2026-09-11): the first two price nodes hold " ".
  withPage(
    {
      '#productTitle': { textContent: ' USB 3.0 延長ケーブル 1M ' },
      '#corePriceDisplay_desktop_feature_div .priceToPay .a-offscreen': { textContent: ' ' },
      '#corePriceDisplay_desktop_feature_div .a-price .a-offscreen': { textContent: ' ' },
      '#corePrice_feature_div .a-price .a-offscreen': { textContent: '￥999' },
      '#apex_desktop .a-price .a-offscreen': { textContent: ' ' },
      '#ASIN, input[name="ASIN"]': { value: 'B0FPCWWBCH' },
    },
    { href: 'https://www.amazon.co.jp/dp/B0FPCWWBCH?th=1' },
  );
  const info = extractProductInfo(TABLE);
  assert.equal(info.price, '￥999');
  assert.equal(info.title, 'USB 3.0 延長ケーブル 1M');
  assert.equal(info.domCode, 'B0FPCWWBCH');
});

// --- ヨドバシ.com: fixed from the live page on 2026-09-14 -------------------

test('ヨドバシ: joins brand + name and reads the price and og:url', () => {
  withPage(
    {
      // The h1 textContent glues the two spans together with no space, which is
      // why the spec reads them separately: "ティービーケー鼻洗浄器用…".
      '#products_maintitle [itemprop="brand"]': { textContent: 'ティービーケー' },
      '#products_maintitle [itemprop="name"]': {
        textContent: '鼻洗浄器用洗浄剤 ハナクリーンS専用洗浄剤 （50包入） サーレS',
      },
      '#products_maintitle': { textContent: 'ティービーケー鼻洗浄器用洗浄剤 ハナクリーンS専用洗浄剤 （50包入） サーレS' },
      '#js_scl_unitPrice': { textContent: '￥926' },
      '[itemprop="price"]': { content: '926' },
      'meta[property="og:url"]': { content: URL_YODO },
    },
    {
      title: 'ヨドバシ.com - ティービーケー 鼻洗浄器用洗浄剤 ハナクリーンS専用洗浄剤 （50包入） サーレS 通販【全品無料配達】',
      href: URL_YODO,
    },
  );
  assert.deepEqual(extractProductInfo(TABLE), {
    url: URL_YODO,
    pageTitle:
      'ヨドバシ.com - ティービーケー 鼻洗浄器用洗浄剤 ハナクリーンS専用洗浄剤 （50包入） サーレS 通販【全品無料配達】',
    title: 'ティービーケー 鼻洗浄器用洗浄剤 ハナクリーンS専用洗浄剤 （50包入） サーレS',
    price: '￥926',
    domCode: '', // ヨドバシ keeps the code in the URL only
    canonicalUrl: URL_YODO,
  });
});

test('ヨドバシ: falls back to the bare h1 and to the itemprop price attribute', () => {
  withPage(
    {
      '#products_maintitle': { textContent: '明治 らくらくキューブ' },
      '[itemprop="price"]': { content: '5580' },
      'meta[property="og:url"]': { content: 'https://www.yodobashi.com/product/100000001009510449/' },
    },
    { title: 'ヨドバシ.com', href: 'https://www.yodobashi.com/product/100000001009510449/' },
  );
  const info = extractProductInfo(TABLE);
  assert.equal(info.title, '明治 らくらくキューブ');
  assert.equal(info.price, '￥5580'); // the attribute holds digits only, hence `currency`
  assert.equal(info.canonicalUrl, 'https://www.yodobashi.com/product/100000001009510449/');
});

test('ヨドバシ: a page without product markup returns empty strings', () => {
  withPage({}, { title: 'ヨドバシ.com - カテゴリ', href: 'https://www.yodobashi.com/category/19531/' });
  const info = extractProductInfo(TABLE);
  assert.equal(info.title, '');
  assert.equal(info.price, '');
  assert.equal(info.canonicalUrl, '');
});

// --- shared -----------------------------------------------------------------

test('an unknown host gets no spec and reports the page as-is', () => {
  withPage(
    { '#productTitle': { textContent: '別のサイトの商品' } },
    { title: 'Example', href: 'https://example.com/item/1' },
  );
  const info = extractProductInfo(TABLE);
  assert.equal(info.title, ''); // no selectors, so nothing is read
  assert.equal(info.price, '');
  assert.equal(info.url, 'https://example.com/item/1');
  assert.equal(info.pageTitle, 'Example');
  assert.deepEqual(extractProductInfo(), { ...info }); // no table at all
});

test('subdomains match, and getAttribute is used when no live property exists', () => {
  withPage(
    {
      '#productTitle': { textContent: 'モバイル版の商品' },
      '#ASIN, input[name="ASIN"]': { getAttribute: (n) => (n === 'value' ? 'B0CCRMZQDG' : null) },
    },
    { title: 'Amazon', href: 'https://www.m.amazon.co.jp/dp/B0CCRMZQDG' },
  );
  const info = extractProductInfo(TABLE);
  assert.equal(info.title, 'モバイル版の商品');
  assert.equal(info.domCode, 'B0CCRMZQDG');
});

test('tolerates a malformed table and a location without a hostname', () => {
  // Defensive paths: the table crosses a process boundary (chrome.scripting),
  // so a missing field there must not throw inside the user's page.
  globalThis.document = fakeDocument({ '#productTitle': { textContent: 'X' } }, 'T');
  globalThis.location = { href: 'https://example.com/x' }; // no hostname
  const info = extractProductInfo([{ id: 'no-hosts' }, { id: 'no-spec', hostSuffixes: [''] }]);
  assert.equal(info.title, ''); // no hostSuffixes -> never matches; no spec -> no selectors
  assert.equal(info.price, '');
  assert.equal(info.url, 'https://example.com/x');
});

test('is self-contained (safe to serialize for executeScript)', () => {
  const src = extractProductInfo.toString();
  assert.doesNotMatch(src, /\bimport\b|\brequire\(/);
  // Re-create the function from its source and run it: proves no closure refs.
  const clone = new Function(`return (${src})`)();
  withPage({ '#productTitle': { textContent: 'X' } });
  assert.equal(clone(TABLE).title, 'X');
});
