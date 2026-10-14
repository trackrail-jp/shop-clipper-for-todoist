import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NOTICES, pickNotice } from '../extension/src/notices.js';

// v2.2.0 (2026-10-14): the 「TrackRail からのお知らせ」 slot on the done screen.
// The store allows it only in a narrow shape (docs\20261014_popup_ads, research
// §8), so these pin that shape down.

const SRC = fileURLToPath(new URL('../extension/src/', import.meta.url));
const A = { id: 'a', text: 'A', linkText: 'a', url: 'https://example.com/a' };
const B = { id: 'b', text: 'B', linkText: 'b', url: 'https://example.com/b' };
const C = { id: 'c', text: 'C', linkText: 'c', url: 'https://example.com/c' };

function sourceFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    return entry.name.endsWith('.js') ? [path] : [];
  });
}

test('pickNotice turns over once a day, and only the date picks it', () => {
  const list = [A, B, C];
  assert.equal(pickNotice(list, new Date(2026, 9, 14, 0, 0)), pickNotice(list, new Date(2026, 9, 14, 23, 59)));
  const days = [14, 15, 16, 17].map((d) => pickNotice(list, new Date(2026, 9, d, 12)).id);
  assert.equal(new Set(days.slice(0, 3)).size, 3, 'each notice in turn');
  assert.equal(days[3], days[0]);
  // Across a month end too.
  assert.notEqual(pickNotice(list, new Date(2026, 9, 31)), pickNotice(list, new Date(2026, 10, 1)));
  assert.equal(pickNotice([A], new Date(2026, 9, 14)), A);
  assert.equal(pickNotice([], new Date(2026, 9, 14)), null);
  // Defaults: the shipped list and today.
  assert.ok(NOTICES.includes(pickNotice()));
});

test('the shipped notices are plain text with a clean https link', () => {
  assert.ok(NOTICES.length >= 1);
  assert.ok(Object.isFrozen(NOTICES));
  const ids = NOTICES.map((n) => n.id);
  assert.equal(new Set(ids).size, ids.length, 'ids are unique');
  for (const n of NOTICES) {
    assert.ok(Object.isFrozen(n), n.id);
    assert.deepEqual(Object.keys(n).sort(), ['id', 'linkText', 'text', 'url']);
    assert.ok(n.text.trim(), n.id);
    assert.ok(n.linkText.trim(), n.id);
    assert.doesNotMatch(n.text + n.linkText, /[<>]/, 'text only, never HTML');
    const url = new URL(n.url);
    assert.equal(url.protocol, 'https:', n.id);
    // No tracking parameters and no affiliate codes.
    assert.doesNotMatch(n.url, /[?#]/, n.id);
    // Never a shop the extension reads, never an affiliate network.
    assert.doesNotMatch(url.hostname, /amazon|amzn|rakuten|yodobashi|a8\.net|valuecommerce|moshimo/i, n.id);
    // Never a donation page: the store account stays a non-trader, so donations
    // are asked for only in the README (Go decided 2026-10-14).
    assert.doesNotMatch(n.url, /ofuse|ko-fi|buymeacoffee|patreon|fanbox|paypal|\/sponsors\b/i, n.id);
  }
});

test('notices.js is data only, and only the popup shows it', () => {
  const code = readFileSync(join(SRC, 'notices.js'), 'utf8').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(code, /^\s*import\b/m);
  assert.doesNotMatch(code, /\bchrome\.|\bfetch\(|XMLHttpRequest|\bdocument\.|\blocalStorage\b/);
  // Never in a Chrome notification: background.js (すぐ追加) does not load it.
  const importers = sourceFiles(SRC)
    .filter((file) => /from '\.\/notices\.js'/.test(readFileSync(file, 'utf8')))
    .map((file) => relative(SRC, file).replaceAll('\\', '/'));
  assert.deepEqual(importers, ['popup.js']);
});
