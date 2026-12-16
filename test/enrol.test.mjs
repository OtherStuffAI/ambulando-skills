import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { generateSecret, publicKeyOf, signWithSecret, verifyEvent } from '../core/identity.mjs';
import { agentDevicesBase, enrol, parseEnrolArgs, proofContent, proofStatement } from '../core/enrol.mjs';

const WS = '20000000-0000-4000-8000-0000000000a1';
const BACKEND = 'https://tower.example.invalid/base/';
const BASE = `https://tower.example.invalid/base/api/v4/flightdeck-pg/workspaces/${WS}/agent-devices`;
const NOW = 1_800_000_000;
const NONCE = 'ab'.repeat(32);

function identity() {
  const secret = generateSecret();
  return { ...publicKeyOf(secret), sign: async event => signWithSecret(event, secret) };
}
const owner = identity(), agent = identity(), dev = identity(), service = identity(), stranger = identity();
const sha = text => createHash('sha256').update(text).digest('hex');

/** Fake Tower: verifies NIP-98 (u, method, payload, signer) and records calls; reply(call) supplies the response. */
function tower(reply) {
  const calls = [];
  const request = async ({ method, url, headers, body }) => {
    const event = JSON.parse(Buffer.from(headers.authorization.replace(/^Nostr /, ''), 'base64').toString());
    assert.ok(verifyEvent(event), 'NIP-98 signature verifies');
    assert.equal(event.kind, 27235);
    assert.deepEqual(event.tags.slice(0, 2), [['u', url], ['method', method]]);
    if (body !== undefined) assert.deepEqual(event.tags[2], ['payload', sha(body)]);
    else assert.equal(event.tags.length, 2);
    const call = { method, url, signer: event.pubkey, body: body === undefined ? undefined : JSON.parse(body) };
    calls.push(call);
    return reply(call);
  };
  return { calls, request };
}

const ctxFor = (who, request, extra = {}) => ({
  npub: who.npub, backend: BACKEND, workspace: WS, signEvent: who.sign,
  deviceNpub: dev.npub, signDeviceEvent: dev.sign, request, now: () => NOW, ...extra,
});
const challenge = { nonce: NONCE, expires_at: new Date((NOW + 120) * 1000).toISOString(), tower_service_npub: service.npub, workspace_id: WS };
const record = (over = {}) => ({ id: 'reg-2', workspace_id: WS, agent_npub: agent.npub, device_npub: dev.npub, device_name: 'Mac mini', status: 'active', ...over });

test('agentDevicesBase validates transport and workspace', () => {
  assert.equal(agentDevicesBase(BACKEND, WS), BASE);
  assert.equal(agentDevicesBase('http://127.0.0.1:8080', WS), `http://127.0.0.1:8080/api/v4/flightdeck-pg/workspaces/${WS}/agent-devices`);
  for (const bad of ['http://tower.example.invalid', 'https://u:p@tower.example.invalid', 'https://tower.example.invalid/?x=1', 'ftp://x', 'nope']) {
    assert.throws(() => agentDevicesBase(bad, WS), { code: 'invalid_transport' }, bad);
  }
  assert.throws(() => agentDevicesBase(BACKEND, '../x'), { code: 'invalid_argument' });
});

test('parseEnrolArgs handles positional id, flags and errors', () => {
  assert.deepEqual(parseEnrolArgs(['revoke', 'reg-1', '--json']), { action: 'revoke', registration_id: 'reg-1' });
  assert.deepEqual(parseEnrolArgs(['list', '--agent', agent.npub, '--include-revoked']), { action: 'list', agent_npub: agent.npub, include_revoked: true });
  assert.throws(() => parseEnrolArgs(['list', '--bogus']), { code: 'invalid_argument' });
  assert.throws(() => parseEnrolArgs(['prove', '--device-name']), { code: 'invalid_argument' });
  assert.throws(() => parseEnrolArgs(['revoke', 'a', 'b']), { code: 'invalid_argument' });
});

test('statement matches the NStack contract order', () => {
  const fields = { role: 'agent', tower_service_npub: 's', workspace_id: 'w', action: 'register', agent_npub: 'a', device_npub: 'd', device_name: 'n', nonce: 'x' };
  assert.deepEqual(proofStatement(fields), ['nstack.agent-device.v1', 'agent', 's', 'w', 'register', 'a', 'd', 'n', 'x', null]);
  assert.equal(proofContent(fields), sha(JSON.stringify(proofStatement(fields))));
});

