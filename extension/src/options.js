// options.js - DOM wiring for the settings page (token + default destination).
// ⛔ The saved token never goes back into the page (v2.1.0, 2026-09-25): the
// field stays empty and the page only says whether a token is saved. An empty
// field on 保存 keeps the saved token; 「トークンを削除」 removes it.

import { loadSettings, saveSettings } from './core.js';
import { browserVault } from './keystore.js';
import { buildProjectOptions, sortSections, targetLabelOf } from './lib.js';
import { createClient } from './todoist.js';

const $ = (id) => document.getElementById(id);
const vault = browserVault();
let current;

function setStatus(id, message, kind) {
  const el = $(id);
  el.textContent = message;
  el.className = `status ${kind}`;
  el.hidden = !message;
}

function option(label, value, name, selected) {
  const opt = new Option(label, value, false, selected);
  opt.dataset.name = name;
  return opt;
}

// The token to use: the one just pasted, else the saved one (memory only).
function tokenInUse() {
  return $('token').value.trim() || current.token;
}

function showTokenState() {
  const saved = Boolean(current.token);
  $('token').value = '';
  $('tokenState').textContent = saved
    ? '保存済み（変えるときだけ、新しいトークンを貼り付けて保存します）'
    : '未設定';
  $('clearToken').hidden = !saved;
}

async function fillSections(client, selectedId) {
  const select = $('section');
  select.replaceChildren(option('（セクションなし）', '', '', selectedId === ''));
  const sections = sortSections(await client.listSections($('project').value));
  sections.forEach((s) => select.add(option(s.name, s.id, s.name, s.id === selectedId)));
}

async function connect() {
  setStatus('testStatus', '確認中…', 'muted');
  try {
    const client = createClient(tokenInUse());
    const projects = await client.listProjects();
    $('project').replaceChildren(
      ...buildProjectOptions(projects).map((o) => option(o.label, o.id, o.name, o.id === current.projectId)),
    );
    await fillSections(client, $('project').value === current.projectId ? current.sectionId : '');
    $('project').onchange = () =>
      fillSections(client, '').catch((err) => setStatus('testStatus', err.message, 'error'));
    setStatus('testStatus', `接続OK（プロジェクト ${projects.length} 件）`, 'ok');
  } catch (err) {
    setStatus('testStatus', err.message, 'error');
  }
}

async function save() {
  const project = $('project').selectedOptions[0];
  const section = $('section').selectedOptions[0];
  const patch = {
    token: tokenInUse(),
    projectId: project ? project.value : current.projectId,
    sectionId: section ? section.value : current.sectionId,
    labels: $('labels').value,
    siteLabels: $('siteLabels').checked,
    priority: $('priority').value,
    titleLimit: $('titleLimit').value,
    // ⛔ Every setting goes in the patch: a missing one falls back to its
    // default, so an "off" left out here would turn back on (v2.2.0).
    showNotices: $('showNotices').checked,
    targetLabel: project
      ? targetLabelOf(project.dataset.name, section && section.value ? section.dataset.name : '')
      : current.targetLabel,
  };
  try {
    current = await saveSettings(chrome.storage.local, patch, vault);
    showTokenState();
    $('titleLimit').value = String(current.titleLimit);
    setStatus('saveStatus', `保存しました（既定の登録先: ${current.targetLabel}）`, 'ok');
  } catch (err) {
    setStatus('saveStatus', err.message, 'error');
  }
}

// Removes the saved token only; the other saved settings stay as they are.
async function clearToken() {
  try {
    current = await saveSettings(chrome.storage.local, { ...current, token: '' }, vault);
    showTokenState();
    setStatus('testStatus', 'API トークンを削除しました。', 'ok');
  } catch (err) {
    setStatus('testStatus', err.message, 'error');
  }
}

async function main() {
  current = await loadSettings(chrome.storage.local, vault);
  showTokenState();
  if (current.tokenError) setStatus('testStatus', current.tokenError, 'error');
  $('labels').value = current.labels.join(', ');
  $('siteLabels').checked = current.siteLabels;
  $('priority').value = String(current.priority);
  $('titleLimit').value = String(current.titleLimit);
  $('showNotices').checked = current.showNotices;
  $('test').addEventListener('click', connect);
  $('save').addEventListener('click', save);
  $('clearToken').addEventListener('click', clearToken);
  if (current.token) await connect();
}

main();
