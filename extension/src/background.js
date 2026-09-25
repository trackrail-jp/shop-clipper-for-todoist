// background.js - MV3 service worker: right-click menus on the supported shops,
// plus the keyboard shortcuts that do the same two things without the mouse.
//   * "Todoistへすぐ追加（<既定の登録先>）" : one click, default destination
//   * "Todoistへ追加（登録先を選ぶ）…"     : opens the chooser window (popup.html)
// Every function takes the chrome API object as an argument so the whole file
// is testable with a fake; the real `chrome` is wired in install() at the end.

import { extractProductInfo } from './extract.js';
import { loadSettings, quickAdd } from './core.js';
import { browserVault } from './keystore.js';
import { createClient } from './todoist.js';
import { DEFAULT_TARGET_LABEL, stripMarkdownLinks } from './lib.js';
import { allUrlPatterns, extractSpecTable } from './sites/index.js';

export const MENU_QUICK = 'todoist-shop-quick';
export const MENU_CHOOSE = 'todoist-shop-choose';
// Keyboard shortcuts, one per right-click menu item. ⚠ The names must match
// manifest.json "commands" by hand - nothing generates them (same situation as
// host_permissions below); test/manifest.test.js guards the coupling.
// ⛔ Do not go back to the Chrome-reserved `_execute_action` for the chooser:
// it opens the toolbar popup without firing onCommand, and chrome://extensions
// /shortcuts then labels it「拡張機能を有効にする」, which tells the user nothing
// about what the key does (2026-09-16 feedback).
export const COMMAND_QUICK = 'quick-add';
export const COMMAND_CHOOSE = 'choose-target';
// Where the menus appear. This follows sites/ automatically; ⚠ manifest.json
// host_permissions does NOT - add a new shop's origins there by hand
// (README「対応サイトを追加する手順」).
export const SHOP_PATTERNS = allUrlPatterns();
const CONTEXTS = ['page', 'selection', 'image'];

// One vault per service-worker generation; the key itself lives in IndexedDB
// (keystore.js), so every generation and every page opens the same token.
let sharedVault = null;

export function vaultFor(deps = {}) {
  if (deps.vault) return deps.vault;
  if (!sharedVault) sharedVault = browserVault();
  return sharedVault;
}

// chrome.storage.local is readable from content scripts by default. Nothing this
// extension injects needs it (extract.js only reads the page), so keep the sealed
// token and the settings to the extension's own pages and this worker.
// storage.local takes the call from Chrome 140 on (a third-party report;
// minimum_chrome_version is 120), so a refusal on an older Chrome is expected
// and only logged. Never rejects. Measured 2026-09-25: the call succeeds on
// Chrome 154, and on Chromium 143 a script injected into a shop page is refused
// ("Access to storage is not allowed from this context.").
export async function restrictStorage(api) {
  try {
    await api.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
    return true;
  } catch (err) {
    console.warn('[買物→Todoist] storage.local のアクセス範囲を制限できませんでした', err.message);
    return false;
  }
}

export function quickMenuTitle(targetLabel) {
  return `Todoistへすぐ追加（${targetLabel || DEFAULT_TARGET_LABEL}）`;
}

// contextMenus.create reports failure through runtime.lastError inside its
// callback. With no callback Chrome writes "Unchecked runtime.lastError" into
// the extension's error list, which is how the duplicate-id race below became
// visible. Always pass a callback and read the error out.
function callbackError(api, resolve) {
  // Reading runtime.lastError inside the callback is what marks it "checked".
  const err = api.runtime.lastError;
  resolve(err ? err.message : null);
}

async function createMenu(api, props) {
  const failure = await new Promise((resolve) => api.contextMenus.create(props, () => callbackError(api, resolve)));
  if (!failure) return null;
  // A duplicate id means the item is already there - from a service-worker
  // generation this one cannot see, since menus outlive the worker and the
  // queue below is only per-worker. Updating it makes registration idempotent,
  // so whichever run wins leaves the same menu behind.
  if (!/duplicate id/i.test(failure)) return `${props.id}: ${failure}`;
  const { id, ...rest } = props;
  const updateFailure = await new Promise((resolve) =>
    api.contextMenus.update(id, rest, () => callbackError(api, resolve)),
  );
  return updateFailure ? `${id}: ${updateFailure}` : null;
}

// Chrome keeps context menus across service-worker restarts, and a reload can
// land onInstalled and onStartup on this worker at once. Two overlapping
// rebuilds interleave removeAll and create, and the loser fails with
// "Cannot create item with duplicate id todoist-shop-quick" (observed on the
// 2026-09-16 v1.4.0 reload). One promise chain makes each rebuild atomic.
let menuQueue = Promise.resolve();

export function registerMenus(api, deps) {
  menuQueue = menuQueue.then(() => rebuildMenus(api, deps));
  return menuQueue;
}

// Never rejects: it returns the problems instead, so the queue above cannot be
// poisoned by one bad run. Empty array = the menus are as they should be.
// It also runs on onInstalled after an update, so the v2.0.0 plain token is
// sealed (core.loadSettings) as soon as v2.1.0 starts, not on the first add.
export async function rebuildMenus(api, deps = {}) {
  let problems = [];
  try {
    const settings = await loadSettings(api.storage.local, vaultFor(deps));
    await new Promise((resolve) => api.contextMenus.removeAll(resolve));
    const specs = [
      { id: MENU_QUICK, title: quickMenuTitle(settings.targetLabel) },
      { id: MENU_CHOOSE, title: 'Todoistへ追加（登録先を選ぶ）…' },
    ];
    for (const spec of specs) {
      // Sequential on purpose - create() is order-sensitive for the menu order.
      // eslint-disable-next-line no-await-in-loop
      const problem = await createMenu(api, {
        ...spec,
        contexts: CONTEXTS,
        documentUrlPatterns: SHOP_PATTERNS,
      });
      if (problem) problems.push(problem);
    }
  } catch (err) {
    problems = [`rebuildMenus: ${err.message}`];
  }
  if (problems.length) console.warn('[買物→Todoist] メニュー再構築に失敗', problems);
  return problems;
}

