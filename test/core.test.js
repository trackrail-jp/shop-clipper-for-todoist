import test from 'node:test';
import assert from 'node:assert/strict';
import {
  LEGACY_TOKEN_KEY,
  SETTINGS_KEYS,
  TOKEN_KEY,
  TOKEN_UNREADABLE,
  buildTaskFromDraft,
  draftFromPage,
  findDuplicate,
  labelsFor,
  loadSettings,
  migrateSettings,
  normalizeSettings,
  quickAdd,
  saveSettings,
} from '../extension/src/core.js';
import { DEFAULTS, SETTINGS_VERSION, TASK_CONTENT_LIMIT } from '../extension/src/lib.js';
import { amazon } from '../extension/src/sites/amazon.js';
import { yodobashi } from '../extension/src/sites/yodobashi.js';
import { createVault, isSealed } from '../extension/src/secret.js';
import { ULANZI_TITLE, USB_PAGE, YODOBASHI_PAGE, YODOBASHI_PAGE_2, fakeStorage, memoryKeyStore } from './helpers.js';

const NOW = new Date(2026, 8, 11, 21, 0);
// Real AES-GCM with the key kept in memory (keystore.js is tested on its own).
const VAULT = createVault(memoryKeyStore());

function fakeClient({ search = [], created = { id: 'NEW1' }, fail } = {}) {
  const calls = { search: [], create: [] };
  return {
    calls,
    searchTasks: async (text) => {
      calls.search.push(text);
      return search;
    },
    createTask: async (payload) => {
      calls.create.push(payload);
      if (fail) throw fail;
      return created;
    },
  };
}

test('normalizeSettings fills defaults and clamps values', () => {
  assert.deepEqual(normalizeSettings(), {
    token: '',
    projectId: DEFAULTS.projectId,
    sectionId: DEFAULTS.sectionId,
    labels: [],
    siteLabels: false,
    priority: 1,
    titleLimit: 60,
    targetLabel: DEFAULTS.targetLabel,
    showNotices: true,
    settingsVersion: SETTINGS_VERSION,
  });
  const s = normalizeSettings({
    token: ' tok ',
    projectId: 'P',
    sectionId: '',
    labels: 'a, b',
    siteLabels: true,
    priority: '9',
    titleLimit: '3',
    targetLabel: 'Inbox',
  });
  assert.deepEqual(s, { token: 'tok', projectId: 'P', sectionId: '', labels: ['a', 'b'], siteLabels: true, priority: 4, titleLimit: 10, targetLabel: 'Inbox', showNotices: true, settingsVersion: SETTINGS_VERSION });
  assert.equal(normalizeSettings({ siteLabels: 'yes' }).siteLabels, false); // only a real true turns it on
  assert.equal(normalizeSettings({ showNotices: false }).showNotices, false);
  assert.equal(normalizeSettings({ showNotices: 'yes' }).showNotices, false); // only a missing value falls back to on
  assert.equal(normalizeSettings({ titleLimit: 999 }).titleLimit, 200);
  assert.deepEqual(normalizeSettings({ labels: '' }).labels, []);
});

test('loadSettings / saveSettings round-trip through storage', async () => {
  const storage = fakeStorage({ token: 'abc', projectId: 'P2', unrelated: 1 });
  const loaded = await loadSettings(storage, VAULT);
  assert.equal(loaded.token, 'abc');
  assert.equal(loaded.projectId, 'P2');
  const saved = await saveSettings(storage, { ...loaded, sectionId: '', titleLimit: 40 }, VAULT);
  assert.equal(storage.data.sectionId, '');
  assert.equal(storage.data.titleLimit, 40);
  assert.equal(saved.sectionId, '');
  assert.equal(saved.token, 'abc');
  assert.equal((await loadSettings(storage, VAULT)).token, 'abc');
  // The token is stored sealed only; everything else as is.
  assert.deepEqual(SETTINGS_KEYS.sort(), Object.keys(DEFAULTS).filter((k) => k !== 'token').sort());
  assert.equal(storage.data[LEGACY_TOKEN_KEY], undefined);
  assert.ok(isSealed(storage.data[TOKEN_KEY]));
  const empty = { get: async () => undefined };
  assert.equal((await loadSettings(empty, VAULT)).projectId, DEFAULTS.projectId);
});

