import test from 'node:test';
import assert from 'node:assert/strict';
import {
  SEALED_VERSION,
  SecretError,
  createVault,
  fromBase64,
  generateKey,
  isSealed,
  open,
  seal,
  toBase64,
} from '../extension/src/secret.js';
import { memoryKeyStore } from './helpers.js';

// A made-up value in the shape of a Todoist API token (40 hex digits).
const TOKEN = '0123456789abcdef0123456789abcdef01234567';

test('Base64 round-trips every byte value', () => {
  const bytes = Uint8Array.from({ length: 256 }, (_, i) => i);
  assert.deepEqual(fromBase64(toBase64(bytes)), bytes);
  assert.equal(toBase64(new Uint8Array()), '');
});

test('the key cannot be exported, so its bytes never come back through the API', async () => {
  const key = await generateKey();
  assert.equal(key.extractable, false);
  assert.equal(key.algorithm.name, 'AES-GCM');
  assert.equal(key.algorithm.length, 256);
  await assert.rejects(globalThis.crypto.subtle.exportKey('raw', key));
});

test('seal / open round-trip, and the stored form never contains the token', async () => {
  const key = await generateKey();
  const sealed = await seal(TOKEN, key);
  assert.deepEqual(Object.keys(sealed).sort(), ['data', 'iv', 'v']);
  assert.equal(sealed.v, SEALED_VERSION);
  assert.equal(fromBase64(sealed.iv).length, 12);
  assert.ok(isSealed(sealed));
  const stored = JSON.stringify(sealed);
  assert.ok(!stored.includes(TOKEN));
  assert.ok(!stored.includes(TOKEN.slice(0, 8)));
  assert.equal(await open(sealed, key), TOKEN);
  // Non-ASCII text survives as well.
  assert.equal(await open(await seal('トークン', key), key), 'トークン');
});

test('every seal uses a fresh IV, so the same token never looks the same twice', async () => {
  const key = await generateKey();
  const a = await seal(TOKEN, key);
  const b = await seal(TOKEN, key);
  assert.notEqual(a.iv, b.iv);
  assert.notEqual(a.data, b.data);
});

test('open refuses another key, edited bytes and unknown shapes', async () => {
  const key = await generateKey();
  const sealed = await seal(TOKEN, key);
  await assert.rejects(open(sealed, await generateKey()), (err) => err instanceof SecretError && err.message === 'cannot decrypt');
  const flipped = fromBase64(sealed.data);
  flipped[0] ^= 1;
  await assert.rejects(open({ ...sealed, data: toBase64(flipped) }, key), /cannot decrypt/);
  const otherIv = fromBase64(sealed.iv);
  otherIv[0] ^= 1;
  await assert.rejects(open({ ...sealed, iv: toBase64(otherIv) }, key), /cannot decrypt/);
  await assert.rejects(open({ ...sealed, data: '***' }, key), /cannot decrypt/); // not Base64
  for (const bad of [null, undefined, 'text', {}, { ...sealed, v: 2 }, { ...sealed, iv: 1 }, { ...sealed, data: null }]) {
    assert.equal(isSealed(bad), false);
    // eslint-disable-next-line no-await-in-loop
    await assert.rejects(open(bad, key), /unknown format/);
  }
});

test('a vault makes one key on the first seal and reuses it', async () => {
  const store = memoryKeyStore();
  const vault = createVault(store);
  await assert.rejects(vault.open({ v: 1, iv: 'AAAA', data: 'AAAA' }), /no key/); // nothing sealed yet
  const first = await vault.seal(TOKEN);
  const second = await vault.seal('other');
  assert.equal(store.adds, 1);
  assert.equal(await vault.open(first), TOKEN);
  assert.equal(await vault.open(second), 'other');
  // Another context (the settings page vs. the service worker) opens it too.
  assert.equal(await createVault(store).open(first), TOKEN);
});

test('two contexts sealing at once still end up on a single key', async () => {
  // Both find no key and generate one; add() lets only the first one in, and
  // the other context then seals with the stored key instead of its own.
  const store = memoryKeyStore();
  const worker = createVault(store);
  const page = createVault(store);
  const [a, b] = await Promise.all([worker.seal('from-worker'), page.seal('from-page')]);
  assert.equal(store.adds, 2);
  assert.equal(await page.open(a), 'from-worker');
  assert.equal(await worker.open(b), 'from-page');
});

test('a key store that refuses the key and has none reports it', async () => {
  const broken = { load: async () => null, add: async () => false };
  await assert.rejects(createVault(broken).seal(TOKEN), (err) => err instanceof SecretError && err.message === 'no key');
});
