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

// v2.2.0 (2026-10-14): one 「TrackRail からのお知らせ」 on the done screen, between
// 「Todoist で開く」 and 「閉じる」. It says who it is from, opens in a new tab
// without passing the extension as referrer, and holds the countdown like the
// task link does.
test('the notice sits in the done screen, says who it is from, and holds the countdown', () => {
  const html = read('popup.html');
  assert.match(
    html,
    /<section id="done" hidden>[\s\S]*id="taskLink"[\s\S]*<aside id="notice" class="notice" hidden>[\s\S]*<\/aside>\s*<button id="closeDone"[\s\S]*<\/section>/,
  );
  assert.match(html, /<p class="notice-head">TrackRail からのお知らせ<\/p>/);
  assert.match(html, /<a id="noticeLink" href="#" target="_blank" rel="noopener noreferrer"><\/a>/);
  assert.match(html, /<a id="noticeOff" href="#">お知らせを消す<\/a>/);
  const js = read('popup.js');
  assert.match(js, /holds = \[\$\('taskLink'\), \$\('notice'\)\]/);
  // Off in the settings: no slot. Shown only after a successful add.
  assert.match(js, /state\.settings\.showNotices \? pickNotice\(NOTICES, new Date\(\)\) : null/);
  assert.match(js, /showNotice\(\);\s*\r?\n\s*show\('form', false\);\s*\r?\n\s*show\('done'\);/);
  assert.equal([...js.matchAll(/(?<!function )showNotice\(/g)].length, 1, 'one call site only');
  assert.doesNotMatch(js, /innerHTML/, 'text only');
});

// v2.2.0: normalizeSettings fills a key missing from the patch with its default
// (on), so a save() without showNotices would turn the notice back on for
// someone who had turned it off.
test('the settings page turns the notice off, and saving other settings keeps it off', () => {
  const html = read('options.html');
  assert.match(html, /<input id="showNotices" type="checkbox">/);
  assert.match(html, /外部から読み込みません。表示しているページによって内容が変わることはありません。/);
  const js = read('options.js');
  assert.match(js, /showNotices: \$\('showNotices'\)\.checked,/);
  assert.match(js, /\$\('showNotices'\)\.checked = current\.showNotices;/);
});
