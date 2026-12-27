// Ambulando Routines v6 CLI tests: canonical digests, shared fixture parity, DAG validation,
// unknown-field preservation, fail-closed checks, no execution writes, standalone & managed broker round-trips.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ROUTINES_MANIFEST_DIGEST,
  ROUTINES_MANIFEST_VERSION,
  ROUTINES_REQUIRED_TABLES,
  applyRoutineEdit,
  buildRoutineBatchOps,
  buildRoutinePlan,
  canonicalJson,
  parseRoutineEdition,
  previewRoutine,
  routineMention,
} from '../core/routines-plan.mjs';
import { runRoutinesCommand, verifyRoutinesProfile } from '../core/routines.mjs';
import { generateSecret, publicKeyOf, signWithSecret, verifyEvent } from '../core/identity.mjs';

const sha256 = text => createHash('sha256').update(text, 'utf8').digest('hex');
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const FIXTURE = JSON.parse(readFileSync(join(ROOT, 'test/fixtures/routine-v6-canonical.json'), 'utf8'));

const WORKSPACE_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CHANNEL_ID = FIXTURE.channel_id;
const DEVICE_ID = FIXTURE.assigned_device_id;
const APP_NPUB = 'npub156n2df4x56n2df4x56n2df4x56n2df4x56n2df4x56n2df4x56nqgdssjq';
const ORIGIN = 'https://nstack.example.invalid';

function validCapabilities() {
  return {
    contract: 'app-data-v5',
    app_slug: 'ambulando',
    ready: true,
    manifest_version: ROUTINES_MANIFEST_VERSION,
    storage_manifest_version: ROUTINES_MANIFEST_VERSION,
    manifest_sha256: ROUTINES_MANIFEST_DIGEST,
    storage_manifest_sha256: ROUTINES_MANIFEST_DIGEST,
    read_profile: { verified: true, version: ROUTINES_MANIFEST_VERSION, selection: 'x-nstack-app-data-manifest-version' },
    features: ['atomic_batch'],
    tables: ROUTINES_REQUIRED_TABLES.map(name => ({ name, binding: { verified: true, state: 'active' } })),
  };
}

/** In-memory NStack App Data v5 server mock with strict NIP-98 & manifest v6 header checks. */
function createMockNStack({ encryptionMode = 'standard', capabilities = validCapabilities() } = {}) {
  const tables = Object.fromEntries([
    ...ROUTINES_REQUIRED_TABLES,
    'routine_runs',
    'step_results',
  ].map(name => [name, new Map()]));
  const requests = [];
  const forbiddenTablesWritten = [];
  const ledger = [];
  const ledgerRequests = [];

  const jsonResponse = (data, status = 200) => new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' },
  });

  const fetchImpl = async (urlString, init = {}) => {
    const url = new URL(urlString);
    const method = (init.method ?? 'GET').toUpperCase();
    const headers = new Headers(init.headers);
    const auth = headers.get('authorization') ?? '';
    assert.ok(auth.startsWith('Nostr '), `expected NIP-98 Authorization header on ${method} ${url.pathname}`);
    const event = JSON.parse(Buffer.from(auth.slice(6), 'base64').toString('utf8'));
    assert.equal(verifyEvent(event), true, 'NIP-98 signature must be cryptographically valid');
    assert.equal(event.kind, 27235);
    assert.ok(event.tags.some(([k, v]) => k === 'u' && v === urlString), 'NIP-98 u tag must match exact URL');
    assert.ok(event.tags.some(([k, v]) => k === 'method' && v === method), 'NIP-98 method tag must match');

    requests.push({ method, path: url.pathname, manifestHeader: headers.get('x-nstack-app-data-manifest-version') });

    if (url.pathname === `/api/v4/flightdeck-pg/workspaces/${WORKSPACE_ID}/encryption/state`) {
      return jsonResponse({ workspace_id: WORKSPACE_ID, mode: encryptionMode });
    }

    const base = `/api/v5/workspaces/${WORKSPACE_ID}/apps/${APP_NPUB}`;
    assert.ok(url.pathname.startsWith(base), `unexpected path: ${url.pathname}`);
    assert.equal(headers.get('x-nstack-app-data-manifest-version'), '6', 'App Data v5 calls must send manifest version 6');
    const suffix = url.pathname.slice(base.length);

    if (method === 'GET' && suffix === '/capabilities') {
      return jsonResponse(capabilities);
    }

    if (method === 'POST' && suffix === '/batch') {
      const body = JSON.parse(init.body);
      const results = [];
      for (const op of body.ops) {
        if (op.table === 'routine_decisions' || op.table === 'routine_assignments') {
          forbiddenTablesWritten.push(op.table);
          return jsonResponse({ code: 'approval_denied', error: 'agents cannot write approval tables' }, 403);
        }
        const store = tables[op.table];
        assert.ok(store, `unknown table ${op.table}`);
        const existing = store.get(op.key);
        if (op.kind === 'insert') {
          if (existing) return jsonResponse({ code: 'row_conflict', conflict: true }, 409);
          const row = {
            id: op.key,
            workspace_id: WORKSPACE_ID,
            container_id: op.container_id,
            row_version: '1',
            deleted_at: null,
            created_at: '2026-12-16T08:00:00.000Z',
            updated_at: '2026-12-16T08:00:00.000Z',
            ...(op.table === 'routines' ? { state: 'active', max_concurrent_runs: 1, missed_schedule: 'catch_up_once' } : {}),
            ...op.data,
          };
          store.set(op.key, row);
          results.push({ table: op.table, row });
        } else if (op.kind === 'update') {
          if (!existing || String(existing.row_version) !== String(op.expected_row_version)) {
            return jsonResponse({ code: 'row_conflict', conflict: true }, 409);
          }
          const row = {
            ...existing,
            ...op.data,
            row_version: String(BigInt(existing.row_version) + 1n),
            updated_at: '2026-12-16T08:05:00.000Z',
          };
          store.set(op.key, row);
          results.push({ table: op.table, row });
        }
      }
      return jsonResponse({ status: 'committed', client_mutation_id: body.client_mutation_id, results });
    }

    if (method === 'POST' && suffix === '/execution/admission') {
      const body = JSON.parse(init.body);
      assert.deepEqual(Object.keys(body).sort(), body.cursor ? ['action', 'channel_id', 'cursor', 'limit'] : ['action', 'channel_id', 'limit']);
      assert.equal(body.action, 'history', 'CLI may only read the execution ledger');
      ledgerRequests.push(body);
      const items = ledger.filter(item => item.admission.channel_id === body.channel_id);
      return jsonResponse({ items, next_cursor: null });
    }

    const rowMatch = /^\/tables\/([a-z_]+)\/rows\/([0-9a-f-]+)$/.exec(suffix);
    if (method === 'GET' && rowMatch) {
      const [, table, key] = rowMatch;
      const row = tables[table]?.get(key);
      if (!row) return jsonResponse({ code: 'not_found', error: 'row not found' }, 404);
      return jsonResponse({ row });
    }

    const queryMatch = /^\/tables\/([a-z_]+)\/query$/.exec(suffix);
    if (method === 'POST' && queryMatch) {
      const [, table] = queryMatch;
      const body = JSON.parse(init.body || '{}');
      let rows = [...(tables[table]?.values() ?? [])];
      for (const cond of body.where ?? []) {
        if (cond.op === 'eq') rows = rows.filter(r => r[cond.column] === cond.value);
      }
      return jsonResponse({ rows, next_cursor: null });
    }

    return jsonResponse({ code: 'not_found', error: `unhandled ${method} ${suffix}` }, 404);
  };

  return { tables, requests, forbiddenTablesWritten, fetchImpl, ledger, ledgerRequests };
}

