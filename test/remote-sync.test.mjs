import { test } from 'node:test';
import assert from 'node:assert/strict';
import { remote } from '../core/remote.mjs';
import { makeSigner, makeStore, startFakeNStack } from './remote-fixture.mjs';

const WS = '20000000-0000-4000-8000-0000000000a1';
const P = `/api/v4/flightdeck-pg/workspaces/${WS}/record-sync`;
const CH = '10000000-0000-4000-8000-0000000000c1';

const change = (family, id, version, row, operation = 'upsert') => ({ family, id, operation, version: String(version), workspace_id: WS, scope_id: null, channel_id: CH, row: operation === 'delete' ? null : row });

/** Fake record-sync v2 producer following docs/contract/record-device-checkpoints-v2.md. */
function recordSyncRoutes(pages, { conflictOnce = false, failRegistration = null } = {}) {
  const state = { clients: new Map(), acks: [], retired: [], conflicted: false };
  const routes = {
    [`POST ${P}/clients/:id`]: ({ params, query, rawBody }) => {
      assert.equal(query.protocol_version, '2');
      assert.equal(rawBody, '');
      if (failRegistration) return failRegistration;
      state.clients.set(params.id, { revision: 0n });
      return { body: { protocol_version: 2, client_id: params.id, initial_cursor: 'p0', checkpoint_cursor: null, checkpoint_revision: '0' } };
    },
    [`GET ${P}/clients/:id`]: ({ params }) => ({ body: { client_id: params.id, checkpoint_revision: String(state.clients.get(params.id).revision) } }),
    [`DELETE ${P}/clients/:id`]: ({ params }) => (state.retired.push(params.id), { body: {} }),
    [`POST ${P}/clients/:id/ack`]: ({ params, body }) => {
      const client = state.clients.get(params.id);
      if (!client) return { status: 409, body: { error: 'client_not_registered', reset: { discard_authoritative: false, preserve_pending: true, preserve_downloaded: true } } };
      assert.deepEqual(Object.keys(body).sort(), ['cursor', 'expected_revision']);
      if (conflictOnce && !state.conflicted) {
        state.conflicted = true;
        client.revision += 1n; // another branch won
        return { status: 409, body: { error: 'checkpoint_conflict' } };
      }
      if (body.expected_revision !== String(client.revision)) return { status: 409, body: { error: 'checkpoint_conflict' } };
      client.revision += 1n;
      state.acks.push(body.cursor);
      return { body: { client_id: params.id, checkpoint_cursor: body.cursor, checkpoint_revision: String(client.revision) } };
    },
    [`GET ${P}`]: ({ query }) => {
      assert.equal(query.protocol_version, '2');
      const client = state.clients.get(query.client_id);
      if (!client) return { status: 409, body: { error: 'client_not_registered' } };
      const page = pages[query.cursor];
      if (!page) return { status: 409, body: { error: 'page_token_invalid' } };
      return { body: { protocol_version: 2, client_id: query.client_id, checkpoint_revision: String(client.revision), actors: [], partitions_complete: [], ...page } };
    },
  };
  return { routes, state };
}

const pages = {
  p0: { mode: 'snapshot', changes: [change('task', 't1', 10, { id: 't1', title: 'A', row_version: 1 }), change('message', 'm1', 10, { id: 'm1', body: 'hello' })], actors: [{ actor_id: 'a1', npub: 'npub1x', display_name: 'Test agent', kind: 'human' }], next_cursor: 'p1', has_more: true, snapshot_complete: false },
  p1: { mode: 'snapshot', changes: [change('channel', CH, 10, { id: CH, name: 'general' })], next_cursor: 'd1', has_more: true, snapshot_complete: true },
  d1: { mode: 'delta', changes: [change('task', 't1', 12, { id: 't1', title: 'A2', row_version: 2 }), change('message', 'm1', 13, null, 'delete')], next_cursor: 'd2', has_more: false, snapshot_complete: true },
  d2: { mode: 'delta', changes: [], next_cursor: 'd2', has_more: false, snapshot_complete: true },
};

