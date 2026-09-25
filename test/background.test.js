import test from 'node:test';
import assert from 'node:assert/strict';
import * as bg from '../extension/src/background.js';
import { extractProductInfo } from '../extension/src/extract.js';
import { extractSpecTable } from '../extension/src/sites/index.js';
import { DEFAULTS } from '../extension/src/lib.js';
import { TOKEN_KEY, TOKEN_UNREADABLE } from '../extension/src/core.js';
import { isSealed } from '../extension/src/secret.js';
import { USB_PAGE, YODOBASHI_PAGE, fakeChrome, fakeIndexedDB } from './helpers.js';

// background.js builds its vault on globalThis.indexedDB (keystore.js). Node has
// none, so every test in this file shares one fake - like one Chrome profile.
globalThis.indexedDB = fakeIndexedDB();

const TAB = { id: 7 };
const NOW = new Date(2026, 8, 11, 21, 0);

function clientFactory({ search = [], created = { id: 'NEW' }, fail } = {}) {
  const made = [];
  const factory = (token) => {
    const c = {
      token,
      created: [],
      searchTasks: async () => search,
      createTask: async (p) => {
        c.created.push(p);
        if (fail) throw fail;
        return created;
      },
    };
    made.push(c);
    return c;
  };
  factory.made = made;
  return factory;
}

test('quickMenuTitle shows the default destination', () => {
  assert.equal(bg.quickMenuTitle('Inbox'), 'Todoistへすぐ追加（Inbox）');
  assert.equal(bg.quickMenuTitle(''), `Todoistへすぐ追加（${DEFAULTS.targetLabel}）`);
});

test('registerMenus recreates both menus on every supported shop', async () => {
  const api = fakeChrome({ storage: { targetLabel: '🛒 ほしいもの / 📥 あとで見る' } });
  await bg.registerMenus(api);
  assert.equal(api.log.removeAll, 1);
  assert.deepEqual(api.log.menus.map((m) => m.id), [bg.MENU_QUICK, bg.MENU_CHOOSE]);
  assert.equal(api.log.menus[0].title, 'Todoistへすぐ追加（🛒 ほしいもの / 📥 あとで見る）');
  for (const m of api.log.menus) {
    assert.deepEqual(m.documentUrlPatterns, bg.SHOP_PATTERNS);
    assert.deepEqual(m.contexts, ['page', 'selection', 'image']);
  }
  // The menus follow sites/ - ⚠ manifest host_permissions still does not.
  assert.ok(bg.SHOP_PATTERNS.includes('https://www.yodobashi.com/*'));
  assert.equal(bg.SHOP_PATTERNS.length, 4);
});

test('two overlapping registerMenus calls never collide on a menu id', async (t) => {
  // The 2026-09-16 v1.4.0 reload logged "Cannot create item with duplicate id
  // todoist-shop-quick": onInstalled and onStartup rebuilt the menus at once and
  // interleaved removeAll/create. registerMenus now serialises the rebuilds.
  const warn = t.mock.method(console, 'warn', () => {});
  const api = fakeChrome({ storage: { targetLabel: 'Inbox' } });
  const [a, b] = await Promise.all([bg.registerMenus(api), bg.registerMenus(api)]);
  assert.deepEqual(a, []);
  assert.deepEqual(b, []);
  assert.equal(api.log.removeAll, 2);
  assert.deepEqual(api.log.menus.map((m) => m.id), [bg.MENU_QUICK, bg.MENU_CHOOSE]);
  assert.equal(warn.mock.callCount(), 0);
});

test('a duplicate id falls back to update, so registration is idempotent', async (t) => {
  // Menus outlive the service worker, so another worker generation can already
  // have created them. That is not an error - adopt the existing item.
  const warn = t.mock.method(console, 'warn', () => {});
  const api = fakeChrome({ storage: { targetLabel: 'Inbox' }, failMenuIds: [bg.MENU_QUICK] });
  assert.deepEqual(await bg.rebuildMenus(api), []);
  assert.deepEqual(api.log.menus.map((m) => m.id), [bg.MENU_CHOOSE]);
  assert.deepEqual(api.log.updates, [
    {
      id: bg.MENU_QUICK,
      props: {
        title: 'Todoistへすぐ追加（Inbox）',
        contexts: ['page', 'selection', 'image'],
        documentUrlPatterns: bg.SHOP_PATTERNS,
      },
    },
  ]);
  assert.equal(api.runtime.lastError, undefined);
  assert.equal(warn.mock.callCount(), 0);
});