export async function extractFromTab(api, tabId) {
  const results = await api.scripting.executeScript({
    target: { tabId },
    func: extractProductInfo,
    // extractProductInfo is serialized into the page and cannot import sites/,
    // so the selectors travel with it as plain data.
    args: [extractSpecTable()],
  });
  const first = results && results[0];
  if (!first || !first.result) throw new Error('ページの情報を読み取れませんでした。');
  return first.result;
}

export function notify(api, title, message) {
  api.notifications.create('', {
    type: 'basic',
    iconUrl: api.runtime.getURL('icons/icon128.png'),
    title,
    message,
  });
}

export function setBadge(api, tabId, text, color) {
  api.action.setBadgeBackgroundColor({ tabId, color });
  api.action.setBadgeText({ tabId, text });
}

export async function runQuickAdd(api, tab, deps = {}) {
  const makeClient = deps.createClient || createClient;
  try {
    const settings = await loadSettings(api.storage.local, vaultFor(deps));
    if (!settings.token) {
      if (settings.tokenError) notify(api, 'APIトークンを読み取れませんでした', settings.tokenError);
      else notify(api, 'APIトークンが未設定です', '設定画面で Todoist の API トークンを登録してください。');
      api.runtime.openOptionsPage();
      return { status: 'no-token' };
    }
    const page = await extractFromTab(api, tab.id);
    const result = await quickAdd({ page, settings, client: makeClient(settings.token), now: deps.now });
    if (result.status === 'added') {
      notify(api, `追加しました → ${settings.targetLabel}`, result.draft.name);
      setBadge(api, tab.id, 'OK', '#2e7d32');
    } else if (result.status === 'duplicate') {
      notify(
        api,
        '登録済みのため追加しませんでした',
        `同じ ${result.draft.site.codeName}（${result.draft.code}）のタスクがあります: ${stripMarkdownLinks(result.existing.content)}`,
      );
      setBadge(api, tab.id, '済', '#f9a825');
    } else {
      const codeName = result.draft.site ? result.draft.site.codeName : '商品コード';
      notify(api, '商品ページではありません', `${codeName} が見つかりませんでした。「登録先を選ぶ」から追加できます。`);
    }
    return result;
  } catch (err) {
    notify(api, '追加に失敗しました', err.message);
    setBadge(api, tab.id, 'NG', '#c62828');
    return { status: 'error', error: err };
  }
}

export function openChooser(api, tab) {
  return api.windows.create({
    url: api.runtime.getURL(`src/popup.html?tabId=${tab.id}`),
    type: 'popup',
    width: 480,
    height: 680,
  });
}

export function handleMenuClick(api, info, tab, deps) {
  if (!tab || tab.id === undefined) return Promise.resolve({ status: 'no-tab' });
  if (info.menuItemId === MENU_QUICK) return runQuickAdd(api, tab, deps);
  if (info.menuItemId === MENU_CHOOSE) return openChooser(api, tab);
  return Promise.resolve({ status: 'ignored' });
}

// onCommand hands over a tab most of the time, but not always (the shortcut can
// fire while a popup or a devtools window has focus), so fall back to the active
// tab. `tabs.query` needs no extra permission as long as we only read `id` -
// `url` / `title` / `favIconUrl` would require the "tabs" permission.
export async function resolveTab(api, tab) {
  if (tab && tab.id !== undefined) return tab;
  const tabs = await api.tabs.query({ active: true, currentWindow: true });
  const first = tabs && tabs[0];
  return first && first.id !== undefined ? first : null;
}

export async function handleCommand(api, command, tab, deps) {
  if (command !== COMMAND_QUICK && command !== COMMAND_CHOOSE) return { status: 'ignored' };
  const target = await resolveTab(api, tab);
  if (!target) return { status: 'no-tab' };
  if (command === COMMAND_CHOOSE) return openChooser(api, target);
  return runQuickAdd(api, target, deps);
}

export function onStorageChanged(api, changes, area) {
  if (area !== 'local' || !changes.targetLabel) return false;
  api.contextMenus.update(MENU_QUICK, { title: quickMenuTitle(changes.targetLabel.newValue) }, () => {
    // The menu may not exist yet (settings saved before the first rebuild).
    // Reading lastError keeps that out of the extension's error list.
    void api.runtime.lastError;
  });
  return true;
}

// Listeners must be registered synchronously at start-up (MV3 service worker).
export function install(api) {
  api.runtime.onInstalled.addListener(() => registerMenus(api));
  api.runtime.onStartup.addListener(() => registerMenus(api));
  api.contextMenus.onClicked.addListener((info, tab) => handleMenuClick(api, info, tab));
  api.commands.onCommand.addListener((command, tab) => handleCommand(api, command, tab));
  api.storage.onChanged.addListener((changes, area) => onStorageChanged(api, changes, area));
  // After the listeners: it is async and only narrows who can read storage.
  return restrictStorage(api);
}

/* node:coverage ignore next 3 */
if (globalThis.chrome && globalThis.chrome.runtime && globalThis.chrome.runtime.id) {
  install(globalThis.chrome);
}
