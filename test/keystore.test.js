import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DB_NAME,
  DB_VERSION,
  STORE,
  TOKEN_KEY_ID,
  browserVault,
  createKeyStore,
  openDatabase,
} from '../extension/src/keystore.js';
import { generateKey } from '../extension/src/secret.js';
import { fakeIndexedDB } from './helpers.js';

test('the key store keeps one key: load, add, and a refused second add', async () => {
  const idb = fakeIndexedDB();
  const store = createKeyStore(idb);
  assert.equal(await store.load(), null);
  const key = await generateKey();
  assert.equal(await store.add(key), true);
  assert.equal(await store.load(), key);
  // Another context got there first: add() says so instead of overwriting.
  assert.equal(await store.add(await generateKey()), false);
  assert.equal(await store.load(), key);
  assert.equal(idb.stores.get(STORE).get(TOKEN_KEY_ID), key);
  // One connection per store, created with the object store on first open.
  assert.equal(idb.log.opens, 1);
  assert.equal(idb.log.upgrades, 1);
  assert.equal(DB_NAME, 'shop-clipper-for-todoist');
  assert.equal(DB_VERSION, 1);
});

test('a second key store on the same database sees the key', async () => {
  const idb = fakeIndexedDB();
  const key = await generateKey();
  await createKeyStore(idb).add(key);
  assert.equal(await createKeyStore(idb).load(), key);
  assert.equal(idb.log.upgrades, 1);
});

test('add passes on other errors and a transaction that aborts', async () => {
  const full = createKeyStore(fakeIndexedDB({ failAdd: 'QuotaExceededError' }));
  await assert.rejects(full.add(await generateKey()), { name: 'QuotaExceededError' });
  const aborted = createKeyStore(fakeIndexedDB({ abortCommit: true }));
  await assert.rejects(aborted.add(await generateKey()), /中断されました/);
});

test('a failed open is retried on the next call', async () => {
  const idb = fakeIndexedDB({ failOpen: 1 });
  const store = createKeyStore(idb);
  await assert.rejects(store.load(), { name: 'UnknownError' });
  assert.equal(await store.load(), null);
  assert.equal(idb.log.opens, 2);
});

test('without IndexedDB the vault says so instead of failing somewhere deeper', async () => {
  await assert.rejects(openDatabase(undefined), /IndexedDB を使えません/);
  // Node has no indexedDB, so the defaults show the same message.
  await assert.rejects(browserVault().seal('x'), /IndexedDB を使えません/);
});

test('browserVault seals and opens through IndexedDB end to end', async () => {
  const idb = fakeIndexedDB();
  const sealed = await browserVault(idb).seal('abc');
  // A new vault, as after a service-worker restart, opens it with the stored key.
  assert.equal(await browserVault(idb).open(sealed), 'abc');
  assert.equal(idb.stores.get(STORE).size, 1);
});