test('a create failure that is not a duplicate is reported, and so is a failed fallback', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const other = fakeChrome({ failMenuIds: [bg.MENU_CHOOSE], failMenuMessage: 'Cannot create item: quota' });
  assert.deepEqual(await bg.rebuildMenus(other), [`${bg.MENU_CHOOSE}: Cannot create item: quota`]);
  assert.deepEqual(other.log.updates, []);
  assert.equal(warn.mock.callCount(), 1);

  const stuck = fakeChrome({ failMenuIds: [bg.MENU_QUICK], failMenuUpdateIds: [bg.MENU_QUICK] });
  assert.deepEqual(await bg.rebuildMenus(stuck), [`${bg.MENU_QUICK}: Cannot find menu item with id ${bg.MENU_QUICK}`]);
  assert.equal(stuck.runtime.lastError, undefined);
  assert.equal(warn.mock.callCount(), 2);
});

test('rebuildMenus reports a thrown error instead of poisoning the queue', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const api = fakeChrome();
  api.storage.local.get = async () => {
    throw new Error('storage unavailable');
  };
  assert.deepEqual(await bg.rebuildMenus(api), ['rebuildMenus: storage unavailable']);
  assert.equal(warn.mock.callCount(), 1);
  // The shared queue still accepts work after a failed run.
  const healthy = fakeChrome();
  assert.deepEqual(await bg.registerMenus(healthy), []);
  assert.equal(healthy.log.menus.length, 2);
});

test('extractFromTab injects extractProductInfo with the site spec table', async () => {
  const api = fakeChrome({ pageResult: USB_PAGE });
  assert.deepEqual(await bg.extractFromTab(api, 7), USB_PAGE);
  assert.equal(api.log.scripts[0].func, extractProductInfo);
  assert.deepEqual(api.log.scripts[0].target, { tabId: 7 });
  // Plain data, because the function is serialized into the page.
  assert.deepEqual(api.log.scripts[0].args, [extractSpecTable()]);
  await assert.rejects(bg.extractFromTab(fakeChrome(), 7), /読み取れませんでした/);
  const nullResult = fakeChrome({ pageResult: null });
  await assert.rejects(bg.extractFromTab(nullResult, 7), /読み取れませんでした/);
  const api2 = fakeChrome();
  api2.scripting.executeScript = async () => undefined;
  await assert.rejects(bg.extractFromTab(api2, 7), /読み取れませんでした/);
});

test('runQuickAdd without a token opens the settings page', async () => {
  const api = fakeChrome({ pageResult: USB_PAGE });
  const res = await bg.runQuickAdd(api, TAB);
  assert.equal(res.status, 'no-token');
  assert.equal(api.log.optionsOpened, 1);
  assert.equal(api.log.notifications[0].title, 'APIトークンが未設定です');
  assert.equal(api.log.notifications[0].iconUrl, 'chrome-extension://abc/icons/icon128.png');
});

test('runQuickAdd names a saved token it cannot open and opens the settings page', async () => {
  const api = fakeChrome({ storage: { [TOKEN_KEY]: { v: 1, iv: 'AAAA', data: 'AAAA' } }, pageResult: USB_PAGE });
  const factory = clientFactory();
  const res = await bg.runQuickAdd(api, TAB, { createClient: factory });
  assert.equal(res.status, 'no-token');
  assert.equal(factory.made.length, 0);
  assert.equal(api.log.optionsOpened, 1);
  assert.equal(api.log.notifications[0].title, 'APIトークンを読み取れませんでした');
  assert.equal(api.log.notifications[0].message, TOKEN_UNREADABLE);
});

test('v2.1.0 seals the v2.0.0 plain token as soon as the worker starts, then uses it', async () => {
  // An update fires onInstalled -> registerMenus -> loadSettings, before any add.
  const api = fakeChrome({ storage: { token: 'my-token', targetLabel: 'Inbox', settingsVersion: 4 }, pageResult: USB_PAGE });
  assert.deepEqual(await bg.rebuildMenus(api), []);
  assert.equal(api.storage.local.data.token, undefined);
  assert.ok(isSealed(api.storage.local.data[TOKEN_KEY]));
  assert.ok(!JSON.stringify(api.storage.local.data).includes('my-token'));
  // Quick add opens it with the key kept in IndexedDB.
  const factory = clientFactory();
  assert.equal((await bg.runQuickAdd(api, TAB, { createClient: factory, now: NOW })).status, 'added');
  assert.equal(factory.made[0].token, 'my-token');
});

