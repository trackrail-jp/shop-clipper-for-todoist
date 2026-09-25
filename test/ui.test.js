import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// popup.js / popup.html are DOM wiring and stay outside the coverage set
// (README「テスト」). These are text checks that pin down decisions the user
// made about the chooser screen, so a later edit cannot undo them silently.
// ⛔ They do not run the DOM: the countdown itself still needs a live check.

const read = (name) => readFileSync(new URL(`../extension/src/${name}`, import.meta.url), 'utf8');

// v1.5.2 (2026-09-19): the chooser closes itself 3 s after a successful add.
test('auto-close is armed only after a successful add, with a countdown and hover pause', () => {
  const js = read('popup.js');
  assert.match(js, /AUTO_CLOSE_SECONDS\s*=\s*3\b/);
  // Armed right after show('done'); never from setStatus (failure) or #needToken.
  assert.match(js, /show\('done'\);\s*\r?\n\s*startAutoClose\(\);/);
  assert.equal([...js.matchAll(/(?<!function )startAutoClose\(/g)].length, 1, 'one call site only');
  for (const hook of ['mouseenter', 'mouseleave']) assert.ok(js.includes(hook), hook);
  // The countdown lives on the done screen's own buttons.
  const html = read('popup.html');
  assert.match(html, /<section id="done" hidden>[\s\S]*id="taskLink"[\s\S]*id="closeDone"[\s\S]*<\/section>/);
});

// v1.5.1 (2026-09-16): confirm from the top, type the memo last; the duplicate
// warning stays next to the add button.
test('the memo is the last field and the duplicate warning sits right before the add button', () => {
  const html = read('popup.html');
  const fields = [...html.matchAll(/<(?:input|select|textarea)\b[^>]*\bid="([^"]+)"/g)].map((m) => m[1]);
  assert.equal(fields.at(-1), 'memo');
  assert.match(html, /id="duplicate"[^>]*><\/p>\s*<div class="actions">\s*<button id="submit"/);
});

// v2.1.0 (2026-09-25): the saved token never goes back into the settings page,
// and the page states the limit of the encryption right next to the claim.
test('the settings page never shows the saved token and says what the encryption does not do', () => {
  const js = read('options.js');
  const writes = [...js.matchAll(/\$\('token'\)\.value\s*=(?!=)\s*([^;]+);/g)].map((m) => m[1].trim());
  assert.deepEqual(writes, ["''"], 'the field is only ever cleared');
  assert.match(js, /saveSettings\(chrome\.storage\.local, \{ \.\.\.current, token: '' \}, vault\)/);
  const html = read('options.html');
  assert.match(html, /<span id="tokenState">/);
  assert.match(html, /<button id="clearToken"[^>]*hidden>/);
  assert.match(html, /AES-GCM で暗号化して保存します。/);
  assert.match(html, /この PC を操作できる人やマルウェアからは守れません。/);
  assert.match(html, /API トークンを再発行/);
  // The popup explains an unreadable token instead of only saying "not set".
  assert.match(read('popup.js'), /if \(state\.settings\.tokenError\) setStatus\(state\.settings\.tokenError\);/);
});
