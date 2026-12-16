// Ambulando Core local state store.
//
// One SQLite database per identity at <root>/identities/<npub>/state.sqlite.
// Every cached record is partitioned by (backend, workspace_id). NStack stays
// authoritative: this store is a progressive cache of the identity's
// authorised view, with sync cursors and freshness so callers can tell how
// current a read is.
//
// Agents read through documented, stable SQL views on an isolated read-only
// connection. Raw `_amb_*` tables, SQLite internals, schema changes, ATTACH,
// PRAGMA and every write are refused. Changes go through supported CLI
// commands that talk to NStack, never through SQL.
//
// Requires Node 22.13+ (built-in node:sqlite). On runtimes that expose
// DatabaseSync#setAuthorizer, a SQLite authorizer adds a second enforcement
// layer on top of the lexical guard, read-only open and query_only.

import { DatabaseSync, constants as sqliteConstants } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { mkdirSync, chmodSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

export const STORE_SCHEMA_VERSION = 1;
export const DEFAULT_FRESHNESS_MS = 5 * 60 * 1000;
export const DEFAULT_MAX_ROWS = 10_000;
export const DEFAULT_BUSY_TIMEOUT_MS = 5_000;

const NPUB_RE = /^npub1[02-9ac-hj-np-z]{58}$/;
const RAW_PREFIX = '_amb_';

export class StoreError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'StoreError';
    this.code = code;
  }
}

export function defaultRoot() {
  return join(homedir(), '.ambulando');
}

// ---------------------------------------------------------------------------
// Public view contract. Column `paths` are JSON keys tried in order on the
// stored NStack row; snake_case keys automatically also try camelCase. The
// sync layer should store rows using these canonical snake_case field names.
// ---------------------------------------------------------------------------

const COMMON_COLUMNS = [
  { name: 'backend', type: 'TEXT', description: 'NStack backend origin the row came from.' },
  { name: 'workspace_id', type: 'TEXT', description: 'Workspace partition.' },
  { name: 'id', type: 'TEXT', description: 'NStack record id.' },
  { name: 'scope_id', type: 'TEXT', description: 'Scope id from the sync envelope or row, when known.' },
  { name: 'channel_id', type: 'TEXT', description: 'Channel id from the sync envelope or row, when known.' },
  { name: 'row_version', type: 'INTEGER', description: 'NStack row version from the canonical row, when numeric.' },
  { name: 'sync_version', type: 'INTEGER', description: 'Record-sync change version from the sync envelope; orders updates, deletes and restores.' },
  { name: 'updated_at', type: 'TEXT', description: 'NStack update time (ISO 8601), when supplied.' },
  { name: 'synced_at', type: 'TEXT', description: 'When this copy was last written locally (ISO 8601).' },
  { name: 'data', type: 'JSON', description: 'Full last-known canonical NStack row as JSON.' },
];

const col = (name, description, paths = [name], type = 'TEXT') => ({ name, description, paths, type });
const created = col('created_at', 'Creation time (ISO 8601).');
const title = col('title', 'Title.', ['title', 'name']);
const author = col('author_npub', 'Author npub.', ['author_npub', 'sender_npub', 'actor_npub']);
const body = col('body', 'Text.', ['body', 'text', 'content']);

// Kinds follow the Tower record-sync v2 families mapped in core/remote-sync.mjs
// (FAMILY_KINDS) plus workspaces and actors. Extracted columns are best-effort
// conveniences; `data` always carries the full canonical row.
export const KIND_VIEWS = Object.freeze({
  workspaces: { description: 'Accessible workspaces.', columns: [col('name', 'Workspace name.', ['label', 'name', 'title']), col('slug', 'Workspace slug.'), created] },
  scope_orders: { description: 'Personal scope ordering for this identity.', columns: [col('actor_id', 'Owning actor id.')] },
  scopes: { description: 'Accessible scopes.', columns: [col('parent_id', 'Parent scope id.'), col('name', 'Scope name.', ['name', 'title']), col('description', 'Scope description.'), created] },
  channels: { description: 'Accessible channels.', columns: [col('name', 'Channel name.', ['name', 'title']), col('channel_type', 'Channel type.', ['channel_type', 'type', 'kind']), created] },
  threads: { description: 'Conversation threads.', columns: [title, col('root_message_id', 'Root message id.'), col('last_message_at', 'Latest message time.'), created] },
  messages: { description: 'Synchronised chat messages.', columns: [col('thread_id', 'Thread id.'), author, body, created, col('edited_at', 'Last edit time.')] },
  tasks: { description: 'Tasks.', columns: [title, col('state', 'Task state.', ['state', 'status']), col('assignee_npub', 'Assignee npub.'), col('priority', 'Priority.'), col('due_at', 'Due time.'), created] },
  task_comments: { description: 'Task comments.', columns: [col('task_id', 'Task id.'), author, body, created] },
  task_assignments: { description: 'Task assignments.', columns: [col('task_id', 'Task id.'), col('assignee_npub', 'Assignee npub.', ['assignee_npub', 'actor_npub', 'npub']), created] },
  docs: { description: 'Document metadata (bodies are cached on demand; see contents).', columns: [title, col('version_id', 'Current version id.'), created] },
  doc_comments: { description: 'Document comments.', columns: [col('document_id', 'Document id.', ['document_id', 'doc_id']), author, body, created] },
  files: { description: 'File and artefact metadata (bytes downloaded on demand).', columns: [col('name', 'File name.', ['name', 'filename', 'title']), col('mime_type', 'MIME type.', ['mime_type', 'content_type']), col('size_bytes', 'Size in bytes.', ['size_bytes', 'size'], 'INTEGER'), col('storage_object_id', 'Storage object id.'), col('folder_id', 'Folder id.'), created] },
  file_folders: { description: 'File folders.', columns: [col('name', 'Folder name.', ['name', 'title']), col('parent_id', 'Parent folder id.'), created] },
  audio_notes: { description: 'Audio notes metadata.', columns: [title, created] },
  daily_notes: { description: 'Daily notes.', columns: [col('note_date', 'Note date.'), col('owner_npub', 'Owner npub.'), title] },
  personal_wapps: { description: 'Personal WApps.', columns: [title] },
  resource_view_states: { description: 'Read/view state per resource.', columns: [col('resource_type', 'Resource type.'), col('resource_id', 'Resource id.')] },
  autopilot_connections: { description: 'Autopilot connections visible to this identity.', columns: [col('name', 'Connection name.', ['name', 'label', 'title'])] },
  workspace_agents: { description: 'Agents in the workspace.', columns: [col('npub', 'Agent npub.', ['npub', 'agent_npub']), col('name', 'Agent name.', ['name', 'display_name']), col('device_npub', 'Device the agent is registered to.'), col('owner_npub', 'Owning human npub.'), col('status', 'Agent status.')] },
  feed_subscriptions: { description: 'Feed subscriptions of this reader.', columns: [title, col('source', 'Feed source.'), col('status', 'Subscription status.'), created] },
  feed_item_states: { description: 'Per-reader feed item state.', columns: [col('item_id', 'Feed item id.'), col('read', 'Read flag.'), created] },
  context_components: { description: 'Context tree components per scope.', columns: [title, col('parent_id', 'Parent component id.'), col('sort_order', 'Sort order.', ['sort_order'], 'INTEGER'), created] },
  context_references: { description: 'Typed references attached to context tree components.', columns: [col('component_id', 'Component id.'), col('target_type', 'Target type (doc, file, task, artifact).'), col('target', 'Target descriptor (JSON).'), col('sort_order', 'Sort order.', ['sort_order'], 'INTEGER'), created] },
  thread_pins: { description: 'Personal thread pins (record-sync family personal_pin).', columns: [col('thread_id', 'Pinned thread id.'), col('pinned_at', 'Pin time.')] },
  actors: { description: 'People and agents referenced by synced records.', columns: [col('npub', 'Actor npub.'), col('display_name', 'Display name.', ['display_name', 'name']), col('actor_type', 'human/agent.', ['actor_type', 'type', 'kind'])] },
  remote_cache: {
    description: 'Cached NStack responses kept for offline reads (id is the cache key).',
    columns: [col('key', 'Cache key.'), col('path', 'Request path.'), col('fetched_at', 'When the response was fetched.'), col('body', 'Response body (JSON text).')],
    searchable: false,
    idField: 'key',
    workspaceOptional: true,
  },
});

