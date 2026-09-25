// Test doubles for fetch, chrome.storage and the chrome API surface we use.

export function jsonResponse(body, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  };
}

// routes: array of [predicate(url, init) | substring, response | (url, init) => response]
export function fakeFetch(routes) {
  const calls = [];
  const fn = async (url, init = {}) => {
    calls.push({ url, init, body: init.body ? JSON.parse(init.body) : undefined });
    for (const [match, reply] of routes) {
      const hit = typeof match === 'function' ? match(url, init) : url.includes(match);
      if (hit) return typeof reply === 'function' ? reply(url, init) : reply;
    }
    throw new Error(`unexpected fetch: ${url}`);
  };
  fn.calls = calls;
  return fn;
}

export function fakeStorage(initial = {}) {
  const data = { ...initial };
  return {
    data,
    get: async (keys) => {
      const out = {};
      for (const k of keys) if (k in data) out[k] = data[k];
      return out;
    },
    set: async (obj) => {
      Object.assign(data, obj);
    },
    // chrome.storage takes one key or an array of keys.
    remove: async (keys) => {
      for (const k of [].concat(keys)) delete data[k];
    },
  };
}

// secret.createVault's key store, in memory: add() refuses a second key the way
// keystore.js does when another context stored one first.
export function memoryKeyStore() {
  const store = { key: null, adds: 0 };
  store.load = async () => store.key;
  store.add = async (key) => {
    store.adds += 1;
    if (store.key) return false;
    store.key = key;
    return true;
  };
  return store;
}

// Just enough IndexedDB for keystore.js: open (upgradeneeded on the first open
// only), object stores keyed out of line, get / add (ConstraintError on a taken
// key), and a transaction that completes after its requests - or aborts when an
// error was not handled with preventDefault(). Everything fires on a later task,
// as in the browser.
//   failOpen   : number of open() calls to fail before one succeeds
//   failAdd    : error name every add() fails with (e.g. 'QuotaExceededError')
//   abortCommit: the add succeeds but the transaction then aborts
export function fakeIndexedDB({ failOpen = 0, failAdd = null, abortCommit = false } = {}) {
  const stores = new Map();
  const log = { opens: 0, upgrades: 0 };
  let openFailures = failOpen;
  const later = (fn) => setTimeout(fn, 0);
  const named = (name) => Object.assign(new Error(name), { name });

  function transaction(name, mode) {
    const map = stores.get(name);
    const tx = { mode, error: null };
    let unhandled = null;
    const request = (run) => {
      const req = {};
      later(() => {
        try {
          req.result = run();
          if (req.onsuccess) req.onsuccess();
        } catch (err) {
          req.error = err;
          const event = { prevented: false, preventDefault() { this.prevented = true; } };
          if (req.onerror) req.onerror(event);
          if (!event.prevented) unhandled = err;
        }
      });
      return req;
    };
    tx.objectStore = () => ({
      get: (key) => request(() => map.get(key)),
      add: (value, key) =>
        request(() => {
          if (failAdd) throw named(failAdd);
          if (map.has(key)) throw named('ConstraintError');
          map.set(key, value);
        }),
    });
    // Two task hops: after every request queued in the same turn has settled.
    later(() =>
      later(() => {
        if (unhandled || abortCommit) {
          tx.error = unhandled;
          if (tx.onabort) tx.onabort();
        } else if (tx.oncomplete) {
          tx.oncomplete();
        }
      }),
    );
    return tx;
  }

  const db = { createObjectStore: (name) => stores.set(name, new Map()), transaction };
  return {
    stores,
    log,
    open(name, version) {
      const req = { name, version };
      later(() => {
        log.opens += 1;
        if (openFailures > 0) {
          openFailures -= 1;
          req.error = named('UnknownError');
          if (req.onerror) req.onerror();
          return;
        }
        req.result = db;
        if (!stores.size) {
          log.upgrades += 1;
          if (req.onupgradeneeded) req.onupgradeneeded();
        }
        if (req.onsuccess) req.onsuccess();
      });
      return req;
    },
  };
}

