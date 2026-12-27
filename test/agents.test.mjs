import { RoutineNStackClient } from '../core/routines.mjs';
import { ROUTINES_SUPPORTED_STORAGE as pins } from '../core/routines-plan.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { agents } from '../core/agents.mjs';
import { readConfig } from '../core/agent-proposals.mjs';
import { readFileSync, mkdtempSync, writeFileSync, symlinkSync, chmodSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

function fixture(change = '', pages = 1, models = ['codex/x']) {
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
      schema: 'ambulando.agent-machine.v1', offered: true, model_ids: models, label: 'Mac', models_reported_at: '' } };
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
        assert.equal(path, '/v7/tables/agent_remote_events/rows/' + body.client_mutation_id);
        if (writes.length > 1 && JSON.stringify(writes[0]) !== JSON.stringify(body)) throw { status: 409 };
        return { status: 'committed', client_mutation_id: body.client_mutation_id,
          row: { ...body.data, id: body.client_mutation_id, workspace_id, created_by_actor_id: caller } };
      }
      switch (path.split('/').pop()) {
        case 'state': return { identity, workspace_id, mode: 'standard' };
        case 'capabilities': return { contract: 'app-data-v5', app_slug: 'ambulando', ready: true,
          manifest_sha256: pins[9], storage_manifest_sha256: pins[9],
          manifest_version: 9, storage_manifest_version: 9,
          read_profile: { verified: true, version: 9, selection: 'x-nstack-app-data-manifest-version' },
          tables: [change === 'old' ? 'agent_editions' : 'agent_remote_events', 'agent_machines'].map(name => ({ name, binding: { verified: true, state: 'active' } })) };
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
  const spec = { machine_binding_id: machine, name: 'Test', harness: 'codex', model_id: 'x',
    instructions: 'Research', internet: 'off', instructors: [], working_folder: '/work',
    folders: [{ path: '/work', mode: 'read_only' }] };
  return { client, owner, writes, options: { agent: randomUUID(), event: randomUUID(), spec, command: 'create' } };
}

test('proposal retry preserves mutation and agent IDs and complete config', async () => {
  const { client, options, writes } = fixture();
  const result = await agents(client, options);
  assert.equal(result.owner_approval_required, true);
  assert.deepEqual(await agents(client, options), result);
  assert.deepEqual(writes[0], writes[1]);
  assert.equal(writes[0].client_mutation_id, options.event);
  assert.deepEqual(writes[0].data.spec, options.spec);
  assert.equal(writes[0].data.previous_id, '');
  assert.equal(writes[0].data.revision_no, 1);
  await assert.rejects(agents(client, { ...options, agent: randomUUID() }), /Conflict/);
});

for (const change of ['legacy', 'foreign', 'stale', 'revoked', 'disabled', 'forged', 'model']) {
  test('reject ' + change, async () => {
    const { client, writes, options } = fixture(change);
    if (change === 'model') options.spec.model_id = 'y';
    await assert.rejects(agents(client, options), /Chief of Staff|opted in|assignment manager|Model unavailable/);
    assert.deepEqual(writes, []);
  });
}

test('owner cannot bypass CoS and old profiles cannot submit', async () => {
  const { client, options } = fixture();
  client.agentNpub = 'owner';
  await assert.rejects(agents(client, options), /Chief of Staff/);
  await assert.rejects(agents(fixture('old').client, options), /profile/);
});

test('Mac name rules reject format and control characters and count code points', async () => {
  const { client, options, writes } = fixture();
  for (const name of ['A\u200bB', 'A\u0007B', '😀'.repeat(81)]) {
    await assert.rejects(agents(client, { ...options, spec: { ...options.spec, name } }), /Invalid name/);
  }
  assert.deepEqual(writes, []);
  assert.equal((await agents(client, { ...options, spec: { ...options.spec, name: '😀'.repeat(80) } })).submitted, true);
});

test('machine list must finish within 50 pages before listing or submitting', async () => {
  const { client, options, writes } = fixture('', 51);
  await assert.rejects(agents(client), /Incomplete machine list/);
  await assert.rejects(agents(client, options), /Incomplete machine list/);
  assert.deepEqual(writes, []);
  const exact = fixture('', 50);
  assert.equal((await agents(exact.client, exact.options)).submitted, true);
});

test('revision pins exact change request and next revision', async () => {
  const { client, options, writes } = fixture();
  const previous = randomUUID();
  await agents(client, { ...options, command: 'revise', previous, revision: '2' });
  assert.equal(writes[0].data.previous_id, previous);
  assert.equal(writes[0].data.revision_no, 2);
});

