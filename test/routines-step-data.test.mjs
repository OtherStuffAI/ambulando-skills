import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { generateSecret, npubEncode, publicKeyOf, signWithSecret } from '../core/identity.mjs';
import { remoteContext, validateHello } from '../core/host.mjs';

function generateIdentity() {
  const secret = generateSecret();
  const { pubkey, npub } = publicKeyOf(secret);
  return { secret, pubkey, npub };
}
const signEvent = (ev, secret) => signWithSecret(ev, secret);
import {
  applyRoutineEdit,
  buildRoutinePlan,
  canonicalJson,
  parseRoutineEdition,
  sha256Hex,
} from '../core/routines-plan.mjs';
import { validateExpectedData } from '../core/routines-plan.mjs';

test('advanced schemas reject inverted bounds', () => {
  for (const value of [
    { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 0 },
    { type: 'string', minLength: 1, maxLength: 0 },
  ]) {
    assert.throws(() => validateExpectedData({
      mode: 'advanced', schema: { type: 'object', properties: { value } },
    }, 'extract'), /cannot exceed/);
  }
});

import { runRoutinesCommand, verifyRoutinesProfile } from '../core/routines.mjs';
import { commandInventory } from '../core/router.mjs';

const WORKSPACE = '11111111-1111-4111-8111-111111111111';
const CHANNEL = '22222222-2222-4222-8222-222222222222';
const ROUTINE = '33333333-3333-4333-8333-333333333333';
const VERSION = '44444444-4444-4444-8444-444444444444';
const OCCURRENCE = '55555555-5555-4555-8555-555555555555';
const ATTEMPT = '66666666-6666-4666-8666-666666666666';
const DEVICE = '77777777-7777-4777-8777-777777777777';
const APP_NPUB = 'npub156n2df4x56n2df4x56n2df4x56n2df4x56n2df4x56n2df4x56nqgdssjq';

test('routines step-data commands are registered in router inventory', () => {
  const inv = commandInventory();
  const names = inv.map(c => c.command);
  assert.ok(names.includes('routines step-data set'));
  assert.ok(names.includes('routines step-data get'));
});

test('routines-plan validates expected_data fields/advanced modes, preserves on edit, rejects apple_on_device', () => {
  const agent = generateIdentity();
  const plan = buildRoutinePlan({
    name: 'Podcast ideas',
    summary: 'Extract and rank podcast ideas',
    device: DEVICE,
    inputs: ['transcript'],
    outputs: { ranking: 'rank_ideas.data' },
    steps: [
      {
        step_key: 'extract_ideas',
        title: 'Extract ideas',
        kind: 'agent',
        agent: agent.npub,
        prompt: 'Extract podcast ideas.',
        depends_on: [],
        permissions: [],
        inputs: { transcript: 'input.transcript' },
        expected_data: {
          version: 1,
          mode: 'fields',
          fields: [
            { key: 'ideas', label: 'Ideas', type: 'list', required: true },
            { key: 'recommendation', label: 'Recommendation', type: 'text', required: true },
            { key: 'confidence', label: 'Confidence', type: 'percentage', required: true },
            { key: 'episode_count', label: 'Episode count', type: 'number', required: true },
          ],
          validate: true,
          max_repair_attempts: 1,
        },
      },
      {
        step_key: 'rank_ideas',
        title: 'Rank ideas',
        kind: 'agent',
        agent: agent.npub,
        prompt: 'Rank the extracted ideas.',
        depends_on: ['extract_ideas'],
        permissions: [],
        inputs: { ideas: 'extract_ideas.data' },
        expected_data: {
          version: 1,
          mode: 'advanced',
          schema: {
            type: 'object',
            required: ['ranked', 'winner'],
            properties: {
              winner: { type: 'string' },
              ranked: {
                type: 'array',
                items: {
                  type: 'object',
                  required: ['title', 'score'],
                  properties: {
                    title: { type: 'string' },
                    score: { type: 'number', minimum: 0, maximum: 100 },
                  },
                },
              },
            },
          },
          validate: true,
          max_repair_attempts: 1,
        },
      },
    ],
  }, { channel: CHANNEL });

  // Round-trip canonical edition verification
  const parsed = parseRoutineEdition(plan.payload, { channel: CHANNEL, expectedDigest: plan.definitionSha256 });
  assert.equal(parsed.steps[0].expectedData.mode, 'fields');
  assert.equal(parsed.steps[0].expectedData.fields.length, 4);
  assert.equal(parsed.steps[1].expectedData.mode, 'advanced');
  assert.equal(parsed.steps[1].expectedData.schema.properties.ranked.items.type, 'object');

  // Edit preserves expected_data on untouched and edited steps
  const edited = applyRoutineEdit(parsed, { summary: 'Updated summary' });
  assert.deepEqual(edited.steps[0].expectedData, parsed.steps[0].expectedData);
  assert.deepEqual(edited.steps[1].expectedData, parsed.steps[1].expectedData);

  // Incompatible with tool-less apple_on_device
  assert.throws(() => buildRoutinePlan({
    name: 'On-device bad',
    summary: 'Cannot use CLI expected_data on apple_on_device',
    device: DEVICE,
    inputs: [],
    outputs: {},
    steps: [{
      step_key: 'step_1',
      title: 'Step 1',
      kind: 'agent',
      agent: agent.npub,
      provider: 'apple_on_device',
      prompt: 'Do work',
      depends_on: [],
      permissions: [],
      inputs: {},
      expected_data: { mode: 'fields', fields: [{ key: 'ideas', type: 'list' }], validate: true },
    }],
  }, { channel: CHANNEL }), /apple_on_device/);
});

