// popup.js - DOM wiring for the "choose destination" window / toolbar popup.
// All decisions (draft, payload, duplicate check) live in core.js / lib.js.

import { buildTaskFromDraft, draftFromPage, findDuplicate, labelsFor, loadSettings } from './core.js';
import {
  TASK_CONTENT_LIMIT,
  buildContent,
  buildProjectOptions,
  parseLabels,
  sortSections,
  stripMarkdownLinks,
  taskWebUrl,
} from './lib.js';
import { browserVault } from './keystore.js';
import { createClient } from './todoist.js';
import { extractProductInfo } from './extract.js';
import { extractSpecTable } from './sites/index.js';
import { NOTICES, pickNotice } from './notices.js';

const $ = (id) => document.getElementById(id);
const state = { settings: null, draft: null, client: null };

// 追加に成功した完了画面だけを自動で閉じる（v1.5.2）。
// ⛔ 失敗時（#status にエラーが出る）とトークン未設定時（#needToken）は閉じない。
// 読み終える前に消えると、何が起きたのか画面から分からなくなるため。
const AUTO_CLOSE_SECONDS = 3;

function show(id, visible = true) {
  $(id).hidden = !visible;
}

function setStatus(message, kind = 'error') {
  const el = $('status');
  el.textContent = message;
  el.className = `status ${kind}`;
  el.hidden = !message;
}

// 残り秒数を「閉じる」ボタンに出す。「Todoist で開く」とお知らせの枠（v2.2.0）に
// マウスが載っている間はカウントダウンを止める（押そうとした瞬間に窓が消える事故を防ぐ）。
// ⛔ 3 秒は延ばさない。お知らせを読ませるために窓を引き留めない。
function startAutoClose(seconds = AUTO_CLOSE_SECONDS, holds = [$('taskLink'), $('notice')]) {
  const button = $('closeDone');
  const base = button.textContent;
  let left = seconds;
  let paused = false;
  const render = () => {
    button.textContent = `${base} (${left})`;
  };
  render();
  const timer = setInterval(() => {
    if (paused) return;
    left -= 1;
    if (left > 0) {
      render();
      return;
    }
    clearInterval(timer);
    window.close();
  }, 1000);
  for (const el of holds) {
    el.addEventListener('mouseenter', () => {
      paused = true;
      button.textContent = base;
    });
    el.addEventListener('mouseleave', () => {
      paused = false;
      render();
    });
  }
  return timer;
}

// v2.2.0: one bundled notice under 「Todoist で開く」, unless it is turned off in
// the settings. Only the date picks it (notices.js), never the page or the product.
function showNotice() {
  const notice = state.settings.showNotices ? pickNotice(NOTICES, new Date()) : null;
  if (!notice) return;
  $('noticeText').textContent = notice.text;
  $('noticeLink').textContent = notice.linkText;
  $('noticeLink').href = notice.url;
  show('notice');
}

async function targetTabId() {
  const fromQuery = new URLSearchParams(location.search).get('tabId');
  if (fromQuery) return Number(fromQuery);
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab ? tab.id : undefined;
}

function preferredSection() {
  return $('project').value === state.settings.projectId ? state.settings.sectionId : '';
}

async function loadSections() {
  const select = $('section');
  select.replaceChildren(new Option('（セクションなし）', ''));
  select.disabled = true;
  try {
    const wanted = preferredSection();
    const sections = sortSections(await state.client.listSections($('project').value));
    sections.forEach((s) => select.add(new Option(s.name, s.id, false, s.id === wanted)));
  } catch (err) {
    setStatus(err.message);
  } finally {
    select.disabled = false;
  }
}

function updateCounter() {
  const { content } = buildContent({ name: $('name').value, url: state.draft.url });
  $('counter').textContent = `${content.length} / ${TASK_CONTENT_LIMIT} 文字`;
}

async function submit(event) {
  event.preventDefault();
  $('submit').disabled = true;
  setStatus('');
  try {
    const payload = buildTaskFromDraft(state.draft, {
      name: $('name').value,
      price: $('price').value,
      memo: $('memo').value,
      projectId: $('project').value,
      sectionId: $('section').value,
      labels: parseLabels($('labels').value),
      priority: $('priority').value,
    });
    const task = await state.client.createTask(payload);
    $('taskLink').href = taskWebUrl(task.id);
    showNotice();
    show('form', false);
    show('done');
    startAutoClose();
  } catch (err) {
    setStatus(err.message);
    $('submit').disabled = false;
  }
}

async function main() {
  $('settingsLink').addEventListener('click', (e) => {
    e.preventDefault();
    chrome.runtime.openOptionsPage();
  });
  $('openOptions').addEventListener('click', () => chrome.runtime.openOptionsPage());
  $('noticeOff').addEventListener('click', (e) => {
    e.preventDefault();
    chrome.runtime.openOptionsPage();
  });
  $('close').addEventListener('click', () => window.close());
  $('closeDone').addEventListener('click', () => window.close());

  state.settings = await loadSettings(chrome.storage.local, browserVault());
  if (!state.settings.token) {
    // A saved token that could not be opened says so above the button.
    if (state.settings.tokenError) setStatus(state.settings.tokenError);
    show('needToken');
    return;
  }

  let page;
  try {
    const tabId = await targetTabId();
    const [res] = await chrome.scripting.executeScript({
      target: { tabId },
      func: extractProductInfo,
      args: [extractSpecTable()],
    });
    page = res.result;
  } catch (err) {
    setStatus(`このページでは使えません（${err.message}）`);
    return;
  }

  state.draft = draftFromPage(page, state.settings, new Date());
  state.client = createClient(state.settings.token);
  const d = state.draft;
  $('name').value = d.name;
  $('price').value = d.price || '';
  $('fullTitle').textContent = d.fullTitle;
  $('productCode').textContent = d.code ? `${d.site.codeName} ${d.code}` : '（商品コードなし）';
  $('labels').value = labelsFor(d.site, state.settings).join(', ');
  $('priority').value = String(state.settings.priority);
  $('name').addEventListener('input', updateCounter);
  updateCounter();
  show('form');
  $('name').focus();

  try {
    const options = buildProjectOptions(await state.client.listProjects());
    $('project').replaceChildren(
      ...options.map((o) => new Option(o.label, o.id, false, o.id === state.settings.projectId)),
    );
  } catch (err) {
    setStatus(err.message);
    return;
  }
  await loadSections();
  $('project').addEventListener('change', loadSections);
  $('form').addEventListener('submit', submit);
  $('submit').disabled = false;

  if (d.code) {
    findDuplicate(state.client, d.code)
      .then((dup) => {
        if (!dup) return;
        $('duplicate').textContent =
          `同じ ${d.site.codeName} のタスクが既にあります: ${stripMarkdownLinks(dup.content)}（このまま追加もできます）`;
        show('duplicate');
      })
      .catch(() => {});
  }
}

main();