export const KINDS = Object.freeze(Object.keys(KIND_VIEWS));

const SYNC_STATE_FIELDS = ['client_id', 'initial_cursor', 'pending_ack', 'generation', 'snapshot_complete', 'checkpoint_revision', 'status', 'last_synced_at'];

const SPECIAL_VIEWS = {
  records: {
    description: 'Every live cached NStack record of every kind (excluding remote_cache).',
    columns: [{ name: 'kind', type: 'TEXT', description: 'Record kind (view name).' }, ...COMMON_COLUMNS],
    sql: `SELECT kind, backend, workspace_id, id, scope_id, channel_id, version AS row_version, sync_version, updated_at, synced_at, data
      FROM ${RAW_PREFIX}records WHERE deleted = 0 AND kind <> 'remote_cache'`,
  },
  contents: {
    description: 'On-demand cached bodies (documents, messages, etc). stale=1 when the record has a newer version than the cached content.',
    columns: [
      { name: 'backend', type: 'TEXT', description: 'Backend origin.' },
      { name: 'workspace_id', type: 'TEXT', description: 'Workspace partition.' },
      { name: 'kind', type: 'TEXT', description: 'Record kind.' },
      { name: 'id', type: 'TEXT', description: 'Record id.' },
      { name: 'version', type: 'TEXT', description: 'Content version/revision id.' },
      { name: 'content_type', type: 'TEXT', description: 'Content MIME type.' },
      { name: 'content', type: 'TEXT|BLOB', description: 'Cached content.' },
      { name: 'fetched_at', type: 'TEXT', description: 'When the content was cached.' },
      { name: 'stale', type: 'INTEGER', description: '1 when the record version moved past the content version.' },
    ],
    sql: `SELECT c.backend, c.workspace_id, c.kind, c.id, c.version, c.content_type, c.content, c.fetched_at,
      CASE WHEN r.version IS NOT NULL AND c.record_version IS NOT NULL AND r.version > c.record_version THEN 1 ELSE 0 END AS stale
      FROM ${RAW_PREFIX}contents c JOIN ${RAW_PREFIX}records r
        ON r.backend = c.backend AND r.workspace_id = c.workspace_id AND r.kind = c.kind AND r.id = c.id
      WHERE r.deleted = 0`,
  },
  sync_state: {
    description: 'Synchronisation cursors, freshness and record-sync checkpoint state per stream.',
    columns: [
      { name: 'backend', type: 'TEXT', description: 'Backend origin.' },
      { name: 'workspace_id', type: 'TEXT', description: "Workspace partition ('' for backend-wide streams)." },
      { name: 'stream', type: 'TEXT', description: "Sync stream name ('records' for workspace record-sync)." },
      { name: 'cursor', type: 'TEXT', description: 'Opaque NStack cursor.' },
      { name: 'complete', type: 'INTEGER', description: '1 when the stream has been fully paged.' },
      { name: 'synced_at', type: 'TEXT', description: 'Last successful sync time.' },
      { name: 'last_error', type: 'TEXT', description: 'Last sync error, if any.' },
      { name: 'last_error_at', type: 'TEXT', description: 'Time of the last error.' },
      { name: 'state', type: 'JSON', description: 'Full checkpoint state written by the sync engine.' },
      ...SYNC_STATE_FIELDS.map((name) => ({ name, type: 'TEXT', description: `Checkpoint field ${name} from state.` })),
    ],
    sql: `SELECT backend, workspace_id, stream, cursor, complete, synced_at, last_error, last_error_at, state,
      ${SYNC_STATE_FIELDS.map((f) => `json_extract(state, '$.${f}') AS ${f}`).join(', ')}
      FROM ${RAW_PREFIX}sync`,
  },
};

const camel = (s) => s.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
const quoteIdent = (s) => `"${String(s).replace(/"/g, '""')}"`;
const jsonPath = (key) => `'$.${quoteIdent(key).replace(/'/g, "''")}'`;

function kindViewSql(kind) {
  const spec = KIND_VIEWS[kind];
  const extracted = spec.columns.map((c) => {
    const keys = [...new Set(c.paths.flatMap((p) => [p, camel(p)]))];
    const exprs = keys.map((k) => `json_extract(data, ${jsonPath(k)})`);
    const expr = exprs.length === 1 ? exprs[0] : `coalesce(${exprs.join(', ')})`;
    return `${expr} AS ${quoteIdent(c.name)}`;
  });
  return `SELECT backend, workspace_id, id, scope_id, channel_id, version AS row_version, sync_version, updated_at, synced_at, data, ${extracted.join(', ')}
    FROM ${RAW_PREFIX}records WHERE kind = '${kind}' AND deleted = 0`;
}