test('shared canonical v6 fixture matches exact digests, mentions, waves, and round-trip edit', () => {
  const simple = parseRoutineEdition(FIXTURE.simple_daily_v1.payload, {
    channel: CHANNEL_ID,
    expectedDigest: FIXTURE.simple_daily_v1.definition_sha256,
  });
  assert.equal(simple.definitionSha256, FIXTURE.simple_daily_v1.definition_sha256);
  assert.equal(simple.permissionsSha256, FIXTURE.simple_daily_v1.permissions_sha256);
  assert.equal(simple.mention, FIXTURE.simple_daily_v1.mention);

  const dag = parseRoutineEdition(FIXTURE.branch_join_v1.payload, {
    channel: CHANNEL_ID,
    expectedDigest: FIXTURE.branch_join_v1.definition_sha256,
  });
  assert.equal(dag.definitionSha256, FIXTURE.branch_join_v1.definition_sha256);
  assert.equal(dag.permissionsSha256, FIXTURE.branch_join_v1.permissions_sha256);
  assert.deepEqual(previewRoutine(dag).waves, FIXTURE.branch_join_v1.waves);
  assert.deepEqual(previewRoutine(dag).branches, [{ from: 'reviewer', parallel_recipients: ['briefer', 'risk_check'] }]);
  assert.deepEqual(previewRoutine(dag).joins, [{ step_key: 'synthesis', from: ['briefer', 'risk_check'] }]);

  const edited = applyRoutineEdit(dag, {
    summary: 'Updated summary after UI or CLI edit.',
    steps: dag.steps.map(s => (s.key === 'reviewer'
      ? { ...s, prompt: 'Review activity across ~/code and highlight blocked releases.' }
      : s)),
  }, { versionId: FIXTURE.branch_join_edited_v2.payload.version_id });

  assert.equal(edited.number, 2);
  assert.equal(edited.base.version, FIXTURE.branch_join_edited_v2.supersedes_version_id);
  assert.equal(edited.definitionSha256, FIXTURE.branch_join_edited_v2.definition_sha256);
  assert.equal(edited.permissionsSha256, FIXTURE.branch_join_edited_v2.permissions_sha256);
  // Unknown fields on both the edited step and schedule must survive verbatim!
  const reviewerConfig = JSON.parse(edited.payload.steps[0].config_json);
  assert.deepEqual(reviewerConfig.x_preserved_hint, { collapsed: false, version: 1 });
  const scheduleConfig = JSON.parse(edited.payload.triggers.find(t => t.kind === 'schedule').config_json);
  assert.equal(scheduleConfig.x_preserved_schedule_tag, 'morning-window');
});

