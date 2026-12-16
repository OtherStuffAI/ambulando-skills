// Interoperability regressions found against a real (disposable) Tower: response shapes are
// Tower's own, and storage is the real Core store, not a permissive fixture.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { remote, FAMILY_KINDS, workspaceIdOf } from '../core/remote.mjs';
import { httpError } from '../core/remote-http.mjs';
import { unwrapCommandOutput } from '../core/enrol.mjs';
import { exitCodeFor } from '../core/exit-codes.mjs';
import { openStore } from '../core/store.mjs';
import { generateSecret, publicKeyOf } from '../core/identity.mjs';
import { makeSigner, startFakeNStack } from './remote-fixture.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WS = '20000000-0000-4000-8000-0000000000a1';
const CH = '10000000-0000-4000-8000-0000000000c1';
const SCOPE = '40000000-0000-4000-8000-0000000000c2';
const ACTOR = '30000000-0000-4000-8000-0000000000e1';
const PG = '/api/v4/flightdeck-pg';
const SYNC = `${PG}/workspaces/${WS}/record-sync`;

// Tower recordFamilies (tower src/services/flightdeck-record-families.ts at 395c792).
const TOWER_FAMILIES = ['scope_order', 'scope', 'channel', 'thread', 'message', 'task', 'task_comment', 'task_assignment', 'doc',
  'doc_comment', 'file', 'file_folder', 'audio_note', 'daily_note', 'personal_wapp', 'resource_view_state', 'autopilot_connection',
  'workspace_agent', 'feed_subscription', 'feed_item_state', 'context_component', 'context_reference', 'personal_pin'];

function realStore() {
  const root = mkdtempSync(join(tmpdir(), 'amb-interop-'));
  const { npub, pubkey } = publicKeyOf(generateSecret());
  const store = openStore({ root, npub });
  return { store, npub, pubkey, dispose: () => { store.close(); rmSync(root, { recursive: true, force: true }); } };
}

/** Record-sync v2 producer with Tower's page envelope (families, actors keyed by actor_id, access fields). */
function towerSync(pages) {
  const clients = new Map();
  return {
    [`POST ${SYNC}/clients/:id`]: ({ params }) => (clients.set(params.id, 0n), { body: { protocol_version: 2, client_id: params.id, initial_cursor: 'p0', checkpoint_cursor: null, checkpoint_revision: '0' } }),
    [`GET ${SYNC}/clients/:id`]: ({ params }) => ({ body: { client_id: params.id, checkpoint_revision: String(clients.get(params.id)) } }),
    [`POST ${SYNC}/clients/:id/ack`]: ({ params, body }) => {
      const next = clients.get(params.id) + 1n;
      clients.set(params.id, next);
      return { body: { client_id: params.id, checkpoint_cursor: body.cursor, checkpoint_revision: String(next) } };
    },
    [`GET ${SYNC}`]: ({ query }) => {
      const page = pages[query.cursor];
      if (typeof page === 'function') return page();
      return { body: { protocol_version: 2, client_id: query.client_id, checkpoint_revision: String(clients.get(query.client_id)),
        families: TOWER_FAMILIES, access_revision: '1', access_changes: [], catchup: null, retention_policy: 'retain_downloaded',
        personal_pin_order_version: 1, snapshot_id: 's1', partitions_complete: [], bounds: { max_rows: 500, max_bytes: 1 }, ...page } };
    },
  };
}

const change = (family, id, row) => ({ family, id, operation: 'upsert', version: '7', workspace_id: WS,
  scope_id: family === 'scope' ? id : SCOPE, channel_id: family === 'channel' ? id : CH, row: { id, workspace_id: WS, row_version: 1, ...row } });

test('FAMILY_KINDS covers every record-sync family Tower serves', () => {
  assert.deepEqual(Object.keys(FAMILY_KINDS).sort(), [...TOWER_FAMILIES].sort());
});