function viewCatalog() {
  const views = {};
  for (const kind of KINDS) {
    const spec = KIND_VIEWS[kind];
    views[kind] = {
      description: spec.description,
      columns: [...COMMON_COLUMNS, ...spec.columns.map(({ name, type, description }) => ({ name, type, description }))],
      sql: kindViewSql(kind),
    };
  }
  return { ...views, ...SPECIAL_VIEWS };
}

const VIEWS = viewCatalog();
export const VIEW_NAMES = Object.freeze(Object.keys(VIEWS));
const VIEW_SET = new Set(VIEW_NAMES);
const VIEW_HASH = createHash('sha256').update(JSON.stringify(VIEW_NAMES.map((n) => [n, VIEWS[n].sql]))).digest('hex');

// ---------------------------------------------------------------------------
// Lexical read-only guard (always applied; the only SQL-level guard on
// runtimes without setAuthorizer).
// ---------------------------------------------------------------------------

const FORBIDDEN_KEYWORDS = new Set([
  'ATTACH', 'DETACH', 'PRAGMA', 'INSERT', 'UPDATE', 'DELETE', 'CREATE', 'DROP', 'ALTER',
  'VACUUM', 'REINDEX', 'ANALYZE', 'BEGIN', 'COMMIT', 'ROLLBACK', 'SAVEPOINT', 'RELEASE', 'TRIGGER',
]);
const FORBIDDEN_NAMES = new Set([
  'load_extension', 'fts3_tokenizer', 'dbstat', 'bytecode', 'tables_used', 'readfile', 'writefile', 'zipfile', 'sqlar_compress', 'sqlar_uncompress',
]);
const FORBIDDEN_PREFIXES = [RAW_PREFIX, 'sqlite_', 'pragma_'];

function forbiddenName(name) {
  const n = name.trim().toLowerCase();
  return FORBIDDEN_NAMES.has(n) || FORBIDDEN_PREFIXES.some((p) => n.startsWith(p));
}

// Splits SQL into word / quoted-identifier / string / punctuation tokens,
// dropping comments. Throws on unterminated literals.
export function tokenizeSql(sql) {
  const tokens = [];
  let i = 0;
  const n = sql.length;
  const readQuoted = (close, type) => {
    let j = i + 1;
    let value = '';
    for (;;) {
      if (j >= n) throw new StoreError('invalid_sql', 'Unterminated quoted literal');
      if (sql[j] === close) {
        if (close !== ']' && sql[j + 1] === close) { value += close; j += 2; continue; }
        break;
      }
      value += sql[j++];
    }
    tokens.push({ type, value });
    i = j + 1;
  };
  while (i < n) {
    const c = sql[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === '-' && sql[i + 1] === '-') { const e = sql.indexOf('\n', i); i = e === -1 ? n : e + 1; continue; }
    if (c === '/' && sql[i + 1] === '*') {
      const e = sql.indexOf('*/', i + 2);
      if (e === -1) throw new StoreError('invalid_sql', 'Unterminated comment');
      i = e + 2; continue;
    }
    if (c === "'") { readQuoted("'", 'string'); continue; }
    if (c === '"') { readQuoted('"', 'ident'); continue; }
    if (c === '`') { readQuoted('`', 'ident'); continue; }
    if (c === '[') { readQuoted(']', 'ident'); continue; }
    if (/[A-Za-z_\u0080-￿]/.test(c)) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_$\u0080-￿]/.test(sql[j])) j++;
      tokens.push({ type: 'word', value: sql.slice(i, j) });
      i = j; continue;
    }
    tokens.push({ type: 'punct', value: c });
    i++;
  }
  return tokens;
}

export function assertReadOnlySql(sql) {
  if (typeof sql !== 'string' || !sql.trim()) throw new StoreError('invalid_sql', 'SQL must be a non-empty string');
  const tokens = tokenizeSql(sql);
  while (tokens.length && tokens.at(-1).type === 'punct' && tokens.at(-1).value === ';') tokens.pop();
  if (!tokens.length) throw new StoreError('invalid_sql', 'SQL must be a non-empty string');
  if (tokens.some((t) => t.type === 'punct' && t.value === ';')) {
    throw new StoreError('read_only_violation', 'Only a single statement is allowed');
  }
  const first = tokens[0].type === 'word' ? tokens[0].value.toUpperCase() : '';
  if (!['SELECT', 'WITH', 'VALUES'].includes(first)) {
    throw new StoreError('read_only_violation', 'Only SELECT, WITH or VALUES queries are allowed');
  }
  for (let k = 0; k < tokens.length; k++) {
    const t = tokens[k];
    if (t.type === 'word') {
      const up = t.value.toUpperCase();
      if (FORBIDDEN_KEYWORDS.has(up)) throw new StoreError('read_only_violation', `Keyword not allowed in read-only SQL: ${up}`);
      if (up === 'REPLACE' && tokens[k + 1]?.type === 'word' && tokens[k + 1].value.toUpperCase() === 'INTO') {
        throw new StoreError('read_only_violation', 'REPLACE INTO is not allowed');
      }
    }
    // SQLite accepts string literals in identifier positions, so check them too.
    if ((t.type === 'word' || t.type === 'ident' || t.type === 'string') && forbiddenName(t.value)) {
      throw new StoreError('read_only_violation', `Only documented views may be queried (refused: ${t.value})`);
    }
  }
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

const SEARCH_FIELDS = ['title', 'name', 'display_name', 'displayName', 'subject', 'description', 'summary', 'label', 'body', 'text', 'content'];
const TITLE_FIELDS = ['title', 'name', 'display_name', 'displayName', 'subject', 'label'];

function requireString(value, label) {
  if (typeof value !== 'string' || !value.trim()) throw new StoreError('invalid_argument', `${label} must be a non-empty string`);
  return value;
}

function normalizeTime(value) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value === 'number' && Number.isFinite(value)) return new Date(value).toISOString();
  if (typeof value === 'string') {
    const t = Date.parse(value);
    return Number.isNaN(t) ? value : new Date(t).toISOString();
  }
  return null;
}