test('fail-closed validation rejects unsupported step/trigger kinds, cycles, broken refs, and tampered digests', () => {
  const baseDraft = {
    name: 'Test routine',
    summary: 'Test summary',
    device: DEVICE_ID,
    steps: [{
      step_key: 'step_a',
      title: 'Step A',
      kind: 'agent',
      agent: FIXTURE.agents.reviewer,
      prompt: 'Do work.',
      depends_on: [],
      permissions: [],
      inputs: {},
    }],
  };

  // Unsupported step kinds fail closed
  for (const badKind of ['decision', 'parallel', 'human_approval', 'shell']) {
    assert.throws(
      () => buildRoutinePlan({ ...baseDraft, steps: [{ ...baseDraft.steps[0], kind: badKind }] }, { channel: CHANNEL_ID }),
      err => err.code === 'unsupported_step_kind',
      `expected unsupported_step_kind for ${badKind}`,
    );
  }

  // Unsupported trigger kind fails closed
  assert.throws(
    () => buildRoutinePlan({ ...baseDraft, triggers: [{ trigger_key: 'hook', kind: 'webhook', config_json: '{}' }] }, { channel: CHANNEL_ID }),
    err => err.code === 'unsupported_trigger_kind',
  );

  // Dependency cycle fails closed
  assert.throws(
    () => buildRoutinePlan({
      ...baseDraft,
      steps: [
        { ...baseDraft.steps[0], step_key: 'a', depends_on: ['b'] },
        { ...baseDraft.steps[0], step_key: 'b', depends_on: ['a'] },
      ],
    }, { channel: CHANNEL_ID }),
    err => err.code === 'invalid_dependency' && Array.isArray(err.cycle),
  );

  // Broken reference: input binding references upstream step not in depends_on
  assert.throws(
    () => buildRoutinePlan({
      ...baseDraft,
      steps: [
        { ...baseDraft.steps[0], step_key: 'a', depends_on: [] },
        { ...baseDraft.steps[0], step_key: 'b', depends_on: [], inputs: { prev: 'a.result' } },
      ],
    }, { channel: CHANNEL_ID }),
    err => err.code === 'invalid_mapping' && err.missing_dependency === 'a',
  );

  // Tampered digest fails closed
  assert.throws(
    () => parseRoutineEdition(FIXTURE.branch_join_v1.payload, {
      channel: CHANNEL_ID,
      expectedDigest: '0'.repeat(64),
    }),
    err => err.code === 'digest_mismatch',
  );
});

test('offline CLI validate & preview work without network and resolve friendly Final reply inputs', async () => {
  const draftJson = JSON.stringify({
    name: 'Morning pipeline',
    summary: 'Multi-agent morning check',
    device: DEVICE_ID,
    schedule: { timezone: 'UTC', weekdays: [1, 2, 3, 4, 5], hour: 6, minute: 0 },
    steps: [
      { step_key: 'reviewer', title: 'Reviewer', kind: 'agent', agent: FIXTURE.agents.reviewer, prompt: 'Inspect repos', depends_on: [], inputs: {} },
      { step_key: 'briefer', title: 'Briefer', kind: 'agent', agent: FIXTURE.agents.briefer, prompt: 'Briefing', depends_on: ['reviewer'], inputs: { summary: 'reviewer.result' } },
      { step_key: 'risk_check', title: 'Risk check', kind: 'agent', agent: FIXTURE.agents.risk_check, prompt: 'Risks', depends_on: ['reviewer'], inputs: { summary: 'reviewer.result' } },
    ],
  });

  const validated = await runRoutinesCommand(['routines', 'validate', '--channel', CHANNEL_ID, '--draft-json', draftJson]);
  assert.equal(validated.ok, true);
  assert.equal(validated.valid, true);
  assert.deepEqual(validated.order, ['reviewer', 'briefer', 'risk_check']);
  assert.equal(validated.waves.length, 2);
  assert.equal(validated.waves[1].parallel, true);
  assert.match(validated.mention, /^@\[Morning pipeline\]\(mention:routine:[0-9a-f-]{36}\)$/);

  const previewed = await runRoutinesCommand([
    'routines', 'preview', '--channel', CHANNEL_ID, '--draft-json', draftJson,
    '--sample-replies-json', JSON.stringify({ reviewer: 'All builds green.' }),
  ]);
  assert.equal(previewed.ok, true);
  const brieferStep = previewed.steps.find(s => s.step_key === 'briefer');
  assert.equal(brieferStep.bindings[0].label, 'Reviewer → Final reply (reviewer.result)');
  assert.match(brieferStep.resolved_prompt_preview, /All builds green\./);
});

