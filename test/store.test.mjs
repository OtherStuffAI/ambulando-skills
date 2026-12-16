import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync, readdirSync } from 'node:fs';
import { tmpdir, homedir } from 'node:os';
import { join } from 'node:path';
import { openStore, storePaths, defaultRoot, assertReadOnlySql, KINDS, VIEW_NAMES, StoreError } from '../core/store.mjs';

const NPUB_A = `npub1${'q'.repeat(58)}`;
const NPUB_B = `npub1${'p'.repeat(58)}`;
const BACKEND = 'https://nstack.test';
const WS = 'ws-1';

function withStore(fn, extra = {}) {
  const root = mkdtempSync(join(tmpdir(), 'amb-store-'));
  let clock = Date.parse('2026-12-16T00:00:00Z');
  const store = openStore({ root, npub: NPUB_A, now: () => clock, ...extra });
  const tick = (ms) => { clock += ms; };
  return Promise.resolve()
    .then(() => fn({ store, root, tick }))
    .finally(() => { store.close(); rmSync(root, { recursive: true, force: true }); });
}

const code = (c) => (e) => e instanceof StoreError && e.code === c;

test('paths: default root, per-identity database, private permissions', () => withStore(({ store, root }) => {
  assert.equal(defaultRoot(), join(homedir(), '.ambulando'));
  assert.equal(store.paths.dbPath, join(root, 'identities', NPUB_A, 'state.sqlite'));
  assert.equal(statSync(store.paths.dbPath).mode & 0o777, 0o600);
  assert.equal(statSync(store.paths.identityDir).mode & 0o777, 0o700);
  for (const bad of ['../etc', 'npub1../../x', '', `npub1${'b'.repeat(58)}`, NPUB_A.slice(0, -1)]) {
    assert.throws(() => storePaths({ root, npub: bad }), code('invalid_argument'));
  }
}));

test('upsert writes partitioned records exposed through documented views', () => withStore(({ store }) => {
  const r = store.upsert('tasks', [
    { id: 't1', title: 'Write store', state: 'review', channel_id: 'c1', row_version: 1 },
    { id: 't2', title: 'Ship CLI', status: 'open', channelId: 'c1' },
  ], { backend: BACKEND, workspace: WS });
  assert.deepEqual(r, { written: 2, skipped: 0 });
  store.upsert('tasks', [{ id: 't1', title: 'Other ws', state: 'review' }], { backend: BACKEND, workspace: 'ws-2' });
  store.upsert('tasks', [{ id: 't1', title: 'Other backend', state: 'review' }], { backend: 'https://other.test', workspace: WS });

  const q = store.query("SELECT id, title, state, channel_id, row_version FROM tasks WHERE backend = ? AND workspace_id = ? ORDER BY id", { params: [BACKEND, WS] });
  assert.deepEqual(q.columns, ['id', 'title', 'state', 'channel_id', 'row_version']);
  assert.deepEqual(q.rows, [
    { id: 't1', title: 'Write store', state: 'review', channel_id: 'c1', row_version: 1 },
    { id: 't2', title: 'Ship CLI', state: 'open', channel_id: 'c1', row_version: null },
  ]);
  assert.equal(store.query("SELECT count(*) AS n FROM tasks WHERE state = 'review'").rows[0].n, 3);
  assert.equal(store.query('SELECT count(*) AS n FROM records').rows[0].n, 4);

  // Workspaces partition by their own id; rows may carry workspace_id.
  store.upsert('workspaces', [{ id: 'ws-9', name: 'Nine' }], { backend: BACKEND });
  store.upsert('channels', [{ id: 'c9', workspace_id: 'ws-9', name: 'general' }], { backend: BACKEND });
  assert.deepEqual(store.query('SELECT workspace_id, name FROM workspaces').rows, [{ workspace_id: 'ws-9', name: 'Nine' }]);
  assert.deepEqual(store.query('SELECT workspace_id, name FROM channels').rows, [{ workspace_id: 'ws-9', name: 'general' }]);

  assert.throws(() => store.upsert('tasks', [{ id: 'x' }], { workspace: WS }), code('invalid_argument'));
  assert.throws(() => store.upsert('channels', [{ id: 'x' }], { backend: BACKEND }), code('invalid_argument'));
  assert.throws(() => store.upsert('tasks', [{ title: 'no id' }], { backend: BACKEND, workspace: WS }), code('invalid_argument'));
  assert.throws(() => store.upsert('nope', [], { backend: BACKEND, workspace: WS }), code('unknown_kind'));
}));

