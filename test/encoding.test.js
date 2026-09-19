import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { extname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

// Every text file is UTF-8 without a BOM and uses LF line endings.
// .gitattributes enforces LF on checkout; this catches an editor that saved
// CRLF or a BOM before the file was committed.

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SKIP_DIRS = new Set(['.git', 'node_modules', 'coverage', 'dist']);
const TEXT_EXTS = new Set(['.js', '.json', '.md', '.html', '.css', '.yml', '.yaml']);
const TEXT_NAMES = new Set(['.gitignore', '.gitattributes', '.editorconfig', 'LICENSE']);

function textFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) out.push(...textFiles(path));
    } else if (TEXT_EXTS.has(extname(entry.name)) || TEXT_NAMES.has(entry.name)) {
      out.push(path);
    }
  }
  return out;
}

test('text files are UTF-8, LF only, without a BOM', () => {
  const files = textFiles(ROOT);
  assert.ok(files.length > 20, `found only ${files.length} text files`);
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const problems = [];
  for (const file of files) {
    const bytes = readFileSync(file);
    const name = relative(ROOT, file).replaceAll('\\', '/');
    if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) problems.push(`${name}: BOM`);
    if (bytes.includes(0x0d)) problems.push(`${name}: CR`);
    try {
      decoder.decode(bytes);
    } catch {
      problems.push(`${name}: not UTF-8`);
    }
  }
  assert.deepEqual(problems, []);
});