test('sync stores Tower pages of every family and the actor sidecar (actor_id) in the real store', async () => {
  const { store, npub, pubkey, dispose } = realStore();
  const signer = makeSigner(pubkey);
  const changes = TOWER_FAMILIES.map((family, i) => change(family, `${family}-${i}`, { title: `T ${family}`, created_by_actor_id: ACTOR }));
  changes.push(change('future_family', 'f1', {}));
  const actors = [{ actor_id: ACTOR, npub, display_name: 'Test agent', kind: 'agent' }];
  const fake = await startFakeNStack(towerSync({
    p0: { mode: 'snapshot', changes, actors, next_cursor: 'd1', has_more: false, snapshot_complete: true },
    d1: { mode: 'delta', changes: [], actors: [], next_cursor: 'd1', has_more: false, snapshot_complete: true },
  }), { pubkeyHex: pubkey });
  try {
    const result = await remote(['sync'], { npub, backend: fake.backend, workspace: WS, signEvent: signer.signEvent, store });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.status, 'current');
    assert.equal(result.changes, TOWER_FAMILIES.length);
    assert.deepEqual(result.unmapped_families, { future_family: 1 }, 'an unknown family is reported, not silently dropped');
    for (const [family, kind] of Object.entries(FAMILY_KINDS)) {
      const rows = store.query(`SELECT id FROM ${kind}`).rows;
      assert.deepEqual(rows.map((r) => r.id), [`${family}-${TOWER_FAMILIES.indexOf(family)}`], kind);
    }
    assert.deepEqual(store.query('SELECT id, npub, display_name, actor_type FROM actors').rows,
      [{ id: ACTOR, npub, display_name: 'Test agent', actor_type: 'agent' }]);
  } finally {
    await fake.close();
    dispose();
  }
});

test('sync that cannot finish is ok:false with the NStack code, and keeps downloaded rows', async () => {
  const { store, npub, pubkey, dispose } = realStore();
  const signer = makeSigner(pubkey);
  const fake = await startFakeNStack(towerSync({
    p0: { mode: 'snapshot', changes: [change('task', 'kept', { title: 'kept' })], actors: [], next_cursor: 'p1', has_more: true, snapshot_complete: false },
    p1: () => ({ status: 413, body: { error: 'record_too_large', protocol_version: 2 } }),
  }), { pubkeyHex: pubkey });
  try {
    const result = await remote(['sync'], { npub, backend: fake.backend, workspace: WS, signEvent: signer.signEvent, store });
    assert.equal(result.ok, false, JSON.stringify(result));
    assert.equal(result.status, 'error');
    assert.equal(result.error.code, 'record_too_large');
    assert.equal(result.error.sync_status, 'error');
    assert.equal(result.preserved_local_rows, true);
    assert.deepEqual(store.query('SELECT id FROM tasks').rows, [{ id: 'kept' }]);
    // A malformed actor (no actor_id) is an error, not a silent skip or a successful sync.
    const bad = await startFakeNStack(towerSync({
      p0: { mode: 'snapshot', changes: [], actors: [{ npub, display_name: 'x', kind: 'agent' }], next_cursor: 'd1', has_more: false, snapshot_complete: true },
    }), { pubkeyHex: pubkey });
    try {
      const failed = await remote(['sync'], { npub, backend: bad.backend, workspace: WS, signEvent: signer.signEvent, store });
      assert.equal(failed.ok, false);
      assert.equal(failed.error.code, 'invalid_response');
    } finally { await bad.close(); }
  } finally {
    await fake.close();
    dispose();
  }
});

test('workspaces list reads Tower summaries (identity.workspace_id) and caches them in the real store', async () => {
  const { store, npub, pubkey, dispose } = realStore();
  const signer = makeSigner(pubkey);
  const summary = { identity: { tower_service_npub: npub, workspace_service_npub: npub, workspace_owner_npub: npub, workspace_id: WS, app_npub: npub },
    label: 'CLI Acceptance', slug: 'cli', description: null, membership: { role: 'agent' }, created_at: '2026-12-16T00:00:00Z' };
  const fake = await startFakeNStack({ [`GET ${PG}/workspaces`]: () => ({ body: { identity: summary.identity, workspaces: [summary], next_cursor: null } }) }, { pubkeyHex: pubkey });
  try {
    const result = await remote(['workspaces', 'list'], { npub, backend: fake.backend, signEvent: signer.signEvent, store });
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.workspaces[0].id, WS);
    assert.equal(result.cache, undefined);
    assert.deepEqual(store.query('SELECT id, name, slug FROM workspaces').rows, [{ id: WS, name: 'CLI Acceptance', slug: 'cli' }]);
    // A failing cache never turns a successful NStack read into an error.
    const broken = { upsert: async () => { throw Object.assign(new Error('disk full'), { code: 'cache_broken' }); }, query: async () => [] };
    const again = await remote(['workspaces', 'list'], { npub, backend: fake.backend, signEvent: signer.signEvent, store: broken });
    assert.equal(again.ok, true);
    assert.equal(again.workspaces[0].id, WS);
    assert.equal(again.cache.stored, false);
    assert.equal(again.cache.code, 'cache_broken');
  } finally {
    await fake.close();
    dispose();
  }
  assert.equal(workspaceIdOf({ workspace_id: 'x' }), 'x');
  assert.equal(workspaceIdOf({ label: 'no id' }), null);
});