test('identities use separate databases', async () => {
  const root = mkdtempSync(join(tmpdir(), 'amb-store-'));
  const a = openStore({ root, npub: NPUB_A });
  const b = openStore({ root, npub: NPUB_B });
  try {
    a.upsert('tasks', [{ id: 't1', title: 'A only' }], { backend: BACKEND, workspace: WS });
    assert.equal(b.query('SELECT count(*) AS n FROM tasks').rows[0].n, 0);
    assert.deepEqual(readdirSync(join(root, 'identities')).sort(), [NPUB_A, NPUB_B].sort());
  } finally { a.close(); b.close(); rmSync(root, { recursive: true, force: true }); }
});

test('concurrent sessions of one identity share state', async () => {
  const root = mkdtempSync(join(tmpdir(), 'amb-store-'));
  const s1 = openStore({ root, npub: NPUB_A });
  const s2 = openStore({ root, npub: NPUB_A });
  try {
    assert.equal(s2.query('SELECT count(*) AS n FROM messages').rows[0].n, 0);
    s1.upsert('messages', [{ id: 'm1', body: 'hello', thread_id: 'th' }], { backend: BACKEND, workspace: WS });
    assert.equal(s2.query('SELECT body FROM messages').rows[0].body, 'hello');
    assert.equal(s2.search('hello').length, 1);
  } finally { s1.close(); s2.close(); rmSync(root, { recursive: true, force: true }); }
});

test('progressive caching keeps the newest version and honours tombstones', () => withStore(({ store }) => {
  const opts = { backend: BACKEND, workspace: WS };
  store.upsert('docs', [{ id: 'd1', title: 'v2', row_version: 2 }], opts);
  assert.deepEqual(store.upsert('docs', [{ id: 'd1', title: 'v1', row_version: 1 }], opts), { written: 0, skipped: 1 });
  assert.equal(store.query('SELECT title FROM docs').rows[0].title, 'v2');
  store.upsert('docs', [{ id: 'd1', title: 'v3', row_version: 3 }], opts);
  assert.equal(store.query('SELECT title FROM docs').rows[0].title, 'v3');

  store.upsert('messages', [{ id: 'm1', body: 'new', updated_at: '2026-12-16T10:00:00Z' }], opts);
  assert.equal(store.upsert('messages', [{ id: 'm1', body: 'old', updated_at: '2026-12-16T09:00:00+00:00' }], opts).skipped, 1);
  assert.equal(store.query('SELECT body FROM messages').rows[0].body, 'new');

  store.upsert('docs', [{ id: 'd1', title: 'v3', row_version: 4, deleted: true }], opts);
  assert.equal(store.query('SELECT count(*) AS n FROM docs').rows[0].n, 0);
  assert.deepEqual(store.search('v3'), []);
}));

