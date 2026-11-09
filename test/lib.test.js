import test from 'node:test';
import assert from 'node:assert/strict';
import * as lib from '../extension/src/lib.js';
import { amazon } from '../extension/src/sites/amazon.js';
import { yodobashi } from '../extension/src/sites/yodobashi.js';
import { ULANZI_TITLE, USB_CANONICAL, USB_PAGE, USB_SEARCH_URL, YODOBASHI_PAGE } from './helpers.js';

test('collapse trims and squashes whitespace, tolerates null', () => {
  assert.equal(lib.collapse('  a \n b\t c '), 'a b c');
  assert.equal(lib.collapse(null), '');
  assert.equal(lib.collapse(undefined), '');
});

test('resolveCode prefers the URL, then the page field, then the canonical link', () => {
  assert.equal(lib.resolveCode(amazon, { url: USB_PAGE.url, domCode: 'B000000000' }), 'B0FPCWWBCH');
  assert.equal(lib.resolveCode(amazon, { url: 'https://x/s?k=1', domCode: ' B0FPCWWBCH ' }), 'B0FPCWWBCH');
  assert.equal(
    lib.resolveCode(amazon, {
      url: 'https://x/s',
      domCode: 'bad',
      canonicalUrl: 'https://www.amazon.co.jp/dp/B0CCRMZQDG',
    }),
    'B0CCRMZQDG',
  );
  // ヨドバシ has no DOM field for the code: the URL, else the og:url canonical.
  assert.equal(lib.resolveCode(yodobashi, { url: YODOBASHI_PAGE.url, domCode: '' }), '100000001001099348');
  assert.equal(
    lib.resolveCode(yodobashi, {
      url: 'https://www.yodobashi.com/category/19531/',
      canonicalUrl: YODOBASHI_PAGE.url,
    }),
    '100000001001099348',
  );
  assert.equal(lib.resolveCode(amazon, {}), null);
  assert.equal(lib.resolveCode(amazon), null);
  assert.equal(lib.resolveCode(null, { url: USB_PAGE.url }), null); // shop we do not know
});

test('cleanPageTitle delegates to the adapter and passes unknown pages through', () => {
  assert.equal(lib.cleanPageTitle(amazon, USB_PAGE.pageTitle), USB_PAGE.title);
  assert.equal(lib.cleanPageTitle(yodobashi, YODOBASHI_PAGE.pageTitle), YODOBASHI_PAGE.title);
  assert.equal(lib.cleanPageTitle(null, '  Example   ページ '), 'Example ページ');
  assert.equal(lib.cleanPageTitle({}, 'Amazon.co.jp: そのまま'), 'Amazon.co.jp: そのまま');
});

test('stripPromo removes leading promo brackets but never empties the name', () => {
  assert.equal(lib.stripPromo('【2026年最新版】 [by Amazon] ［限定］ 充電器 65W'), '充電器 65W');
  assert.equal(lib.stripPromo('【告知のみ】'), '【告知のみ】');
  assert.equal(lib.stripPromo('USB ケーブル【グレー】'), 'USB ケーブル【グレー】');
});

test('shorten keeps short names, cuts at a nearby space, else hard-cuts', () => {
  assert.equal(lib.shorten('短い名前', 30), '短い名前');
  const s = lib.shorten(USB_PAGE.title, 30);
  assert.ok(s.endsWith('…'));
  assert.ok(s.length <= 31);
  assert.equal(s, 'USB 3.0 延長ケーブル 1M USB 延長…');
  assert.equal(lib.shorten('あいうえおかきくけこさしすせそ', 10), 'あいうえおかきくけこ…'); // no space
  assert.equal(lib.shorten('ab cdefghijklmnop', 10), 'ab cdefghi…'); // space too early -> hard cut
  assert.equal(lib.shorten('x'.repeat(80)).length, 61); // default limit 60
});