test('v2.1.0 seals a v2.0.0 plain token on the first load and removes the plain copy', async () => {
  // "-" never appears in Base64, so finding the token in storage means plain text.
  const storage = fakeStorage({ token: ' my-token ', projectId: 'P', settingsVersion: 4 });
  const loaded = await loadSettings(storage, VAULT);
  assert.equal(loaded.token, 'my-token');
  assert.equal(loaded.tokenError, undefined);
  assert.ok(!(LEGACY_TOKEN_KEY in storage.data));
  assert.ok(isSealed(storage.data[TOKEN_KEY]));
  assert.ok(!JSON.stringify(storage.data).includes('my-token'));
  assert.equal(storage.data.settingsVersion, SETTINGS_VERSION);
  assert.equal(storage.data.projectId, 'P');
  // The next load reads the sealed copy and writes nothing.
  const before = JSON.stringify(storage.data);
  assert.equal((await loadSettings(storage, VAULT)).token, 'my-token');
  assert.equal(JSON.stringify(storage.data), before);
});

test('a plain token beats a stale sealed one, and an empty plain leftover is dropped', async () => {
  // Going back to v2.0.0 and saving writes a new plain token next to the old
  // sealed one; the plain one is the newer.
  const storage = fakeStorage({ [TOKEN_KEY]: await VAULT.seal('old'), token: 'new', settingsVersion: SETTINGS_VERSION });
  assert.equal((await loadSettings(storage, VAULT)).token, 'new');
  assert.equal(await VAULT.open(storage.data[TOKEN_KEY]), 'new');
  assert.ok(!(LEGACY_TOKEN_KEY in storage.data));
  // v2.0.0 saved token: '' when the field was empty.
  const leftover = fakeStorage({ [TOKEN_KEY]: await VAULT.seal('kept'), token: '', settingsVersion: SETTINGS_VERSION });
  assert.equal((await loadSettings(leftover, VAULT)).token, 'kept');
  assert.ok(!(LEGACY_TOKEN_KEY in leftover.data));
  const nothing = fakeStorage({ token: '', settingsVersion: SETTINGS_VERSION });
  assert.equal((await loadSettings(nothing, VAULT)).token, '');
  assert.deepEqual(nothing.data, { settingsVersion: SETTINGS_VERSION });
});

test('if sealing fails, the plain token keeps working and stays for the next try', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const noIndexedDb = {
    seal: async () => {
      throw new Error('IndexedDB を使えません。');
    },
  };
  const storage = fakeStorage({ token: 'abc', settingsVersion: SETTINGS_VERSION });
  assert.equal((await loadSettings(storage, noIndexedDb)).token, 'abc');
  assert.equal(storage.data.token, 'abc');
  assert.equal(storage.data[TOKEN_KEY], undefined);
  assert.equal(warn.mock.callCount(), 1);
});

test('a sealed token that cannot be opened asks for the token again', async () => {
  // The key is gone (another vault = another key) or the copy is damaged.
  const otherVault = createVault(memoryKeyStore());
  const sealed = await otherVault.seal('abc');
  for (const stored of [sealed, { v: 1, iv: 'AAAA', data: 'AAAA' }, 'garbage']) {
    const storage = fakeStorage({ [TOKEN_KEY]: stored, projectId: 'P', settingsVersion: SETTINGS_VERSION });
    // eslint-disable-next-line no-await-in-loop
    const loaded = await loadSettings(storage, VAULT);
    assert.equal(loaded.token, '');
    assert.equal(loaded.tokenError, TOKEN_UNREADABLE);
    assert.equal(loaded.projectId, 'P');
    assert.deepEqual(storage.data[TOKEN_KEY], stored); // left alone until the user saves again
  }
});

