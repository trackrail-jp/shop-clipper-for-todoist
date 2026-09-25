// keystore.js - the AES key for secret.js, kept in the extension's own IndexedDB.
// IndexedDB rather than chrome.storage: a CryptoKey is stored there as is
// (structured clone) and stays non-extractable, and a content script reaches the
// page's IndexedDB, never the extension's. Chrome removes it with the extension.
// ⚠ It is still a file in the same Chrome profile - see the note in secret.js.
// The IndexedDB factory is passed in, so the tests run this against a fake.

import { createVault } from './secret.js';

export const DB_NAME = 'shop-clipper-for-todoist';
export const DB_VERSION = 1;
export const STORE = 'keys';
export const TOKEN_KEY_ID = 'token';

function settle(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = (event) => {
      // Handled here: keep a refused add() from aborting the transaction and
      // coming back as an unhandled abort. The caller decides what it means.
      if (event && event.preventDefault) event.preventDefault();
      reject(request.error);
    };
  });
}

export function openDatabase(idb) {
  if (!idb) return Promise.reject(new Error('IndexedDB を使えません。'));
  const request = idb.open(DB_NAME, DB_VERSION);
  request.onupgradeneeded = () => request.result.createObjectStore(STORE);
  return settle(request);
}

export function createKeyStore(idb = globalThis.indexedDB) {
  let opening = null;

  function database() {
    if (!opening) {
      opening = openDatabase(idb).catch((err) => {
        opening = null; // let the next call try again
        throw err;
      });
    }
    return opening;
  }

  async function begin(mode) {
    const tx = (await database()).transaction(STORE, mode);
    return { tx, store: tx.objectStore(STORE) };
  }

  return {
    async load() {
      const { store } = await begin('readonly');
      return (await settle(store.get(TOKEN_KEY_ID))) || null;
    },
    // true = stored; false = a key was already there (another context won).
    async add(key) {
      const { tx, store } = await begin('readwrite');
      const committed = new Promise((resolve, reject) => {
        tx.oncomplete = () => resolve(true);
        tx.onabort = () => reject(tx.error || new Error('IndexedDB の書き込みが中断されました。'));
      });
      try {
        await settle(store.add(key, TOKEN_KEY_ID));
      } catch (err) {
        committed.catch(() => {});
        if (err && err.name === 'ConstraintError') return false;
        throw err;
      }
      return committed;
    },
  };
}

// The vault the extension uses in Chrome (service worker, popup, settings page).
export function browserVault(idb = globalThis.indexedDB, crypto = globalThis.crypto) {
  return createVault(createKeyStore(idb), crypto);
}