test('cursors advance atomically with upserts and report freshness', () => withStore(({ store, tick }) => {
  const opts = { backend: BACKEND, workspace: WS };
  assert.equal(store.getCursor('tasks', opts), null);
  const fresh0 = store.freshness('tasks', opts);
  assert.equal(fresh0.stale, true);
  assert.equal(fresh0.syncedAt, null);

  store.upsert('tasks', [{ id: 't1', title: 'x' }], { ...opts, cursor: 'c-1' });
  assert.deepEqual(store.getCursor('tasks', opts), { cursor: 'c-1', complete: false, syncedAt: '2026-12-16T00:00:00.000Z', lastError: null, lastErrorAt: null });

  tick(60_000);
  store.upsert('messages', [{ id: 'm1', body: 'b' }], { ...opts, stream: 'messages:channel:c1', cursor: 'p2', complete: true });
  assert.equal(store.getCursor('messages:channel:c1', opts).complete, true);

  // A failing row rolls back the cursor.
  assert.throws(() => store.upsert('tasks', [{ id: 't2' }, { nope: 1 }], { ...opts, cursor: 'c-2' }));
  assert.equal(store.getCursor('tasks', opts).cursor, 'c-1');
  assert.equal(store.query("SELECT count(*) AS n FROM tasks WHERE id = 't2'").rows[0].n, 0);

  let f = store.freshness('tasks', opts);
  assert.equal(f.ageMs, 60_000);
  assert.equal(f.stale, false);
  f = store.freshness('tasks', { ...opts, maxAgeMs: 30_000 });
  assert.equal(f.stale, true);

  store.recordSyncError('tasks', Object.assign(new Error('offline'), { code: 'network' }), opts);
  assert.equal(store.freshness('tasks', opts).lastError, 'network: offline');
  store.setCursor('tasks', 'c-3', opts);
  assert.equal(store.getCursor('tasks', opts).lastError, null);

  // Backend-wide streams need no workspace.
  store.setCursor('workspaces', 'w1', { backend: BACKEND });
  assert.equal(store.freshness('workspaces', { backend: BACKEND }).cursor, 'w1');
  assert.equal(store.query("SELECT cursor FROM sync_state WHERE stream = 'workspaces'").rows[0].cursor, 'w1');
}));

test('on-demand content cache, staleness and search', () => withStore(({ store }) => {
  const opts = { backend: BACKEND, workspace: WS };
  assert.throws(() => store.putContent('docs', 'd1', 'body', opts), code('not_found'));
  store.upsert('docs', [{ id: 'd1', title: 'Architecture', row_version: 1 }], opts);
  store.putContent('docs', 'd1', 'Ambulando Core owns synchronisation', { ...opts, version: 'rev-1', contentType: 'text/markdown' });
  let c = store.getContent('docs', 'd1', opts);
  assert.equal(c.content, 'Ambulando Core owns synchronisation');
  assert.equal(c.stale, false);
  assert.equal(store.search('synchronisation')[0].id, 'd1');

  // Metadata-only refresh keeps cached content searchable but marks it stale.
  store.upsert('docs', [{ id: 'd1', title: 'Architecture v2', row_version: 2 }], opts);
  c = store.getContent('docs', 'd1', opts);
  assert.equal(c.stale, true);
  assert.equal(store.search('synchronisation')[0].title, 'Architecture v2');
  assert.equal(store.query('SELECT stale, version FROM contents').rows[0].stale, 1);
  assert.equal(store.getContent('docs', 'missing', opts), null);
}));

test('search is local, filtered and safe against FTS syntax', () => withStore(({ store }) => {
  store.upsert('messages', [{ id: 'm1', body: 'Deploy the routines service', channel_id: 'c1' }], { backend: BACKEND, workspace: WS });
  store.upsert('tasks', [{ id: 't1', title: 'Routines rollout' }], { backend: BACKEND, workspace: 'ws-2' });
  assert.equal(store.search('routines').length, 2);
  assert.deepEqual(store.search('routines', { kinds: ['tasks'] }).map((r) => r.id), ['t1']);
  assert.deepEqual(store.search('routines', { workspace: WS }).map((r) => r.kind), ['messages']);
  assert.equal(store.search('deploy service').length, 1);
  assert.equal(store.search('routines', { limit: 1 }).length, 1);
  for (const evil of ['"unterminated', 'a OR', 'NEAR(', 'title:*', '-x ^y']) assert.doesNotThrow(() => store.search(evil));
  assert.throws(() => store.search('x', { kinds: ['bogus'] }), code('unknown_kind'));
  assert.equal(store.rebuildSearch().indexed, 2);
  assert.equal(store.search('routines').length, 2);
}));