function event() {
  const listeners = [];
  return {
    listeners,
    addListener: (fn) => listeners.push(fn),
    fire: (...args) => Promise.all(listeners.map((fn) => fn(...args))),
  };
}

export function fakeChrome({
  storage = {},
  pageResult,
  executeError,
  activeTabs = [{ id: 7 }],
  // Menu ids whose create() should fail the way Chrome does (runtime.lastError).
  failMenuIds = [],
  // Message those creates report; the default is Chrome's duplicate-id wording.
  failMenuMessage = null,
  // Menu ids whose update() should fail too (the fallback path).
  failMenuUpdateIds = [],
  // storage.local.setAccessLevel: an Error to reject with (Chrome before 140),
  // or false to leave the method out altogether.
  accessLevel = true,
} = {}) {
  const log = {
    menus: [],
    updates: [],
    removeAll: 0,
    notifications: [],
    badges: [],
    windows: [],
    optionsOpened: 0,
    scripts: [],
    tabQueries: [],
    accessLevels: [],
  };
  const local = fakeStorage(storage);
  if (accessLevel) {
    local.setAccessLevel = async (options) => {
      log.accessLevels.push(options);
      if (accessLevel instanceof Error) throw accessLevel;
    };
  }
  const api = {
    log,
    storage: { local, onChanged: event() },
    runtime: {
      onInstalled: event(),
      onStartup: event(),
      lastError: undefined,
      getURL: (p) => `chrome-extension://abc/${p}`,
      openOptionsPage: () => {
        log.optionsOpened += 1;
      },
    },
    contextMenus: {
      onClicked: event(),
      removeAll: (cb) => {
        log.removeAll += 1;
        log.menus = [];
        cb();
      },
      // Chrome refuses a duplicate id and reports it through runtime.lastError,
      // which is only readable inside the callback.
      create: (item, cb) => {
        const refused = failMenuIds.includes(item.id) || log.menus.some((m) => m.id === item.id);
        if (refused) {
          api.runtime.lastError = {
            message: failMenuMessage || `Cannot create item with duplicate id ${item.id}`,
          };
        } else {
          log.menus.push(item);
        }
        if (cb) cb();
        api.runtime.lastError = undefined;
        return item.id;
      },
      update: (id, props, cb) => {
        log.updates.push({ id, props });
        if (failMenuUpdateIds.includes(id)) {
          api.runtime.lastError = { message: `Cannot find menu item with id ${id}` };
        }
        if (cb) cb();
        api.runtime.lastError = undefined;
      },
    },
    scripting: {
      executeScript: async (opts) => {
        log.scripts.push(opts);
        if (executeError) throw executeError;
        return pageResult === undefined ? [] : [{ result: pageResult }];
      },
    },
    notifications: { create: (id, opts) => log.notifications.push(opts) },
    action: {
      setBadgeText: (o) => log.badges.push({ kind: 'text', ...o }),
      setBadgeBackgroundColor: (o) => log.badges.push({ kind: 'color', ...o }),
    },
    windows: {
      create: async (opts) => {
        log.windows.push(opts);
        return { id: 99 };
      },
    },
    commands: { onCommand: event() },
    tabs: {
      query: async (info) => {
        log.tabQueries.push(info);
        return activeTabs;
      },
    },
  };
  return api;
}

// Minimal DOM for extract.js: selector -> { textContent, value, href, content }.
// extract.js reads the live property first and falls back to getAttribute, so
// plain objects stand in for elements.
export function fakeDocument(map, title = '') {
  return {
    title,
    querySelector: (sel) => map[sel] || null,
  };
}

// Real values captured from https://www.amazon.co.jp/dp/B0FPCWWBCH on 2026-09-11
// (extractProductInfo run in Chrome on the live page; 1m / grey variant).
const CANONICAL_DECODED =
  'https://www.amazon.co.jp/タイプAオス-タイプAメス-USBケーブル-データ高速転送5Gbps-延長コード金メッキコネクタ-プリンター、スキャナー、カメラ、ドライブ、USBディスク、マウス、Xbox、キーボードに対応-グレー/dp/B0FPCWWBCH';
