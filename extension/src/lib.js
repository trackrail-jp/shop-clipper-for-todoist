// lib.js - pure helpers (no chrome.* / no DOM / no shop knowledge).
// Unit-tested under Node. Everything site-specific lives in sites/.
//
// Task format:
//   * title   : "[short name](<正規化した商品URL>)"
//   * details : （【メモ】）【商品名】【現在価格】【ASIN】or【商品コード】【取込元】
//               (【メモ】 only when the chooser filled it)
//   * label   : the site's own label (sites/*.label) when settings.siteLabels
//               is on, plus any extra labels; priority p4
// Todoist caps a task name at 500 characters; the official extension inserts
// the page title twice plus the raw URL, which is why long Amazon pages fail.

export const TASK_CONTENT_LIMIT = 500;
export const FULL_TITLE_LIMIT = 1000;
// The chooser's free-text memo. Todoist allows 16,383 characters of description;
// this is just a sanity cap so one paste cannot bury the four標準ブロック.
export const MEMO_LIMIT = 1000;
export const DEFAULT_TARGET_LABEL = 'インボックス';
// Bump whenever a default below changes, and record the outgoing value in
// LEGACY_DEFAULTS so already-saved settings follow it (core.migrateSettings).
// Bump it too when a setting is added, and list the version with no defaults.
export const SETTINGS_VERSION = 6;

export const DEFAULTS = Object.freeze({
  // Held in the clear in memory only. chrome.storage keeps it sealed under
  // core.TOKEN_KEY (secret.js, v5); v4 and earlier stored it here in plain text.
  token: '',
  // Empty = no project_id / section_id in the request, so Todoist files the
  // task in the Inbox. The settings page lets the user pick any project.
  projectId: '',
  sectionId: '',
  // Extra labels added to every task. v2 shipped ['Shopping_Amazon'] here,
  // which is why LEGACY_DEFAULTS[2] exists.
  labels: Object.freeze([]),
  // Also add the site's own label (sites/*.label: Amazon -> Shopping_Amazon,
  // ヨドバシ.com -> Shopping_ヨドバシ). Opt-in since v4; installs saved before v4
  // keep it on (core.migrateSettings).
  siteLabels: false,
  priority: 1, // API scale: 1 = p4 (lowest) .. 4 = p1
  titleLimit: 60, // roughly what Amazon's search results show before cutting
  targetLabel: DEFAULT_TARGET_LABEL,
  // Show one 「TrackRail からのお知らせ」 on the done screen (notices.js, v6).
  // On by default, for updated installs too (Go decided 2026-10-14); the
  // settings page turns it off.
  showNotices: true,
  settingsVersion: SETTINGS_VERSION,
});

// version -> the defaults it shipped with. A saved value still equal to the old
// default was never chosen by the user, so it follows the new one.
// v1 cut names at 30 and v2 raised that to 60, but a value in
// chrome.storage.local always beats DEFAULTS, so the saved 30 kept winning (and
// names stayed cut at 30) until this table released it.
export const LEGACY_DEFAULTS = Object.freeze({
  1: Object.freeze({ titleLimit: 30 }),
  // v3 moved the label onto the site adapter. A saved ['Shopping_Amazon'] would
  // otherwise ride along on every ヨドバシ add.
  2: Object.freeze({ labels: ['Shopping_Amazon'] }),
  // v4 changed the default destination to the Inbox. Deliberately not released:
  // v3 and earlier were only ever installed by the author, and the destination
  // saved there is the one in use - releasing it would silently move quick add
  // into the Inbox.
  3: Object.freeze({}),
  // v5 changed no default: it moved the token from plain text to a sealed copy
  // (core.loadSettings does the move, whatever version the settings carry).
  4: Object.freeze({}),
  // v6 added showNotices and changed no default. A v5 install has no saved
  // showNotices, so it gets the default (on).
  5: Object.freeze({}),
});

export function collapse(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim();
}