test('SQL is strictly read-only over documented views', () => withStore(({ store }) => {
  store.upsert('tasks', [{ id: 't1', title: 'keep' }], { backend: BACKEND, workspace: WS });
  const refused = [
    "INSERT INTO tasks (id) VALUES ('x')",
    "UPDATE tasks SET title = 'x'",
    'DELETE FROM tasks',
    'DROP VIEW tasks',
    'CREATE TEMP TABLE t (x)',
    "ATTACH DATABASE '/tmp/x.db' AS x",
    'PRAGMA query_only = OFF',
    'VACUUM',
    "SELECT 1; DELETE FROM tasks",
    'SELECT 1; SELECT 2',
    'WITH x AS (SELECT 1) DELETE FROM tasks',
    "WITH x AS (SELECT 1) REPLACE INTO tasks (id) VALUES ('y')",
    'SELECT * FROM _amb_records',
    'SELECT * FROM "_amb_records"',
    'SELECT * FROM [_AMB_records]',
    'SELECT * FROM `_amb_sync`',
    "SELECT * FROM '_amb_contents'",
    'SELECT * FROM main._amb_records',
    'SELECT * FROM _amb_fts',
    'SELECT * FROM sqlite_master',
    'SELECT * FROM sqlite_schema',
    "SELECT * FROM pragma_table_info('tasks')",
    "SELECT load_extension('x')",
    'SELECT * FROM dbstat',
    'BEGIN',
    '/* SELECT */ DELETE FROM tasks',
  ];
  for (const sql of refused) {
    assert.throws(() => store.query(sql), (e) => e instanceof StoreError && ['read_only_violation', 'invalid_sql'].includes(e.code), sql);
  }
  assert.throws(() => store.query("SELECT 'oops"), code('invalid_sql'));
  assert.throws(() => store.query('SELECT * FROM no_such_view'), (e) => e instanceof StoreError);

  // Supported read-only shapes still work.
  assert.equal(store.query('SELECT 1 AS one -- trailing comment\n;').rows[0].one, 1);
  assert.equal(store.query("SELECT 'DELETE FROM tasks; DROP' AS s").rows[0].s, 'DELETE FROM tasks; DROP');
  assert.equal(store.query('WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 3) SELECT count(*) AS c FROM n').rows[0].c, 3);
  assert.equal(store.query("SELECT j.key FROM tasks, json_each(tasks.data) AS j WHERE j.key = 'title'").rows.length, 1);
  assert.equal(store.query("SELECT replace(title, 'k', 'K') AS t FROM tasks").rows[0].t, 'Keep');
  assert.equal(store.query('VALUES (1)').rows.length, 1);
  assert.equal(store.query("SELECT title FROM tasks").rows[0].title, 'keep');

  assert.doesNotThrow(() => assertReadOnlySql('select * from "tasks"'));
}));

test('query enforces a row limit', () => withStore(({ store }) => {
  store.upsert('messages', Array.from({ length: 5 }, (_, i) => ({ id: `m${i}`, body: `b${i}` })), { backend: BACKEND, workspace: WS });
  const q = store.query('SELECT id FROM messages', { maxRows: 3 });
  assert.equal(q.rows.length, 3);
  assert.equal(q.truncated, true);
  assert.equal(store.query('SELECT id FROM messages').truncated, false);
}, { maxRows: 100 }));

test('schema documents every view and matches the live view columns', () => withStore(({ store }) => {
  const s = store.schema();
  assert.deepEqual(s.views.map((v) => v.name), VIEW_NAMES);
  const opts = { backend: BACKEND, workspace: WS };
  for (const k of KINDS) {
    assert.ok(VIEW_NAMES.includes(k));
    store.upsert(k, [{ id: `${k}-1`, key: `${k}-1` }], opts);
  }
  store.putContent('docs', 'docs-1', 'body', opts);
  store.setCursor('docs', 'c', opts);
  for (const v of s.views) {
    assert.ok(v.description);
    // One row per view so column names are observable on runtimes without StatementSync#columns.
    const live = store.query(`SELECT * FROM "${v.name}" LIMIT 1`).columns;
    assert.deepEqual(live, v.columns.map((c) => c.name), v.name);
  }
  assert.equal(store.schema('tasks').name, 'tasks');
  assert.throws(() => store.schema('_amb_records'), code('unknown_view'));
}));

