// sites/index.js - the site registry.
// Adding a shop: write sites/<id>.js, add it to SITES below, then add its
// origins to manifest.json host_permissions (that file cannot read this one).
// README「対応サイトを追加する手順」has the full checklist.

import { amazon } from './amazon.js';
import { yodobashi } from './yodobashi.js';

export const SITES = Object.freeze([amazon, yodobashi]);

function hostMatches(host, suffix) {
  return host === suffix || host.endsWith(`.${suffix}`);
}

// The adapter for a URL, or null for a page no adapter claims (the popup can
// still add it as "ページ名 + URL").
export function siteForUrl(url) {
  let host;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
  return SITES.find((s) => s.hostSuffixes.some((h) => hostMatches(host, h))) || null;
}

// documentUrlPatterns for the right-click menus (background.js).
export function allUrlPatterns() {
  return SITES.flatMap((s) => [...s.urlPatterns]);
}

// Plain-data view handed to extractProductInfo as a chrome.scripting argument:
// the function runs inside the page, so regexes and methods cannot travel.
export function extractSpecTable() {
  return SITES.map((s) => ({ id: s.id, hostSuffixes: [...s.hostSuffixes], spec: s.extractSpec }));
}
