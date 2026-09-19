import test from 'node:test';
import assert from 'node:assert/strict';
import { API_BASE, TodoistError, createClient, messageFor } from '../extension/src/todoist.js';
import { fakeFetch, jsonResponse } from './helpers.js';

test('createClient requires a token', () => {
  assert.throws(() => createClient(''), (err) => err instanceof TodoistError && err.status === 0);
});

test('createClient falls back to the global fetch', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = fakeFetch([['/projects', jsonResponse({ results: [{ id: 'p' }], next_cursor: null })]]);
  try {
    const projects = await createClient('tok').listProjects();
    assert.deepEqual(projects, [{ id: 'p' }]);
  } finally {
    globalThis.fetch = original;
  }
});

test('listProjects follows next_cursor and sends Bearer auth', async () => {
  const fetch = fakeFetch([
    [(u) => u.includes('/projects') && u.includes('cursor=c2'), jsonResponse({ results: [{ id: 'b' }], next_cursor: null })],
    ['/projects', jsonResponse({ results: [{ id: 'a' }], next_cursor: 'c2' })],
  ]);
  const projects = await createClient('tok', fetch).listProjects();
  assert.deepEqual(projects.map((p) => p.id), ['a', 'b']);
  assert.equal(fetch.calls.length, 2);
  assert.equal(fetch.calls[0].url, `${API_BASE}/projects?limit=200`);
  assert.equal(fetch.calls[0].init.headers.Authorization, 'Bearer tok');
  assert.equal(fetch.calls[0].init.headers['Content-Type'], undefined);
  assert.equal(fetch.calls[0].init.method, 'GET');
});

test('list endpoints accept a flat array and an empty body', async () => {
  const flat = fakeFetch([['/sections', jsonResponse([{ id: 's1' }])]]);
  assert.deepEqual(await createClient('t', flat).listSections('P1'), [{ id: 's1' }]);
  assert.match(flat.calls[0].url, /sections\?project_id=P1&limit=200$/);
  const empty = fakeFetch([['/sections', jsonResponse(null)]]);
  assert.deepEqual(await createClient('t', empty).listSections('P1'), []);
  const noResults = fakeFetch([['/sections', jsonResponse({ next_cursor: null })]]);
  assert.deepEqual(await createClient('t', noResults).listSections('P1'), []);
});

test('listAll stops after the page cap even if the cursor never ends', async () => {
  const fetch = fakeFetch([['/projects', () => jsonResponse({ results: [{ id: 'x' }], next_cursor: 'again' })]]);
  const projects = await createClient('t', fetch).listProjects();
  assert.equal(fetch.calls.length, 20);
  assert.equal(projects.length, 20);
});

test('createTask POSTs JSON and returns the created task', async () => {
  const fetch = fakeFetch([['/tasks', jsonResponse({ id: 'T1', content: 'c' })]]);
  const task = await createClient('tok', fetch).createTask({ content: 'c', project_id: 'P' });
  assert.equal(task.id, 'T1');
  assert.equal(fetch.calls[0].init.method, 'POST');
  assert.equal(fetch.calls[0].init.headers['Content-Type'], 'application/json');
  assert.deepEqual(fetch.calls[0].body, { content: 'c', project_id: 'P' });
});

test('204 No Content resolves to null', async () => {
  const fetch = fakeFetch([['/tasks', { ok: true, status: 204, json: async () => ({}), text: async () => '' }]]);
  assert.equal(await createClient('t', fetch).createTask({ content: 'c' }), null);
});

test('searchTasks uses the filter endpoint with a search: query', async () => {
  const fetch = fakeFetch([['/tasks/filter', jsonResponse({ results: [{ id: 'T', content: 'x' }] })]]);
  const found = await createClient('t', fetch).searchTasks('B0FPCWWBCH');
  assert.deepEqual(found, [{ id: 'T', content: 'x' }]);
  const url = new URL(fetch.calls[0].url);
  assert.equal(url.pathname, '/api/v1/tasks/filter');
  assert.equal(url.searchParams.get('query'), 'search: B0FPCWWBCH');
  assert.equal(url.searchParams.get('limit'), '50');
});

test('searchTasks accepts a flat array and an empty body', async () => {
  const flat = fakeFetch([['/tasks/filter', jsonResponse([{ id: 'T' }])]]);
  assert.deepEqual(await createClient('t', flat).searchTasks('A'), [{ id: 'T' }]);
  const empty = fakeFetch([['/tasks/filter', jsonResponse(null)]]);
  assert.deepEqual(await createClient('t', empty).searchTasks('A'), []);
});

test('HTTP errors become TodoistError with a Japanese message', async () => {
  const fetch = fakeFetch([['/tasks', jsonResponse('Invalid argument value', 400)]]);
  await assert.rejects(createClient('t', fetch).createTask({}), (err) => {
    assert.ok(err instanceof TodoistError);
    assert.equal(err.status, 400);
    assert.match(err.message, /HTTP 400/);
    assert.match(err.message, /Invalid argument value/);
    return true;
  });
});

test('error body that cannot be read is tolerated', async () => {
  const bad = { ok: false, status: 401, json: async () => ({}), text: async () => { throw new Error('x'); } };
  const fetch = fakeFetch([['/projects', bad]]);
  await assert.rejects(createClient('t', fetch).listProjects(), /APIトークンが無効/);
});

test('network failure becomes TodoistError', async () => {
  const fetch = async () => {
    throw new Error('Failed to fetch');
  };
  await assert.rejects(createClient('t', fetch).listProjects(), (err) => {
    assert.ok(err instanceof TodoistError);
    assert.match(err.message, /接続できませんでした（Failed to fetch）/);
    return true;
  });
});

test('messageFor covers each status family', () => {
  assert.match(messageFor(401), /APIトークンが無効/);
  assert.match(messageFor(403, 'forbidden'), /権限がありません（forbidden）/);
  assert.match(messageFor(404), /登録先が見つかりません/);
  assert.match(messageFor(429), /多すぎます/);
  assert.match(messageFor(503), /HTTP 503/);
  assert.equal(messageFor(418), 'Todoist への送信に失敗しました（HTTP 418）');
  assert.equal(messageFor(400, 'y'.repeat(300)).length, '（'.length + 200 + '）'.length + 'Todoist への送信に失敗しました（HTTP 400）'.length);
});
