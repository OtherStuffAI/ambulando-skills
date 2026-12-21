import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { agents } from '../core/agents.mjs';
import { ROUTINES_AGENTS_MANIFEST_DIGEST as digest } from '../core/routines-plan.mjs';

function fixture(change = '', pages = 1) {
  const workspace_id = randomUUID();
  const owner = randomUUID();
  const caller = randomUUID();
  const machine = randomUUID();
  const identity = { workspace_id, workspace_owner_npub: 'owner', app_npub: 'app' };
  const assignment = { ...identity, schema_version: 1, schema: 'ambulando.chief_of_staff.assignment',
    assigned_actor_id: caller, assigned_npub: change === 'revoked' ? null : 'caller',
    assignment_revision: 2, updated_by_actor_id: owner, updated_by_npub: 'owner' };
  if (change === 'foreign') assignment.workspace_id = randomUUID();
  const raw = JSON.stringify({ envelope_version: 1, encryption: { mode: 'none' }, payload: assignment });
  const metadata = { system_key: 'ambulando.chief_of_staff',
    chief_of_staff: { workspace_id, app_npub: 'app', schema_version: 1, kind: 'assignment' } };
  const channel = { workspace_id, id: randomUUID(), metadata, kind: 'channel' };
  const file = { workspace_id, metadata, id: randomUUID(), channel_id: channel.id,
    content_type: 'application/vnd.ambulando.chief-of-staff-assignment+json',
    created_by_actor_id: owner, updated_by_actor_id: change === 'forged' ? caller : owner,
    current_version_id: randomUUID(), object: { storage_object: { is_public: false, size_bytes: raw.length,
      sha256_hex: createHash('sha256').update(raw).digest('hex') } } };
  const members = [[owner, 'owner'], [caller, 'caller']].map(([actor_id, npub]) =>
    ({ actor: { actor_id, npub }, membership: { actor_id, workspace_id } }));
  const row = { id: randomUUID(), workspace_id, created_at: '2026-01-01', owner_id: owner,
    created_by_actor_id: owner, binding_id: machine, payload: { binding_id: machine,
      schema: 'ambulando.agent-machine.v1', offered: true, model_ids: ['codex/x'], label: 'Mac', models_reported_at: '' } };
  const writes = [];
  const client = {
    workspaceId: workspace_id, base: '/v7', appNpub: 'app', agentNpub: 'caller',
    async request(method, path, { body } = {}) {
      if (path === '/v7/tables/agent_machines/query') {
        const page = (body.after ?? 0) + 1;
        return { rows: [row, { ...row, id: randomUUID(), created_at: '2026-02-01',
          payload: { ...row.payload, offered: change !== 'disabled' } }],
          next_cursor: page < pages ? page : null };
      }
      if (method === 'POST') {
        writes.push(body);
        assert.equal(path, '/v7/batch');
        const [op] = body.ops;
        return { status: 'committed', client_mutation_id: op.key, results: [{ table: op.table,
          row: { ...op.data, id: op.key, workspace_id, created_by_actor_id: this.agentNpub === 'owner' ? owner : caller } }] };
      }
      switch (path.split('/').pop()) {
        case 'state': return { identity, workspace_id, mode: 'standard' };
        case 'capabilities': return { contract: 'app-data-v5', app_slug: 'ambulando', ready: true,
          manifest_sha256: digest, storage_manifest_sha256: change === 'upgraded' ? '7f490205ddfcfd5a486dda6809de9a965a705f5113cb68ea0e4beefcdaf8dc09' : digest,
          manifest_version: 7, storage_manifest_version: change === 'upgraded' ? 8 : 7,
          read_profile: { verified: true, version: 7 }, features: ['atomic_batch'],
          tables: ['agent_editions', 'agent_machines'].map(name => ({ name, binding: { verified: true, state: 'active' } })) };
        case 'members': return { members };
        case 'scopes': return { scopes: [{ id: randomUUID() }] };
        case 'channels': return { channels: change === 'legacy' ? [] : [channel] };
        case 'files': return { files: [file] };
        case file.id: return { file };
        case 'object':
          if (change === 'stale') file.current_version_id = randomUUID();
          return raw;
        default: throw new Error(path);
      }
    },
  };
  return { client, writes, options: { machine, model: 'codex/x', name: 'Test' } };
}

test('CoS submits only a v7 create edition for local approval', async () => {
  const { client, writes, options } = fixture();
  const result = await agents(client, options);
  assert.equal(result.owner_approval_required, true);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].ops.length, 1);
  const [op] = writes[0].ops;
  assert.equal(op.table, 'agent_editions');
  assert.equal(op.data.payload.kind, 'create');
  assert.equal(op.data.payload.machine_binding_id, options.machine);
  assert.equal(op.data.payload.model_id, 'x');
  assert.equal(op.data.payload.internet, 'off');
});

for (const change of ['legacy', 'foreign', 'stale', 'revoked', 'disabled', 'forged', 'model']) {
  test('reject ' + change, async () => {
    const { client, writes, options } = fixture(change);
    if (change === 'model') options.model = 'codex/y';
    await assert.rejects(agents(client, options), /Chief of Staff|opted in|assignment manager|Model unavailable/);
    assert.deepEqual(writes, []);
  });
}

test('owner retains access without delegated opt-in', async () => {
  const { client, options } = fixture('disabled');
  client.agentNpub = 'owner';
  assert.equal((await agents(client, options)).submitted, true);
});

test('Mac name rules reject format and control characters and count graphemes', async () => {
  const { client, options, writes } = fixture();
  for (const name of ['A\u200bB', 'A\u0007B', '😀'.repeat(81)]) {
    await assert.rejects(agents(client, { ...options, name }), /Invalid name/);
  }
  assert.deepEqual(writes, []);
  assert.equal((await agents(client, { ...options, name: '😀'.repeat(80) })).submitted, true);
});

test('machine list must finish within 50 pages before listing or submitting', async () => {
  const { client, options, writes } = fixture('', 51);
  await assert.rejects(agents(client), /Incomplete machine list/);
  await assert.rejects(agents(client, options), /Incomplete machine list/);
  assert.deepEqual(writes, []);
  const exact = fixture('', 50);
  assert.equal((await agents(exact.client, exact.options)).submitted, true);
});

test('Agents retains its v7 profile over verified v8 storage', async () => {
  const { client, options } = fixture('upgraded');
  await agents(client, options);
  assert.equal(client.manifestVersion, '7');
});