test('saveSettings seals a new token, removes it on empty, and writes nothing if sealing fails', async () => {
  const storage = fakeStorage({ token: 'plain', settingsVersion: 4 });
  await saveSettings(storage, { token: 'my-token', projectId: 'P' }, VAULT);
  assert.equal(await VAULT.open(storage.data[TOKEN_KEY]), 'my-token');
  assert.ok(!(LEGACY_TOKEN_KEY in storage.data));
  assert.ok(!JSON.stringify(storage.data).includes('my-token'));
  // Saved again (the settings page sends the saved token back): a fresh IV.
  const first = storage.data[TOKEN_KEY];
  await saveSettings(storage, { token: 'my-token', projectId: 'P' }, VAULT);
  assert.notEqual(storage.data[TOKEN_KEY].iv, first.iv);
  // 「トークンを削除」: an empty token removes the sealed copy.
  const cleared = await saveSettings(storage, { token: '', projectId: 'P' }, VAULT);
  assert.equal(cleared.token, '');
  assert.ok(!(TOKEN_KEY in storage.data));
  assert.equal(storage.data.projectId, 'P');
  // Sealing fails -> nothing is written, not even the other settings.
  const untouched = fakeStorage({ projectId: 'OLD' });
  const failing = {
    seal: async () => {
      throw new Error('IndexedDB を使えません。');
    },
  };
  await assert.rejects(saveSettings(untouched, { token: 'abc', projectId: 'NEW' }, failing), /IndexedDB/);
  assert.deepEqual(untouched.data, { projectId: 'OLD' });
});

test('migrateSettings moves old defaults forward but keeps values the user chose', () => {
  assert.deepEqual(migrateSettings({ token: 't', titleLimit: 30, labels: ['Shopping_Amazon'] }), {
    settings: { token: 't', titleLimit: 60, labels: [], siteLabels: true, settingsVersion: SETTINGS_VERSION },
    migrated: true,
  });
  assert.equal(migrateSettings({ titleLimit: '30' }).settings.titleLimit, 60); // stored as text
  assert.equal(migrateSettings({ titleLimit: 45 }).settings.titleLimit, 45); // the user's own value
  // v2 -> v3 releases the label only; a titleLimit chosen back then is untouched.
  assert.deepEqual(
    migrateSettings({ settingsVersion: 2, titleLimit: 30, labels: ['Shopping_Amazon'] }).settings,
    { settingsVersion: SETTINGS_VERSION, titleLimit: 30, labels: [], siteLabels: true },
  );
  assert.deepEqual(
    migrateSettings({ settingsVersion: 2, labels: ['Shopping_Amazon', '価格待ち'] }).settings.labels,
    ['Shopping_Amazon', '価格待ち'], // the user added one, so it is theirs now
  );
  const current = { titleLimit: 30, settingsVersion: SETTINGS_VERSION };
  assert.deepEqual(migrateSettings(current), { settings: current, migrated: false });
  assert.deepEqual(migrateSettings(), { settings: { settingsVersion: SETTINGS_VERSION }, migrated: true });
});

test('a saved Shopping_Amazon never rides along on a ヨドバシ add (v3 migration)', async () => {
  // Everyone who pressed 保存 on v2 has labels: ['Shopping_Amazon'] in
  // chrome.storage.local, and a saved value always beats DEFAULTS.
  const storage = fakeStorage({ token: 'abc', labels: ['Shopping_Amazon'], settingsVersion: 2 });
  const migrated = await loadSettings(storage, VAULT);
  assert.deepEqual(migrated.labels, []);
  assert.deepEqual(storage.data.labels, []);
  const draft = draftFromPage(YODOBASHI_PAGE, migrated, NOW);
  assert.deepEqual(labelsFor(draft.site, migrated), ['Shopping_ヨドバシ']);
});

