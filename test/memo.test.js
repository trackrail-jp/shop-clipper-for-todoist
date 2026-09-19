// The chooser's free-text memo (2026-09-16, v1.5.0). Quick add has no memo
// field, so the four standard blocks must stay byte-identical without one.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as lib from '../extension/src/lib.js';
import { buildTaskFromDraft, draftFromPage } from '../extension/src/core.js';
import { USB_PAGE } from './helpers.js';

const BASE = {
  code: 'B0FPCWWBCH',
  codeLabel: '【ASIN】',
  sourceLabel: 'Chrome拡張（Amazon商品ページ）',
  price: '￥999',
  fullTitle: 'USB 3.0 延長ケーブル',
  dateIso: '2026-09-16',
};

test('cleanMemo keeps the typed line breaks but tidies everything else', () => {
  // collapse() would flatten these into one line; a memo must not be flattened.
  assert.equal(lib.cleanMemo('1行目\n2行目'), '1行目\n2行目');
  assert.equal(lib.cleanMemo('windows\r\nでも\rLF に'), 'windows\nでも\nLF に');
  assert.equal(lib.cleanMemo('末尾の空白  \n全角も　\n'), '末尾の空白\n全角も');
  // ⛔ Two blank lines in a row would end the Markdown block early.
  assert.equal(lib.cleanMemo('上\n\n\n\n下'), '上\n\n下');
  assert.equal(lib.cleanMemo('\n\n  前後の空行  \n\n'), '前後の空行');
  assert.equal(lib.cleanMemo(null), '');
  assert.equal(lib.cleanMemo(undefined), '');
  assert.equal(lib.cleanMemo('   \n \n  '), '');
});

test('a memo becomes the first block, ahead of 【商品名】', () => {
  const text = lib.buildDescription({ ...BASE, memo: '値下がり待ち\n2,500円以下なら買う' });
  assert.ok(text.startsWith('**【メモ】**\n値下がり待ち\n2,500円以下なら買う\n\n**【商品名】**'));
  // The four standard blocks keep their order and their blank-line separators.
  assert.deepEqual(
    text.split('\n\n').map((b) => b.split('\n')[0]),
    ['**【メモ】**', '**【商品名】**', '**【現在価格】**', '**【ASIN】**', '**【取込元】**'],
  );
});

test('no memo leaves the description exactly as quick add writes it', () => {
  const plain = lib.buildDescription(BASE);
  assert.ok(plain.startsWith('**【商品名】**'));
  assert.ok(!plain.includes('【メモ】'));
  // An empty, blank or missing memo must all be indistinguishable from quick add.
  for (const memo of [undefined, null, '', '   ', '\n\n', '　']) {
    assert.equal(lib.buildDescription({ ...BASE, memo }), plain, `memo=${JSON.stringify(memo)}`);
  }
});

test('an overlong memo is cut so it cannot bury the standard blocks', () => {
  const text = lib.buildDescription({ ...BASE, memo: 'あ'.repeat(lib.MEMO_LIMIT + 50) });
  const memoBlock = text.split('\n\n')[0].split('\n')[1];
  assert.equal(memoBlock.length, lib.MEMO_LIMIT);
  assert.ok(memoBlock.endsWith('…'));
  assert.ok(text.includes('**【取込元】**'));
});

test('buildTaskFromDraft carries the memo through, and quick add sends none', () => {
  const draft = draftFromPage(USB_PAGE, lib.DEFAULTS, new Date(2026, 8, 16));
  const withMemo = buildTaskFromDraft(draft, { memo: '3Dプリンター用の補充' });
  assert.ok(withMemo.description.startsWith('**【メモ】**\n3Dプリンター用の補充\n\n'));
  // Same draft, no memo key at all (what quickAdd passes).
  const without = buildTaskFromDraft(draft, {});
  assert.ok(without.description.startsWith('**【商品名】**'));
  assert.equal(withMemo.content, without.content);
});