test('offline approval remains approved until claim, revoke or host report', async () => {
  const { client, options, owner } = fixture();
  const request = client.request.bind(client);
  const row = { workspace_id: client.workspaceId, owner_id: owner, agent_id: options.agent,
    revision_no: 1, reason: '' };
  const first = { ...row, id: randomUUID(), action: 'propose', previous_id: '' };
  const approval = { ...row, id: randomUUID(), action: 'approve', previous_id: first.id };
  const latest = [approval];
  client.request = (method, path, opts) => path.endsWith('/query')
    ? opts.body.after ? { rows: [first] } : { rows: latest, after: 'page2', has_more: true }
    : request(method, path, opts);
  const status = () => agents(client, { command: 'status', agent: options.agent });
  assert.equal((await status()).action, 'approve');
  latest.push({ ...row, id: randomUUID(), action: 'revoke', previous_id: approval.id });
  assert.equal((await status()).action, 'revoke');
  latest.push({ ...row, id: randomUUID(), action: 'claim', previous_id: approval.id });
  await assert.rejects(status(), /chain/);
  latest.splice(1,1);
  latest.push({ ...row, id: randomUUID(), action: 'failed', reason: 'Folder denied', previous_id: latest[1].id });
  assert.equal((await status()).reason, 'Folder denied');
});

test('private file only, no parse excerpts, unknown fields or implicit permissions', async t => {
  const dir = mkdtempSync(tmpdir() + '/proposal-');
  t.after(() => rmSync(dir, { recursive: true }));
  const file = dir + '/config';
  writeFileSync(file, 'SECRET', { mode: 0o600 });
  assert.throws(() => readConfig(file), e => !e.message.includes('SECRET'));
  const { client, options, writes } = fixture();
  writeFileSync(file, JSON.stringify(options.spec));
  assert.deepEqual(readConfig(file), options.spec);
  symlinkSync(file, file + '.link');
  assert.throws(() => readConfig(file + '.link'));
  chmodSync(file, 0o644);
  assert.throws(() => readConfig(file));
  for (const patch of [{ folders: [] }, { token: 'secret' }, { instructions: '' }, { internet: undefined }]) {
    await assert.rejects(agents(client, { ...options, spec: { ...options.spec, ...patch } }), /configuration/);
  }
  assert.deepEqual(writes, []);
});

test('request changes advances the chain only with a complete new revision', async () => {
  const { client, options, owner } = fixture();
  const request = client.request.bind(client);
  const row = { workspace_id: client.workspaceId, owner_id: owner, agent_id: options.agent,
    revision_no: 1, reason: '' };
  const first = { ...row, id: randomUUID(), action: 'propose', previous_id: '' };
  const change = { ...row, id: randomUUID(), action: 'request_changes', previous_id: first.id, reason: 'Reduce access' };
  const next = { ...first, id: randomUUID(), previous_id: change.id };
  client.request = (method, path, opts) => path.endsWith('/query')
    ? { rows: [next, first, change] } : request(method, path, opts);
  const status = () => agents(client, { command: 'status', agent: options.agent });
  await assert.rejects(status(), /chain/);
  next.revision_no = 2;
  assert.equal((await status()).event_id, next.id);
});

test('server denial does not echo instructions', async () => {
  const { client, options } = fixture();
  const request = client.request.bind(client);
  client.request = (method, path, opts) => {
    if (path.includes('/rows/')) throw { status: 404, message: options.spec.instructions };
    return request(method, path, opts);
  };
  await assert.rejects(agents(client, options), { message: 'Proposal denied or unavailable' });
});

function transport(version) {
  const { client: server, options, writes } = fixture();
  const headers = [];
  const attempts = [];
  let committed;
  const client = new RoutineNStackClient({
    origin: 'https://example.test', workspaceId: server.workspaceId, appNpub: server.appNpub,
    agentNpub: server.agentNpub, authorize: async () => 'test',
    async fetchImpl(url, init) {
      const path = new URL(url).pathname.replace(client.base, server.base);
      const reader = new Headers(init.headers).get('x-nstack-app-data-manifest-version');
      if (path.startsWith(server.base)) headers.push(reader);
      const body = init.body && JSON.parse(init.body);
      if (path.endsWith('/agent_remote_events/query')) return Response.json({ rows: [committed.row] });
      const result = await server.request(init.method, path, { body });
      if (path.endsWith('/capabilities')) {
        const selected = reader ?? '1';
        Object.assign(result, {
          storage_manifest_version: version, storage_manifest_sha256: pins[version],
          manifest_version: selected, manifest_sha256: pins[selected],
          read_profile: { ...result.read_profile, version: selected },
        });
        if (!['9', '11', '12'].includes(selected)) result.tables = result.tables.filter(t => t.name === 'agent_machines');
      }
      if (path.includes('/rows/')) {
        attempts.push(init.body);
        if (!committed) {
          committed = result;
          throw new Error('lost receipt');
        }
        return Response.json({ ...committed, replayed: true });
      }
      return typeof result === 'string' ? new Response(result) : Response.json(result);
    },
  });
  return { client, options, headers, attempts, writes };
}

