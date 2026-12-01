import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, inflateRawSync } from 'node:zlib';
import {
  DOS_DATE, FIREFOX, buildZip, firefoxManifest, listFiles, packageExtension, storeManifest, targetFromArgs,
} from '../scripts/package.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const EXT = join(ROOT, 'extension');

// A small, independent zip reader: walk the central directory, then check each
// local header and inflate the body. Written from the format, not from
// scripts/package.js, so the two cannot share a mistake.
function readZip(buf) {
  const end = buf.length - 22;
  assert.equal(buf.readUInt32LE(end), 0x06054b50, 'end of central directory');
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  const entries = [];
  for (let i = 0; i < count; i += 1) {
    assert.equal(buf.readUInt32LE(p), 0x02014b50, 'central header');
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const date = buf.readUInt16LE(p + 14);
    const crc = buf.readUInt32LE(p + 16);
    const compressed = buf.readUInt32LE(p + 20);
    const size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    assert.equal(buf.readUInt32LE(local), 0x04034b50, `local header of ${name}`);
    assert.equal(buf.toString('utf8', local + 30, local + 30 + nameLen), name);
    const start = local + 30 + nameLen + buf.readUInt16LE(local + 28);
    const body = buf.subarray(start, start + compressed);
    const data = method === 8 ? inflateRawSync(body) : Buffer.from(body);
    assert.equal(data.length, size, `size of ${name}`);
    assert.equal(crc32(data), crc, `crc of ${name}`);
    entries.push({ name, method, flags, date, data });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function tempDir() {
  return mkdtempSync(join(tmpdir(), 'shop-clipper-package-'));
}

test('npm run package zips exactly the extension folder, manifest at the root', () => {
  const out = tempDir();
  try {
    const { file, names, bytes } = packageExtension({ outDir: out });
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
    assert.ok(file.endsWith(`${pkg.name}-${pkg.version}.zip`), file);
    const buf = readFileSync(file);
    assert.equal(buf.length, bytes);
    const entries = readZip(buf);
    assert.deepEqual(entries.map((e) => e.name), names);
    assert.deepEqual(names, listFiles(EXT));
    assert.ok(names.includes('manifest.json'), 'manifest.json must sit at the zip root');
    assert.ok(names.includes('src/background.js'));
    for (const e of entries) {
      assert.ok(!e.name.includes('\\'), `${e.name} uses a backslash`);
      assert.ok(!/^(test|docs|scripts|node_modules)\//.test(e.name), `${e.name} must not be shipped`);
      assert.ok(!/(^|\/)(README|CHANGELOG|LICENSE|package\.json)/.test(e.name), `${e.name} must not be shipped`);
      assert.equal(e.flags & 0x0800, 0x0800, 'names are flagged as UTF-8');
      assert.equal(e.date, DOS_DATE);
      const source = readFileSync(join(EXT, ...e.name.split('/')));
      if (e.name === 'manifest.json') {
        const { key, ...rest } = JSON.parse(source.toString('utf8'));
        const shipped = JSON.parse(e.data.toString('utf8'));
        assert.ok(key, 'the source manifest carries the key that pins the development ID');
        assert.ok(!('key' in shipped), 'the store refuses a manifest with "key"');
        assert.deepEqual(shipped, rest, 'everything else in manifest.json ships as is');
      } else {
        assert.deepEqual(e.data, source, `${e.name} content`);
      }
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('the Chrome and Edge zip carries nothing for Firefox', () => {
  const out = tempDir();
  try {
    const { file } = packageExtension({ outDir: out });
    const shipped = JSON.parse(readZip(readFileSync(file)).find((e) => e.name === 'manifest.json').data.toString('utf8'));
    assert.ok(!('browser_specific_settings' in shipped), 'Firefox settings stay out of the Chrome manifest');
    assert.equal(shipped.minimum_chrome_version, '120');
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('npm run package:firefox zips the same files, with the manifest rewritten for Firefox', () => {
  const out = tempDir();
  try {
    const chrome = packageExtension({ outDir: out });
    const { file, names, bytes } = packageExtension({ outDir: out, target: 'firefox' });
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
    assert.ok(file.endsWith(`${pkg.name}-${pkg.version}-firefox.zip`), file);
    assert.notEqual(file, chrome.file, 'the Firefox zip does not overwrite the Chrome one');
    const buf = readFileSync(file);
    assert.equal(buf.length, bytes);
    const entries = readZip(buf);
    assert.deepEqual(entries.map((e) => e.name), names);
    assert.deepEqual(names, chrome.names, 'both zips hold the same files');
    for (const e of entries) {
      const source = readFileSync(join(EXT, ...e.name.split('/')));
      if (e.name !== 'manifest.json') {
        assert.deepEqual(e.data, source, `${e.name} content`);
        continue;
      }
      const { key, minimum_chrome_version: min, ...rest } = JSON.parse(source.toString('utf8'));
      const shipped = JSON.parse(e.data.toString('utf8'));
      assert.ok(key && min, 'the source manifest is the Chrome one');
      assert.ok(!('key' in shipped) && !('minimum_chrome_version' in shipped), 'Chrome-only keys stay out');
      const { browser_specific_settings: firefox, background, ...others } = shipped;
      const { background: worker, ...sourceRest } = rest;
      assert.deepEqual(others, sourceRest, 'everything else in manifest.json ships as is');
      assert.deepEqual(worker, { service_worker: 'src/background.js', type: 'module' }, 'the source runs a service worker');
      assert.deepEqual(background, { scripts: ['src/background.js'], type: 'module' }, 'Firefox runs it as a background script');
      assert.deepEqual(firefox, {
        gecko: {
          id: 'shop-clipper-for-todoist@trackrail.jp',
          strict_min_version: '140.0',
          data_collection_permissions: { required: ['authenticationInfo', 'browsingActivity', 'websiteContent'] },
        },
        gecko_android: { strict_min_version: '142.0' },
      });
    }
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
});

test('firefoxManifest turns a background service worker into a background script of the same type', () => {
  const settings = { id: 'x@example.com', minVersion: '140.0', androidMinVersion: '142.0', dataCollection: { required: ['websiteContent'] } };
  const source = Buffer.from(JSON.stringify({
    name: 'x', key: 'QUJD', minimum_chrome_version: '120', background: { service_worker: 'src/background.js', type: 'module' },
  }));
  const shipped = JSON.parse(firefoxManifest(source, settings).toString('utf8'));
  assert.deepEqual(shipped.background, { scripts: ['src/background.js'], type: 'module' });
  assert.equal(shipped.browser_specific_settings.gecko.id, 'x@example.com');
  assert.deepEqual(shipped.browser_specific_settings.gecko.data_collection_permissions, { required: ['websiteContent'] });
  assert.deepEqual(Object.keys(shipped), ['name', 'background', 'browser_specific_settings']);
  const page = JSON.parse(firefoxManifest(Buffer.from('{"name":"x","background":{"scripts":["a.js"]}}'), settings).toString('utf8'));
  assert.deepEqual(page.background, { scripts: ['a.js'] }, 'background scripts are left alone');
  const none = JSON.parse(firefoxManifest(Buffer.from('{"name":"x"}')).toString('utf8'));
  assert.ok(!('background' in none), 'no background is added');
  assert.equal(none.browser_specific_settings.gecko.id, FIREFOX.id);
  assert.match(firefoxManifest(Buffer.from('{"name":"x"}')).toString('utf8'), /^\{\n {2}"name": "x",\n[\s\S]*\}\n$/);
});

test('the Firefox add-on ID is pinned: it cannot change once the add-on is on AMO', () => {
  assert.equal(FIREFOX.id, 'shop-clipper-for-todoist@trackrail.jp');
  assert.deepEqual(
    FIREFOX.dataCollection,
    { required: ['authenticationInfo', 'browsingActivity', 'websiteContent'] },
    'the token, the page URL and what is read from the page go to Todoist (as on the Chrome Web Store and Edge)',
  );
});

test('the package target comes from --target, chrome by default, and an unknown one is refused', () => {
  assert.equal(targetFromArgs([]), 'chrome');
  assert.equal(targetFromArgs(['--target=firefox']), 'firefox');
  assert.equal(targetFromArgs(['--target', 'firefox']), 'firefox');
  assert.equal(targetFromArgs(['--other']), 'chrome');
  assert.throws(() => packageExtension({ outDir: tmpdir(), target: 'safari' }), /unknown target "safari"/);
});

test('the same source always gives the same zip bytes', () => {
  const a = tempDir();
  const b = tempDir();
  try {
    const first = readFileSync(packageExtension({ outDir: a }).file);
    const second = readFileSync(packageExtension({ outDir: b }).file);
    assert.deepEqual(first, second);
  } finally {
    rmSync(a, { recursive: true, force: true });
    rmSync(b, { recursive: true, force: true });
  }
});

test('buildZip stores entries that deflate would only make bigger', () => {
  const tiny = Buffer.from('x');
  const text = Buffer.from('ショップクリップ '.repeat(50), 'utf8');
  const entries = readZip(buildZip([
    { name: 'a.txt', data: tiny },
    { name: 'dir/b.txt', data: text },
  ]));
  assert.deepEqual(entries.map((e) => [e.name, e.method]), [['a.txt', 0], ['dir/b.txt', 8]]);
  assert.deepEqual(entries[0].data, tiny);
  assert.deepEqual(entries[1].data, text);
});

test('storeManifest drops only "key", and leaves a manifest without one byte for byte', () => {
  const withKey = Buffer.from('{\n  "name": "x",\n  "key": "QUJD",\n  "version": "1.0.0"\n}\n');
  assert.equal(storeManifest(withKey).toString('utf8'), '{\n  "name": "x",\n  "version": "1.0.0"\n}\n');
  const withoutKey = Buffer.from('{ "name": "x", "version": "1.0.0" }');
  assert.equal(storeManifest(withoutKey), withoutKey);
});

test('buildZip refuses a backslash in an entry name', () => {
  assert.throws(() => buildZip([{ name: 'src\\lib.js', data: Buffer.from('') }]), /must use "\/"/);
});

test('listFiles skips dotfiles and OS litter, and sorts with "/" separators', () => {
  const dir = tempDir();
  try {
    mkdirSync(join(dir, 'sub', '.hidden'), { recursive: true });
    for (const name of ['b.js', 'a.js', '.DS_Store', 'Thumbs.db', 'desktop.ini']) writeFileSync(join(dir, name), 'x');
    writeFileSync(join(dir, 'sub', 'c.js'), 'x');
    writeFileSync(join(dir, 'sub', '.hidden', 'd.js'), 'x');
    assert.deepEqual(listFiles(dir), ['a.js', 'b.js', 'sub/c.js']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