test('reset drops a partition for rebuild; close is idempotent', () => withStore(({ store }) => {
  store.upsert('tasks', [{ id: 't1', title: 'alpha' }], { backend: BACKEND, workspace: WS, cursor: 'c' });
  store.upsert('tasks', [{ id: 't2', title: 'alpha' }], { backend: BACKEND, workspace: 'ws-2' });
  assert.deepEqual(store.reset({ backend: BACKEND, workspace: WS }), { removed: 1 });
  assert.equal(store.getCursor('tasks', { backend: BACKEND, workspace: WS }), null);
  assert.deepEqual(store.search('alpha').map((r) => r.workspace_id), ['ws-2']);
  store.reset({ backend: BACKEND });
  assert.equal(store.query('SELECT count(*) AS n FROM records').rows[0].n, 0);
  store.close();
  store.close();
  assert.throws(() => store.query('SELECT 1'), code('closed'));
}));

test('record-sync envelopes, checkpoint state and response cache used by the sync engine', () => withStore(({ store }) => {
  const scope = { backend: BACKEND, workspace: WS };
  store.upsert('tasks', [
    { id: 't1', version: '3', deleted: false, workspace_id: WS, scope_id: 's1', channel_id: 'c1', row: { id: 't1', title: 'Envelope', state: 'review' }, synced_at: 'x' },
  ], scope);
  assert.deepEqual(store.query('SELECT id, scope_id, channel_id, row_version, sync_version, title, state FROM tasks').rows,
    [{ id: 't1', scope_id: 's1', channel_id: 'c1', row_version: null, sync_version: 3, title: 'Envelope', state: 'review' }]);
  assert.equal(JSON.parse(store.query('SELECT data FROM tasks').rows[0].data).title, 'Envelope');
  assert.equal(store.upsert('tasks', [{ id: 't1', version: '2', row: { id: 't1', title: 'Old' } }], scope).skipped, 1);
  store.upsert('tasks', [{ id: 't1', version: '4', deleted: true, row: null }], scope);
  assert.equal(store.query('SELECT count(*) AS n FROM tasks').rows[0].n, 0);
  assert.deepEqual(store.search('Envelope'), []);

  // Checkpoint state round-trips through upsert('sync_state') and the sync_state view.
  const state = { client_id: 'cl-1', cursor: 'cur-2', initial_cursor: 'cur-0', pending_ack: JSON.stringify({ cursor: 'cur-2', expected_revision: '7' }), generation: 1, snapshot_complete: true, checkpoint_revision: '7', status: 'ok', last_synced_at: '2026-12-16T00:00:00.000Z' };
  store.upsert('sync_state', [state], scope);
  const row = store.query(`SELECT * FROM sync_state WHERE workspace_id = '${WS}' AND backend = '${BACKEND}'`).rows[0];
  assert.equal(row.client_id, 'cl-1');
  assert.equal(row.cursor, 'cur-2');
  assert.equal(row.complete, 1);
  assert.equal(row.snapshot_complete, 1);
  assert.deepEqual(JSON.parse(row.pending_ack), { cursor: 'cur-2', expected_revision: '7' });
  assert.equal(store.getSyncState('records', scope).checkpoint_revision, '7');
  assert.equal(store.freshness('records', scope).stale, false);

  // Offline response cache keyed by `key`, workspace optional, not searchable.
  store.upsert('remote_cache', [{ key: 'GET /workspaces', path: '/workspaces', fetched_at: '2026-12-16T00:00:00Z', body: '{"unique":"zebra"}' }], { backend: BACKEND });
  assert.equal(store.query("SELECT body FROM remote_cache WHERE key = 'GET /workspaces'").rows[0].body, '{"unique":"zebra"}');
  assert.deepEqual(store.search('zebra'), []);
  assert.equal(store.query("SELECT count(*) AS n FROM records WHERE kind = 'remote_cache'").rows[0].n, 0);

  assert.throws(() => store.upsert('comments', [{ id: 'x' }], scope), code('unknown_kind'));
}));

