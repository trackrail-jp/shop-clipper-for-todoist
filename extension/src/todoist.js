// todoist.js - minimal Todoist Unified API v1 client (fetch is injectable).
// Endpoints follow @doist/todoist-api-typescript: tasks, tasks/filter,
// projects, sections under https://api.todoist.com/api/v1/ (TodoistMCP 7.5).

export const API_BASE = 'https://api.todoist.com/api/v1';
const PAGE_LIMIT = 200;
const MAX_PAGES = 20;

export class TodoistError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.name = 'TodoistError';
    this.status = status;
  }
}

export function messageFor(status, detail = '') {
  const tail = detail ? `（${String(detail).slice(0, 200)}）` : '';
  if (status === 401) return 'APIトークンが無効です。設定画面でトークンを確認してください。';
  if (status === 403) return `この操作の権限がありません${tail}`;
  if (status === 404) return `登録先が見つかりません。プロジェクトまたはセクションが削除された可能性があります${tail}`;
  if (status === 429) return 'リクエストが多すぎます。少し待ってから再試行してください。';
  if (status >= 500) return `Todoist 側でエラーが発生しました（HTTP ${status}）。少し待ってから再試行してください。`;
  return `Todoist への送信に失敗しました（HTTP ${status}）${tail}`;
}

export function createClient(token, fetchFn = globalThis.fetch) {
  if (!token) throw new TodoistError('APIトークンが未設定です。設定画面で登録してください。');

  async function request(path, { method = 'GET', params, body } = {}) {
    const url = new URL(`${API_BASE}/${path}`);
    for (const [k, v] of Object.entries(params || {})) {
      if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
    }
    const headers = { Authorization: `Bearer ${token}` };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    let res;
    try {
      res = await fetchFn(url.toString(), {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (err) {
      throw new TodoistError(`Todoist に接続できませんでした（${err.message}）`);
    }
    if (!res.ok) {
      let detail = '';
      try {
        detail = await res.text();
      } catch {
        detail = '';
      }
      throw new TodoistError(messageFor(res.status, detail), res.status);
    }
    return res.status === 204 ? null : res.json();
  }

  // v1 list endpoints return { results, next_cursor }; follow the cursor.
  async function listAll(path, params = {}) {
    const out = [];
    let cursor = null;
    for (let page = 0; page < MAX_PAGES; page += 1) {
      const body = await request(path, { params: { ...params, limit: PAGE_LIMIT, cursor } });
      if (Array.isArray(body)) return out.concat(body);
      out.push(...((body && body.results) || []));
      cursor = body && body.next_cursor;
      if (!cursor) break;
    }
    return out;
  }

  return {
    listProjects: () => listAll('projects'),
    listSections: (projectId) => listAll('sections', { project_id: projectId }),
    createTask: (payload) => request('tasks', { method: 'POST', body: payload }),
    // Todoist "search:" matches the ASIN in the title URL and in 【ASIN】 lines.
    searchTasks: async (text) => {
      const body = await request('tasks/filter', { params: { query: `search: ${text}`, limit: 50 } });
      return Array.isArray(body) ? body : (body && body.results) || [];
    },
  };
}
