import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { chmodSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import {
  EXIT, hostBridgeConfig, checkSocketPath, encodeFrame, decodeFrame, runHost, openHostSession, remoteContext, MAX_FRAME_BYTES,
} from '../core/host.mjs';
import { generateSecret, publicKeyOf, signWithSecret, npubEncode } from '../core/identity.mjs';
import { RemoteHttp } from '../core/remote-http.mjs';
import { buildMessageSignature, sha256Hex, NIP98_KIND } from '../core/remote-nostr.mjs';

const ORIGIN = 'https://nstack.example.test';
const WS = '2e5caefd-dd65-45d2-b747-ee874e8e5fc9';
const CHANNEL = '0617d526-88dc-4dc2-9876-08349ab60eca';
const THREAD = '76a96978-0c52-496c-b962-5e2b0cccf02c';
const JOB = '11111111-2222-4333-8444-555555555555';

const agentSecret = generateSecret();
const agent = publicKeyOf(agentSecret);
const devicePub = publicKeyOf(generateSecret()).pubkey;
const appNpub = npubEncode(publicKeyOf(generateSecret()).pubkey);
const TOKEN = randomBytes(32).toString('base64url');

let dir, socketPath, server;
const seen = [];
// Per-test behaviour overrides keyed by op.
let handlers = {};

function hello(overrides = {}) {
  return {
    v: 1, ok: true,
    agent: { npub: agent.npub, id: 'agent-primary' },
    device: { npub: npubEncode(devicePub), fingerprint: sha256Hex(Buffer.from(devicePub, 'hex')) },
    context: { origin: ORIGIN, workspace_id: WS, app_npub: appNpub, channel_id: CHANNEL, thread_id: THREAD, job_id: JOB, job_kind: 'chat' },
    operations: ['hello', 'sign_nip98', 'sign_message'],
    expires_at: null,
    ...overrides,
  };
}

// A faithful fake of the helper: signs exactly what the contract says, with the agent key.
const defaults = {
  hello: () => hello(),
  sign_nip98: req => {
    const tags = [['u', req.url], ['method', req.method]];
    if (req.body_sha256) tags.push(['payload', req.body_sha256]);
    const event = signWithSecret({ kind: NIP98_KIND, created_at: req.created_at, tags, content: '' }, agentSecret);
    return { v: 1, ok: true, app_npub: appNpub, authorization: `Nostr ${Buffer.from(JSON.stringify(event)).toString('base64')}` };
  },
  sign_message: req => {
    const tags = [['protocol', 'flightdeck_pg_message_instruction'], ['body_sha256', sha256Hex(req.body)], ['workspace_id', req.workspace_id], ['channel_id', req.channel_id]];
    if (req.thread_id) tags.push(['thread_id', req.thread_id]);
    if (req.message_id) tags.push(['message_id', req.message_id]);
    if (req.revision !== undefined) tags.push(['revision', String(req.revision)]);
    if (req.mentions_sha256) tags.push(['mentions_sha256', req.mentions_sha256]);
    return { v: 1, ok: true, event: signWithSecret({ kind: 33358, created_at: req.created_at, tags, content: req.body }, agentSecret) };
  },
};

before(async () => {
  dir = mkdtempSync(join(tmpdir(), 'amb-host-'));
  chmodSync(dir, 0o700);
  socketPath = join(dir, 'bridge.sock');
  server = createServer(sock => {
    let buf = Buffer.alloc(0);
    sock.on('data', chunk => {
      buf = Buffer.concat([buf, chunk]);
      const req = decodeFrame(buf);
      if (!req) return;
      seen.push(req);
      let reply;
      if (req.session !== TOKEN) reply = { v: 1, ok: false, code: 'unauthenticated', message: 'bad session' };
      else reply = (handlers[req.op] ?? defaults[req.op] ?? (() => ({ v: 1, ok: false, code: 'unsupported_op', message: 'no' })))(req);
      sock.end(encodeFrame(reply));
    });
  });
  await new Promise(resolve => server.listen(socketPath, resolve));
  chmodSync(socketPath, 0o600);
});

after(() => {
  server.close();
  rmSync(dir, { recursive: true, force: true });
});

function env(overrides = {}) {
  return { AMBULANDO_HOST_BRIDGE: 'v1', AMBULANDO_HOST_SOCKET: socketPath, AMBULANDO_HOST_SESSION: TOKEN, AMBULANDO_AGENT_NPUB: agent.npub, ...overrides };
}

function io(overrides = {}) {
  const out = [], err = [];
  return { out, err, io: { stdout: t => out.push(t), stderr: t => err.push(t), env: env(), ...overrides } };
}

function reset() { handlers = {}; seen.length = 0; }

test('launch environment: absent is inert, half-configured fails closed, token stays hidden', () => {
  assert.equal(hostBridgeConfig({}), null);
  for (const bad of [{ AMBULANDO_HOST_BRIDGE: 'v2' }, { AMBULANDO_HOST_SOCKET: 'rel/sock' }, { AMBULANDO_HOST_SESSION: 'short' }, { AMBULANDO_AGENT_NPUB: 'npub1nope' }]) {
    assert.throws(() => hostBridgeConfig(env(bad)), { code: 'bridge_misconfigured' });
  }
  const config = hostBridgeConfig(env());
  assert.equal(config.session, TOKEN);
  assert.ok(!JSON.stringify(config).includes(TOKEN));
});

test('framing: 4-byte big-endian length, size limit, no trailing data', () => {
  const frame = encodeFrame({ a: 1 });
  assert.equal(frame.readUInt32BE(0), frame.length - 4);
  assert.deepEqual(decodeFrame(frame), { a: 1 });
  assert.equal(decodeFrame(frame.subarray(0, 5)), null);
  assert.throws(() => decodeFrame(Buffer.concat([frame, Buffer.from('x')])), { code: 'bridge_protocol' });
  const huge = Buffer.alloc(4); huge.writeUInt32BE(MAX_FRAME_BYTES + 1);
  assert.throws(() => decodeFrame(huge), { code: 'bridge_protocol' });
  assert.throws(() => encodeFrame({ x: 'y'.repeat(MAX_FRAME_BYTES) }), { code: 'bad_request' });
});

test('socket must be a private socket owned by this user', () => {
  checkSocketPath(socketPath);
  chmodSync(dir, 0o755);
  try { assert.throws(() => checkSocketPath(socketPath), { code: 'bridge_unavailable' }); } finally { chmodSync(dir, 0o700); }
  assert.throws(() => checkSocketPath(socketPath, { uid: 999999 }), { code: 'bridge_unavailable' });
  assert.throws(() => checkSocketPath(join(dir, 'missing.sock')), { code: 'bridge_unavailable' });
});

test('host status reports agent, device and routing without the session token', async () => {
  reset();
  const h = io();
  assert.equal(await runHost(['host', 'status', '--json'], h.io), EXIT.ok);
  const status = JSON.parse(h.out[0]);
  assert.equal(status.agent.npub, agent.npub);
  assert.equal(status.device.fingerprint, sha256Hex(Buffer.from(devicePub, 'hex')));
  assert.equal(status.context.channel_id, CHANNEL);
  assert.ok(!h.out.join('').includes(TOKEN));
  assert.deepEqual([seen[0].v, seen[0].op, seen[0].session], [1, 'hello', TOKEN]);
});

test('hello is checked: agent mismatch, bad device fingerprint and expiry fail closed', async () => {
  reset();
  handlers.hello = () => hello({ agent: { npub: npubEncode(devicePub) } });
  let h = io();
  assert.equal(await runHost(['host'], h.io), EXIT.unavailable);
  assert.equal(JSON.parse(h.err[0]).code, 'bridge_protocol');
  handlers.hello = () => hello({ device: { npub: npubEncode(devicePub), fingerprint: '0'.repeat(64) } });
  h = io();
  assert.equal(await runHost(['host'], h.io), EXIT.unavailable);
  handlers.hello = () => hello({ expires_at: 1 });
  h = io();
  assert.equal(await runHost(['host'], h.io), EXIT.unavailable);
  assert.equal(JSON.parse(h.err[0]).code, 'session_expired');
  handlers.hello = () => hello({ device: undefined, device_error: 'device_unavailable' });
  h = io();
  assert.equal(await runHost(['host'], h.io), EXIT.ok);
  assert.equal(JSON.parse(h.out[0]).device_error, 'device_unavailable');
});

test('host refusals map to exit codes and a wrong token is unauthenticated', async () => {
  reset();
  let h = io({ env: env({ AMBULANDO_HOST_SESSION: randomBytes(32).toString('base64url') }) });
  assert.equal(await runHost(['host'], h.io), EXIT.unavailable);
  assert.equal(JSON.parse(h.err[0]).code, 'unauthenticated');
  assert.ok(!h.err.join('').includes(TOKEN));
  h = io({ env: {} });
  assert.equal(await runHost(['host'], h.io), EXIT.unavailable);
  assert.equal(JSON.parse(h.err[0]).code, 'bridge_absent');
  h = io();
  assert.equal(await runHost(['host', 'bogus'], h.io), EXIT.usage);
});

// A remote() stand-in that performs a real RemoteHttp request and a real chat double signature.
function fakeRemote(fetchCalls) {
  return async (args, ctx) => {
    const http = new RemoteHttp({ backend: ctx.backend, npub: ctx.npub, pubkeyHex: agent.pubkey, signEvent: ctx.signEvent, appNpub: ctx.appNpub,
      fetchImpl: async (url, init) => { fetchCalls.push({ url, init }); return new Response('{"ok":true}', { status: 200 }); } });
    const body = args[2] ?? 'hello';
    const signature = await buildMessageSignature({ signEvent: ctx.signEvent, npub: ctx.npub, pubkeyHex: agent.pubkey, body,
      workspaceId: ctx.workspace, channelId: ctx.channel, threadId: ctx.thread, now: () => Math.floor(Date.now() / 1000) });
    await http.request('POST', `/api/v4/flightdeck-pg/workspaces/${ctx.workspace}/channels/${ctx.channel}/messages`, { body: { body, signature } });
    return { ok: true, sent: true, job: ctx.job, device: ctx.device?.npub };
  };
}

test('remote commands run as the host agent: NIP-98 and chat content signature are host-signed and verified', async () => {
  reset();
  const calls = [];
  const h = io({ remote: fakeRemote(calls) });
  assert.equal(await runHost(['chat', 'send', 'hi there', '--json'], h.io), EXIT.ok, h.err.join('\n'));
  assert.deepEqual(seen.map(r => r.op), ['hello', 'sign_message', 'sign_nip98']);
  const msg = seen[1];
  assert.deepEqual([msg.workspace_id, msg.channel_id, msg.thread_id, msg.body], [WS, CHANNEL, THREAD, 'hi there']);
  const nip = seen[2];
  assert.equal(nip.method, 'POST');
  assert.equal(nip.url, `${ORIGIN}/api/v4/flightdeck-pg/workspaces/${WS}/channels/${CHANNEL}/messages`);
  assert.equal(nip.body_sha256, sha256Hex(calls[0].init.body));
  assert.equal(calls[0].init.headers['x-flightdeck-pg-app-npub'], appNpub);
  const event = JSON.parse(Buffer.from(calls[0].init.headers.authorization.slice(6), 'base64').toString());
  assert.equal(event.pubkey, agent.pubkey);
  assert.equal(JSON.parse(calls[0].init.body).signature.nostr_event.pubkey, agent.pubkey);
  assert.equal(JSON.parse(h.out[0]).job.id, JOB);
});

test('host that alters the signed event or signs with another key is rejected', async () => {
  const other = generateSecret();
  const cases = {
    sign_message: req => ({ v: 1, ok: true, event: signWithSecret({ kind: 33358, created_at: req.created_at, tags: [['protocol', 'x']], content: req.body }, agentSecret) }),
    sign_nip98: req => {
      const ev = signWithSecret({ kind: NIP98_KIND, created_at: req.created_at, tags: [['u', req.url], ['method', req.method], ['payload', req.body_sha256]], content: '' }, other);
      return { v: 1, ok: true, app_npub: appNpub, authorization: `Nostr ${Buffer.from(JSON.stringify(ev)).toString('base64')}` };
    },
  };
  for (const [op, handler] of Object.entries(cases)) {
    reset();
    handlers[op] = handler;
    const calls = [];
    const h = io({ remote: fakeRemote(calls) });
    assert.equal(await runHost(['chat', 'send', 'x'], h.io), EXIT.unavailable, op);
    assert.equal(JSON.parse(h.err[0]).code, 'signer_invalid');
    assert.equal(calls.length, 0, 'nothing sent after a bad signature');
  }
  reset();
  handlers.sign_nip98 = req => {
    // Extra nonce tag: the CLI would send an event it never asked for.
    const ev = signWithSecret({ kind: NIP98_KIND, created_at: req.created_at, tags: [['u', req.url], ['method', req.method], ['payload', req.body_sha256], ['nonce', 'n']], content: '' }, agentSecret);
    return { v: 1, ok: true, app_npub: appNpub, authorization: `Nostr ${Buffer.from(JSON.stringify(ev)).toString('base64')}` };
  };
  const h = io({ remote: fakeRemote([]) });
  assert.equal(await runHost(['chat', 'send', 'x'], h.io), EXIT.unavailable);
});

test('local policy refuses before contacting the host: other origin, other kinds, other workspace, unbound jobs', async () => {
  const session = await openHostSession(env());
  reset();
  const now = Math.floor(Date.now() / 1000);
  await assert.rejects(session.signEvent({ kind: NIP98_KIND, created_at: now, tags: [['u', 'https://evil.test/x'], ['method', 'GET']], content: '' }), { code: 'origin_denied' });
  await assert.rejects(session.signEvent({ kind: 1, created_at: now, tags: [], content: 'note' }), { code: 'operation_denied' });
  await assert.rejects(session.signEvent({ kind: NIP98_KIND, created_at: now, tags: [['u', `${ORIGIN}/x`], ['method', 'POST']], content: '' }), { code: 'operation_denied' });
  const otherWs = '99999999-dd65-45d2-b747-ee874e8e5fc9';
  await assert.rejects(session.signEvent({ kind: 33358, created_at: now, content: 'b',
    tags: [['protocol', 'flightdeck_pg_message_instruction'], ['body_sha256', sha256Hex('b')], ['workspace_id', otherWs], ['channel_id', CHANNEL]] }), { code: 'workspace_denied' });
  await assert.rejects(session.signEvent({ kind: 33358, created_at: now, content: 'b',
    tags: [['protocol', 'flightdeck_pg_message_instruction'], ['body_sha256', sha256Hex('tampered')], ['workspace_id', WS], ['channel_id', CHANNEL]] }), { code: 'operation_denied' });
  assert.equal(seen.length, 0);

  handlers.hello = () => hello({ context: { job_id: JOB, job_kind: 'local' } });
  const local = await openHostSession(env());
  assert.equal(remoteContext(local).backend, null);
  await assert.rejects(local.signEvent({ kind: NIP98_KIND, created_at: now, tags: [['u', `${ORIGIN}/x`], ['method', 'GET']], content: '' }), { code: 'no_workspace_binding' });

  handlers.hello = () => hello({ operations: ['hello', 'sign_nip98'] });
  const older = await openHostSession(env());
  await assert.rejects(older.signEvent({ kind: 33358, created_at: now, content: 'b',
    tags: [['protocol', 'flightdeck_pg_message_instruction'], ['body_sha256', sha256Hex('b')], ['workspace_id', WS], ['channel_id', CHANNEL]] }), { code: 'unsupported_op' });
  reset();
});

test('integration with core/remote.mjs: chat send through the bridge, and remote refusals set the exit code', async () => {
  reset();
  const calls = [];
  const fetch = async (url, init) => { calls.push({ url, init }); return new Response(JSON.stringify({ id: 'm1' }), { status: 201 }); };
  let h = io({ fetch });
  assert.equal(await runHost(['chat', 'send', '--body', 'from the host bridge'], h.io), EXIT.ok, h.out.join('\n') + h.err.join('\n'));
  assert.deepEqual(seen.map(r => r.op), ['hello', 'sign_message', 'sign_nip98']);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, `${ORIGIN}/api/v4/flightdeck-pg/workspaces/${WS}/channels/${CHANNEL}/messages`);
  const sent = JSON.parse(calls[0].init.body);
  assert.equal(sent.thread_id, THREAD, 'session thread is the default reply route');
  assert.equal(sent.message_signature.nostr_event.pubkey, agent.pubkey);
  assert.equal(calls[0].init.headers['x-flightdeck-pg-app-npub'], appNpub);

  reset();
  handlers.sign_nip98 = () => ({ v: 1, ok: false, code: 'operation_denied', message: 'route not allowed' });
  h = io({ fetch });
  assert.equal(await runHost(['chat', 'send', '--body', 'x'], h.io), EXIT.denied);
  assert.equal(JSON.parse(h.out[0]).error.code, 'operation_denied');
  reset();
});
