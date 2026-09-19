// core.js - orchestration shared by the service worker (quick add) and the
// popup (choose destination). chrome.* is never touched here: storage and the
// Todoist client are passed in, so everything is unit-testable under Node.

import {
  DEFAULTS,
  LEGACY_DEFAULTS,
  SETTINGS_VERSION,
  buildContent,
  buildDescription,
  buildTaskPayload,
  cleanPageTitle,
  cleanPrice,
  clampInt,
  collapse,
  parseLabels,
  resolveCode,
  shorten,
  stripPromo,
  stripQuery,
  todayIso,
} from './lib.js';
import { siteForUrl } from './sites/index.js';

export const SETTINGS_KEYS = Object.keys(DEFAULTS);

export function normalizeSettings(raw = {}) {
  const labels = raw.labels === undefined ? DEFAULTS.labels : parseLabels(raw.labels);
  return {
    token: collapse(raw.token),
    projectId: collapse(raw.projectId) || DEFAULTS.projectId,
    // An explicit '' means "no section"; only a missing value falls back.
    sectionId: raw.sectionId === undefined ? DEFAULTS.sectionId : collapse(raw.sectionId),
    labels: [...labels],
    siteLabels: raw.siteLabels === undefined ? DEFAULTS.siteLabels : raw.siteLabels === true,
    priority: clampInt(raw.priority, 1, 4, DEFAULTS.priority),
    titleLimit: clampInt(raw.titleLimit, 10, 200, DEFAULTS.titleLimit),
    targetLabel: collapse(raw.targetLabel) || DEFAULTS.targetLabel,
    settingsVersion: clampInt(raw.settingsVersion, 1, SETTINGS_VERSION, SETTINGS_VERSION),
  };
}

// Saved settings beat DEFAULTS, so raising a default does nothing for anyone who
// has ever pressed 保存 - their chrome.storage.local still holds the old value.
// (v1 -> v2: titleLimit stayed at the old 30 after the default became 60, so a
// name cut at 30 字 landed next to a description already in the new layout.)
// Values still equal to the default they shipped with follow the new default;
// anything the user typed themselves is left alone.
export function migrateSettings(raw = {}) {
  const from = clampInt(raw.settingsVersion, 1, SETTINGS_VERSION, 1);
  if (from >= SETTINGS_VERSION) return { settings: raw, migrated: false };
  const settings = { ...raw, settingsVersion: SETTINGS_VERSION };
  const shipped = Object.assign(
    {},
    ...Object.keys(LEGACY_DEFAULTS)
      .filter((version) => Number(version) >= from)
      .map((version) => LEGACY_DEFAULTS[version]),
  );
  for (const [key, old] of Object.entries(shipped)) {
    if (String(settings[key]) === String(old)) settings[key] = DEFAULTS[key];
  }
  // v4 made the site label (Shopping_Amazon / Shopping_ヨドバシ) opt-in. Every
  // install that saved settings before v4 always got it, so it stays on there.
  // A fresh install (nothing saved) gets the new default instead.
  if (from < 4 && Object.keys(raw).length > 0 && raw.siteLabels === undefined) settings.siteLabels = true;
  return { settings, migrated: true };
}

export async function loadSettings(storage) {
  const raw = (await storage.get(SETTINGS_KEYS)) || {};
  const { settings, migrated } = migrateSettings(raw);
  const normalized = normalizeSettings(settings);
  // Write the migration back so the options page and the next load agree.
  // Nothing saved yet -> DEFAULTS already apply, so leave storage empty.
  if (migrated && Object.keys(raw).length > 0) await storage.set(normalized);
  return normalized;
}

export async function saveSettings(storage, patch) {
  const next = normalizeSettings(patch);
  await storage.set(next);
  return next;
}

// The labels a task gets: the site's own label first when settings.siteLabels is
// on (Amazon -> Shopping_Amazon, ヨドバシ -> Shopping_ヨドバシ), plus whatever
// extra labels the settings carry.
export function labelsFor(site, settings = DEFAULTS) {
  const own = settings.siteLabels && site && site.label ? [site.label] : [];
  return parseLabels([...own, ...(settings.labels || [])]);
}

// Page facts (from extract.js) -> the draft shown in the popup / used by quick add.
// `site` is null on a page no adapter claims; then there is no code, and the
// task falls back to "ページ名 + そのままの URL".
export function draftFromPage(page = {}, settings = DEFAULTS, now = new Date()) {
  const pageUrl = collapse(page.url);
  const site = siteForUrl(pageUrl);
  const code = resolveCode(site, { url: pageUrl, domCode: page.domCode, canonicalUrl: page.canonicalUrl });
  const fullTitle = collapse(page.title) || cleanPageTitle(site, page.pageTitle);
  return {
    site,
    code,
    fullTitle,
    name: shorten(stripPromo(fullTitle), settings.titleLimit || DEFAULTS.titleLimit),
    price: code ? cleanPrice(page.price) : null,
    url: code ? site.canonicalUrl(code) : stripQuery(pageUrl),
    dateIso: todayIso(now),
  };
}

// Draft + (possibly edited) form values -> POST /tasks payload.
export function buildTaskFromDraft(draft, form = {}) {
  const name = form.name === undefined ? draft.name : form.name;
  const price = form.price === undefined ? draft.price : cleanPrice(form.price);
  const { content, linkDropped } = buildContent({ name, url: draft.url });
  const description = buildDescription({
    // Only the chooser offers a memo field; quick add leaves it undefined.
    memo: form.memo,
    code: draft.code,
    codeLabel: draft.site ? draft.site.codeLabel : '',
    sourceLabel: draft.site ? draft.site.sourceLabel : '',
    price,
    fullTitle: draft.fullTitle,
    url: draft.url,
    dateIso: draft.dateIso,
    linkDropped,
  });
  return buildTaskPayload({
    content,
    description,
    projectId: form.projectId,
    sectionId: form.sectionId,
    labels: form.labels,
    priority: form.priority,
  });
}

// Existing active task that already carries this product code, or null.
// Todoist "search:" also looks inside the description, so the code recorded in
// 【ASIN】/【商品コード】 is found even when the task name is a nickname.
export async function findDuplicate(client, code) {
  if (!code) return null;
  const tasks = await client.searchTasks(code);
  return tasks.find((t) => `${t.content || ''}\n${t.description || ''}`.includes(code)) || null;
}

// One-click add to the default destination. Duplicates are skipped, not added.
export async function quickAdd({ page, settings, client, now = new Date() }) {
  const draft = draftFromPage(page, settings, now);
  if (!draft.code) return { status: 'not-product', draft };
  const existing = await findDuplicate(client, draft.code);
  if (existing) return { status: 'duplicate', draft, existing };
  const payload = buildTaskFromDraft(draft, {
    projectId: settings.projectId,
    sectionId: settings.sectionId,
    labels: labelsFor(draft.site, settings),
    priority: settings.priority,
  });
  const task = await client.createTask(payload);
  return { status: 'added', draft, payload, task };
}