test('full owner-approved register flow: challenge, prove, register', async () => {
  const t = tower(call => {
    if (call.url.endsWith('/challenge')) return { status: 201, body: challenge };
    return { status: 201, json: { agent_device: record() } };
  });
  const got = await enrol(['challenge'], ctxFor(owner, t.request));
  assert.deepEqual(got.challenge, challenge);
  assert.equal(t.calls[0].signer, owner.pubkey);
  assert.deepEqual(t.calls[0].body, {});

  const { bundle } = await enrol({ action: 'prove', challenge: JSON.stringify(got.challenge), device_name: 'Mac mini' }, ctxFor(agent, null));
  assert.equal(bundle.agent_proof.pubkey, agent.pubkey);
  assert.equal(bundle.device_proof.pubkey, dev.pubkey);
  assert.equal(bundle.agent_proof.kind, 27236);
  assert.deepEqual(bundle.agent_proof.tags, []);
  assert.equal(bundle.device_proof.content, proofContent({ ...bundle, role: 'device' }));

  const dir = mkdtempSync(join(tmpdir(), 'enrol-test-'));
  try {
    writeFileSync(join(dir, 'bundle.json'), JSON.stringify(bundle));
    const result = await enrol(['register', '--bundle', `@${join(dir, 'bundle.json')}`], ctxFor(owner, t.request));
    assert.equal(result.agent_device.device_npub, dev.npub);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  const sent = t.calls[1];
  assert.equal(sent.url, BASE);
  assert.equal(sent.signer, owner.pubkey, 'owner authorises, not agent or device');
  assert.deepEqual(Object.keys(sent.body).sort(), ['action', 'agent_npub', 'agent_proof', 'device_name', 'device_npub', 'device_proof', 'nonce']);
  assert.equal(sent.body.action, 'register');
});

test('transfer binds previous registration and returns previous record', async () => {
  const { bundle } = await enrol({ action: 'prove', challenge, device_name: 'Air', registration_id: 'reg-1' }, ctxFor(agent, null));
  assert.equal(bundle.action, 'transfer');
  assert.equal(bundle.previous_registration_id, 'reg-1');
  const t = tower(() => ({ status: 201, body: { agent_device: record({ device_name: 'Air' }), previous: record({ id: 'reg-1', status: 'revoked', revoke_reason: 'transferred' }) } }));
  const result = await enrol({ action: 'transfer', bundle }, ctxFor(owner, t.request));
  assert.equal(t.calls[0].url, `${BASE}/reg-1/transfer`);
  assert.equal(t.calls[0].body.action, undefined);
  assert.equal(result.previous.revoke_reason, 'transferred');
  await assert.rejects(enrol({ action: 'register', bundle }, ctxFor(owner, t.request)), { code: 'invalid_bundle' });
});

test('submit rejects tampered, stale, swapped or foreign bundles before sending', async () => {
  const { bundle } = await enrol({ action: 'prove', challenge, device_name: 'Mac mini' }, ctxFor(agent, null));
  const t = tower(() => assert.fail('must not send'));
  const ctx = ctxFor(owner, t.request);
  await assert.rejects(enrol({ action: 'register', bundle: { ...bundle, device_name: 'Other' } }, ctx), { code: 'invalid_proof' });
  await assert.rejects(enrol({ action: 'register', bundle: { ...bundle, agent_proof: bundle.device_proof } }, ctx), { code: 'invalid_proof' });
  await assert.rejects(enrol({ action: 'register', bundle: { ...bundle, agent_npub: stranger.npub } }, ctx), { code: 'invalid_proof' });
  await assert.rejects(enrol({ action: 'register', bundle: { ...bundle, agent_proof: { ...bundle.agent_proof, sig: '00'.repeat(64) } } }, ctx), { code: 'invalid_proof' });
  await assert.rejects(enrol({ action: 'register', bundle }, { ...ctx, now: () => NOW + 61 }), { code: 'proof_stale' });
  await assert.rejects(enrol({ action: 'register', bundle: { ...bundle, workspace_id: '00000000-0000-0000-0000-000000000000' } }, ctx), { code: 'invalid_challenge' });
  assert.equal(t.calls.length, 0);
});

test('prove refuses expired challenge, same agent/device key and bad signers', async () => {
  await assert.rejects(enrol({ action: 'prove', challenge, device_name: 'x' }, ctxFor(agent, null, { now: () => NOW + 121 })), { code: 'challenge_expired' });
  await assert.rejects(enrol({ action: 'prove', challenge, device_name: 'x' }, ctxFor(agent, null, { deviceNpub: agent.npub, signDeviceEvent: agent.sign })), { code: 'invalid_argument' });
  await assert.rejects(enrol({ action: 'prove', challenge, device_name: 'x' }, ctxFor(agent, null, { signDeviceEvent: e => stranger.sign({ ...e, pubkey: undefined }) })), { code: 'signer_mismatch' });
  await assert.rejects(enrol({ action: 'prove', challenge, device_name: 'x' }, ctxFor(agent, null, { signEvent: async e => ({ ...(await agent.sign(e)), sig: 'ff'.repeat(64) }) })), { code: 'signer_invalid' });
  await assert.rejects(enrol({ action: 'prove', challenge, device_name: 'x' }, ctxFor(agent, null, { signEvent: async e => agent.sign({ ...e, content: 'changed' }) })), { code: 'signer_altered_event' });
  await assert.rejects(enrol({ action: 'prove', challenge, device_name: 'bad\nname' }, ctxFor(agent, null)), { code: 'invalid_argument' });
});

test('HTTP errors surface Tower code and status', async () => {
  const { bundle } = await enrol({ action: 'prove', challenge, device_name: 'Mac mini' }, ctxFor(agent, null));
  const t = tower(() => ({ status: 409, body: JSON.stringify({ code: 'active_device_exists', error: 'use transfer' }) }));
  await assert.rejects(enrol({ action: 'register', bundle }, ctxFor(owner, t.request)), { code: 'active_device_exists', status: 409 });
  const denied = tower(() => ({ status: 403, body: null }));
  await assert.rejects(enrol(['challenge'], ctxFor(agent, denied.request)), { code: 'http_403', status: 403 });
});

test('revoke, list and self use the caller key and check returned records', async () => {
  const t = tower(call => {
    if (call.url.endsWith('/revoke')) return { status: 200, body: { agent_device: record({ status: 'revoked' }) } };
    if (call.url.endsWith('/self')) return { status: 200, body: { agent_device: null } };
    return { status: 200, body: { agent_devices: [record()] } };
  });
  assert.equal((await enrol(['revoke', 'reg-2'], ctxFor(owner, t.request))).agent_device.status, 'revoked');
  assert.equal(t.calls[0].url, `${BASE}/reg-2/revoke`);
  await assert.rejects(enrol(['revoke', '../x'], ctxFor(owner, t.request)), { code: 'invalid_argument' });
  const listed = await enrol(['list', '--agent', agent.npub, '--include-revoked'], ctxFor(owner, t.request));
  assert.equal(listed.agent_devices.length, 1);
  assert.equal(t.calls[1].url, `${BASE}?agent_npub=${agent.npub}&include_revoked=true`);
  assert.equal((await enrol(['self'], ctxFor(agent, t.request))).agent_device, null);
  assert.equal(t.calls[2].signer, agent.pubkey);
  const foreign = tower(() => ({ status: 200, body: { agent_devices: [record({ workspace_id: 'other' })] } }));
  await assert.rejects(enrol(['list'], ctxFor(owner, foreign.request)), { code: 'invalid_response' });
});

test('attest is signed directly by the device key; neutral 404 is not attested', async () => {
  const ok = tower(() => ({ status: 200, body: { agent_device: record() } }));
  const yes = await enrol(['attest'], ctxFor(agent, ok.request));
  assert.equal(yes.attested, true);
  assert.equal(ok.calls[0].signer, dev.pubkey);
  assert.equal(ok.calls[0].url, `${BASE}/attest?agent_npub=${agent.npub}`);
  const gone = tower(() => ({ status: 404, body: { code: 'unavailable' } }));
  assert.deepEqual((await enrol(['attest'], ctxFor(agent, gone.request))).attested, false);
  const other = tower(() => ({ status: 200, body: { agent_device: record({ device_npub: stranger.npub }) } }));
  await assert.rejects(enrol(['attest'], ctxFor(agent, other.request)), { code: 'invalid_response' });
});

test('unknown action and missing context fail cleanly', async () => {
  await assert.rejects(enrol(['grant'], ctxFor(owner, null)), { code: 'invalid_argument' });
  await assert.rejects(enrol(['list'], null), { code: 'invalid_context' });
  await assert.rejects(enrol(['list'], { ...ctxFor(owner, null), backend: 'http://evil.example.invalid' }), { code: 'invalid_transport' });
});
