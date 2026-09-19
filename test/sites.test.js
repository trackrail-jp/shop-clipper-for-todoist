import test from 'node:test';
import assert from 'node:assert/strict';
import { SITES, allUrlPatterns, extractSpecTable, siteForUrl } from '../extension/src/sites/index.js';
import { amazon } from '../extension/src/sites/amazon.js';
import { yodobashi } from '../extension/src/sites/yodobashi.js';
import { USB_CANONICAL, USB_PAGE, USB_SEARCH_URL, YODOBASHI_PAGE } from './helpers.js';

test('every adapter exposes the same shape (what lib/core/background rely on)', () => {
  assert.deepEqual(SITES.map((s) => s.id), ['amazon', 'yodobashi']);
  for (const site of SITES) {
    for (const key of ['id', 'displayName', 'label', 'codeName', 'codeLabel', 'sourceLabel']) {
      assert.equal(typeof site[key], 'string', `${site.id}.${key}`);
      assert.ok(site[key].length, `${site.id}.${key} not empty`);
    }
    for (const fn of ['isValidCode', 'codeFromUrl', 'canonicalUrl', 'cleanPageTitle']) {
      assert.equal(typeof site[fn], 'function', `${site.id}.${fn}`);
    }
    assert.ok(site.hostSuffixes.length && site.urlPatterns.length, site.id);
    assert.match(site.codeLabel, /^【.+】$/);
    // The code must survive the round trip through its own canonical URL.
    const sample = site.id === 'amazon' ? 'B0FPCWWBCH' : '100000001001099348';
    assert.equal(site.codeFromUrl(site.canonicalUrl(sample)), sample);
  }
});

test('amazon: ASIN from dp, gp/product, gp/aw/d, obidos; rejects the rest', () => {
  assert.equal(amazon.codeFromUrl(USB_PAGE.url), 'B0FPCWWBCH');
  assert.equal(amazon.codeFromUrl(USB_SEARCH_URL), 'B0FPCWWBCH');
  assert.equal(amazon.codeFromUrl(USB_CANONICAL), 'B0FPCWWBCH');
  assert.equal(amazon.codeFromUrl('https://www.amazon.co.jp/gp/product/B0065C8IUQ?th=1'), 'B0065C8IUQ');
  assert.equal(amazon.codeFromUrl('https://www.amazon.co.jp/gp/aw/d/B0065C8IUQ/'), 'B0065C8IUQ');
  assert.equal(amazon.codeFromUrl('https://www.amazon.co.jp/exec/obidos/ASIN/4003360419#x'), '4003360419');
  assert.equal(amazon.codeFromUrl('https://www.amazon.co.jp/dp/B0065C8IUQX'), null); // 11 chars
  assert.equal(amazon.codeFromUrl('https://www.amazon.co.jp/s?k=usb'), null);
  assert.equal(amazon.codeFromUrl(''), null);
  assert.equal(amazon.codeFromUrl(undefined), null);
});

test('amazon: isValidCode and cleanPageTitle', () => {
  assert.equal(amazon.isValidCode('B0FPCWWBCH'), true);
  assert.equal(amazon.isValidCode('4003360419'), true); // ISBN-10 style
  assert.equal(amazon.isValidCode('b0fpcwwbch'), false);
  assert.equal(amazon.isValidCode('B0FPCWWBC'), false);
  assert.equal(amazon.isValidCode(12345), false);
  assert.equal(amazon.cleanPageTitle(USB_PAGE.pageTitle), USB_PAGE.title);
  assert.equal(amazon.cleanPageTitle('Amazon.co.jp：商品A'), '商品A');
  assert.equal(
    amazon.cleanPageTitle('Amazon | Ulanzi 自由雲台 セット | ウランジ(Ulanzi) | 雲台・ヘッド'),
    'Ulanzi 自由雲台 セット',
  );
  assert.equal(amazon.cleanPageTitle('普通のページ : 見出し'), '普通のページ : 見出し');
  assert.equal(amazon.cleanPageTitle(''), '');
});