test('host bridge accepts job_kind routine and exposes trusted routine execution context', () => {
  const agent = generateIdentity();
  const device = generateIdentity();
  const fp = createHash('sha256').update(Buffer.from(device.pubkey, 'hex')).digest('hex');
  const hello = validateHello({
    v: 1,
    ok: true,
    agent: { id: 'agent-1', npub: agent.npub },
    device: { npub: device.npub, fingerprint: fp },
    operations: ['hello', 'sign_nip98'],
    expires_at: null,
    context: {
      origin: 'https://nstack.example.test',
      workspace_id: WORKSPACE,
      app_npub: APP_NPUB,
      channel_id: CHANNEL,
      job_id: randomUUID().toLowerCase(),
      job_kind: 'routine',
      routine_id: ROUTINE,
      version_id: VERSION,
      occurrence_id: OCCURRENCE,
      step_key: 'rank_ideas',
      attempt_id: ATTEMPT,
      attempt_no: 2,
      upstream_steps: ['extract_ideas'],
      repair_only: true,
    },
  }, { socket: '/tmp/b.sock', agentNpub: agent.npub, agentPubkey: agent.pubkey });

  const ctx = remoteContext({
    config: { agentNpub: agent.npub },
    hello,
    signEvent: async ev => signEvent(ev, agent.secret),
  });
  assert.equal(ctx.job.kind, 'routine');
  assert.deepEqual(ctx.routine, {
    routineId: ROUTINE,
    versionId: VERSION,
    occurrenceId: OCCURRENCE,
    stepKey: 'rank_ideas',
    attemptId: ATTEMPT,
    attemptNo: 2,
    upstreamSteps: ['extract_ideas'],
    repairOnly: true,
  });
});