test('NStack error bodies keep Tower code, text and conflict detail', () => {
  // jsonError shape: {error: <message>, code, status, identity}
  const stale = httpError(409, { error: 'Doc row_version is stale', code: 'stale_row_version', status: 409, identity: {} }, '', 'u');
  assert.equal(stale.code, 'stale_row_version');
  assert.equal(stale.message, 'Doc row_version is stale');
  assert.equal(stale.conflict, true);
  assert.equal(stale.details, undefined);
  // {code, message, ...detail} shape: the document recovery conflict.
  const head = { version_id: 'v3', row_version: 3, body_sha256_hex: 'a'.repeat(64) };
  const recovery = httpError(409, { identity: {}, code: 'document_recovery_created', message: 'The submitted document body was preserved as a non-head recovery version',
    canonical_advanced: false, current_head: head, recovery: { id: 'r1' } }, '', 'u');
  assert.equal(recovery.code, 'document_recovery_created');
  assert.match(recovery.message, /preserved as a non-head recovery version/);
  assert.deepEqual(recovery.details, { canonical_advanced: false, current_head: head, recovery: { id: 'r1' } });
  // Code-only body and non-JSON body.
  assert.equal(httpError(409, { error: 'page_token_invalid' }, '', 'u').message, 'page_token_invalid');
  assert.equal(httpError(502, null, 'Bad gateway', 'u').message, 'Bad gateway');
  assert.equal(httpError(500, null, '', 'u').message, 'NStack request failed with 500');
});

test('remote 409 surfaces through remote() with message and details', async () => {
  const { pubkey } = publicKeyOf(generateSecret());
  const signer = makeSigner(pubkey);
  const TASK = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  const fake = await startFakeNStack({
    [`GET ${PG}/workspaces/${WS}/tasks/:id`]: () => ({ body: { task: { id: TASK, row_version: 1 } } }),
    [`POST ${PG}/workspaces/${WS}/tasks/:id/state`]: () => ({ status: 409, body: { error: 'Task row_version is stale', code: 'stale_row_version', status: 409, identity: {} } }),
  }, { pubkeyHex: pubkey });
  try {
    const result = await remote(['tasks', 'state', TASK, '--state', 'done', '--row-version', '1'], { npub: signer.npub, backend: fake.backend, workspace: WS, signEvent: signer.signEvent });
    assert.deepEqual({ ...result.error }, { code: 'stale_row_version', message: 'Task row_version is stale', status: 409, conflict: true });
  } finally { await fake.close(); }
});

test('devices prove/register accept the full output of the producing command', () => {
  const challenge = { nonce: 'a'.repeat(64), tower_service_npub: 'npub1x', workspace_id: WS, expires_at: null };
  assert.deepEqual(unwrapCommandOutput({ ok: true, action: 'challenge', challenge }, 'challenge'), challenge);
  assert.deepEqual(unwrapCommandOutput(challenge, 'challenge'), challenge, 'the inner object still works');
  const bundle = { action: 'register', nonce: 'b'.repeat(64) };
  assert.deepEqual(unwrapCommandOutput({ ok: true, action: 'prove', bundle, valid_for_seconds: 60 }, 'bundle'), bundle);
  assert.throws(() => unwrapCommandOutput({ ok: true, action: 'prove', bundle }, 'challenge'), /output of `devices prove`; expected the output of `devices challenge`/);
  assert.throws(() => unwrapCommandOutput({ ok: false, error: { code: 'forbidden' } }, 'bundle'), /failed command result \(forbidden\)/);
});