test('standalone Core round-trip: create -> show -> edit (preserving unknown fields & extra triggers) -> list -> runs without execution writes', async () => {
  const secret = generateSecret();
  const { npub } = publicKeyOf(secret);
  const mock = createMockNStack();
  const remoteCtx = {
    npub,
    backend: ORIGIN,
    workspace: WORKSPACE_ID,
    channel: CHANNEL_ID,
    appNpub: APP_NPUB,
    signEvent: async evt => signWithSecret(evt, secret),
    fetch: mock.fetchImpl,
  };

  // 1. Create multi-agent routine with unknown config_json fields and an extra api trigger
  const apiActorId = '99999999-9999-4999-8999-999999999999';
  const created = await runRoutinesCommand(['routines', 'create', '--draft-json', JSON.stringify({
    name: 'Daily repo check',
    summary: 'Reviewer checks repos, Briefer summarises.',
    device: DEVICE_ID,
    schedule: { timezone: 'UTC', weekdays: [1, 2, 3, 4, 5, 6, 7], hour: 6, minute: 0, x_ui_tz_mode: 'device' },
    triggers: [
      { trigger_key: 'manual', kind: 'manual', config_json: '{"x_manual_note":"keep"}' },
      { trigger_key: 'api', kind: 'api', config_json: JSON.stringify({ actor_id: apiActorId, x_api_tag: 'ci' }) },
    ],
    steps: [
      { step_key: 'reviewer', title: 'Reviewer', kind: 'agent', agent: FIXTURE.agents.reviewer, prompt: 'Check ~/code', depends_on: [], inputs: {}, extra_config: { x_keep_me: 42 } },
      { step_key: 'briefer', title: 'Briefer', kind: 'agent', agent: FIXTURE.agents.briefer, prompt: 'Write summary', depends_on: ['reviewer'], inputs: { review: 'reviewer.result' } },
    ],
  })], { remoteCtx });

  assert.equal(created.ok, true, JSON.stringify(created));
  assert.equal(created.state, 'proposed');
  assert.equal(created.approval_required, false);
  assert.equal(created.version_no, 1);
  assert.equal(created.mention, routineMention(created.routine_id, 'Daily repo check'));
  assert.equal(mock.tables.routine_decisions.size, 0, 'CLI must never create audit decisions');
  assert.equal(mock.forbiddenTablesWritten.length, 0);

  // Preserve a historical decision without consulting it for eligibility
  mock.tables.routine_decisions.set('dddddddd-dddd-4ddd-8ddd-dddddddddddd', {
    id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    workspace_id: WORKSPACE_ID,
    container_id: CHANNEL_ID,
    version_id: created.version_id,
    payload_sha256: created.definition_sha256,
    deleted_at: null,
  });

  // 2. Show exposes editable draft
  const shown1 = await runRoutinesCommand(['routines', 'show', created.routine_id], { remoteCtx });
  assert.equal(shown1.ok, true);
  assert.equal(shown1.approval_required, false);
  assert.equal(shown1.base.number, 1);

  // 3. Edit v1 -> v2 via convenience flags (changing prompt of reviewer and time to 06:30)
  const edited = await runRoutinesCommand([
    'routines', 'edit', created.routine_id,
    '--step-key', 'reviewer',
    '--prompt', 'Check ~/code and flag pending releases',
    '--time', '06:30',
  ], { remoteCtx });
  assert.equal(edited.ok, true, JSON.stringify(edited));
  assert.equal(edited.version_no, 2);
  assert.equal(edited.supersedes_version_id, created.version_id);
  assert.equal(edited.approval_required, false);
  assert.equal(edited.preserved_unknown_fields, true);

  // 4. Show v2: preserve unknown fields + extra api trigger!
  const shown2 = await runRoutinesCommand(['routines', 'show', created.routine_id], { remoteCtx });
  assert.equal(shown2.ok, true);
  assert.equal(shown2.approval_required, false);
  assert.equal(shown2.version.version_no, 2);
  const reviewerCfg = JSON.parse(shown2.payload.steps[0].config_json);
  assert.equal(reviewerCfg.x_keep_me, 42);
  assert.equal(reviewerCfg.prompt, 'Check ~/code and flag pending releases');
  const manualTrig = shown2.payload.triggers.find(t => t.kind === 'manual');
  assert.equal(JSON.parse(manualTrig.config_json).x_manual_note, 'keep');
  const schedTrig = shown2.payload.triggers.find(t => t.kind === 'schedule');
  assert.equal(JSON.parse(schedTrig.config_json).minute, 30);
  assert.equal(JSON.parse(schedTrig.config_json).x_ui_tz_mode, 'device');
  const apiTrig = shown2.payload.triggers.find(t => t.kind === 'api');
  assert.ok(apiTrig, 'extra api trigger must be preserved on edit');
  assert.equal(JSON.parse(apiTrig.config_json).x_api_tag, 'ci');

  // 5. Stale base check fails closed
  const stale = await runRoutinesCommand([
    'routines', 'edit', created.routine_id, '--base-number', '1', '--name', 'Stale edit',
  ], { remoteCtx });
  assert.equal(stale.ok, false);
  assert.equal(stale.error.code, 'stale_version');

  // 6. List includes native mention and latest state
  const listed = await runRoutinesCommand(['routines', 'list'], { remoteCtx });
  assert.equal(listed.ok, true);
  assert.equal(listed.count, 1);
  assert.equal(listed.routines[0].mention, created.mention);
  assert.equal(listed.routines[0].latest_version_no, 2);
  assert.equal(listed.routines[0].approval_required, false);
  assert.equal(mock.tables.routine_decisions.size, 1);
  assert.equal(mock.requests.some(r => r.path.includes('/routine_decisions/')), false);

  // 7. Seed a run + per-step results (one succeeded, one failed) and inspect via `routines runs`
  const runId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
  mock.tables.routine_runs.set(runId, {
    id: runId, workspace_id: WORKSPACE_ID, container_id: CHANNEL_ID,
    routine_id: created.routine_id, version_id: created.version_id,
    state: 'failed', queued_at: '2026-12-16T06:00:00.000Z', deleted_at: null,
  });
  mock.tables.step_results.set('f1111111-1111-4111-8111-111111111111', {
    id: 'f1111111-1111-4111-8111-111111111111', workspace_id: WORKSPACE_ID, container_id: CHANNEL_ID,
    run_id: runId, step_key: 'reviewer', attempt: 1, state: 'succeeded',
    result: 'Found 3 updated repos.', data_json: null, started_at: '2026-12-16T06:00:01Z', finished_at: '2026-12-16T06:00:12Z', deleted_at: null,
  });
  mock.tables.step_results.set('f2222222-2222-4222-8222-222222222222', {
    id: 'f2222222-2222-4222-8222-222222222222', workspace_id: WORKSPACE_ID, container_id: CHANNEL_ID,
    run_id: runId, step_key: 'briefer', attempt: 1, state: 'failed',
    result: 'Agent session timed out.', data_json: '{"error":"timeout"}', started_at: '2026-12-16T06:00:13Z', finished_at: '2026-12-16T06:02:13Z', deleted_at: null,
  });

  const runs = await runRoutinesCommand(['routines', 'runs', created.routine_id], { remoteCtx });
  assert.equal(runs.ok, true);
  assert.equal(runs.count, 1);
  assert.equal(runs.runs[0].steps.length, 2);
  assert.equal(runs.runs[0].steps.find(s => s.step_key === 'briefer').state, 'failed');
});

