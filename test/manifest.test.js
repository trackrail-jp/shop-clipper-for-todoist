import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createPublicKey } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as bg from '../extension/src/background.js';
import { allUrlPatterns } from '../extension/src/sites/index.js';

const read = (rel) => JSON.parse(readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8'));
const manifest = read('../extension/manifest.json');
const pkg = read('../package.json');

// manifest.json is the one file nothing generates: the shortcut names and the
// host permissions have to be typed by hand (README「ショートカットを追加・
// 変更するときに触る箇所」/「対応サイトを追加する手順」). These are the guard rails.

test('manifest declares both shortcuts under the names background.js uses', () => {
  const quick = manifest.commands[bg.COMMAND_QUICK];
  assert.ok(quick, `manifest.json commands must contain "${bg.COMMAND_QUICK}"`);
  assert.equal(quick.suggested_key.default, 'Alt+Shift+T');
  const choose = manifest.commands[bg.COMMAND_CHOOSE];
  assert.ok(choose, `manifest.json commands must contain "${bg.COMMAND_CHOOSE}"`);
  assert.equal(choose.suggested_key.default, 'Alt+Shift+Y');
  // chrome://extensions/shortcuts shows this text, so every command needs one.
  for (const [name, cmd] of Object.entries(manifest.commands)) {
    assert.ok(cmd.description, `${name} needs a description the user can read`);
  }
  // Chrome only honours suggested keys for the first 4 commands.
  assert.ok(Object.keys(manifest.commands).length <= 4);
});

test('no shortcut uses a Chrome-reserved command name', () => {
  // `_execute_action` opens the toolbar popup without firing onCommand, and
  // chrome://extensions/shortcuts labels it「拡張機能を有効にする」- the user
  // cannot tell what the key does (2026-09-16 feedback). Own commands only.
  for (const name of Object.keys(manifest.commands)) {
    assert.ok(!name.startsWith('_execute_'), `${name} is a reserved command`);
  }
  // Clicking the toolbar icon still opens the same chooser.
  assert.equal(manifest.action.default_popup, 'src/popup.html');
});

test('no shortcut is global, so the keys stay free outside Chrome', () => {
  for (const [name, cmd] of Object.entries(manifest.commands)) {
    assert.notEqual(cmd.global, true, `${name} must not be global`);
  }
});

test('the active-tab fallback needs no extra permission', () => {
  // resolveTab reads only tab.id from chrome.tabs.query; url/title would need "tabs".
  assert.ok(!manifest.permissions.includes('tabs'));
  assert.ok(manifest.permissions.includes('activeTab'));
});

test('host_permissions covers every site in the registry', () => {
  for (const pattern of allUrlPatterns()) {
    assert.ok(manifest.host_permissions.includes(pattern), `host_permissions is missing ${pattern}`);
  }
  assert.ok(manifest.host_permissions.includes('https://api.todoist.com/*'));
});

test('manifest and package versions stay in step', () => {
  assert.equal(manifest.version, pkg.version);
});

// The unpacked development build is pinned to one extension ID by the public key
// in manifest.json (2026-10-01). Without it Chrome derives the ID from the folder
// path, and a new ID starts empty: no token, no settings, no shortcuts. Changing
// or dropping the key has the same effect, so the ID is checked here. The store
// zip leaves the key out (scripts/package.js); the store item keeps its own ID.
const DEVELOPMENT_ID = 'npmkcblbnhehphpglmnclnlfipkfdini';

// Chromium crx_file::id_util: SHA-256 of the DER public key, first 16 bytes,
// each hex digit 0-f written as a letter a-p.
function extensionId(der) {
  const hex = createHash('sha256').update(der).digest('hex').slice(0, 32);
  return [...hex].map((c) => String.fromCharCode(97 + parseInt(c, 16))).join('');
}

test('manifest pins the development extension ID with an RSA public key', () => {
  assert.equal(typeof manifest.key, 'string');
  const der = Buffer.from(manifest.key, 'base64');
  assert.equal(der.toString('base64'), manifest.key, 'key must be one line of plain base64');
  const publicKey = createPublicKey({ key: der, format: 'der', type: 'spki' });
  assert.equal(publicKey.asymmetricKeyType, 'rsa');
  assert.equal(extensionId(der), DEVELOPMENT_ID);
});
