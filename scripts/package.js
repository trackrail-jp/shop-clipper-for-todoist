// scripts/package.js - build the zip that is uploaded to the Chrome Web Store.
//   npm run package  ->  dist/<package name>-<manifest version>.zip
// * Only the contents of extension/ go in, so manifest.json sits at the zip root
//   (tests, README and docs stay out).
// * manifest.json goes in without "key" (see storeManifest); every other file goes
//   in byte for byte.
// * Entry names always use "/". Windows PowerShell 5.1 Compress-Archive can write
//   "\" instead, which is why this script exists rather than a one-liner.
// * Entries are sorted and carry a fixed timestamp, so the same source always
//   gives the same bytes (the zip on a GitHub release can be compared with the
//   one in the store).
// * No dependencies: node:zlib does the deflate and the CRC-32.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { crc32, deflateRawSync } from 'node:zlib';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SKIP_NAMES = new Set(['Thumbs.db', 'desktop.ini']);
// 2026-01-01 00:00 in MS-DOS format (zip timestamps carry no time zone).
export const DOS_TIME = 0;
export const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;
const UTF8_NAMES = 0x0800;

// Relative paths ("/"-separated, sorted) of the files under dir. Dotfiles and
// OS litter (Thumbs.db, desktop.ini) are left out.
export function listFiles(dir, base = dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || SKIP_NAMES.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(path, base));
    else if (entry.isFile()) out.push(relative(base, path).split(sep).join('/'));
  }
  return out.sort();
}

// [{ name, data: Buffer }] -> the bytes of a zip archive (deflate, or stored
// when deflate would not make the entry smaller).
export function buildZip(entries) {
  const parts = [];
  const central = [];
  let offset = 0;
  for (const { name, data } of entries) {
    if (name.includes('\\')) throw new Error(`zip entry names must use "/": ${name}`);
    const nameBytes = Buffer.from(name, 'utf8');
    const deflated = deflateRawSync(data, { level: 9 });
    const stored = deflated.length >= data.length;
    const body = stored ? data : deflated;
    const method = stored ? 0 : 8;
    const crc = crc32(data);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed to extract (2.0)
    local.writeUInt16LE(UTF8_NAMES, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    parts.push(local, nameBytes, body);

    const header = Buffer.alloc(46);
    header.writeUInt32LE(0x02014b50, 0);
    header.writeUInt16LE(20, 4); // made by: MS-DOS, 2.0
    header.writeUInt16LE(20, 6);
    header.writeUInt16LE(UTF8_NAMES, 8);
    header.writeUInt16LE(method, 10);
    header.writeUInt16LE(DOS_TIME, 12);
    header.writeUInt16LE(DOS_DATE, 14);
    header.writeUInt32LE(crc, 16);
    header.writeUInt32LE(body.length, 20);
    header.writeUInt32LE(data.length, 24);
    header.writeUInt16LE(nameBytes.length, 28);
    header.writeUInt32LE(offset, 42);
    central.push(header, nameBytes);

    offset += local.length + nameBytes.length + body.length;
  }
  const centralSize = central.reduce((sum, b) => sum + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...central, end]);
}

// The "key" in manifest.json only pins the ID of the unpacked development build.
// The store signs the item with its own key and refuses a manifest that carries
// one, so the zip gets the manifest without it (re-serialised with 2-space indent).
// A manifest without "key" comes back untouched.
export function storeManifest(data) {
  const manifest = JSON.parse(data.toString('utf8'));
  if (!('key' in manifest)) return data;
  delete manifest.key;
  return Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}

// Zip extension/ into outDir. Returns what was written, for the console summary.
export function packageExtension({ root = ROOT, outDir = join(root, 'dist') } = {}) {
  const extDir = join(root, 'extension');
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const manifest = JSON.parse(readFileSync(join(extDir, 'manifest.json'), 'utf8'));
  const names = listFiles(extDir);
  const zip = buildZip(names.map((name) => {
    const data = readFileSync(join(extDir, ...name.split('/')));
    return { name, data: name === 'manifest.json' ? storeManifest(data) : data };
  }));
  mkdirSync(outDir, { recursive: true });
  const file = join(outDir, `${pkg.name}-${manifest.version}.zip`);
  writeFileSync(file, zip);
  return { file, names, bytes: zip.length };
}

/* node:coverage ignore next 5 */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { file, names, bytes } = packageExtension();
  console.log(`${relative(ROOT, file).split(sep).join('/')}: ${names.length} files, ${bytes} bytes`);
  for (const name of names) console.log(`  ${name}`);
}