for (const version of ['7', '8', '9', '11', '12']) {
  test('Agents HTTP manifest selection on v' + version, async () => {
    const { client, options, headers, writes } = transport(version);
    assert.equal((await agents(client)).machines.length, 1);
    assert.deepEqual(headers, [null, version, version]);
    if (['7', '8'].includes(version)) {
      for (const command of ['create', 'revise', 'status']) {
        await assert.rejects(agents(client, { ...options, command }), /upgrade required.*v9/);
      }
      assert.deepEqual(headers.slice(3), [null, null, null]);
      assert.deepEqual(writes, []);
    }
  });
}

for (const version of ['9', '11', '12']) {
  test('v' + version + ' revise uses the selected profile', async () => {
    const { client, options, attempts } = transport(version);
    const previous = randomUUID();
    await assert.rejects(agents(client, { ...options, command: 'revise', previous, revision: '2' }), /unconfirmed/);
    assert.equal(JSON.parse(attempts[0]).data.previous_id, previous);
  });

  test('v' + version + ' lost receipt, byte-identical replay and status through App Data HTTP', async () => {
    const { client, options, headers, attempts } = transport(version);
    Object.assign(options.spec, {
      instructors: ['npub156n2df4x56n2df4x56n2df4x56n2df4x56n2df4x56n2df4x56nqgdssjq'],
      internet: '24h', instructions: 'Research 🐋',
    });
    options.spec.folders.push({ path: '/results', mode: 'read_write' });
    await assert.rejects(agents(client, options), /unconfirmed/);
    assert.equal((await agents(client, options)).replayed, true);
    assert.equal(attempts.length, 2);
    assert.equal(attempts[0], attempts[1]);
    assert.deepEqual(JSON.parse(attempts[0]).data.spec, options.spec);
    const status = await agents(client, { command: 'status', agent: options.agent });
    assert.equal(status.event_id, options.event);
    assert.equal(status.action, 'propose');
    assert.deepEqual(headers, [null, version, version, version, null, version, version, version, null, version, version]);
  });
}

test('Agents rejects changed storage or reader after discovery before writing', async () => {
  for (const patch of [{ storage_manifest_version: '8' }, { manifest_sha256: 'unknown' },
    { storage_manifest_sha256: 'unknown' }, { manifest_version: '7' }]) {
    const { client, options, writes } = fixture();
    const request = client.request.bind(client);
    client.request = async (method, path, opts) => {
      const result = await request(method, path, opts);
      return path.endsWith('/capabilities') && !opts ? { ...result, ...patch } : result;
    };
    await assert.rejects(agents(client, options), /profile/);
    assert.deepEqual(writes, []);
  }
});

test('v9 reserves default for bare Codex and Claude Code offers only', async () => {
  for (const harness of ['codex', 'claude_code', 'pi']) {
    for (const offer of [harness, harness + '/default']) {
      const { client, options, writes } = fixture('', 1, [offer]);
      Object.assign(options.spec, { harness, model_id: 'default' });
      if ((offer === harness) === (harness !== 'pi')) {
        await agents(client, options);
        assert.equal(writes[0].data.spec.model_id, 'default');
      } else {
        await assert.rejects(agents(client, options), /Model unavailable/);
        assert.equal(writes.length, 0);
      }
    }
  }
});

test('Quick Data guide discovers the reviewed reader and rejects storage drift before querying', async () => {
  const guide = readFileSync(new URL('../skills/ambulando-artefacts/references/quick-data.md', import.meta.url), 'utf8');
  const source = guide.match(/async function readShared[^]*?\n}/)[0];
  const read = Function('return ' + source)();
  for (const version of ['11', '12']) {
    let drift = false;
    let queries = 0;
    const selection = 'x-nstack-app-data-manifest-version';
    const request = async (url, { headers, method }) => {
      if (method === 'POST') {
        assert.equal(headers[selection], version);
        queries++;
        return Response.json({ has_more: false, rows: [{ container_id: 'c', artefact_id: 'f', item_key: 'k',
          id: 'row', row_version: 2, payload_json: '{}' }] });
      }
      const storage = { storage_manifest_version: version, storage_manifest_sha256: pins[version] };
      if (!headers[selection]) return Response.json(storage);
      assert.equal(headers[selection], version);
      return Response.json({ ...storage, ready: true, contract: 'app-data-v5', app_slug: 'ambulando',
        manifest_version: version, manifest_sha256: drift ? pins[9] : pins[version],
        read_profile: { verified: true, selection, version },
        tables: [{ name: 'quick_data_values', binding: { verified: true, state: 'active' } }] });
    };
    const query = () => read(request, 'https://example.test', 'w', 'a', 'c', 'f', 'k');
    assert.deepEqual(await query(), { id: 'row', version: 2, data: {} });
    drift = true;
    await assert.rejects(query(), /Unverified/);
    assert.equal(queries, 1);
  }
});