test('devices prove reads --challenge @file and @- (stdin) containing the challenge command output', () => {
  const dir = mkdtempSync(join(tmpdir(), 'amb-chain-'));
  try {
    const file = join(dir, 'challenge.json');
    writeFileSync(file, JSON.stringify({ ok: true, action: 'challenge', challenge: { nonce: 'not-hex', workspace_id: WS } }));
    const script = `const { enrol } = await import(${JSON.stringify(join(ROOT, 'core/enrol.mjs'))});
      try { await enrol(['prove', '--challenge', process.argv[1]], { backend: 'https://nstack.invalid', workspace: '${WS}', npub: 'x', signEvent: () => {} }); }
      catch (e) { console.log(JSON.stringify({ code: e.code, message: e.message })); }`;
    for (const [arg, input] of [[`@${file}`, ''], ['@-', JSON.stringify({ ok: true, action: 'challenge', challenge: { nonce: 'not-hex', workspace_id: WS } })]]) {
      const out = spawnSync(process.execPath, ['--input-type=module', '-e', script, arg], { input, encoding: 'utf8' });
      // Unwrapped successfully: validation now reaches the inner challenge's nonce.
      assert.deepEqual(JSON.parse(out.stdout), { code: 'invalid_challenge', message: 'challenge nonce must be 64 lowercase hex' }, out.stderr);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('exit codes: usage, refusals and outages are distinct for remote failures', () => {
  assert.equal(exitCodeFor('missing_context'), 2);
  assert.equal(exitCodeFor('invalid_argument'), 2);
  assert.equal(exitCodeFor('forbidden', 403), 77);
  assert.equal(exitCodeFor('permission_denied'), 77);
  assert.equal(exitCodeFor('network_unavailable'), 69);
  assert.equal(exitCodeFor('stale_row_version', 409), 1);
  assert.equal(exitCodeFor('host_signer_retired'), 2);
});

test('the node:sqlite ExperimentalWarning is filtered; other warnings still print', () => {
  const script = `await import(${JSON.stringify(join(ROOT, 'core/quiet-warnings.mjs'))});
    process.emitWarning('SQLite is an experimental feature and might change at any time', 'ExperimentalWarning');
    process.emitWarning('Something else is experimental', 'ExperimentalWarning');
    process.emitWarning('plain warning');`;
  const out = spawnSync(process.execPath, ['--input-type=module', '-e', script], { encoding: 'utf8' });
  assert.equal(out.status, 0, out.stderr);
  assert.doesNotMatch(out.stderr, /SQLite/);
  assert.match(out.stderr, /Something else is experimental/);
  assert.match(out.stderr, /plain warning/);
});

test('search --q follows the Tower search contract (q, scope_id, mode, limit 1-5)', async () => {
  const { pubkey } = publicKeyOf(generateSecret());
  const signer = makeSigner(pubkey);
  const fake = await startFakeNStack({
    [`GET ${PG}/workspaces/${WS}/search`]: ({ query }) => {
      const limit = Number(query.limit ?? 5);
      if (!Number.isInteger(limit) || limit < 1 || limit > 5) {
        return { status: 400, body: { error: 'Request body failed validation', code: 'validation_error', status: 400, identity: {}, details: { fields: [{ path: 'limit', code: 'invalid' }] } } };
      }
      return { body: { query: query.q, scope_id: query.scope_id ?? null, mode: query.mode ?? 'workspace', results: [{ id: 'hit' }] } };
    },
  }, { pubkeyHex: pubkey });
  const ctx = { npub: signer.npub, backend: fake.backend, workspace: WS, signEvent: signer.signEvent };
  try {
    const plain = await remote(['search', '--q', 'interop'], ctx);
    assert.equal(plain.ok, true, JSON.stringify(plain));
    assert.deepEqual(fake.requests.at(-1).query, { q: 'interop' }, 'no unsupported channel/type/limit parameters');
    const scoped = await remote(['search', '--q', 'interop', '--scope', SCOPE, '--mode', 'subtree', '--limit', '3'], ctx);
    assert.equal(scoped.ok, true);
    assert.deepEqual(fake.requests.at(-1).query, { q: 'interop', scope_id: SCOPE, mode: 'subtree', limit: '3' });
    const before = fake.requests.length;
    assert.equal((await remote(['search', '--q', 'interop', '--limit', '50'], ctx)).error.field, 'limit');
    assert.equal((await remote(['search', '--q', 'x'], ctx)).error.field, 'q');
    assert.equal(fake.requests.length, before, 'invalid searches are refused locally');
  } finally { await fake.close(); }
  // Tower validationError details are flattened, not nested twice.
  const invalid = httpError(400, { error: 'Request body failed validation', code: 'validation_error', status: 400, identity: {}, details: { fields: [{ path: 'limit' }] } }, '', 'u');
  assert.deepEqual(invalid.details, { fields: [{ path: 'limit' }] });
});