test('draft creation -> draft reconstruction from tables -> propose promotion round-trip', async () => {
  const secret = generateSecret();
  const { npub } = publicKeyOf(secret);
  const mock = createMockNStack();
  const remoteCtx = {
    npub, backend: ORIGIN, workspace: WORKSPACE_ID, channel: CHANNEL_ID, appNpub: APP_NPUB,
    signEvent: async evt => signWithSecret(evt, secret),
    fetch: mock.fetchImpl,
  };

  const draft = await runRoutinesCommand([
    'routines', 'create', '--draft',
    '--name', 'Simple 6am check',
    '--summary', 'Daily 6am repo review',
    '--device', DEVICE_ID,
    '--agent', FIXTURE.agents.reviewer,
    '--prompt', 'Review activity in ~/code.',
    '--time', '06:00',
    '--timezone', 'UTC',
  ], { remoteCtx });

  assert.equal(draft.ok, true, JSON.stringify(draft));
  assert.equal(draft.state, 'draft');
  assert.equal(mock.tables.routine_editions.size, 0, 'draft omits routine_editions');

  const shownDraft = await runRoutinesCommand(['routines', 'show', draft.routine_id], { remoteCtx });
  assert.equal(shownDraft.ok, true, JSON.stringify(shownDraft));
  assert.equal(shownDraft.version.state, 'draft');
  assert.equal(shownDraft.definition_sha256, draft.definition_sha256);

  const promoted = await runRoutinesCommand(['routines', 'propose', draft.routine_id], { remoteCtx });
  assert.equal(promoted.ok, true, JSON.stringify(promoted));
  assert.equal(promoted.state, 'proposed');
  assert.equal(promoted.version_no, 2);
  assert.equal(promoted.approval_required, false);
  assert.equal(mock.tables.routine_editions.size, 1, 'propose writes immutable routine_editions');
});