test('vaultFor takes an injected vault, else one shared vault per worker', () => {
  const injected = { seal: async () => ({}), open: async () => '' };
  assert.equal(bg.vaultFor({ vault: injected }), injected);
  assert.equal(bg.vaultFor(), bg.vaultFor({}));
});

test('restrictStorage keeps storage.local from content scripts and tolerates older Chrome', async (t) => {
  const warn = t.mock.method(console, 'warn', () => {});
  const api = fakeChrome();
  assert.equal(await bg.restrictStorage(api), true);
  assert.deepEqual(api.log.accessLevels, [{ accessLevel: 'TRUSTED_CONTEXTS' }]);
  // Chrome before 140 refuses it for storage.local; a missing method is no worse.
  assert.equal(await bg.restrictStorage(fakeChrome({ accessLevel: new Error('refused') })), false);
  assert.equal(await bg.restrictStorage(fakeChrome({ accessLevel: false })), false);
  assert.equal(warn.mock.callCount(), 2);
});

test('runQuickAdd adds to the default destination and shows OK', async () => {
  // A v4 install that has only saved its token (the settings page stamps the version).
  const api = fakeChrome({ storage: { token: 'tok', settingsVersion: 4 }, pageResult: USB_PAGE });
  const factory = clientFactory();
  const res = await bg.runQuickAdd(api, TAB, { createClient: factory, now: NOW });
  assert.equal(res.status, 'added');
  assert.equal(factory.made[0].token, 'tok');
  const payload = factory.made[0].created[0];
  assert.equal(
    payload.content,
    '[USB 3.0 延長ケーブル 1M USB 延長 タイプAオス-タイプAメス USBケーブル データ高速転送5Gbps…](https://www.amazon.co.jp/dp/B0FPCWWBCH)',
  );
  // No destination saved: the default is the Inbox (no project_id), no label.
  assert.equal(payload.project_id, undefined);
  assert.equal(payload.section_id, undefined);
  assert.equal(payload.labels, undefined);
  assert.equal(api.log.notifications[0].title, `追加しました → ${DEFAULTS.targetLabel}`);
  assert.equal(DEFAULTS.targetLabel, 'インボックス');
  assert.equal(
    api.log.notifications[0].message,
    'USB 3.0 延長ケーブル 1M USB 延長 タイプAオス-タイプAメス USBケーブル データ高速転送5Gbps…',
  );
  assert.deepEqual(
    api.log.badges.filter((b) => b.kind === 'text'),
    [{ kind: 'text', tabId: 7, text: 'OK' }],
  );
});

test('runQuickAdd registers a ヨドバシ product with its own label and code', async () => {
  const api = fakeChrome({ storage: { token: 'tok', siteLabels: true, settingsVersion: 4 }, pageResult: YODOBASHI_PAGE });
  const factory = clientFactory();
  const res = await bg.runQuickAdd(api, TAB, { createClient: factory, now: NOW });
  assert.equal(res.status, 'added');
  assert.equal(res.draft.code, '100000001001099348');
  const payload = factory.made[0].created[0];
  assert.equal(
    payload.content,
    '[ティービーケー 鼻洗浄器用洗浄剤 ハナクリーンS専用洗浄剤 （50包入） サーレS](https://www.yodobashi.com/product/100000001001099348/)',
  );
  assert.deepEqual(payload.labels, ['Shopping_ヨドバシ']);
  assert.match(payload.description, /\*\*【商品コード】\*\*\n100000001001099348/);
  assert.match(payload.description, /\*\*【取込元】\*\*\nChrome拡張（ヨドバシ\.com商品ページ）$/);
  assert.equal(api.log.badges.find((b) => b.kind === 'text').text, 'OK');
});

test('runQuickAdd names the right code in the duplicate and not-product notices', async () => {
  const dupApi = fakeChrome({ storage: { token: 'tok' }, pageResult: YODOBASHI_PAGE });
  const dupFactory = clientFactory({
    search: [{ id: 'OLDY', content: '🧂 サーレS', description: '**【商品コード】**\n100000001001099348' }],
  });
  const dup = await bg.runQuickAdd(dupApi, TAB, { createClient: dupFactory });
  assert.equal(dup.status, 'duplicate');
  assert.match(dupApi.log.notifications[0].message, /^同じ 商品コード（100000001001099348）/);
  // A page no adapter claims has no codeName to quote, so fall back to 商品コード.
  const otherApi = fakeChrome({ storage: { token: 'tok' }, pageResult: { url: 'https://example.com/item/1' } });
  const other = await bg.runQuickAdd(otherApi, TAB, { createClient: clientFactory() });
  assert.equal(other.status, 'not-product');
  assert.equal(otherApi.log.notifications[0].message, '商品コード が見つかりませんでした。「登録先を選ぶ」から追加できます。');
});