test('default limit reproduces the Amazon search-result cut (user request 2026-09-12)', () => {
  // The live search listing for B0CCRMZQDG breaks right after 垂直耐荷重20kg.
  assert.equal(
    lib.shorten(ULANZI_TITLE),
    'Ulanzi 自由雲台 カメラ磁気スタンドセット ボールベッド雲台 360°回転可能 超強力磁力 垂直耐荷重20kg…',
  );
  assert.equal(lib.shorten(USB_PAGE.title), 'USB 3.0 延長ケーブル 1M USB 延長 タイプAオス-タイプAメス USBケーブル データ高速転送5Gbps…');
});

test('safeLinkText / safeUrl keep the Markdown link intact', () => {
  assert.equal(lib.safeLinkText('[by Amazon] 付箋 [黄]'), 'by Amazon 付箋 黄');
  assert.equal(lib.safeLinkText(undefined), '');
  assert.equal(lib.safeUrl(' https://ja.wikipedia.org/wiki/A_(B) c '), 'https://ja.wikipedia.org/wiki/A_%28B%29%20c');
  assert.equal(lib.safeUrl(null), '');
});

test('stripQuery drops search and hash, empty on invalid', () => {
  assert.equal(lib.stripQuery('https://example.com/a/b?x=1#y'), 'https://example.com/a/b');
  assert.equal(lib.stripQuery('::nope::'), '');
});

test('cleanPageUrl keeps the query that names the product, drops tracking and the fragment', () => {
  // 2026-11-09: six モンベル links had landed as disp.php with no product_id.
  assert.equal(
    lib.cleanPageUrl('https://webshop.montbell.jp/goods/disp.php?product_id=1124184#tab'),
    'https://webshop.montbell.jp/goods/disp.php?product_id=1124184',
  );
  assert.equal(
    lib.cleanPageUrl('https://example.com/a?utm_source=x&id=7&UTM_Medium=y&fbclid=z&&gclid=1#y'),
    'https://example.com/a?id=7',
  );
  assert.equal(lib.cleanPageUrl('https://example.com/a?utm_source=x#y'), 'https://example.com/a');
  assert.equal(lib.cleanPageUrl('https://example.com/a?'), 'https://example.com/a');
  assert.equal(lib.cleanPageUrl('https://example.com?x=1'), 'https://example.com/?x=1');
  // Kept pairs stay as written; a key that does not decode is compared as is.
  assert.equal(
    lib.cleanPageUrl('https://example.com/a?q=%E9%9D%B4+a&%ZZ=1'),
    'https://example.com/a?q=%E9%9D%B4+a&%ZZ=1',
  );
  assert.equal(lib.cleanPageUrl('https://example.com/a?utm%5Fsource=x'), 'https://example.com/a');
  assert.equal(lib.cleanPageUrl('https://example.com/a#b?c'), 'https://example.com/a');
  assert.equal(lib.cleanPageUrl('::nope::'), '');
  assert.ok(lib.isTrackingParam('utm_campaign'));
  assert.ok(lib.isTrackingParam('GCLID'));
  assert.ok(!lib.isTrackingParam('product_id'));
});

test('cleanPrice normalises and rejects placeholders', () => {
  assert.equal(lib.cleanPrice(' ￥999 '), '￥999');
  for (const p of ['', 'N/A', 'NA', '-', '—', null, undefined]) assert.equal(lib.cleanPrice(p), null);
});

test('todayIso uses local calendar date', () => {
  assert.equal(lib.todayIso(new Date(2026, 8, 5, 23, 59)), '2026-09-05');
  assert.match(lib.todayIso(), /^\d{4}-\d{2}-\d{2}$/);
});

test('buildContent: Amazon item fits well under 500 and is a Markdown link', () => {
  const { content, linkDropped } = lib.buildContent({
    name: 'USB 3.0 延長ケーブル 3M',
    url: 'https://www.amazon.co.jp/dp/B0FPCWWBCH',
  });
  assert.equal(content, '[USB 3.0 延長ケーブル 3M](https://www.amazon.co.jp/dp/B0FPCWWBCH)');
  assert.equal(linkDropped, false);
});