test('old pending edition can be edited without activating a paused schedule or reviving a deleted Routine', async () => {
  const secret = generateSecret();
  const mock = createMockNStack();
  const remoteCtx = {
    npub: publicKeyOf(secret).npub, backend: ORIGIN, workspace: WORKSPACE_ID,
    channel: CHANNEL_ID, appNpub: APP_NPUB,
    signEvent: async evt => signWithSecret(evt, secret), fetch: mock.fetchImpl,
  };
  const run = (...args) => runRoutinesCommand(['routines', ...args], { remoteCtx });
  const created = await run('create', '--name', 'Security Review', '--summary', 'Daily checks',
    '--device', DEVICE_ID, '--agent', FIXTURE.agents.reviewer, '--prompt', 'Check changes',
    '--time', '06:00', '--timezone', 'UTC');
  assert.equal(created.ok, true);
  const id = created.routine_id;
  const row = mock.tables.routines.get(id);
  assert.equal(row.state, 'paused', 'override the active manifest default');
  const pending = await run('show', id);
  assert.equal(pending.version.state, 'proposed');
  assert.equal(pending.approval_required, false);
  const edited = await run('edit', id, '--summary', 'Updated checks');
  assert.equal(edited.ok, true);
  assert.equal(mock.tables.routines.get(id).state, 'paused');
  assert.equal(mock.tables.routine_versions.get(edited.version_id).assigned_device_id, DEVICE_ID);
  assert.equal(mock.tables.routine_assignments.size, 0);
  assert.deepEqual(mock.forbiddenTablesWritten, []);

  const shown = await run('show', id);
  mock.tables.routines.get(id).state = 'archived';
  assert.equal((await run('edit', id, '--name', 'Archived')).error.code, 'stale_version');
  assert.equal((await run('propose', id)).error.code, 'stale_version');
  assert.equal((await run('show', id)).routine.state, 'archived');
  assert.equal((await run('create', '--draft-json', JSON.stringify(shown.draft))).error.code, 'stale_version');
  mock.tables.routines.get(id).deleted_at = '2026-12-17T00:00:00Z';
  assert.equal((await run('edit', id, '--name', 'Deleted')).error.code, 'not_found');
  const retry = await run('create', '--draft-json', JSON.stringify({ ...shown.draft, base: shown.base }));
  assert.equal(retry.error.code, 'stale_version');
  assert.equal(mock.tables.routine_versions.size, 2);
  assert.equal((await run('list')).count, 0);
});

test('denied Routine writes propagate the backend permission error', async () => {
  const secret = generateSecret();
  const mock = createMockNStack();
  const remoteCtx = {
    npub: publicKeyOf(secret).npub, backend: ORIGIN, workspace: WORKSPACE_ID,
    channel: CHANNEL_ID, appNpub: APP_NPUB,
    signEvent: async evt => signWithSecret(evt, secret),
    fetch: (url, init) => url.endsWith('/batch')
      ? Response.json({ code: 'forbidden' }, { status: 403 })
      : mock.fetchImpl(url, init),
  };
  const result = await runRoutinesCommand(['routines', 'create', '--name', 'Denied',
    '--summary', 'No access', '--device', DEVICE_ID, '--prompt', 'Check changes'], { remoteCtx });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'forbidden');
  assert.equal(mock.tables.routines.size, 0);
});

test('managed Autopilot broker session resolves app-data-bindings and signs NIP-98 without local keys', async () => {
  const secret = generateSecret();
  const { npub, pubkey } = publicKeyOf(secret);
  const mock = createMockNStack();
  const brokerOrigin = 'http://127.0.0.1:18799';

  const fetchImpl = async (urlString, init = {}) => {
    if (urlString.startsWith(brokerOrigin)) {
      const url = new URL(urlString);
      assert.equal(init.headers?.authorization ?? new Headers(init.headers).get('authorization'), 'Bearer cap-test-token');
      if (url.pathname === '/api/mcp/capabilities/identity') {
        return new Response(JSON.stringify({ identityType: 'agent', botNpub: npub, botPubkeyHex: pubkey, ownerNpub: npub }), { status: 200 });
      }
      if (url.pathname === '/api/mcp/capabilities/app-data-bindings') {
        return new Response(JSON.stringify({ bindings: [{ workspaceId: WORKSPACE_ID, appNpub: APP_NPUB, origin: ORIGIN }] }), { status: 200 });
      }
      if (url.pathname === '/api/mcp/capabilities/nip98') {
        const body = JSON.parse(init.body);
        const tags = [['u', body.url], ['method', body.method]];
        if (body.bodyHash) tags.push(['payload', body.bodyHash]);
        const event = signWithSecret({ kind: 27235, created_at: Math.floor(Date.now() / 1000), tags, content: '' }, secret);
        return new Response(JSON.stringify({ token: `Nostr ${Buffer.from(JSON.stringify(event)).toString('base64')}` }), { status: 200 });
      }
      return new Response(JSON.stringify({ error: 'not found' }), { status: 404 });
    }
    return mock.fetchImpl(urlString, init);
  };

  const env = {
    WINGMAN_CAPABILITY: 'cap-test-token',
    SESSION_ID: 'sess-managed-1',
    WINGMAN_BROKER_URL: brokerOrigin,
    WINGMAN_URL: brokerOrigin,
  };

  const created = await runRoutinesCommand([
    'routines', 'create',
    '--channel', CHANNEL_ID,
    '--name', 'Managed session routine',
    '--summary', 'Created through Autopilot capability broker',
    '--device', DEVICE_ID,
    '--prompt', 'Summarise daily changes.',
    '--time', '06:00',
    '--timezone', 'UTC',
  ], { env, fetchImpl });

  assert.equal(created.ok, true, JSON.stringify(created));
  assert.equal(created.state, 'proposed');
  assert.equal(created.mention, routineMention(created.routine_id, 'Managed session routine'));
  assert.equal(created.approval_required, false);
  // Agent defaulted to broker botNpub
  const edition = mock.tables.routine_editions.get(created.version_id).payload;
  assert.equal(JSON.parse(edition.steps[0].config_json).agent, npub);
});