function normalizeVersion(value) {
  if (value === undefined || value === null || value === '') return null;
  const v = Number(value);
  return Number.isSafeInteger(v) ? v : null;
}

function searchTextOf(data, content) {
  const parts = [];
  for (const f of SEARCH_FIELDS) if (typeof data?.[f] === 'string') parts.push(data[f]);
  if (typeof content === 'string') parts.push(content);
  return parts.join('\n');
}

function titleOf(data) {
  for (const f of TITLE_FIELDS) if (typeof data?.[f] === 'string' && data[f]) return data[f];
  for (const f of ['body', 'text', 'content']) if (typeof data?.[f] === 'string' && data[f]) return data[f].slice(0, 80);
  return null;
}

// FTS5 query: every whitespace-separated term becomes a quoted phrase, so user
// text cannot inject FTS operators. Terms are ANDed.
function ftsQuery(text) {
  return text.split(/\s+/).filter(Boolean).map((t) => `"${t.replace(/"/g, '""')}"`).join(' ');
}

// Read-only agent SQL connection: read-only open, query_only, defensive mode and,
// where available, an authorizer limited to SELECT over the documented views.
// With `scope` ({ backend, workspace }), every documented view is shadowed by a
// TEMP view of the same name holding only that partition. Unqualified names
// resolve to TEMP first, and assertScopedSql refuses `main.` qualifiers, so the
// query cannot reach another backend or workspace.
function openReadOnlyConnection(dbPath, timeout, heapLimitBytes = 0, scope = null) {
  const r = new DatabaseSync(dbPath, { readOnly: true });
  if (scope) {
    // Created before query_only and the authorizer; the TEMP schema is per-connection memory, main stays read-only.
    const where = `backend = ${sqlString(scope.backend)} AND workspace_id = ${sqlString(scope.workspace)}`;
    for (const name of VIEW_NAMES) {
      r.exec(`CREATE TEMP VIEW ${quoteIdent(name)} AS SELECT * FROM main.${quoteIdent(name)} WHERE ${where}`);
    }
  }
  r.exec(`PRAGMA busy_timeout = ${timeout}; PRAGMA query_only = ON;`);
  // Process-wide SQLite heap cap; only set in a dedicated query process.
  const heap = Math.max(0, Math.trunc(Number(heapLimitBytes) || 0));
  if (heap) r.exec(`PRAGMA hard_heap_limit = ${heap};`);
  if (typeof r.enableDefensive === 'function') r.enableDefensive(true);
  if (typeof r.setAuthorizer === 'function') {
    const { SQLITE_OK, SQLITE_DENY, SQLITE_SELECT, SQLITE_READ, SQLITE_FUNCTION, SQLITE_RECURSIVE } = sqliteConstants ?? {};
    r.setAuthorizer((action, a1, a2, dbName, viaView) => {
      if (action === SQLITE_SELECT || action === SQLITE_RECURSIVE) return SQLITE_OK;
      if (action === SQLITE_FUNCTION) return forbiddenName(String(a2 ?? '')) ? SQLITE_DENY : SQLITE_OK;
      if (action === SQLITE_READ) {
        const table = String(a1 ?? '');
        // CTEs and subqueries carry no database name; real tables always do.
        if (dbName === null || dbName === undefined) return SQLITE_OK;
        if (VIEW_SET.has(table) || (viaView && VIEW_SET.has(viaView))) return SQLITE_OK;
        if (table === 'json_each' || table === 'json_tree') return SQLITE_OK;
        return SQLITE_DENY;
      }
      return SQLITE_DENY;
    });
  }
  return r;
}

const sqlString = (s) => `'${String(s).replace(/'/g, "''")}'`;

function requireScope(scope) {
  if (!scope || typeof scope !== 'object') throw new StoreError('invalid_argument', 'scope must be { backend, workspace }');
  return { backend: requireString(scope.backend, 'scope.backend'), workspace: requireString(scope.workspace, 'scope.workspace') };
}

// A scoped query may only name the TEMP partition views; `main.<view>` would bypass them.
export function assertScopedSql(sql) {
  assertReadOnlySql(sql);
  const tokens = tokenizeSql(sql);
  for (let k = 0; k + 1 < tokens.length; k++) {
    const t = tokens[k];
    if (t.type === 'punct' || tokens[k + 1].type !== 'punct' || tokens[k + 1].value !== '.') continue;
    if (t.value.trim().toLowerCase() === 'main') {
      throw new StoreError('scope_violation', 'A workspace-scoped query cannot name the main schema; query the views unqualified');
    }
  }
}

function runReadOnlyQuery(conn, sql, opts, maxRows) {
  if (opts.scope) assertScopedSql(sql); else assertReadOnlySql(sql);
  const limit = Math.max(1, Math.trunc(Number(opts.maxRows ?? maxRows)) || maxRows);
  const r = conn;
  let st;
  try {
    st = r.prepare(sql);
  } catch (e) {
    if (/not authori[sz]ed|prohibited/i.test(e.message)) throw new StoreError('read_only_violation', 'Only documented views may be queried');
    if (/readonly|read-only/i.test(e.message)) throw new StoreError('read_only_violation', e.message);
    throw new StoreError('invalid_sql', e.message);
  }
  const params = opts.params;
  const bind = params === undefined ? [] : Array.isArray(params) ? params : [params];
  const rows = [];
  let truncated = false;
  try {
    if (typeof st.iterate === 'function') {
      for (const row of st.iterate(...bind)) {
        if (rows.length >= limit) { truncated = true; break; }
        rows.push({ ...row });
      }
    } else {
      const all = st.all(...bind);
      truncated = all.length > limit;
      rows.push(...all.slice(0, limit).map((x) => ({ ...x })));
    }
  } catch (e) {
    if (/readonly|read-only|not authori[sz]ed|prohibited/i.test(e.message)) throw new StoreError('read_only_violation', e.message);
    throw new StoreError('invalid_sql', e.message);
  }
  const columns = typeof st.columns === 'function' ? st.columns().map((c) => c.name) : Object.keys(rows[0] ?? {});
  return { columns, rows, truncated };
}

/**
 * Run one read-only query against an identity database file and close the
 * connection. Used by the bounded query child (core/service-query.mjs).
 */