test('runQuickAdd reports a duplicate without adding', async () => {
  const api = fakeChrome({ storage: { token: 'tok' }, pageResult: USB_PAGE });
  const factory = clientFactory({ search: [{ id: 'OLD', content: '🔌 [USB延長](https://www.amazon.co.jp/dp/B0FPCWWBCH)' }] });
  const res = await bg.runQuickAdd(api, TAB, { createClient: factory });
  assert.equal(res.status, 'duplicate');
  assert.equal(factory.made[0].created.length, 0);
  assert.equal(api.log.notifications[0].title, '登録済みのため追加しませんでした');
  assert.match(api.log.notifications[0].message, /B0FPCWWBCH.*🔌 USB延長$/);
  assert.equal(api.log.badges.find((b) => b.kind === 'text').text, '済');
});

test('runQuickAdd on a non-product page explains the chooser', async () => {
  const api = fakeChrome({ storage: { token: 'tok' }, pageResult: { url: 'https://www.amazon.co.jp/s?k=usb' } });
  const res = await bg.runQuickAdd(api, TAB, { createClient: clientFactory() });
  assert.equal(res.status, 'not-product');
  assert.equal(api.log.notifications[0].title, '商品ページではありません');
  assert.equal(api.log.badges.length, 0);
});

test('runQuickAdd surfaces API and injection errors with an NG badge', async () => {
  const api = fakeChrome({ storage: { token: 'tok' }, pageResult: USB_PAGE });
  const res = await bg.runQuickAdd(api, TAB, { createClient: clientFactory({ fail: new Error('HTTP 400 だめ') }) });
  assert.equal(res.status, 'error');
  assert.equal(api.log.notifications[0].title, '追加に失敗しました');
  assert.equal(api.log.notifications[0].message, 'HTTP 400 だめ');
  assert.equal(api.log.badges.find((b) => b.kind === 'color').color, '#c62828');
  const blocked = fakeChrome({ storage: { token: 'tok' }, executeError: new Error('Cannot access contents') });
  const res2 = await bg.runQuickAdd(blocked, TAB, { createClient: clientFactory() });
  assert.equal(res2.status, 'error');
  assert.equal(blocked.log.notifications[0].message, 'Cannot access contents');
});

test('openChooser opens popup.html for the clicked tab', async () => {
  const api = fakeChrome();
  await bg.openChooser(api, TAB);
  assert.deepEqual(api.log.windows[0], {
    url: 'chrome-extension://abc/src/popup.html?tabId=7',
    type: 'popup',
    width: 480,
    height: 680,
  });
});

test('handleMenuClick routes by menu id', async () => {
  const api = fakeChrome({ storage: { token: 'tok' }, pageResult: USB_PAGE });
  assert.deepEqual(await bg.handleMenuClick(api, { menuItemId: bg.MENU_QUICK }, undefined), { status: 'no-tab' });
  assert.deepEqual(await bg.handleMenuClick(api, { menuItemId: bg.MENU_QUICK }, {}), { status: 'no-tab' });
  const added = await bg.handleMenuClick(api, { menuItemId: bg.MENU_QUICK }, TAB, { createClient: clientFactory() });
  assert.equal(added.status, 'added');
  await bg.handleMenuClick(api, { menuItemId: bg.MENU_CHOOSE }, TAB);
  assert.equal(api.log.windows.length, 1);
  assert.deepEqual(await bg.handleMenuClick(api, { menuItemId: 'other' }, TAB), { status: 'ignored' });
});

test('handleCommand routes each shortcut like its right-click twin', async () => {
  const api = fakeChrome({ storage: { token: 'tok' }, pageResult: USB_PAGE });
  const added = await bg.handleCommand(api, bg.COMMAND_QUICK, TAB, { createClient: clientFactory(), now: NOW });
  assert.equal(added.status, 'added');
  // The event carried the tab, so no lookup was needed.
  assert.deepEqual(api.log.tabQueries, []);
  // The chooser key opens the same window as「登録先を選ぶ」, for the same tab.
  await bg.handleCommand(api, bg.COMMAND_CHOOSE, TAB);
  assert.equal(api.log.windows[0].url, 'chrome-extension://abc/src/popup.html?tabId=7');
  assert.deepEqual(await bg.handleCommand(api, 'other', TAB), { status: 'ignored' });
  // ⛔ The chooser must not go back to Chrome's reserved command.
  assert.deepEqual(await bg.handleCommand(api, '_execute_action', TAB), { status: 'ignored' });
  assert.equal(api.log.windows.length, 1);
});