test('non-standard E1 workspace and mismatched manifest v6 digest fail closed', async () => {
  const secret = generateSecret();
  const { npub } = publicKeyOf(secret);

  const e1Mock = createMockNStack({ encryptionMode: 'e1' });
  const e1Res = await runRoutinesCommand(['routines', 'list'], {
    remoteCtx: { npub, backend: ORIGIN, workspace: WORKSPACE_ID, channel: CHANNEL_ID, appNpub: APP_NPUB, signEvent: async e => signWithSecret(e, secret), fetch: e1Mock.fetchImpl },
  });
  assert.equal(e1Res.ok, false);
  assert.equal(e1Res.error.code, 'unsupported_authority');

  assert.throws(() => verifyRoutinesProfile({ ...validCapabilities(), manifest_sha256: '0'.repeat(64) }), err => err.code === 'profile_unavailable');
  assert.throws(() => verifyRoutinesProfile({ ...validCapabilities(), features: ['channel_approval_v1'] }), err => err.code === 'profile_unavailable');
});

test('validate and preview of a canonical edition payload keep ids, outputs and the shared digest', async () => {
  const payload = { ...FIXTURE.branch_join_v1.payload };
  const validated = await runRoutinesCommand(
    ['routines', 'validate', '--draft-json', JSON.stringify(payload), '--channel', CHANNEL_ID],
    { env: {} },
  );
  assert.equal(validated.ok, true, JSON.stringify(validated.error));
  assert.equal(validated.routine_id, payload.routine_id);
  assert.equal(validated.version_id, payload.version_id);
  assert.equal(validated.definition_sha256, FIXTURE.branch_join_v1.definition_sha256);
  assert.equal(validated.payload.outputs_json, payload.outputs_json);

  const previewed = await runRoutinesCommand(
    ['routines', 'preview', '--draft-json', JSON.stringify(payload), '--channel', CHANNEL_ID],
    { env: {} },
  );
  assert.equal(previewed.ok, true, JSON.stringify(previewed.error));
  assert.deepEqual(previewed.waves, FIXTURE.branch_join_v1.waves);

  const routed = await runRoutinesCommand(
    ['routines', 'validate', '--draft-json', JSON.stringify({ ...payload, channel_id: CHANNEL_ID })],
    { env: {} },
  );
  assert.equal(routed.ok, true, JSON.stringify(routed.error));
  assert.equal(routed.definition_sha256, FIXTURE.branch_join_v1.definition_sha256);

  // A tampered canonical payload must not silently pass under its claimed identity.
  const tampered = { ...payload, outputs_json: '{"final_briefing":"briefer.result"}' };
  const ok = await runRoutinesCommand(
    ['routines', 'validate', '--draft-json', JSON.stringify(tampered), '--channel', CHANNEL_ID],
    { env: {} },
  );
  assert.equal(ok.ok, true);
  assert.notEqual(ok.definition_sha256, FIXTURE.branch_join_v1.definition_sha256);
  assert.equal(ok.payload.outputs_json, tampered.outputs_json);
});

test('drafts may use canonical inputs_json/outputs_json strings but not conflicting duplicates', () => {
  const base = FIXTURE.branch_join_v1.payload;
  const draft = { ...base };
  delete draft.routine_id; delete draft.version_id; delete draft.version_no;
  const plan = buildRoutinePlan(draft, { channel: CHANNEL_ID });
  assert.equal(plan.payload.outputs_json, base.outputs_json);
  assert.throws(
    () => buildRoutinePlan({ ...draft, outputs: { other: 'synthesis.result' } }, { channel: CHANNEL_ID }),
    err => err.code === 'invalid_definition',
  );
  assert.throws(
    () => buildRoutinePlan({ ...draft, outputs_json: '{not json' }, { channel: CHANNEL_ID }),
    err => err.code === 'invalid_definition',
  );
});

test('create refuses an existing edition payload instead of minting a duplicate routine', async () => {
  const mock = createMockNStack();
  const secret = generateSecret();
  const remoteCtx = {
    npub: publicKeyOf(secret).npub, backend: ORIGIN, workspace: WORKSPACE_ID, channel: CHANNEL_ID,
    appNpub: APP_NPUB, signEvent: async evt => signWithSecret(evt, secret), fetch: mock.fetchImpl,
  };
  const result = await runRoutinesCommand(
    ['routines', 'create', '--draft-json', JSON.stringify(FIXTURE.branch_join_v1.payload)],
    { remoteCtx },
  );
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'invalid_argument');
  assert.match(result.error.message, /routines edit 33333333-3333-4333-8333-333333333333/);
  assert.equal(mock.tables.routines.size, 0);
});

