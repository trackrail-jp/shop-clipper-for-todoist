// scripts/package.js - build the zips uploaded to the stores.
//   npm run package          ->  dist/<package name>-<manifest version>.zip
//                                (Chrome Web Store and Microsoft Edge Add-ons, the same file)
//   npm run package:firefox  ->  dist/<package name>-<manifest version>-firefox.zip
//                                (Firefox Add-ons, addons.mozilla.org)
// * Only the contents of extension/ go in, so manifest.json sits at the zip root
//   (tests, README and docs stay out).
// * manifest.json goes in without "key" (see storeManifest); the Firefox zip gets
//   the manifest rewritten for Firefox (see firefoxManifest). Every other file goes
//   in byte for byte, so both zips run the same code.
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
// The stores sign the item with their own key and refuse a manifest that carries
// one, so the zip gets the manifest without it (re-serialised with 2-space indent).
// A manifest without "key" comes back untouched.
export function storeManifest(data) {
  const manifest = JSON.parse(data.toString('utf8'));
  if (!('key' in manifest)) return data;
  delete manifest.key;
  return Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}

// What Firefox needs that the Chrome manifest does not carry. The add-on ID is
// permanent once the add-on is on addons.mozilla.org (AMO), so never change it.
// Firefox shows the declared data at install. Adding a page sends the Todoist API
// token (authenticationInfo), the page's URL (browsingActivity) and the product name and price read from it
// (websiteContent) to Todoist - the same three the Chrome Web Store and Edge
// listings declare. Firefox 140 (Android 142) is the first with the built-in consent
// for data collection; an older minimum would oblige the extension to show its own.
export const FIREFOX = {
  id: 'shop-clipper-for-todoist@trackrail.jp',
  minVersion: '140.0',
  androidMinVersion: '142.0',
  dataCollection: { required: ['authenticationInfo', 'browsingActivity', 'websiteContent'] },
};

// The manifest for the Firefox zip: the store manifest without the Chrome-only keys
// ("key", "minimum_chrome_version"), with browser_specific_settings for Firefox, and
// with a background service worker (Firefox has none) turned into a background script
// of the same type. Re-serialised with 2-space indent.
export function firefoxManifest(data, firefox = FIREFOX) {
  const manifest = JSON.parse(data.toString('utf8'));
  delete manifest.key;
  delete manifest.minimum_chrome_version;
  if (manifest.background?.service_worker) {
    const { service_worker: worker, ...rest } = manifest.background;
    manifest.background = { scripts: [worker], ...rest };
  }
  manifest.browser_specific_settings = {
    gecko: {
      id: firefox.id,
      strict_min_version: firefox.minVersion,
      data_collection_permissions: firefox.dataCollection,
    },
    gecko_android: { strict_min_version: firefox.androidMinVersion },
  };
  return Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
}

export const TARGETS = {
  chrome: { suffix: '', manifest: storeManifest },
  firefox: { suffix: '-firefox', manifest: (data) => firefoxManifest(data) },
};

// Zip extension/ into outDir for one target (chrome: Chrome Web Store and Edge;
// firefox: AMO). Returns what was written, for the console summary.
export function packageExtension({ root = ROOT, outDir = join(root, 'dist'), target = 'chrome' } = {}) {
  const build = TARGETS[target];
  if (!build) throw new Error(`unknown target "${target}" (use ${Object.keys(TARGETS).join(' or ')})`);
  const extDir = join(root, 'extension');
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const manifest = JSON.parse(readFileSync(join(extDir, 'manifest.json'), 'utf8'));
  const names = listFiles(extDir);
  const zip = buildZip(names.map((name) => {
    const data = readFileSync(join(extDir, ...name.split('/')));
    return { name, data: name === 'manifest.json' ? build.manifest(data) : data };
  }));
  mkdirSync(outDir, { recursive: true });
  const file = join(outDir, `${pkg.name}-${manifest.version}${build.suffix}.zip`);
  writeFileSync(file, zip);
  return { file, names, bytes: zip.length };
}

// "--target=firefox" or "--target firefox" on the command line; chrome otherwise.
export function targetFromArgs(args) {
  const at = args.findIndex((a) => a === '--target' || a.startsWith('--target='));
  if (at < 0) return 'chrome';
  return args[at].includes('=') ? args[at].slice('--target='.length) : args[at + 1];
}

/* node:coverage ignore next 5 */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { file, names, bytes } = packageExtension({ target: targetFromArgs(process.argv.slice(2)) });
  console.log(`${relative(ROOT, file).split(sep).join('/')}: ${names.length} files, ${bytes} bytes`);
  for (const name of names) console.log(`  ${name}`);
}
