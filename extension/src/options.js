// options.js - DOM wiring for the settings page (token + default destination).

import { loadSettings, saveSettings } from './core.js';
import { buildProjectOptions, sortSections, targetLabelOf } from './lib.js';
import { createClient } from './todoist.js';

const $ = (id) => document.getElementById(id);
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

async function fillSections(client, selectedId) {
  const select = $('section');
  select.replaceChildren(option('（セクションなし）', '', '', selectedId === ''));
  const sections = sortSections(await client.listSections($('project').value));
  sections.forEach((s) => select.add(option(s.name, s.id, s.name, s.id === selectedId)));
}

async function connect() {
  setStatus('testStatus', '確認中…', 'muted');
  try {
    const client = createClient($('token').value.trim());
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
    token: $('token').value,
    projectId: project ? project.value : current.projectId,
    sectionId: section ? section.value : current.sectionId,
    labels: $('labels').value,
    siteLabels: $('siteLabels').checked,
    priority: $('priority').value,
    titleLimit: $('titleLimit').value,
    targetLabel: project
      ? targetLabelOf(project.dataset.name, section && section.value ? section.dataset.name : '')
      : current.targetLabel,
  };
  try {
    current = await saveSettings(chrome.storage.local, patch);
    $('titleLimit').value = String(current.titleLimit);
    setStatus('saveStatus', `保存しました（既定の登録先: ${current.targetLabel}）`, 'ok');
  } catch (err) {
    setStatus('saveStatus', err.message, 'error');
  }
}

async function main() {
  current = await loadSettings(chrome.storage.local);
  $('token').value = current.token;
  $('labels').value = current.labels.join(', ');
  $('siteLabels').checked = current.siteLabels;
  $('priority').value = String(current.priority);
  $('titleLimit').value = String(current.titleLimit);
  $('test').addEventListener('click', connect);
  $('save').addEventListener('click', save);
  if (current.token) await connect();
}

main();