test('labelsFor adds the site label only when siteLabels is on, and keeps extra labels', () => {
  // Off by default (v4): a new install adds no label nobody asked for.
  assert.deepEqual(labelsFor(amazon, normalizeSettings()), []);
  assert.deepEqual(labelsFor(yodobashi), []);
  assert.deepEqual(labelsFor(yodobashi, { labels: ['@価格待ち'] }), ['価格待ち']);
  const on = normalizeSettings({ siteLabels: true });
  assert.deepEqual(labelsFor(amazon, on), ['Shopping_Amazon']);
  assert.deepEqual(labelsFor(yodobashi, on), ['Shopping_ヨドバシ']);
  assert.deepEqual(labelsFor(yodobashi, { siteLabels: true, labels: ['@価格待ち'] }), ['Shopping_ヨドバシ', '価格待ち']);
  assert.deepEqual(labelsFor(amazon, { siteLabels: true, labels: ['Shopping_Amazon'] }), ['Shopping_Amazon']); // deduped
  assert.deepEqual(labelsFor(null, { siteLabels: true, labels: ['メモ'] }), ['メモ']); // unknown shop
  assert.deepEqual(labelsFor(null, {}), []);
  assert.deepEqual(labelsFor(null), []);
});

test('pre-v4 installs keep the site label and their destination; new installs start clean', async () => {
  // v4 made the site label opt-in and moved the default destination to the
  // Inbox. An install that saved settings before v4 always had the label, so it
  // stays on, and the destination it saved is left exactly as it was.
  const old = fakeStorage({ token: 'abc', projectId: 'P', sectionId: 'S', settingsVersion: 3 });
  const loaded = await loadSettings(old, VAULT);
  assert.equal(loaded.siteLabels, true);
  assert.equal(loaded.projectId, 'P');
  assert.equal(loaded.sectionId, 'S');
  assert.equal(old.data.siteLabels, true);
  assert.equal(old.data.settingsVersion, SETTINGS_VERSION);
  // A choice already on record is respected.
  assert.equal(migrateSettings({ settingsVersion: 3, siteLabels: false }).settings.siteLabels, false);
  // Nothing saved: the new defaults apply (Inbox, no site label) and nothing is written.
  const fresh = fakeStorage();
  const clean = await loadSettings(fresh, VAULT);
  assert.equal(clean.siteLabels, false);
  assert.equal(clean.projectId, '');
  assert.deepEqual(fresh.data, {});
  // Already on v4: left alone.
  assert.equal(migrateSettings({ settingsVersion: SETTINGS_VERSION }).migrated, false);
});

test('v5 installs get the notice on, and a notice turned off stays off (v6)', async () => {
  // v6 added showNotices, on for updated installs too (Go decided 2026-10-14),
  // and changed no default: a v2.1.x install keeps everything it saved.
  const v5 = fakeStorage({ token: 'abc', projectId: 'P', titleLimit: 45, settingsVersion: 5 });
  const loaded = await loadSettings(v5, VAULT);
  assert.equal(loaded.showNotices, true);
  assert.equal(loaded.projectId, 'P');
  assert.equal(loaded.titleLimit, 45);
  assert.equal(v5.data.showNotices, true);
  assert.equal(v5.data.settingsVersion, SETTINGS_VERSION);
  // Turned off on the settings page: off after saving and after the next load.
  await saveSettings(v5, { ...loaded, showNotices: false }, VAULT);
  assert.equal(v5.data.showNotices, false);
  assert.equal((await loadSettings(v5, VAULT)).showNotices, false);
  // An off saved under v5 (going back and forth between versions) is kept.
  assert.deepEqual(migrateSettings({ settingsVersion: 5, showNotices: false }).settings, {
    settingsVersion: SETTINGS_VERSION,
    showNotices: false,
  });
});

test('loadSettings rewrites the stale v1 titleLimit once (2026-09-12 regression)', async () => {
  // The saved 30 outlived the 60 default, so B0CCRMZQDG came out cut at 30 字
  // ("…カメラ磁気スタンドセット…") while its description already used the v2 layout.
  const storage = fakeStorage({ token: 'abc', titleLimit: 30, targetLabel: 'X' });
  const migrated = await loadSettings(storage, VAULT);
  assert.equal(migrated.titleLimit, 60);
  assert.equal(storage.data.titleLimit, 60);
  assert.equal(storage.data.settingsVersion, SETTINGS_VERSION);
  assert.equal(
    draftFromPage({ ...USB_PAGE, title: ULANZI_TITLE }, migrated, NOW).name,
    'Ulanzi 自由雲台 カメラ磁気スタンドセット ボールベッド雲台 360°回転可能 超強力磁力 垂直耐荷重20kg…',
  );
  // Once stamped, a 30 the user picked themselves survives and nothing is written.
  const chosen = fakeStorage({ titleLimit: 30, settingsVersion: SETTINGS_VERSION });
  assert.equal((await loadSettings(chosen, VAULT)).titleLimit, 30);
  assert.deepEqual(chosen.data, { titleLimit: 30, settingsVersion: SETTINGS_VERSION });
  // Nothing saved yet: defaults already apply, so storage stays empty.
  const fresh = fakeStorage();
  assert.equal((await loadSettings(fresh, VAULT)).titleLimit, 60);
  assert.deepEqual(fresh.data, {});
});