test('yodobashi: the 18-digit code comes from /product/ and nowhere else', () => {
  assert.equal(yodobashi.codeFromUrl(YODOBASHI_PAGE.url), '100000001001099348');
  assert.equal(
    yodobashi.codeFromUrl('https://www.yodobashi.com/product/100000001001099348/?lid=x#tab'),
    '100000001001099348',
  );
  assert.equal(yodobashi.codeFromUrl('/product/100000001001099348/'), '100000001001099348'); // bare path
  // ⚠ review and stock pages repeat the digits but carry none of the product DOM
  assert.equal(
    yodobashi.codeFromUrl('https://www.yodobashi.com/community/product/100000001001099348/index.html'),
    null,
  );
  assert.equal(yodobashi.codeFromUrl('https://www.yodobashi.com/ec/product/stock/100000001001099348/'), null);
  assert.equal(yodobashi.codeFromUrl('https://www.yodobashi.com/product/12345/'), null); // not 18 digits
  assert.equal(yodobashi.codeFromUrl('https://www.yodobashi.com/category/19531/'), null);
  assert.equal(yodobashi.codeFromUrl(''), null);
});

test('yodobashi: isValidCode, canonicalUrl and cleanPageTitle', () => {
  assert.equal(yodobashi.isValidCode('100000001001099348'), true);
  assert.equal(yodobashi.isValidCode('10000000100109934'), false); // 17 digits
  assert.equal(yodobashi.isValidCode('10000000100109934X'), false);
  assert.equal(yodobashi.isValidCode(100000001001099348), false);
  assert.equal(yodobashi.canonicalUrl('100000001001099348'), YODOBASHI_PAGE.url);
  assert.equal(yodobashi.cleanPageTitle(YODOBASHI_PAGE.pageTitle), YODOBASHI_PAGE.title);
  assert.equal(yodobashi.cleanPageTitle('ヨドバシ.com－商品名 通販【送料無料】'), '商品名');
  assert.equal(yodobashi.cleanPageTitle('ヨドバシ.com'), 'ヨドバシ.com');
  assert.equal(yodobashi.cleanPageTitle(''), '');
});

test('yodobashi uses the Shopping_ヨドバシ label and its own code label', () => {
  // The label is only added when settings.siteLabels is on (core.labelsFor).
  assert.equal(yodobashi.label, 'Shopping_ヨドバシ');
  assert.equal(yodobashi.codeLabel, '【商品コード】');
  assert.equal(amazon.codeLabel, '【ASIN】'); // ⛔ kept per site on purpose
  assert.notEqual(amazon.sourceLabel, yodobashi.sourceLabel); // 取込経路が後から判別できる
});

test('siteForUrl matches hosts and subdomains, never look-alikes', () => {
  assert.equal(siteForUrl(USB_PAGE.url), amazon);
  assert.equal(siteForUrl('https://amazon.co.jp/'), amazon);
  assert.equal(siteForUrl('https://www.yodobashi.com/product/100000001001099348/'), yodobashi);
  assert.equal(siteForUrl('https://yodobashi.com/'), yodobashi);
  assert.equal(siteForUrl('https://www.amazon.com/dp/B0FPCWWBCH'), null);
  assert.equal(siteForUrl('https://evil-yodobashi.com.example.com/'), null);
  assert.equal(siteForUrl('https://www.biccamera.com/bc/item/1234/'), null); // 次回対応
  assert.equal(siteForUrl('not a url'), null);
  assert.equal(siteForUrl(undefined), null);
});

test('allUrlPatterns covers every adapter (documentUrlPatterns for the menus)', () => {
  assert.deepEqual(allUrlPatterns(), [
    'https://www.amazon.co.jp/*',
    'https://amazon.co.jp/*',
    'https://www.yodobashi.com/*',
    'https://yodobashi.com/*',
  ]);
});

test('extractSpecTable is plain data (it crosses into the page)', () => {
  const table = extractSpecTable();
  assert.deepEqual(table.map((e) => e.id), ['amazon', 'yodobashi']);
  // structuredClone throws on functions; JSON round-trip proves no RegExp either.
  assert.deepEqual(JSON.parse(JSON.stringify(table)), table);
  assert.deepEqual(structuredClone(table), table);
  assert.ok(table[1].spec.titleSelectors.some(Array.isArray)); // ヨドバシ joins brand + name
});