export function queryDatabase({ dbPath, sql, params, maxRows = DEFAULT_MAX_ROWS, busyTimeoutMs = DEFAULT_BUSY_TIMEOUT_MS, heapLimitBytes = 0 }) {
  requireString(dbPath, 'dbPath');
  if (!existsSync(dbPath)) throw new StoreError('not_found', 'Local state database does not exist yet');
  const conn = openReadOnlyConnection(dbPath, Math.max(0, Math.trunc(Number(busyTimeoutMs ?? DEFAULT_BUSY_TIMEOUT_MS) || 0)), heapLimitBytes);
  try { return runReadOnlyQuery(conn, sql, { params }, maxRows); } finally { conn.close(); }
}

export function storePaths({ root = defaultRoot(), npub } = {}) {
  requireString(npub, 'npub');
  if (!NPUB_RE.test(npub)) throw new StoreError('invalid_argument', 'npub must be a bech32 npub (npub1…)');
  const base = resolve(root);
  const identityDir = join(base, 'identities', npub);
  return { root: base, identityDir, dbPath: join(identityDir, 'state.sqlite'), assetsDir: join(identityDir, 'assets'), sessionsDir: join(identityDir, 'sessions') };
}

export function openStore({
  root = defaultRoot(),
  npub,
  now = () => Date.now(),
  freshnessMs = DEFAULT_FRESHNESS_MS,
  maxRows = DEFAULT_MAX_ROWS,
  busyTimeoutMs = DEFAULT_BUSY_TIMEOUT_MS,
} = {}) {
  const paths = storePaths({ root, npub });
  mkdirSync(paths.identityDir, { recursive: true, mode: 0o700 });
  const isNew = !existsSync(paths.dbPath);

  const db = new DatabaseSync(paths.dbPath);
  if (isNew) chmodSync(paths.dbPath, 0o600);
  const timeout = Math.max(0, Math.trunc(Number(busyTimeoutMs) || 0));
  db.exec(`PRAGMA busy_timeout = ${timeout}; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;`);

  const tx = (fn) => {
    db.exec('BEGIN IMMEDIATE');
    try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { try { db.exec('ROLLBACK'); } catch {} throw e; }
  };

  let hasFts = true;
  tx(() => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS ${RAW_PREFIX}meta (key TEXT PRIMARY KEY, value TEXT) STRICT;
      CREATE TABLE IF NOT EXISTS ${RAW_PREFIX}records (
        backend TEXT NOT NULL, workspace_id TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL,
        scope_id TEXT, channel_id TEXT,
        data TEXT NOT NULL, version INTEGER, sync_version INTEGER, updated_at TEXT, synced_at TEXT NOT NULL,
        deleted INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (backend, workspace_id, kind, id)
      );
      CREATE INDEX IF NOT EXISTS ${RAW_PREFIX}records_kind ON ${RAW_PREFIX}records (kind, backend, workspace_id);
      CREATE TABLE IF NOT EXISTS ${RAW_PREFIX}contents (
        backend TEXT NOT NULL, workspace_id TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL,
        content ANY, content_type TEXT, version TEXT, record_version INTEGER, fetched_at TEXT NOT NULL,
        PRIMARY KEY (backend, workspace_id, kind, id)
      ) STRICT;
      CREATE TABLE IF NOT EXISTS ${RAW_PREFIX}sync (
        backend TEXT NOT NULL, workspace_id TEXT NOT NULL, stream TEXT NOT NULL,
        cursor TEXT, complete INTEGER NOT NULL DEFAULT 0, synced_at TEXT, last_error TEXT, last_error_at TEXT, state TEXT,
        PRIMARY KEY (backend, workspace_id, stream)
      ) STRICT;
    `);
    try {
      db.exec(`CREATE VIRTUAL TABLE IF NOT EXISTS ${RAW_PREFIX}fts USING fts5(text, tokenize = 'unicode61 remove_diacritics 2')`);
    } catch {
      hasFts = false;
      db.exec(`CREATE TABLE IF NOT EXISTS ${RAW_PREFIX}search (rid INTEGER PRIMARY KEY, text TEXT NOT NULL)`);
    }
    // Additive migrations for databases created by earlier development builds.
    const ensureColumns = (table, columns) => {
      const have = new Set(db.prepare(`SELECT name FROM pragma_table_info(?)`).all(table).map((c) => c.name));
      for (const [name, type] of columns) if (!have.has(name)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${type}`);
    };
    ensureColumns(`${RAW_PREFIX}records`, [['scope_id', 'TEXT'], ['channel_id', 'TEXT'], ['sync_version', 'INTEGER']]);
    ensureColumns(`${RAW_PREFIX}sync`, [['state', 'TEXT']]);
    const current = db.prepare(`SELECT value FROM ${RAW_PREFIX}meta WHERE key = 'view_hash'`).get()?.value;
    if (current !== VIEW_HASH) {
      for (const name of VIEW_NAMES) {
        db.exec(`DROP VIEW IF EXISTS ${quoteIdent(name)}`);
        db.exec(`CREATE VIEW ${quoteIdent(name)} AS ${VIEWS[name].sql}`);
      }
      db.prepare(`INSERT INTO ${RAW_PREFIX}meta (key, value) VALUES ('view_hash', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(VIEW_HASH);
      db.prepare(`INSERT INTO ${RAW_PREFIX}meta (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(String(STORE_SCHEMA_VERSION));
    }
  });

  const nowIso = () => new Date(now()).toISOString();
  const partition = (opts = {}, { workspaceRequired = true } = {}) => {
    const backend = requireString(opts.backend, 'backend');
    const workspace = opts.workspace ?? '';
    if (typeof workspace !== 'string' || (workspaceRequired && !workspace)) throw new StoreError('invalid_argument', 'workspace must be a non-empty string');
    return { backend, workspace };
  };

  const stmt = {
    upsertRecord: db.prepare(`
      INSERT INTO ${RAW_PREFIX}records (backend, workspace_id, kind, id, scope_id, channel_id, data, version, sync_version, updated_at, synced_at, deleted)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (backend, workspace_id, kind, id) DO UPDATE SET
        scope_id = excluded.scope_id, channel_id = excluded.channel_id, data = excluded.data, version = excluded.version,
        sync_version = coalesce(excluded.sync_version, ${RAW_PREFIX}records.sync_version), updated_at = excluded.updated_at,
        synced_at = excluded.synced_at, deleted = excluded.deleted
      -- Sync change version orders independently of the row's own row_version, so a
      -- restore after delete (new sync version, older row_version) is applied.
      WHERE CASE
        WHEN excluded.sync_version IS NOT NULL AND ${RAW_PREFIX}records.sync_version IS NOT NULL THEN excluded.sync_version > ${RAW_PREFIX}records.sync_version
        WHEN excluded.version IS NOT NULL AND ${RAW_PREFIX}records.version IS NOT NULL THEN excluded.version >= ${RAW_PREFIX}records.version
        WHEN excluded.updated_at IS NOT NULL AND ${RAW_PREFIX}records.updated_at IS NOT NULL THEN excluded.updated_at >= ${RAW_PREFIX}records.updated_at
        ELSE 1 END
      RETURNING rowid AS rid`),
    recordRow: db.prepare(`SELECT rowid AS rid, data, deleted, version FROM ${RAW_PREFIX}records WHERE backend = ? AND workspace_id = ? AND kind = ? AND id = ?`),
    contentOf: db.prepare(`SELECT content FROM ${RAW_PREFIX}contents WHERE backend = ? AND workspace_id = ? AND kind = ? AND id = ?`),
    putContent: db.prepare(`
      INSERT INTO ${RAW_PREFIX}contents (backend, workspace_id, kind, id, content, content_type, version, record_version, fetched_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (backend, workspace_id, kind, id) DO UPDATE SET content = excluded.content, content_type = excluded.content_type,
        version = excluded.version, record_version = excluded.record_version, fetched_at = excluded.fetched_at`),
    getContent: db.prepare(`SELECT content, content_type, version, record_version, fetched_at FROM ${RAW_PREFIX}contents WHERE backend = ? AND workspace_id = ? AND kind = ? AND id = ?`),
    getSync: db.prepare(`SELECT cursor, complete, synced_at, last_error, last_error_at, state FROM ${RAW_PREFIX}sync WHERE backend = ? AND workspace_id = ? AND stream = ?`),
    setCursor: db.prepare(`
      INSERT INTO ${RAW_PREFIX}sync (backend, workspace_id, stream, cursor, complete, synced_at, last_error, last_error_at)
      VALUES (?, ?, ?, ?, ?, ?, NULL, NULL)
      ON CONFLICT (backend, workspace_id, stream) DO UPDATE SET cursor = excluded.cursor, complete = excluded.complete,
        synced_at = excluded.synced_at, last_error = NULL, last_error_at = NULL`),
    putSyncState: db.prepare(`
      INSERT INTO ${RAW_PREFIX}sync (backend, workspace_id, stream, cursor, complete, synced_at, last_error, last_error_at, state)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (backend, workspace_id, stream) DO UPDATE SET cursor = excluded.cursor, complete = excluded.complete,
        synced_at = excluded.synced_at, last_error = excluded.last_error, last_error_at = excluded.last_error_at, state = excluded.state`),
    setError: db.prepare(`
      INSERT INTO ${RAW_PREFIX}sync (backend, workspace_id, stream, last_error, last_error_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (backend, workspace_id, stream) DO UPDATE SET last_error = excluded.last_error, last_error_at = excluded.last_error_at`),
  };
  const indexDelete = hasFts ? db.prepare(`DELETE FROM ${RAW_PREFIX}fts WHERE rowid = ?`) : db.prepare(`DELETE FROM ${RAW_PREFIX}search WHERE rid = ?`);
  const indexInsert = hasFts ? db.prepare(`INSERT INTO ${RAW_PREFIX}fts (rowid, text) VALUES (?, ?)`) : db.prepare(`INSERT INTO ${RAW_PREFIX}search (rid, text) VALUES (?, ?)`);

  // Checkpoint objects from the sync engine. stream defaults to 'records';
  // cursor, snapshot_complete/complete, last_synced_at and last_error map to
  // the indexed columns and the whole object is kept as JSON.
  const upsertSyncState = (rows, opts) => {
    const backend = requireString(opts.backend, 'backend');
    const workspace = opts.workspace ?? '';
    if (typeof workspace !== 'string') throw new StoreError('invalid_argument', 'workspace must be a string');
    return tx(() => {
      for (const state of rows) {
        if (!state || typeof state !== 'object' || Array.isArray(state)) throw new StoreError('invalid_argument', 'each sync state must be an object');
        const stream = requireString(state.stream ?? opts.stream ?? 'records', 'stream');
        const lastError = state.last_error ?? null;
        stmt.putSyncState.run(backend, workspace, stream,
          state.cursor === undefined || state.cursor === null ? null : String(state.cursor),
          (state.snapshot_complete ?? state.complete) ? 1 : 0,
          // A checkpoint registered before any successful sync must not read as fresh.
          Object.hasOwn(state, 'last_synced_at') ? normalizeTime(state.last_synced_at) : nowIso(),
          lastError === null ? null : String(lastError),
          lastError === null ? null : normalizeTime(state.last_error_at) ?? nowIso(),
          JSON.stringify(state));
      }
      return { written: rows.length, skipped: 0 };
    });
  };

  const reindex = (rid, data, deleted, content) => {
    indexDelete.run(rid);
    if (deleted) return;
    const text = searchTextOf(data, content);
    if (text) indexInsert.run(rid, text);
  };

  let closed = false;
  let reader = null;
  const assertOpen = () => { if (closed) throw new StoreError('closed', 'Store is closed'); };

  // Isolated read-only connection for agent SQL.
  const openReader = () => {
    if (reader) return reader;
    reader = openReadOnlyConnection(paths.dbPath, timeout);
    return reader;
  };

  const store = {
    paths,
    hasFullTextSearch: hasFts,
    authorizerEnforced: typeof DatabaseSync.prototype.setAuthorizer === 'function',

    // upsert(kind, rows, { backend, workspace, cursor?, stream?, complete? })
    // Rows are either plain canonical NStack rows ({ id, ... }) or record-sync
    // envelopes ({ id, version, deleted, workspace_id, scope_id, channel_id, row }).
    // The special kind 'sync_state' stores one checkpoint state object per stream.
    upsert(kind, rows, opts = {}) {
      assertOpen();
      if (!Array.isArray(rows)) throw new StoreError('invalid_argument', 'rows must be an array');
      if (kind === 'sync_state') return upsertSyncState(rows, opts);
      const spec = KIND_VIEWS[kind];
      if (!spec) throw new StoreError('unknown_kind', `Unknown kind: ${kind}. Known kinds: ${KINDS.join(', ')}, sync_state`);
      const backend = requireString(opts.backend, 'backend');
      const syncedAt = nowIso();
      return tx(() => {
        let written = 0;
        let skipped = 0;
        for (const input of rows) {
          if (!input || typeof input !== 'object' || Array.isArray(input)) throw new StoreError('invalid_argument', 'each row must be an object');
          const envelope = Object.hasOwn(input, 'row') && (input.row === null || (typeof input.row === 'object' && !Array.isArray(input.row)));
          const data = envelope ? (input.row ?? {}) : input;
          const rawId = input[spec.idField ?? 'id'] ?? (envelope ? data.id : undefined);
          const id = requireString(typeof rawId === 'number' ? String(rawId) : rawId, `row.${spec.idField ?? 'id'}`);
          const pick = (...keys) => { for (const k of keys) { if (input[k] !== undefined && input[k] !== null) return input[k]; if (data[k] !== undefined && data[k] !== null) return data[k]; } return null; };
          const workspace = opts.workspace ?? pick('workspace_id', 'workspaceId') ?? (kind === 'workspaces' ? id : spec.workspaceOptional ? '' : undefined);
          if (typeof workspace !== 'string' || (!workspace && !spec.workspaceOptional)) throw new StoreError('invalid_argument', 'workspace must be a non-empty string');
          const deleted = input.deleted === true || input._deleted === true || Boolean(pick('deleted_at', 'deletedAt')) ? 1 : 0;
          // Envelope `version` is the record-sync change version; the canonical row's own
          // row_version/version is tracked separately as row_version.
          const syncVersion = envelope ? normalizeVersion(input.sync_version ?? input.version) : normalizeVersion(input.sync_version ?? input.syncVersion);
          const version = envelope
            ? normalizeVersion(data.row_version ?? data.rowVersion ?? data.version)
            : normalizeVersion(input.row_version ?? input.rowVersion ?? input.version);
          const updatedAt = normalizeTime(pick('updated_at', 'updatedAt'));
          const scopeId = pick('scope_id', 'scopeId');
          const channelId = pick('channel_id', 'channelId');
          const res = stmt.upsertRecord.get(backend, workspace, kind, id,
            scopeId === null ? null : String(scopeId), channelId === null ? null : String(channelId),
            JSON.stringify(data), version, syncVersion, updatedAt, syncedAt, deleted);
          if (!res) { skipped++; continue; }
          written++;
          if (spec.searchable === false) continue;
          const content = stmt.contentOf.get(backend, workspace, kind, id)?.content;
          reindex(res.rid, data, deleted, content);
        }
        if (opts.cursor !== undefined) {
          const ws = opts.workspace ?? '';
          stmt.setCursor.run(backend, ws, opts.stream ?? kind, opts.cursor === null ? null : String(opts.cursor), opts.complete ? 1 : 0, syncedAt);
        }
        return { written, skipped };
      });
    },

    // Full checkpoint state for a stream (default 'records'), or null.
    getSyncState(stream = 'records', opts = {}) {
      assertOpen();
      requireString(stream, 'stream');
      const { backend, workspace } = partition(opts, { workspaceRequired: false });
      const s = stmt.getSync.get(backend, workspace, stream);
      if (!s) return null;
      return { ...(s.state ? JSON.parse(s.state) : {}), cursor: s.cursor, complete: Boolean(s.complete), syncedAt: s.synced_at, lastError: s.last_error, lastErrorAt: s.last_error_at };
    },

    putContent(kind, id, content, opts = {}) {
      assertOpen();
      if (!KIND_VIEWS[kind]) throw new StoreError('unknown_kind', `Unknown kind: ${kind}`);
      requireString(id, 'id');
      const { backend, workspace } = partition(opts);
      if (typeof content !== 'string' && !(content instanceof Uint8Array)) throw new StoreError('invalid_argument', 'content must be a string or Uint8Array');
      return tx(() => {
        const rec = stmt.recordRow.get(backend, workspace, kind, id);
        if (!rec) throw new StoreError('not_found', `No cached ${kind} record ${id}; sync its metadata first`);
        stmt.putContent.run(backend, workspace, kind, id, content, opts.contentType ?? null,
          opts.version === undefined || opts.version === null ? null : String(opts.version), rec.version, nowIso());
        reindex(rec.rid, JSON.parse(rec.data), rec.deleted, content);
        return { cached: true };
      });
    },

    getContent(kind, id, opts = {}) {
      assertOpen();
      const { backend, workspace } = partition(opts);
      const rec = stmt.recordRow.get(backend, workspace, kind, id);
      const c = stmt.getContent.get(backend, workspace, kind, id);
      if (!c || !rec || rec.deleted) return null;
      const stale = rec.version !== null && c.record_version !== null && rec.version > c.record_version;
      return { content: c.content, contentType: c.content_type, version: c.version, fetchedAt: c.fetched_at, stale };
    },

    getCursor(stream, opts = {}) {
      assertOpen();
      requireString(stream, 'stream');
      const { backend, workspace } = partition(opts, { workspaceRequired: false });
      const s = stmt.getSync.get(backend, workspace, stream);
      if (!s) return null;
      return { cursor: s.cursor, complete: Boolean(s.complete), syncedAt: s.synced_at, lastError: s.last_error, lastErrorAt: s.last_error_at };
    },

    setCursor(stream, cursor, opts = {}) {
      assertOpen();
      requireString(stream, 'stream');
      const { backend, workspace } = partition(opts, { workspaceRequired: false });
      stmt.setCursor.run(backend, workspace, stream, cursor === null || cursor === undefined ? null : String(cursor), opts.complete ? 1 : 0, nowIso());
    },

    recordSyncError(stream, error, opts = {}) {
      assertOpen();
      requireString(stream, 'stream');
      const { backend, workspace } = partition(opts, { workspaceRequired: false });
      const message = error instanceof Error ? `${error.code ? `${error.code}: ` : ''}${error.message}` : String(error);
      stmt.setError.run(backend, workspace, stream, message, nowIso());
    },

    freshness(stream, opts = {}) {
      assertOpen();
      requireString(stream, 'stream');
      const { backend, workspace } = partition(opts, { workspaceRequired: false });
      const maxAgeMs = opts.maxAgeMs ?? freshnessMs;
      const s = stmt.getSync.get(backend, workspace, stream);
      const syncedAt = s?.synced_at ?? null;
      const ageMs = syncedAt ? Math.max(0, now() - Date.parse(syncedAt)) : null;
      return {
        stream, backend, workspace,
        syncedAt, ageMs, maxAgeMs,
        stale: ageMs === null || ageMs > maxAgeMs,
        complete: Boolean(s?.complete),
        cursor: s?.cursor ?? null,
        lastError: s?.last_error ?? null,
        lastErrorAt: s?.last_error_at ?? null,
      };
    },

    // Drop cached state for a partition so it can be re-synchronised.
    // Without workspace, resets every workspace under the backend.
    reset(opts = {}) {
      assertOpen();
      const backend = requireString(opts.backend, 'backend');
      const ws = opts.workspace;
      if (ws !== undefined) requireString(ws, 'workspace');
      const where = ws === undefined ? 'backend = ?' : 'backend = ? AND workspace_id = ?';
      const args = ws === undefined ? [backend] : [backend, ws];
      return tx(() => {
        const idx = hasFts ? `${RAW_PREFIX}fts WHERE rowid` : `${RAW_PREFIX}search WHERE rid`;
        db.prepare(`DELETE FROM ${idx} IN (SELECT rowid FROM ${RAW_PREFIX}records WHERE ${where})`).run(...args);
        const removed = db.prepare(`DELETE FROM ${RAW_PREFIX}records WHERE ${where}`).run(...args).changes;
        db.prepare(`DELETE FROM ${RAW_PREFIX}contents WHERE ${where}`).run(...args);
        db.prepare(`DELETE FROM ${RAW_PREFIX}sync WHERE ${where}`).run(...args);
        return { removed: Number(removed) };
      });
    },

    // Rebuild the local search index from cached records and contents.
    rebuildSearch() {
      assertOpen();
      return tx(() => {
        db.exec(hasFts ? `DELETE FROM ${RAW_PREFIX}fts` : `DELETE FROM ${RAW_PREFIX}search`);
        const rows = db.prepare(`SELECT r.rowid AS rid, r.data, c.content FROM ${RAW_PREFIX}records r
          LEFT JOIN ${RAW_PREFIX}contents c USING (backend, workspace_id, kind, id) WHERE r.deleted = 0`).all();
        for (const r of rows) reindex(r.rid, JSON.parse(r.data), 0, r.content);
        return { indexed: rows.length };
      });
    },

    search(text, opts = {}) {
      assertOpen();
      requireString(text, 'text');
      const limit = Math.min(Math.max(1, Math.trunc(Number(opts.limit) || 20)), maxRows);
      const filters = ['r.deleted = 0'];
      const args = [];
      if (opts.backend !== undefined) { filters.push('r.backend = ?'); args.push(requireString(opts.backend, 'backend')); }
      if (opts.workspace !== undefined) { filters.push('r.workspace_id = ?'); args.push(requireString(opts.workspace, 'workspace')); }
      if (opts.kinds !== undefined) {
        const kinds = [].concat(opts.kinds);
        for (const k of kinds) if (!KIND_VIEWS[k]) throw new StoreError('unknown_kind', `Unknown kind: ${k}`);
        filters.push(`r.kind IN (${kinds.map(() => '?').join(', ')})`);
        args.push(...kinds);
      }
      let rows;
      if (hasFts) {
        const q = ftsQuery(text);
        rows = db.prepare(`SELECT r.backend, r.workspace_id, r.kind, r.id, r.data, r.updated_at,
            snippet(${RAW_PREFIX}fts, 0, '[', ']', '…', 12) AS snippet, bm25(${RAW_PREFIX}fts) AS score
          FROM ${RAW_PREFIX}fts JOIN ${RAW_PREFIX}records r ON r.rowid = ${RAW_PREFIX}fts.rowid
          WHERE ${RAW_PREFIX}fts MATCH ? AND ${filters.join(' AND ')} ORDER BY score LIMIT ?`).all(q, ...args, limit);
      } else {
        const terms = text.split(/\s+/).filter(Boolean);
        const like = terms.map(() => `s.text LIKE ? ESCAPE '\\'`);
        const likeArgs = terms.map((t) => `%${t.replace(/[\\%_]/g, (m) => `\\${m}`)}%`);
        rows = db.prepare(`SELECT r.backend, r.workspace_id, r.kind, r.id, r.data, r.updated_at, substr(s.text, 1, 160) AS snippet, 0 AS score
          FROM ${RAW_PREFIX}search s JOIN ${RAW_PREFIX}records r ON r.rowid = s.rid
          WHERE ${like.join(' AND ')} AND ${filters.join(' AND ')} ORDER BY r.updated_at DESC LIMIT ?`).all(...likeArgs, ...args, limit);
      }
      return rows.map((r) => ({
        backend: r.backend, workspace_id: r.workspace_id, kind: r.kind, id: r.id,
        title: titleOf(JSON.parse(r.data)), snippet: r.snippet, score: r.score, updated_at: r.updated_at,
      }));
    },

    // Read-only SQL over documented views. Returns { columns, rows, truncated }.
    // In-process and unbounded in time: shared long-lived processes (the local
    // service) run agent SQL through queryDatabase() in a killable child instead.
    // opts.scope = { backend, workspace } limits every view to that partition,
    // on a dedicated connection closed after the query.
    query(sql, opts = {}) {
      assertOpen();
      if (opts.scope === undefined) return runReadOnlyQuery(openReader(), sql, opts, maxRows);
      const scope = requireScope(opts.scope);
      const conn = openReadOnlyConnection(paths.dbPath, timeout, 0, scope);
      try { return runReadOnlyQuery(conn, sql, { ...opts, scope }, maxRows); } finally { conn.close(); }
    },

    // Documented schema of every public view, or one view by name.
    schema(name) {
      const describe = (n) => ({ name: n, description: VIEWS[n].description, columns: VIEWS[n].columns.map((c) => ({ ...c })) });
      if (name === undefined) return { version: STORE_SCHEMA_VERSION, views: VIEW_NAMES.map(describe) };
      if (!VIEW_SET.has(name)) throw new StoreError('unknown_view', `Unknown view: ${name}. Views: ${VIEW_NAMES.join(', ')}`);
      return describe(name);
    },

    close() {
      if (closed) return;
      closed = true;
      try { reader?.close(); } finally { db.close(); }
    },
  };
  return store;
}