test('draftFromPage on the real-shaped USB page: short name, /dp/ASIN, price, date', () => {
  const d = draftFromPage(USB_PAGE, normalizeSettings(), NOW);
  assert.deepEqual(d, {
    site: amazon,
    code: 'B0FPCWWBCH',
    fullTitle: USB_PAGE.title,
    name: 'USB 3.0 延長ケーブル 1M USB 延長 タイプAオス-タイプAメス USBケーブル データ高速転送5Gbps…',
    price: '￥999',
    url: 'https://www.amazon.co.jp/dp/B0FPCWWBCH',
    dateIso: '2026-09-11',
  });
});

test('draftFromPage on the live ヨドバシ pages: 18-digit code and /product/ URL', () => {
  const d = draftFromPage(YODOBASHI_PAGE, normalizeSettings(), NOW);
  assert.deepEqual(d, {
    site: yodobashi,
    code: '100000001001099348',
    fullTitle: YODOBASHI_PAGE.title,
    name: YODOBASHI_PAGE.title, // 38 字 - under the 60 字 limit, so untouched
    price: '￥926',
    url: 'https://www.yodobashi.com/product/100000001001099348/',
    dateIso: '2026-09-11',
  });
  const d2 = draftFromPage(YODOBASHI_PAGE_2, normalizeSettings(), NOW);
  assert.equal(d2.code, '100000001009510449');
  assert.equal(d2.price, '￥5,580');
  assert.equal(d2.url, 'https://www.yodobashi.com/product/100000001009510449/');
});

test('draftFromPage falls back to the cleaned page title and generic pages', () => {
  const noTitle = draftFromPage({ ...USB_PAGE, title: '' }, normalizeSettings({ titleLimit: 100 }), NOW);
  assert.equal(noTitle.fullTitle, USB_PAGE.title);
  const noTitleYodo = draftFromPage({ ...YODOBASHI_PAGE, title: '' }, normalizeSettings(), NOW);
  assert.equal(noTitleYodo.fullTitle, YODOBASHI_PAGE.title); // via yodobashi.cleanPageTitle
  const generic = draftFromPage(
    { url: 'https://example.com/a?x=1&utm_source=news#top', pageTitle: 'Example ページ', price: '￥1' },
    { titleLimit: 0 },
    NOW,
  );
  assert.equal(generic.site, null);
  assert.equal(generic.code, null);
  assert.equal(generic.url, 'https://example.com/a?x=1'); // 2.2.1: only tracking and # go
  assert.equal(generic.price, null);
  assert.equal(generic.name, 'Example ページ');
  // A ヨドバシ page that is not a product page (レビュー) stays codeless.
  const review = draftFromPage(
    { url: 'https://www.yodobashi.com/community/product/100000001001099348/index.html', pageTitle: 'レビュー' },
    normalizeSettings(),
    NOW,
  );
  assert.equal(review.site, yodobashi);
  assert.equal(review.code, null);
  const blank = draftFromPage(undefined, undefined, NOW);
  assert.equal(blank.url, '');
  assert.match(draftFromPage().dateIso, /^\d{4}-\d{2}-\d{2}$/);
});