// The memo keeps the line breaks the user typed (collapse would flatten them),
// but CRLF, trailing spaces and runs of blank lines are normalised: a blank line
// ends a Markdown block, so two of them in a row would tear the description
// apart the way the missing blank lines did in v1.2.0.
export function cleanMemo(text) {
  return String(text ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[\s　]+$/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// URL first (what the user is looking at), then the page's own field (Amazon's
// hidden #ASIN input), then the canonical link. The first value the site
// accepts wins. `site` is an adapter from sites/; without one, the page is not
// a product page this extension understands.
export function resolveCode(site, { url, domCode, canonicalUrl } = {}) {
  if (!site) return null;
  const candidates = [site.codeFromUrl(url), collapse(domCode), site.codeFromUrl(canonicalUrl)];
  return candidates.find((code) => site.isValidCode(code)) || null;
}

// Shops dress <title> up ("Amazon.co.jp: … : カテゴリ" / "ヨドバシ.com - … 通販【…】");
// each adapter undoes its own. Pages no adapter claims keep their title as is.
export function cleanPageTitle(site, title) {
  return site && site.cleanPageTitle ? site.cleanPageTitle(title) : collapse(title);
}

// Drop leading promo blocks such as "【2026年最新版】" or "[by Amazon]".
export function stripPromo(name) {
  const original = collapse(name);
  let t = original;
  const promo = /^(?:【[^】]*】|\[[^\]]*\]|［[^］]*］)\s*/;
  while (promo.test(t)) t = t.replace(promo, '');
  return t || original;
}

// List-friendly title: cut at a word boundary when one is close to the limit.
export function shorten(name, limit = DEFAULTS.titleLimit) {
  const t = collapse(name);
  if (t.length <= limit) return t;
  const cut = t.slice(0, limit);
  const space = cut.lastIndexOf(' ');
  const head = space >= Math.floor(limit * 0.6) ? cut.slice(0, space) : cut;
  return `${head.trimEnd()}…`;
}

// "[" / "]" inside the label would close the Markdown link early.
export function safeLinkText(text) {
  return collapse(String(text ?? '').replace(/[[\]]/g, ' '));
}

// Keep a Markdown link intact: parentheses and spaces break "[x](url)".
export function safeUrl(url) {
  return String(url ?? '')
    .trim()
    .replace(/\(/g, '%28')
    .replace(/\)/g, '%29')
    .replace(/\s/g, '%20');
}

export function stripQuery(url) {
  try {
    const u = new URL(url);
    u.search = '';
    u.hash = '';
    return u.toString();
  } catch {
    return '';
  }
}

// Query keys that only say where a click came from (ads, newsletters, social
// sites). cleanPageUrl drops them. The Android app keeps the same list in
// core/Urls.kt - change both.
export const TRACKING_PARAMS = Object.freeze([
  'fbclid',
  'gclid',
  'dclid',
  'gbraid',
  'wbraid',
  'gad_source',
  'yclid',
  'msclkid',
  'twclid',
  'ttclid',
  'igshid',
  'srsltid',
  'mc_cid',
  'mc_eid',
  '_ga',
  '_gl',
  'spm',
  'ref_src',
]);

export function isTrackingParam(name) {
  const key = String(name).toLowerCase();
  return key.startsWith('utm_') || TRACKING_PARAMS.includes(key);
}

// The key of one "key=value" pair, decoded for the comparison only.
function paramName(pair) {
  const raw = pair.split('=')[0].replace(/\+/g, ' ');
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw; // a stray "%": compare it as written
  }
}

// The URL saved for a page no shop adapter claims (2.2.1). The fragment and the
// tracking parameters go; the rest of the query stays as written, because many
// shops name the product there (モンベル disp.php?product_id=…). Up to 2.2.0
// the whole query was dropped, and such links opened the shop's top page.
export function cleanPageUrl(url) {
  try {
    const u = new URL(url);
    const kept = u.search
      .slice(1)
      .split('&')
      .filter((pair) => pair && !isTrackingParam(paramName(pair)));
    u.search = kept.join('&');
    u.hash = '';
    return u.toString();
  } catch {
    return '';
  }
}

export function cleanPrice(price) {
  const p = collapse(price);
  if (!p || ['N/A', 'NA', '-', '—'].includes(p)) return null;
  return p;
}