test('the chooser shortcut also falls back to the active tab', async () => {
  const api = fakeChrome();
  await bg.handleCommand(api, bg.COMMAND_CHOOSE, undefined);
  assert.deepEqual(api.log.tabQueries, [{ active: true, currentWindow: true }]);
  assert.equal(api.log.windows[0].url, 'chrome-extension://abc/src/popup.html?tabId=7');
  const none = fakeChrome({ activeTabs: [] });
  assert.deepEqual(await bg.handleCommand(none, bg.COMMAND_CHOOSE, undefined), { status: 'no-tab' });
  assert.equal(none.log.windows.length, 0);
});

test('handleCommand falls back to the active tab when onCommand passes no tab', async () => {
  const noTab = fakeChrome({ storage: { token: 'tok' }, pageResult: USB_PAGE });
  const res = await bg.handleCommand(noTab, bg.COMMAND_QUICK, undefined, { createClient: clientFactory(), now: NOW });
  assert.equal(res.status, 'added');
  assert.deepEqual(noTab.log.tabQueries, [{ active: true, currentWindow: true }]);
  assert.equal(noTab.log.scripts[0].target.tabId, 7);
  // A tab object without an id is as good as no tab at all.
  const idless = fakeChrome({ storage: { token: 'tok' }, pageResult: USB_PAGE });
  const res2 = await bg.handleCommand(idless, bg.COMMAND_QUICK, {}, { createClient: clientFactory(), now: NOW });
  assert.equal(res2.status, 'added');
  assert.equal(idless.log.tabQueries.length, 1);
});

test('handleCommand gives up when no active tab can be found', async () => {
  const none = fakeChrome({ activeTabs: [] });
  assert.deepEqual(await bg.handleCommand(none, bg.COMMAND_QUICK, undefined), { status: 'no-tab' });
  const unusable = fakeChrome({ activeTabs: [{}] });
  assert.deepEqual(await bg.handleCommand(unusable, bg.COMMAND_QUICK, undefined), { status: 'no-tab' });
  const empty = fakeChrome();
  empty.tabs.query = async () => undefined;
  assert.deepEqual(await bg.handleCommand(empty, bg.COMMAND_QUICK, undefined), { status: 'no-tab' });
  assert.equal(none.log.notifications.length, 0);
});

test('onStorageChanged retitles the quick menu only for local targetLabel', () => {
  const api = fakeChrome();
  assert.equal(bg.onStorageChanged(api, { targetLabel: { newValue: 'Inbox' } }, 'sync'), false);
  assert.equal(bg.onStorageChanged(api, { token: { newValue: 'x' } }, 'local'), false);
  assert.equal(bg.onStorageChanged(api, { targetLabel: { newValue: 'Inbox' } }, 'local'), true);
  assert.deepEqual(api.log.updates, [{ id: bg.MENU_QUICK, props: { title: 'Todoistへすぐ追加（Inbox）' } }]);
});

test('install wires every listener to the handlers', async () => {
  const api = fakeChrome({ storage: { token: 'tok' }, pageResult: { url: 'https://www.amazon.co.jp/s?k=usb' } });
  assert.equal(await bg.install(api), true);
  assert.deepEqual(api.log.accessLevels, [{ accessLevel: 'TRUSTED_CONTEXTS' }]);
  await api.runtime.onInstalled.fire();
  assert.equal(api.log.menus.length, 2);
  await api.runtime.onStartup.fire();
  assert.equal(api.log.removeAll, 2);
  const [clickResult] = await api.contextMenus.onClicked.fire({ menuItemId: bg.MENU_QUICK }, TAB);
  assert.equal(clickResult.status, 'not-product');
  const [commandResult] = await api.commands.onCommand.fire(bg.COMMAND_QUICK, TAB);
  assert.equal(commandResult.status, 'not-product');
  const [changed] = await api.storage.onChanged.fire({ targetLabel: { newValue: 'X' } }, 'local');
  assert.equal(changed, true);
});