test('runs reports ledger outcomes with per-step results and errors, and rejects tampered results', async () => {
  const mock = createMockNStack();
  const secret = generateSecret();
  const remoteCtx = {
    npub: publicKeyOf(secret).npub, backend: ORIGIN, workspace: WORKSPACE_ID, channel: CHANNEL_ID,
    appNpub: APP_NPUB, signEvent: async evt => signWithSecret(evt, secret), fetch: mock.fetchImpl,
  };
  const created = await runRoutinesCommand(['routines', 'create', '--draft-json', JSON.stringify({
    name: 'Ledger check', summary: 'Two parallel agents.', device: DEVICE_ID,
    steps: [
      { step_key: 'reviewer', title: 'Reviewer', kind: 'agent', agent: FIXTURE.agents.reviewer, prompt: 'Review', depends_on: [], inputs: {} },
      { step_key: 'briefer', title: 'Briefer', kind: 'agent', agent: FIXTURE.agents.briefer, prompt: 'Brief', depends_on: ['reviewer'], inputs: { review: 'reviewer.result' } },
    ],
  })], { remoteCtx });
  assert.equal(created.ok, true, JSON.stringify(created));

  const result = {
    state: 'failed', error: 'Briefer is not running on this Mac', error_code: 'agent_unavailable', failed_step: 'briefer',
    steps: {
      reviewer: { state: 'succeeded', result: '3 repositories changed',
        step_data: { stored_in_nstack: true }, data_omitted: true, repair_attempted: false, validation_errors: [] },
      briefer: { state: 'failed', error: 'Briefer is not running on this Mac', error_code: 'agent_unavailable' },
    },
  };
  const occurrence = 'abababab-abab-4bab-8bab-abababababab';
  const admission = {
    occurrence_id: occurrence, workspace_id: WORKSPACE_ID, app_npub: APP_NPUB, channel_id: CHANNEL_ID,
    subject_id: created.routine_id, version_id: created.version_id, trigger_key: 'manual', kind: 'manual',
    recorded_at: '2026-12-16T06:00:00.000Z',
  };
  mock.ledger.push(
    { admission, claim_id: 'cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd', completion: 'efefefef-efef-4fef-8fef-efefefefefef',
      intent: { action: 'complete', occurrence_id: occurrence, result_sha256: sha256(canonicalJson(result)) }, result },
    { admission: { ...admission, occurrence_id: 'aaaaaaaa-0000-4000-8000-000000000009', subject_id: '12121212-1212-4212-8212-121212121212' },
      claim_id: null, completion: null, intent: null, result: null },
  );

  const runs = await runRoutinesCommand(['routines', 'runs', created.routine_id], { remoteCtx });
  assert.equal(runs.ok, true, JSON.stringify(runs));
  assert.equal(runs.ledger.available, true);
  assert.equal(runs.ledger.count, 1, 'other routines in the channel are filtered out');
  const [entry] = runs.ledger.entries;
  assert.equal(entry.occurrence_id, occurrence);
  assert.equal(entry.trigger_kind, 'manual');
  assert.equal(entry.outcome.state, 'failed');
  assert.equal(entry.outcome.failed_step, 'briefer');
  for (const field of ['step_data', 'data_omitted', 'repair_attempted', 'validation_errors']) {
    assert.deepEqual(entry.outcome.steps[0][field], result.steps.reviewer[field]);
  }
  assert.deepEqual(entry.outcome.steps.map(s => [s.step_key, s.state, s.error_code]),
    [['reviewer', 'succeeded', null], ['briefer', 'failed', 'agent_unavailable']]);
  assert.equal(mock.ledgerRequests[0].channel_id, CHANNEL_ID);

  // A result that no longer matches its signed completion digest is reported, not shown as history.
  mock.ledger[0].result = { ...result, state: 'succeeded' };
  const tampered = await runRoutinesCommand(['routines', 'runs', created.routine_id], { remoteCtx });
  assert.equal(tampered.ok, true);
  assert.equal(tampered.ledger.available, false);
  assert.equal(tampered.ledger.error.code, 'invalid_history');
  assert.equal(tampered.ledger.entries.length, 0);
  assert.equal(mock.tables.routine_decisions.size, 0);
});

for (const [version, digest] of Object.entries({
  '11': 'ccc7be8e9782ec933a4e047f4276626a487ac36366bdb63eec60b44a1e974597',
  '12': '5ff384cad77cb3b36f48e786c79576457493bc6c93c8e97f73e742b4abac41eb',
})) {
  test('Routines retains verified v6 reader on storage v' + version, () => {
    const caps = { ...validCapabilities(), storage_manifest_version: version, storage_manifest_sha256: digest };
    verifyRoutinesProfile(caps);
    assert.throws(() => verifyRoutinesProfile({ ...caps, storage_manifest_sha256: ROUTINES_MANIFEST_DIGEST }));
    assert.throws(() => verifyRoutinesProfile({ ...caps, manifest_version: version }));
  });
}