test('buildContent: very long label is cut so the whole title stays within 500', () => {
  const url = 'https://www.amazon.co.jp/dp/B0FPCWWBCH';
  const { content } = lib.buildContent({ name: 'あ'.repeat(800), url });
  assert.equal(content.length, lib.TASK_CONTENT_LIMIT);
  assert.ok(content.endsWith(`…](${url})`));
});

test('buildContent: link too long to fit is dropped (kept for the description)', () => {
  const url = `https://example.com/${'p'.repeat(600)}`;
  const { content, linkDropped } = lib.buildContent({ name: 'ページ', url });
  assert.equal(content, 'ページ');
  assert.equal(linkDropped, true);
});

test('buildContent: no URL, empty name and huge name without link', () => {
  assert.deepEqual(lib.buildContent({ name: '', url: '' }), { content: '(無題)', linkDropped: false });
  assert.equal(lib.buildContent({ name: 'x'.repeat(900) }).content.length, 500);
  assert.equal(lib.buildContent().content, '(無題)');
});

test('buildDescription for an Amazon product follows the label layout', () => {
  const text = lib.buildDescription({
    code: 'B0FPCWWBCH',
    codeLabel: amazon.codeLabel,
    sourceLabel: amazon.sourceLabel,
    price: '￥999',
    fullTitle: USB_PAGE.title,
    url: 'https://www.amazon.co.jp/dp/B0FPCWWBCH',
    dateIso: '2026-09-11',
    linkDropped: false,
  });
  // Bold label, value on the next line, blank line between blocks, and NO "- "
  // bullet: one product = one value per label (user instruction 2026-09-12).
  assert.equal(
    text,
    [
      `**【商品名】**\n${USB_PAGE.title}`,
      '**【現在価格】**\n￥999（2026-09-11 登録時点）',
      '**【ASIN】**\nB0FPCWWBCH',
      '**【取込元】**\nChrome拡張（Amazon商品ページ）',
    ].join('\n\n'),
  );
  assert.ok(!text.includes('\n- '), 'no bullet in the description');
});

test('buildDescription for a ヨドバシ product swaps only the code and source labels', () => {
  const text = lib.buildDescription({
    code: '100000001001099348',
    codeLabel: yodobashi.codeLabel,
    sourceLabel: yodobashi.sourceLabel,
    price: '￥926',
    fullTitle: YODOBASHI_PAGE.title,
    url: YODOBASHI_PAGE.url,
    dateIso: '2026-09-14',
  });
  assert.equal(
    text,
    [
      `**【商品名】**\n${YODOBASHI_PAGE.title}`,
      '**【現在価格】**\n￥926（2026-09-14 登録時点）',
      '**【商品コード】**\n100000001001099348',
      '**【取込元】**\nChrome拡張（ヨドバシ.com商品ページ）',
    ].join('\n\n'),
  );
  assert.ok(!text.includes('\n- '), 'no bullet in the description');
  // Same skeleton as Amazon: 4 bold labels, 3 blank lines, 商品名 first.
  assert.equal(text.match(/\*\*【/g).length, 4);
  assert.equal(text.split('\n\n').length, 4);
});

test('buildDescription: no price, generic page, dropped link, long title', () => {
  const noPrice = lib.buildDescription({ code: 'B0FPCWWBCH', fullTitle: 'x' });
  assert.match(noPrice, /\*\*【現在価格】\*\*\n取得できず/);
  const generic = lib.buildDescription({
    fullTitle: 't'.repeat(1200),
    url: 'https://example.com/long',
    linkDropped: true,
  });
  assert.match(
    generic,
    /^\*\*【ページ名】\*\*\nt+…\n\n\*\*【リンク】\*\*\nhttps:\/\/example\.com\/long\n\n\*\*【取込元】\*\*\nChrome拡張$/,
  );
  assert.equal(generic.split('\n')[1].length, lib.FULL_TITLE_LIMIT);
  assert.equal(lib.buildDescription(), '**【取込元】**\nChrome拡張');
});