export function todayIso(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function truncate(text, max) {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

// Always returns content within TASK_CONTENT_LIMIT. If even the bare link would
// not fit, the link is dropped from the title (it is kept in the description).
export function buildContent({ name, url } = {}) {
  const label = safeLinkText(name) || '(無題)';
  const link = safeUrl(url);
  if (!link) return { content: truncate(label, TASK_CONTENT_LIMIT), linkDropped: false };
  const overhead = link.length + 4; // "[" "]" "(" ")"
  if (overhead + 1 > TASK_CONTENT_LIMIT) {
    return { content: truncate(label, TASK_CONTENT_LIMIT), linkDropped: true };
  }
  const room = TASK_CONTENT_LIMIT - overhead;
  return { content: `[${truncate(label, room)}](${link})`, linkDropped: false };
}

// Todoist renders the description as Markdown, so every block is
//   **【label】**
//   value
// with a BLANK LINE between blocks. Two rules, both easy to undo by accident:
//   * the blank line is required - without it the next 【…】 is read as a lazy
//     continuation and swallowed into the previous block;
//   * no "- " bullet - one product means exactly one value per label, and a
//     one-item list just adds noise. ⛔ Do not "fix" it back to bullets.
function block(label, value) {
  return `**${label}**\n${value}`;
}

// Order: 商品名 -> 現在価格 -> 商品コード -> 取込元.
// codeLabel / sourceLabel come from the site adapter (Amazon: 【ASIN】, ヨドバシ:
// 【商品コード】). They are kept per site on purpose, so older Amazon tasks and
// other tools that already write 【ASIN】 stay consistent.
export function buildDescription({
  memo,
  code,
  codeLabel,
  sourceLabel,
  price,
  fullTitle,
  url,
  dateIso,
  linkDropped,
} = {}) {
  const blocks = [];
  // 【メモ】 goes first when the chooser supplied one: why the product is on the
  // list is what you want to read before the product name. Quick add has no memo
  // field, so its output is unchanged, and the four standard blocks keep their
  // order either way.
  const memoText = cleanMemo(memo);
  if (memoText) blocks.push(block('【メモ】', truncate(memoText, MEMO_LIMIT)));
  const title = collapse(fullTitle);
  if (title) blocks.push(block(code ? '【商品名】' : '【ページ名】', truncate(title, FULL_TITLE_LIMIT)));
  if (code) {
    blocks.push(block('【現在価格】', price ? `${price}（${dateIso} 登録時点）` : '取得できず'));
    blocks.push(block(codeLabel || '【商品コード】', code));
  }
  if (linkDropped && url) blocks.push(block('【リンク】', url));
  blocks.push(block('【取込元】', sourceLabel || 'Chrome拡張'));
  return blocks.join('\n\n');
}

export function parseLabels(value) {
  const list = Array.isArray(value) ? value : String(value ?? '').split(/[,、]/);
  return [...new Set(list.map((s) => collapse(s).replace(/^@/, '')).filter(Boolean))];
}

export function clampInt(value, min, max, fallback) {
  const n = Number.parseInt(value, 10);
  if (Number.isNaN(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function buildTaskPayload({ content, description, projectId, sectionId, labels, priority } = {}) {
  const payload = { content, priority: clampInt(priority, 1, 4, DEFAULTS.priority) };
  if (description) payload.description = description;
  if (projectId) payload.project_id = projectId;
  if (sectionId) payload.section_id = sectionId;
  const list = parseLabels(labels);
  if (list.length) payload.labels = list;
  return payload;
}

export function taskWebUrl(id) {
  return `https://app.todoist.com/app/task/${id}`;
}

export function targetLabelOf(projectName, sectionName) {
  const p = collapse(projectName) || '（プロジェクト未選択）';
  return sectionName ? `${p} / ${collapse(sectionName)}` : p;
}

// Markdown "[label](url)" -> "label" (for notifications / warnings).
export function stripMarkdownLinks(text) {
  return collapse(String(text ?? '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1'));
}

// Projects -> flat, hierarchy-ordered option list (Inbox first, archived out).
export function buildProjectOptions(projects = []) {
  const active = projects.filter((p) => p && p.id && !p.is_archived);
  const ids = new Set(active.map((p) => p.id));
  const order = (p) => (p.inbox_project ? -1 : Number(p.child_order ?? p.order ?? 0));
  const children = new Map();
  const roots = [];
  for (const p of active) {
    if (p.parent_id && ids.has(p.parent_id)) {
      if (!children.has(p.parent_id)) children.set(p.parent_id, []);
      children.get(p.parent_id).push(p);
    } else {
      roots.push(p);
    }
  }
  const out = [];
  const walk = (list, depth) => {
    [...list]
      .sort((a, b) => order(a) - order(b))
      .forEach((p) => {
        out.push({ id: p.id, name: p.name, depth, label: `${'　'.repeat(depth)}${p.name}` });
        walk(children.get(p.id) || [], depth + 1);
      });
  };
  walk(roots, 0);
  return out;
}

export function sortSections(sections = []) {
  const order = (s) => Number(s.section_order ?? s.order ?? 0);
  return [...sections].filter((s) => s && s.id && !s.is_archived).sort((a, b) => order(a) - order(b));
}