export const USB_CANONICAL = encodeURI(CANONICAL_DECODED); // 746 chars on the live page

export const USB_PAGE = {
  url: 'https://www.amazon.co.jp/dp/B0FPCWWBCH?th=1',
  pageTitle:
    'Amazon.co.jp: USB 3.0 延長ケーブル 1M USB 延長 タイプAオス-タイプAメス USBケーブル データ高速転送5Gbps USBケーブル 延長コード金メッキコネクタ プリンター、スキャナー、カメラ、ドライブ、USBディスク、マウス、Xbox、キーボードに対応(グレー) : パソコン・周辺機器',
  title:
    'USB 3.0 延長ケーブル 1M USB 延長 タイプAオス-タイプAメス USBケーブル データ高速転送5Gbps USBケーブル 延長コード金メッキコネクタ プリンター、スキャナー、カメラ、ドライブ、USBディスク、マウス、Xbox、キーボードに対応(グレー)',
  price: '￥999',
  domCode: 'B0FPCWWBCH',
  canonicalUrl: USB_CANONICAL,
};

// Real values captured from https://www.yodobashi.com/product/100000001001099348/
// on 2026-09-14 (the page the user gave as the example; extractProductInfo run
// in the browser pane on the live page). ヨドバシ has no <link rel="canonical">,
// so canonicalUrl comes from og:url, and the code only exists in the URL.
export const YODOBASHI_PAGE = {
  url: 'https://www.yodobashi.com/product/100000001001099348/',
  pageTitle:
    'ヨドバシ.com - ティービーケー 鼻洗浄器用洗浄剤 ハナクリーンS専用洗浄剤 （50包入） サーレS 通販【全品無料配達】',
  // h1#products_maintitle = <span itemprop="brand">…</span><span itemprop="name">…</span>
  title: 'ティービーケー 鼻洗浄器用洗浄剤 ハナクリーンS専用洗浄剤 （50包入） サーレS',
  price: '￥926',
  domCode: '',
  canonicalUrl: 'https://www.yodobashi.com/product/100000001001099348/',
};

// Second live page (明治ほほえみ らくらくキューブ), a different category: the same
// selectors hold, which is why they are the shipped ones.
export const YODOBASHI_PAGE_2 = {
  url: 'https://www.yodobashi.com/product/100000001009510449/',
  pageTitle:
    'ヨドバシ.com - 明治 meiji ほほえみ 明治ほほえみ らくらくキューブ 1620g 赤ちゃん用 0ヶ月～1歳頃 通販【全品無料配達】',
  title: '明治 meiji ほほえみ 明治ほほえみ らくらくキューブ 1620g 赤ちゃん用 0ヶ月～1歳頃',
  price: '￥5,580',
  domCode: '',
  canonicalUrl: 'https://www.yodobashi.com/product/100000001009510449/',
};

// Live search-result title for B0CCRMZQDG (2026-09-12, 198 chars).
export const ULANZI_TITLE =
  'Ulanzi 自由雲台 カメラ磁気スタンドセット ボールベッド雲台 360°回転可能 超強力磁力 垂直耐荷重20kg 66MMマグネット台座 GoPro用 アクセサリー アルミ合金製 1/4インチネジ カメラマウト GoPro hero13/12/11 Insta360 X5/X4/X3 DJI Osmo Pocket 4/3用 アクションカメラ/ビデオ カメラ/三脚/一眼レフ/DSLRに対応';

// The same product opened from search results: slug + ref/query parameters.
export const USB_SEARCH_URL = `${USB_CANONICAL}/ref=sr_1_5?crid=2ABCDEFG&keywords=usb+%E5%BB%B6%E9%95%B7&qid=1789000000&sr=8-5`;