test('parseLabels accepts strings or arrays, dedups and drops @', () => {
  assert.deepEqual(lib.parseLabels('Shopping_Amazon, @価格待ち、 Shopping_Amazon ,'), ['Shopping_Amazon', '価格待ち']);
  assert.deepEqual(lib.parseLabels(['a', ' a ', '']), ['a']);
  assert.deepEqual(lib.parseLabels(undefined), []);
});

test('clampInt', () => {
  assert.equal(lib.clampInt('3', 1, 4, 1), 3);
  assert.equal(lib.clampInt(9, 1, 4, 1), 4);
  assert.equal(lib.clampInt(-2, 1, 4, 1), 1);
  assert.equal(lib.clampInt('abc', 1, 4, 2), 2);
});

test('buildTaskPayload builds the POST /tasks body', () => {
  assert.deepEqual(
    lib.buildTaskPayload({
      content: 'c',
      description: 'd',
      projectId: 'P',
      sectionId: 'S',
      labels: ['Shopping_Amazon'],
      priority: '1',
    }),
    { content: 'c', priority: 1, description: 'd', project_id: 'P', section_id: 'S', labels: ['Shopping_Amazon'] },
  );
  assert.deepEqual(lib.buildTaskPayload({ content: 'c' }), { content: 'c', priority: 1 });
  assert.deepEqual(lib.buildTaskPayload(), { content: undefined, priority: 1 });
});

test('taskWebUrl / targetLabelOf / stripMarkdownLinks', () => {
  assert.equal(lib.taskWebUrl('6hX'), 'https://app.todoist.com/app/task/6hX');
  assert.equal(lib.targetLabelOf('🛒 ほしいもの', '📥 あとで見る'), '🛒 ほしいもの / 📥 あとで見る');
  assert.equal(lib.targetLabelOf('Inbox', ''), 'Inbox');
  assert.equal(lib.targetLabelOf('', ''), '（プロジェクト未選択）');
  assert.equal(lib.stripMarkdownLinks('🧂 [除湿シリカゲル](https://a/b) と [x](y)'), '🧂 除湿シリカゲル と x');
  assert.equal(lib.stripMarkdownLinks(undefined), '');
});

test('buildProjectOptions orders Inbox first, nests children, skips archived', () => {
  const projects = [
    { id: 'shop', name: '🛍 買い物', child_order: 3 },
    { id: 'cand', name: '🛒 ほしいもの', parent_id: 'shop', child_order: 1 },
    { id: 'done', name: '✅ 買ったもの', parent_id: 'shop', child_order: 2 },
    { id: 'inbox', name: 'Inbox', inbox_project: true, child_order: 5 },
    { id: 'old', name: '旧', is_archived: true, child_order: 0 },
    { id: 'orphan', name: '親がアーカイブ', parent_id: 'old', order: 9 },
    { id: 'plain', name: 'Plain' },
    null,
  ];
  const opts = lib.buildProjectOptions(projects);
  assert.deepEqual(
    opts.map((o) => [o.id, o.depth]),
    [['inbox', 0], ['plain', 0], ['shop', 0], ['cand', 1], ['done', 1], ['orphan', 0]],
  );
  assert.equal(opts[3].label, '　🛒 ほしいもの');
  assert.deepEqual(lib.buildProjectOptions(), []);
});

test('sortSections orders by section_order (or order) and skips archived', () => {
  const out = lib.sortSections([
    { id: 'b', name: '10', section_order: 2 },
    { id: 'a', name: '00', section_order: 1 },
    { id: 'c', name: '20', order: 3 },
    { id: 'x', name: 'old', section_order: 0, is_archived: true },
    { id: 'z', name: 'none' },
    null,
  ]);
  assert.deepEqual(out.map((s) => s.id), ['z', 'a', 'b', 'c']);
  assert.deepEqual(lib.sortSections(), []);
});