test('buildTaskFromDraft: the failing USB page now fits and matches the repo format', () => {
  const draft = draftFromPage(USB_PAGE, normalizeSettings(), NOW);
  const settings = normalizeSettings({ siteLabels: true });
  const payload = buildTaskFromDraft(draft, {
    projectId: DEFAULTS.projectId,
    sectionId: DEFAULTS.sectionId,
    labels: labelsFor(draft.site, settings),
    priority: 1,
  });
  assert.equal(
    payload.content,
    '[USB 3.0 延長ケーブル 1M USB 延長 タイプAオス-タイプAメス USBケーブル データ高速転送5Gbps…](https://www.amazon.co.jp/dp/B0FPCWWBCH)',
  );
  assert.ok(payload.content.length < TASK_CONTENT_LIMIT);
  assert.equal(payload.project_id, undefined); // default destination = the Inbox
  assert.equal(payload.section_id, undefined);
  assert.deepEqual(payload.labels, ['Shopping_Amazon']);
  assert.equal(payload.priority, 1);
  assert.match(
    payload.description,
    /^\*\*【商品名】\*\*\nUSB 3.0 .+\n\n\*\*【現在価格】\*\*\n￥999（2026-09-11 登録時点）\n\n\*\*【ASIN】\*\*\nB0FPCWWBCH\n\n\*\*【取込元】\*\*\n/,
  );
});

test('buildTaskFromDraft: a ヨドバシ product comes out in the same shape', () => {
  const draft = draftFromPage(YODOBASHI_PAGE, normalizeSettings(), NOW);
  const payload = buildTaskFromDraft(draft, {
    projectId: DEFAULTS.projectId,
    sectionId: DEFAULTS.sectionId,
    labels: labelsFor(draft.site, normalizeSettings({ siteLabels: true })),
    priority: 1,
  });
  assert.equal(
    payload.content,
    '[ティービーケー 鼻洗浄器用洗浄剤 ハナクリーンS専用洗浄剤 （50包入） サーレS](https://www.yodobashi.com/product/100000001001099348/)',
  );
  assert.ok(payload.content.length < TASK_CONTENT_LIMIT);
  assert.deepEqual(payload.labels, ['Shopping_ヨドバシ']); // ⛔ never Shopping_Amazon
  assert.equal(payload.project_id, undefined); // same default destination as Amazon (the Inbox)
  assert.equal(payload.section_id, undefined);
  assert.equal(payload.priority, 1);
  assert.equal(
    payload.description,
    [
      `**【商品名】**\n${YODOBASHI_PAGE.title}`,
      '**【現在価格】**\n￥926（2026-09-11 登録時点）',
      '**【商品コード】**\n100000001001099348',
      '**【取込元】**\nChrome拡張（ヨドバシ.com商品ページ）',
    ].join('\n\n'),
  );
});

test('buildTaskFromDraft applies edited name and price from the popup', () => {
  const draft = draftFromPage(USB_PAGE, normalizeSettings(), NOW);
  const payload = buildTaskFromDraft(draft, { name: 'USB延長ケーブル 3m', price: 'N/A', projectId: 'P', sectionId: '' });
  assert.equal(payload.content, '[USB延長ケーブル 3m](https://www.amazon.co.jp/dp/B0FPCWWBCH)');
  assert.match(payload.description, /\*\*【現在価格】\*\*\n取得できず/);
  assert.equal(payload.section_id, undefined);
  assert.equal(buildTaskFromDraft(draft).project_id, undefined);
});

test('buildTaskFromDraft on a page no adapter claims: ページ名 + 取込元 only', () => {
  const draft = draftFromPage(
    { url: 'https://webshop.montbell.jp/goods/disp.php?product_id=1124184&utm_source=x', pageTitle: 'Example ページ' },
    normalizeSettings(),
    NOW,
  );
  const payload = buildTaskFromDraft(draft, {});
  assert.equal(payload.content, '[Example ページ](https://webshop.montbell.jp/goods/disp.php?product_id=1124184)');
  assert.equal(payload.description, '**【ページ名】**\nExample ページ\n\n**【取込元】**\nChrome拡張');
});