test('routines step-data set and get auto-resolve host context, enforce anti-spoofing, handle >64KiB and --out', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ambulando-step-data-'));
  try {
    const agent = generateIdentity();
    const store = new Map();
    const seenRequests = [];

    const stepData = async body => {
      seenRequests.push({ body });
      if (body.action === 'list') {
        const steps = Array.from(store, ([step_key, { data, ...meta }]) =>
          ({ step_key, ...meta, ...(body.include_data ? { data } : {}) }));
        return { steps };
      }
      if (body.action === 'read') {
        const entry = store.get(body.step_key);
        if (!entry) {
          return {
            occurrence_id: body.occurrence_id,
            step_key: body.step_key,
            found: false,
            revision: 0,
            data: null,
            data_sha256: null,
            size_bytes: 0,
            attempts: [],
          };
        }
        return {
          occurrence_id: body.occurrence_id,
          step_key: body.step_key,
          found: true,
          ...entry,
        };
      }
      if (body.action === 'write') {
        const prev = store.get(body.step_key);
        const curRev = prev ? prev.revision : 0;
        if (body.expected_revision !== curRev) {
          throw Object.assign(new Error('stale'), { code: 'step_data_conflict', status: 409, conflict: true, details: { current_revision: curRev } });
        }
        const canonical = canonicalJson(body.data);
        const entry = {
          revision: curRev + 1,
          attempt_id: body.attempt_id,
          attempt_no: 1,
          attempt_state: 'active',
          writer_npub: agent.npub,
          data: body.data,
          data_sha256: sha256Hex(canonical),
          size_bytes: Buffer.byteLength(canonical, 'utf8'),
          recorded_at: new Date().toISOString(),
        };
        store.set(body.step_key, entry);
        return {
          occurrence_id: body.occurrence_id,
          step_key: body.step_key,
          ...entry,
        };
      }
      throw new Error('unexpected operation');
    };

    const remoteCtx = {
      npub: agent.npub,
      backend: 'https://nstack.example.test',
      appNpub: APP_NPUB,
      workspace: WORKSPACE,
      channel: CHANNEL,
      signer: 'host-bridge',
      signEvent: async ev => signEvent(ev, agent.secret),
      job: { kind: 'routine' },
      stepData,
      fetch: () => assert.fail('unexpected HTTP request'),
      routine: {
        routineId: ROUTINE,
        versionId: VERSION,
        occurrenceId: OCCURRENCE,
        stepKey: 'extract_ideas',
        attemptId: ATTEMPT,
        attemptNo: 1,
        upstreamSteps: ['seed'],
        repairOnly: false,
      },
    };

    // Write >64 KiB file without specifying any routine/occurrence/step/attempt flags
    const largeData = {
      ideas: ['Last Train', 'Night Bakers'],
      recommendation: 'Last Train',
      confidence: 85,
      episode_count: 2,
      transcript_excerpt: 'p'.repeat(80_000),
    };
    const jsonFile = join(dir, 'ideas.json');
    writeFileSync(jsonFile, JSON.stringify(largeData));

    const setRes = await runRoutinesCommand(['routines', 'step-data', 'set', '--json-file', jsonFile], { remoteCtx });
    assert.equal(setRes.ok, true);
    assert.equal(setRes.revision, 1);
    assert.ok(setRes.size_bytes > 80_000);
    assert.equal(setRes.data_sha256, sha256Hex(canonicalJson(largeData)));

    const get = (...flags) => runRoutinesCommand(['routines', 'step-data', 'get', ...flags], { remoteCtx });
    for (const include of [true, false]) {
      const listed = await get('--all', ...(include ? [] : ['--no-data']));
      assert.equal(listed.ok, true);
      assert.equal(seenRequests.at(-1).body.attempt_id, ATTEMPT);
      assert.equal(seenRequests.at(-1).body.include_data, include);
      assert.deepEqual(listed.steps[0].data, include ? largeData : undefined);
    }
    const unbound = await runRoutinesCommand(['routines', 'step-data', 'get'], { remoteCtx: { ...remoteCtx, routine: null } });
    assert.equal(unbound.error.code, 'missing_context');
    assert.equal((await get('--step', 'seed')).found, false);
    const before = seenRequests.length;
    assert.equal((await get('--step', 'unrelated')).error.code, 'scope_violation');
    remoteCtx.routine.repairOnly = true;
    assert.equal((await get('--step', 'seed')).error.code, 'scope_violation');
    assert.equal((await get('--all')).error.code, 'scope_violation');
    remoteCtx.routine.repairOnly = false;
    for (const flags of [['--all', '--step', 'seed'], ['--all', '--out', 'unused'], ['--all', '--history'], ['--no-data']]) {
      assert.equal((await get(...flags)).error.code, 'invalid_argument');
    }
    for (const flags of [['--backend', 'https://other.example.test'], ['--workspace', randomUUID()], ['--app-npub', generateIdentity().npub]]) {
      assert.equal((await get('--all', ...flags)).error.code, 'scope_violation');
    }
    assert.equal(seenRequests.length, before);

    // Stale expected_revision surfaces 409 conflict
    const staleRes = await runRoutinesCommand(
      ['routines', 'step-data', 'set', '--json-data', '{"ideas":["A"]}', '--expected-revision', '0'],
      { remoteCtx },
    );
    assert.equal(staleRes.ok, false);
    assert.equal(staleRes.error.code, 'step_data_conflict');
    assert.equal(staleRes.error.status, 409);
    assert.equal(staleRes.error.conflict, true);
    assert.equal(staleRes.error.details.current_revision, 1);

    // Host bridge refuses spoofing a different step on set
    const spoofStep = await runRoutinesCommand(
      ['routines', 'step-data', 'set', '--step', 'rank_ideas', '--json-data', '{"hacked":true}'],
      { remoteCtx },
    );
    assert.equal(spoofStep.ok, false);
    assert.equal(spoofStep.error.code, 'scope_violation');

    // Get saved data and write to --out without overwrite
    const outFile = join(dir, 'readback.json');
    const getRes = await runRoutinesCommand(['routines', 'step-data', 'get', '--step', 'extract_ideas', '--out', outFile], { remoteCtx });
    assert.equal(getRes.ok, true);
    assert.equal(getRes.found, true);
    assert.equal(getRes.revision, 1);
    assert.equal(JSON.parse(readFileSync(outFile, 'utf8')).confidence, 85);

    // Second write to same --out refuses overwrite
    const overwriteRes = await runRoutinesCommand(['routines', 'step-data', 'get', '--step', 'extract_ideas', '--out', outFile], { remoteCtx });
    assert.equal(overwriteRes.ok, false);

    for (const [version, digest] of [
      ['7', '2ab2003e2a4ec6eca74598be63bf9f889925e124aa3c52f420fb3e6860a163f9'],
      ['8', '7f490205ddfcfd5a486dda6809de9a965a705f5113cb68ea0e4beefcdaf8dc09'],
      ['9', '3e9873ce354fb553d1c301665ec2d81e663a3fddb7ed1b9e2ef3022932b970b3'],
    ])
    verifyRoutinesProfile({
      contract: 'app-data-v5',
      app_slug: 'ambulando',
      ready: true,
      manifest_version: '6',
      storage_manifest_version: version,
      manifest_sha256: '687eda7ca74f4dc323fb5510400b199b7c4d39afc58ce043bd33050fa91e724c',
      storage_manifest_sha256: digest,
      read_profile: { version: '6', verified: true, selection: 'x-nstack-app-data-manifest-version' },
      features: ['atomic_batch'],
      tables: [
        'routines', 'routine_versions', 'routine_steps', 'routine_triggers',
        'routine_editions', 'routine_assignments', 'routine_decisions',
      ].map(name => ({ name, binding: { verified: true, state: 'active' } })),
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