test('DEFAULTS point at the Inbox, p4, no labels - nothing personal ships', () => {
  // Empty ids = no project_id / section_id in the request = Todoist's Inbox.
  assert.equal(lib.DEFAULTS.projectId, '');
  assert.equal(lib.DEFAULTS.sectionId, '');
  assert.equal(lib.DEFAULTS.targetLabel, 'インボックス');
  assert.deepEqual([...lib.DEFAULTS.labels], []);
  assert.equal(lib.DEFAULTS.siteLabels, false); // v4: the site label is opt-in
  assert.equal(lib.DEFAULTS.priority, 1);
  assert.equal(lib.DEFAULTS.titleLimit, 60);
  assert.equal(lib.DEFAULTS.showNotices, true); // v6: on by default (Go, 2026-10-14)
  assert.ok(Object.isFrozen(lib.DEFAULTS));
  assert.deepEqual(lib.buildTaskPayload({ content: 'c', projectId: lib.DEFAULTS.projectId }), { content: 'c', priority: 1 });
});

test('every changed default is released through LEGACY_DEFAULTS (⛔ the v1.1.1 lesson)', () => {
  assert.equal(lib.SETTINGS_VERSION, 6);
  assert.deepEqual(Object.keys(lib.LEGACY_DEFAULTS), ['1', '2', '3', '4', '5']);
  assert.equal(lib.LEGACY_DEFAULTS[1].titleLimit, 30); // v1 shipped 30, v2 raised it to 60
  assert.deepEqual(lib.LEGACY_DEFAULTS[2].labels, ['Shopping_Amazon']); // v2 shipped it, v3 emptied it
  // v4 moved the default destination to the Inbox but deliberately releases
  // nothing: the only v3 installs are the author's, whose saved destination is
  // the one in use (see the comment in lib.js).
  assert.deepEqual(lib.LEGACY_DEFAULTS[3], {});
  // v5 sealed the token (core.loadSettings moves it); no default changed.
  assert.deepEqual(lib.LEGACY_DEFAULTS[4], {});
  // v6 added showNotices; no default changed, so nothing is released.
  assert.deepEqual(lib.LEGACY_DEFAULTS[5], {});
  // Every version below the current one must be listed, or a saved value from
  // that version keeps beating the new default (chrome.storage.local wins).
  for (let v = 1; v < lib.SETTINGS_VERSION; v += 1) assert.ok(lib.LEGACY_DEFAULTS[v], `LEGACY_DEFAULTS[${v}]`);
});

test('root cause: the official "title [title](url)" form overflows on a search-result URL', () => {
  // Live page values: title 159 chars, canonical slug URL 746 chars.
  assert.equal(USB_PAGE.pageTitle.length, 159);
  assert.equal(USB_CANONICAL.length, 746);
  const official = (url) => `${USB_PAGE.pageTitle} [${USB_PAGE.pageTitle}](${url})`;
  assert.ok(official(USB_PAGE.url).length <= lib.TASK_CONTENT_LIMIT); // short /dp/ URL: 366 chars
  assert.ok(official(USB_SEARCH_URL).length > lib.TASK_CONTENT_LIMIT); // from search results: over 1,000
  const ours = lib.buildContent({
    name: lib.shorten(USB_PAGE.title),
    url: amazon.canonicalUrl(lib.resolveCode(amazon, { url: USB_SEARCH_URL })),
  }).content;
  assert.equal(
    ours,
    '[USB 3.0 延長ケーブル 1M USB 延長 タイプAオス-タイプAメス USBケーブル データ高速転送5Gbps…](https://www.amazon.co.jp/dp/B0FPCWWBCH)',
  );
  assert.ok(ours.length < 150);
});