test('restore after delete is ordered by sync version, independent of row_version', () => withStore(({ store }) => {
  const scope = { backend: BACKEND, workspace: WS };
  const env = (version, row, deleted = false) => ({ id: 't1', version: String(version), deleted, workspace_id: WS, row });
  store.upsert('tasks', [env(10, { id: 't1', title: 'Original', row_version: 7 })], scope);
  store.upsert('tasks', [env(11, null, true)], scope);
  assert.equal(store.query('SELECT count(*) AS n FROM tasks').rows[0].n, 0);

  // Restored row carries an older/equal row_version than before but a newer sync version.
  assert.deepEqual(store.upsert('tasks', [env(12, { id: 't1', title: 'Restored', row_version: 1 })], scope), { written: 1, skipped: 0 });
  assert.deepEqual(store.query('SELECT title, row_version, sync_version FROM tasks').rows, [{ title: 'Restored', row_version: 1, sync_version: 12 }]);
  assert.equal(store.search('Restored')[0].id, 't1');

  // Replayed or out-of-order older sync changes never win, whatever their row_version.
  assert.equal(store.upsert('tasks', [env(11, null, true)], scope).skipped, 1);
  assert.equal(store.upsert('tasks', [env(9, { id: 't1', title: 'Stale', row_version: 99 })], scope).skipped, 1);
  assert.equal(store.upsert('tasks', [env(12, { id: 't1', title: 'Replay', row_version: 1 })], scope).skipped, 1);
  assert.equal(store.query('SELECT title FROM tasks').rows[0].title, 'Restored');

  // A later delete still hides it.
  store.upsert('tasks', [env(13, null, true)], scope);
  assert.equal(store.query('SELECT count(*) AS n FROM tasks').rows[0].n, 0);
}));

test('opening a database from an earlier layout adds the new columns', async () => {
  const root = mkdtempSync(join(tmpdir(), 'amb-store-'));
  const { DatabaseSync } = await import('node:sqlite');
  const dir = join(root, 'identities', NPUB_A);
  const { mkdirSync } = await import('node:fs');
  mkdirSync(dir, { recursive: true });
  const old = new DatabaseSync(join(dir, 'state.sqlite'));
  old.exec(`CREATE TABLE _amb_records (backend TEXT NOT NULL, workspace_id TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL,
      data TEXT NOT NULL, version INTEGER, updated_at TEXT, synced_at TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (backend, workspace_id, kind, id));
    CREATE TABLE _amb_sync (backend TEXT NOT NULL, workspace_id TEXT NOT NULL, stream TEXT NOT NULL, cursor TEXT,
      complete INTEGER NOT NULL DEFAULT 0, synced_at TEXT, last_error TEXT, last_error_at TEXT, PRIMARY KEY (backend, workspace_id, stream)) STRICT;
    INSERT INTO _amb_records VALUES ('${BACKEND}', '${WS}', 'tasks', 'old', '{"title":"kept"}', 1, NULL, '2026-01-01T00:00:00.000Z', 0);`);
  old.close();
  const store = openStore({ root, npub: NPUB_A });
  try {
    assert.deepEqual(store.query('SELECT id, title, sync_version FROM tasks').rows, [{ id: 'old', title: 'kept', sync_version: null }]);
    store.upsert('tasks', [{ id: 'old', version: '5', row: { title: 'synced' } }], { backend: BACKEND, workspace: WS });
    assert.equal(store.query('SELECT title FROM tasks').rows[0].title, 'synced');
    store.upsert('sync_state', [{ cursor: 'c' }], { backend: BACKEND, workspace: WS });
    assert.equal(store.getSyncState('records', { backend: BACKEND, workspace: WS }).cursor, 'c');
  } finally { store.close(); rmSync(root, { recursive: true, force: true }); }
});
