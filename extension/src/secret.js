// secret.js - keeps the Todoist API token out of chrome.storage in plain text
// (v2.1.0, 2026-09-25).
//   * AES-GCM with a 256-bit key and a fresh 12-byte IV for every seal (WebCrypto).
//   * The key is made once per install with extractable: false and kept in the
//     extension's own IndexedDB (keystore.js), so no script - this extension's
//     included - can read its bytes back through the API.
// ⚠ What this does NOT do: the key sits in the same Chrome profile as the sealed
//   token, and Chrome offers extensions no OS key store. Anyone who can run code
//   as the user, or use the unlocked PC, can still get the token (the extension
//   opens it without asking). It keeps the token from lying in the storage files,
//   their copies and backups as readable text. README「データの扱い」, the
//   settings page and the privacy policy say exactly that, and no more.

export const SEALED_VERSION = 1;
const ALGORITHM = 'AES-GCM';
const IV_BYTES = 12;
// Associated data: a blob sealed for another purpose or format does not open.
const AAD = new TextEncoder().encode('shop-clipper-for-todoist:token:v1');

export class SecretError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SecretError';
  }
}

export function toBase64(bytes) {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

export function fromBase64(text) {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

// The shape stored under core.TOKEN_KEY: { v: 1, iv: <Base64>, data: <Base64> }.
export function isSealed(value) {
  return Boolean(value) && value.v === SEALED_VERSION && typeof value.iv === 'string' && typeof value.data === 'string';
}

export function generateKey(crypto = globalThis.crypto) {
  return crypto.subtle.generateKey({ name: ALGORITHM, length: 256 }, false, ['encrypt', 'decrypt']);
}

export async function seal(plain, key, crypto = globalThis.crypto) {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const data = await crypto.subtle.encrypt(
    { name: ALGORITHM, iv, additionalData: AAD },
    key,
    new TextEncoder().encode(plain),
  );
  return { v: SEALED_VERSION, iv: toBase64(iv), data: toBase64(new Uint8Array(data)) };
}

export async function open(sealed, key, crypto = globalThis.crypto) {
  if (!isSealed(sealed)) throw new SecretError('unknown format');
  let plain;
  try {
    plain = await crypto.subtle.decrypt(
      { name: ALGORITHM, iv: fromBase64(sealed.iv), additionalData: AAD },
      key,
      fromBase64(sealed.data),
    );
  } catch {
    // A different key, edited bytes or broken Base64 all mean the same thing to
    // the user: the saved token is gone and has to be pasted again.
    throw new SecretError('cannot decrypt');
  }
  return new TextDecoder().decode(plain);
}

// What core.js needs: seal(text) and open(blob). keyStore is { load(), add(key) }
// - keystore.js in Chrome, an in-memory one in the tests.
export function createVault(keyStore, crypto = globalThis.crypto) {
  let cached = null;

  async function savedKey() {
    if (!cached) cached = await keyStore.load();
    return cached;
  }

  async function keyForSealing() {
    if (await savedKey()) return cached;
    const fresh = await generateKey(crypto);
    // add() refuses when another context (the service worker, the settings
    // page) stored a key first. Seal with that one then, so there is only ever
    // one key and every context can open what another sealed.
    cached = (await keyStore.add(fresh)) ? fresh : await keyStore.load();
    if (!cached) throw new SecretError('no key');
    return cached;
  }

  return {
    seal: async (plain) => seal(plain, await keyForSealing(), crypto),
    open: async (sealed) => {
      const key = await savedKey();
      if (!key) throw new SecretError('no key');
      return open(sealed, key, crypto);
    },
  };
}