async function setup(options) {
  const signer = makeSigner();
  const fake = recordSyncRoutes(pages, options);
  const server = await startFakeNStack(fake.routes, { pubkeyHex: signer.pubkeyHex });
  const store = makeStore();
  const ctx = { npub: signer.npub, backend: server.backend, workspace: WS, signEvent: signer.signEvent, store };
  return { server, store, ctx, fake };
}

test('snapshot then delta pages are stored before each ack and resume from the local cursor', async () => {
  const { server, store, ctx, fake } = await setup();
  try {
    const first = await remote(['sync'], ctx);
    assert.equal(first.ok, true, JSON.stringify(first));
    assert.equal(first.status, 'current');
    assert.equal(first.pages, 3);
    assert.deepEqual(fake.state.acks, ['p1', 'd1', 'd2']);
    const tasks = await store.query("SELECT id, version, row, deleted FROM tasks");
    assert.equal(tasks.length, 1);
    assert.equal(JSON.parse(tasks[0].row).title, 'A2');
    const [message] = await store.query("SELECT deleted, row FROM messages WHERE id = 'm1'");
    assert.equal(message.deleted, 1);
    assert.equal(message.row, null);
    assert.equal((await store.query('SELECT * FROM actors'))[0].display_name, 'Test agent');

    // Each ack follows the upsert that committed its cursor.
    const firstTasks = store.upserts.findIndex((u) => u.kind === 'tasks');
    const cursorP1 = store.upserts.findIndex((u) => u.kind === 'sync_state' && u.rows[0].cursor === 'p1');
    assert.ok(firstTasks >= 0 && cursorP1 > firstTasks, 'cursor is committed after its rows');

    const second = await remote(['sync'], ctx);
    assert.equal(second.pages, 1);
    const pageRequests = server.requests.filter((r) => r.method === 'GET' && r.path === P);
    assert.equal(pageRequests.at(-1).query.cursor, 'd2', 'resumes from the locally committed cursor');
    assert.equal(fake.state.clients.size, 1, 'one client per agent database and workspace');

    const status = await remote(['sync', 'status'], ctx);
    assert.equal(status.status, 'current');
    assert.equal(status.cursor, 'd2');
    assert.equal(status.pending_ack, false);
  } finally {
    await server.close();
    store.close();
  }
});

test('checkpoint conflicts replay from the local cursor without losing progress', async () => {
  const { server, store, ctx, fake } = await setup({ conflictOnce: true });
  try {
    const result = await remote(['sync'], ctx);
    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal(result.status, 'current');
    assert.ok(fake.state.acks.includes('d2'));
    assert.ok(server.requests.some((r) => r.method === 'GET' && /\/clients\/[^/]+$/.test(r.path)), 'reads checkpoint after conflict');
  } finally {
    await server.close();
    store.close();
  }
});

test('lost registrations require explicit repair, keep downloaded rows, and retire the old client', async () => {
  const { server, store, ctx, fake } = await setup();
  try {
    await remote(['sync'], ctx);
    const [oldId] = fake.state.clients.keys();
    fake.state.clients.clear(); // server reclaimed the idle registration
    const failed = await remote(['sync'], ctx);
    assert.equal(failed.status, "repair_required", JSON.stringify(failed));
    assert.equal(failed.code, 'client_not_registered');
    assert.equal(failed.preserved_local_rows, true);
    assert.equal((await store.query('SELECT * FROM tasks')).length, 1);
    assert.equal((await remote(['sync'], ctx)).status, 'repair_required');
    const repaired = await remote(['sync', '--repair'], ctx);
    assert.equal(repaired.status, 'current', JSON.stringify(repaired));
    assert.deepEqual(fake.state.retired, [oldId]);
    assert.notEqual(repaired.client_id, oldId);
  } finally {
    await server.close();
    store.close();
  }
});

test('offline sync records state without touching rows; sync needs a store', async () => {
  const { server, store, ctx } = await setup();
  await remote(['sync'], ctx);
  await server.close();
  const offline = await remote(['sync'], ctx);
  assert.equal(offline.status, 'offline');
  assert.equal((await store.query('SELECT * FROM tasks')).length, 1);
  assert.equal((await remote(['sync'], { ...ctx, store: undefined })).error.code, 'store_required');
  store.close();
});