test('findDuplicate matches the code in the title URL or the description only', async () => {
  assert.equal(await findDuplicate(fakeClient(), null), null);
  const hitInUrl = { id: 'A', content: '[x](https://www.amazon.co.jp/dp/B0FPCWWBCH)' };
  const hitInDesc = { id: 'B', content: 'y', description: '**【ASIN】**\nB0FPCWWBCH' };
  const fuzzy = { id: 'C', content: 'b0fpcwwbch lower-case only' };
  assert.equal((await findDuplicate(fakeClient({ search: [fuzzy, hitInUrl] }), 'B0FPCWWBCH')).id, 'A');
  assert.equal((await findDuplicate(fakeClient({ search: [hitInDesc] }), 'B0FPCWWBCH')).id, 'B');
  assert.equal(await findDuplicate(fakeClient({ search: [fuzzy, {}] }), 'B0FPCWWBCH'), null);
  // ヨドバシ: the 18-digit code sits in 【商品コード】 and in the /product/ URL.
  const yodo = { id: 'Y', content: 'z', description: '**【商品コード】**\n100000001001099348' };
  assert.equal((await findDuplicate(fakeClient({ search: [yodo] }), '100000001001099348')).id, 'Y');
});

test('quickAdd adds to the default destination', async () => {
  const client = fakeClient();
  const res = await quickAdd({ page: USB_PAGE, settings: normalizeSettings({ token: 't' }), client, now: NOW });
  assert.equal(res.status, 'added');
  assert.equal(res.task.id, 'NEW1');
  assert.deepEqual(client.calls.search, ['B0FPCWWBCH']);
  // Defaults: the Inbox and no label.
  assert.equal(client.calls.create[0].project_id, undefined);
  assert.equal(client.calls.create[0].section_id, undefined);
  assert.equal(client.calls.create[0].labels, undefined);
  // A destination and the site label chosen in the settings are used as-is.
  const chosen = fakeClient();
  await quickAdd({
    page: USB_PAGE,
    settings: normalizeSettings({ token: 't', projectId: 'P', sectionId: 'S', siteLabels: true }),
    client: chosen,
    now: NOW,
  });
  assert.equal(chosen.calls.create[0].project_id, 'P');
  assert.equal(chosen.calls.create[0].section_id, 'S');
  assert.deepEqual(chosen.calls.create[0].labels, ['Shopping_Amazon']);
});

test('quickAdd on ヨドバシ searches the 18-digit code and labels it ヨドバシ', async () => {
  const client = fakeClient();
  const res = await quickAdd({
    page: YODOBASHI_PAGE,
    settings: normalizeSettings({ token: 't', siteLabels: true }),
    client,
    now: NOW,
  });
  assert.equal(res.status, 'added');
  assert.deepEqual(client.calls.search, ['100000001001099348']);
  assert.deepEqual(client.calls.create[0].labels, ['Shopping_ヨドバシ']);
  assert.equal(client.calls.create[0].project_id, undefined);
});

test('quickAdd skips duplicates and non-product pages', async () => {
  const dupClient = fakeClient({ search: [{ id: 'OLD', content: '[x](https://www.amazon.co.jp/dp/B0FPCWWBCH)' }] });
  const dup = await quickAdd({ page: USB_PAGE, settings: normalizeSettings(), client: dupClient });
  assert.equal(dup.status, 'duplicate');
  assert.equal(dup.existing.id, 'OLD');
  assert.equal(dupClient.calls.create.length, 0);
  const none = fakeClient();
  const np = await quickAdd({ page: { url: 'https://www.amazon.co.jp/s?k=usb' }, settings: normalizeSettings(), client: none });
  assert.equal(np.status, 'not-product');
  assert.equal(none.calls.search.length, 0);
  const yodoDup = fakeClient({
    search: [{ id: 'OLDY', content: 'サーレS', description: '**【商品コード】**\n100000001001099348' }],
  });
  const dup2 = await quickAdd({ page: YODOBASHI_PAGE, settings: normalizeSettings(), client: yodoDup });
  assert.equal(dup2.status, 'duplicate');
  assert.equal(yodoDup.calls.create.length, 0);
});

test('quickAdd propagates API errors', async () => {
  const client = fakeClient({ fail: new Error('HTTP 400') });
  await assert.rejects(quickAdd({ page: USB_PAGE, settings: normalizeSettings(), client }), /HTTP 400/);
});
