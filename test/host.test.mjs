import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer, Socket } from 'node:net';
import { chmodSync, writeFileSync, existsSync, readFileSync, statSync, mkdtempSync, rmSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import {
  EXIT, bridgeRequest, validateHello, nip98Request, hostBridgeConfig, checkSocketPath, encodeFrame, decodeFrame, runHost, openHostSession, remoteContext, MAX_FRAME_BYTES,
} from '../core/host.mjs';
import { generateSecret, publicKeyOf, signWithSecret, npubEncode } from '../core/identity.mjs';
import { RemoteHttp } from '../core/remote-http.mjs';
import { openStore } from '../core/store.mjs';
import { buildMessageSignature, sha256Hex, NIP98_KIND } from '../core/remote-nostr.mjs';

const ORIGIN = 'https://nstack.example.test';
const WS = '20000000-0000-4000-8000-0000000000a1';
const CHANNEL = '10000000-0000-4000-8000-0000000000c1';
const THREAD = '30000000-0000-4000-8000-0000000000e1';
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

test('hello preserves opaque job IDs while resource IDs stay strict', () => {
  const check = fields => validateHello(hello({ context: { ...hello().context, ...fields } }), { agentNpub: agent.npub });
  const notification = `notif:${WS}:${JOB}`;
  for (const job_id of [JOB, notification, ' Mixed:Case ', 'é'.repeat(128)]) {
    assert.equal(check({ job_id }).context.job_id, job_id);
  }
  for (const job_id of [undefined, null, 1, {}, [], '', '  ', 'a\n', 'a\0b', '\ud800', 'é'.repeat(129)]) {
    assert.throws(() => check({ job_id }), { code: 'bridge_protocol' });
  }
  for (const field of ['workspace_id', 'channel_id', 'thread_id', 'task_id', 'routine_id', 'attempt_id']) {
    assert.throws(() => check({ [field]: notification }), { code: 'bridge_protocol' });
  }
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

// ---------------------------------------------------------------------------
// Local reads inside a host job: query/schema/search over the authenticated agent's
// own store, limited to the backend and workspace the helper bound to the job.
// ---------------------------------------------------------------------------

const WS2 = '44000000-0000-4000-8000-0000000000a2';
const OTHER_ORIGIN = 'https://other-nstack.example.test';
const otherAgent = publicKeyOf(generateSecret());

function seededHome() {
  const root = mkdtempSync(join(tmpdir(), 'amb-host-local-'));
  const mine = openStore({ root, npub: agent.npub });
  mine.upsert('tasks', [{ id: 't-bound', title: 'zebra bound task', state: 'review' }], { backend: ORIGIN, workspace: WS });
  mine.upsert('tasks', [{ id: 't-other-ws', title: 'zebra other workspace', state: 'review' }], { backend: ORIGIN, workspace: WS2 });
  mine.upsert('tasks', [{ id: 't-other-backend', title: 'zebra other backend', state: 'review' }], { backend: OTHER_ORIGIN, workspace: WS });
  mine.upsert('channels', [{ id: CHANNEL, name: 'zebra channel' }], { backend: ORIGIN, workspace: WS });
  mine.close();
  const theirs = openStore({ root, npub: otherAgent.npub });
  theirs.upsert('tasks', [{ id: 't-other-identity', title: 'zebra other identity', state: 'review' }], { backend: ORIGIN, workspace: WS });
  theirs.close();
  return root;
}

function localIo(root, overrides = {}) {
  const opened = [];
  const h = io({
    openStore: async ({ npub }) => { opened.push(npub); return openStore({ root, npub }); },
    remote: async () => { throw new Error('local reads must not reach remote()'); },
    ...overrides,
  });
  return { ...h, opened };
}

test('host local reads: query, schema and search see only the bound backend and workspace of the helper agent', async () => {
  reset();
  const root = seededHome();
  try {
    let h = localIo(root);
    assert.equal(await runHost(['query', '--json', 'SELECT id, workspace_id, backend FROM tasks ORDER BY id'], h.io), EXIT.ok, h.err.join('\n'));
    const result = JSON.parse(h.out[0]);
    assert.deepEqual(result.rows, [{ id: 't-bound', workspace_id: WS, backend: ORIGIN }]);
    assert.deepEqual(result.scope, { backend: ORIGIN, workspace_id: WS });
    assert.deepEqual(h.opened, [agent.npub], 'only the helper-confirmed agent store is opened');

    h = localIo(root);
    assert.equal(await runHost(['query', 'SELECT kind, id FROM records ORDER BY kind, id'], h.io), EXIT.ok);
    assert.deepEqual(JSON.parse(h.out[0]).rows, [{ kind: 'channels', id: CHANNEL }, { kind: 'tasks', id: 't-bound' }]);

    h = localIo(root);
    assert.equal(await runHost(['query', `SELECT count(*) AS n FROM tasks WHERE workspace_id = '${WS2}' OR backend = '${OTHER_ORIGIN}'`], h.io), EXIT.ok);
    assert.deepEqual(JSON.parse(h.out[0]).rows, [{ n: 0 }], 'other partitions are not visible even when asked for');

    h = localIo(root);
    assert.equal(await runHost(['search', 'zebra'], h.io), EXIT.ok);
    const found = JSON.parse(h.out[0]);
    assert.deepEqual(found.results.map(r => r.id).sort(), [CHANNEL, 't-bound']);
    assert.ok(found.results.every(r => r.backend === ORIGIN && r.workspace_id === WS));

    h = localIo(root);
    assert.equal(await runHost(['schema', 'tasks'], h.io), EXIT.ok);
    assert.equal(JSON.parse(h.out[0]).name, 'tasks');

    h = localIo(root);
    assert.equal(await runHost(['query', '--workspace', WS, '--backend', `${ORIGIN}/`, 'SELECT id FROM tasks'], h.io), EXIT.ok, 'the bound workspace may be named');
    assert.deepEqual(seen.map(r => r.op).filter(op => op !== 'hello'), [], 'local reads never ask the helper to sign');
  } finally { rmSync(root, { recursive: true, force: true }); reset(); }
});

test('host local reads refuse other workspaces, backends, identities, schema escapes and writes', async () => {
  reset();
  const root = seededHome();
  try {
    const refused = async (args, exit, code, overrides) => {
      const h = localIo(root, overrides);
      assert.equal(await runHost(args, h.io), exit, `${args.join(' ')}: ${h.err.join('\n')}`);
      assert.equal(JSON.parse(h.err.at(-1)).code, code, args.join(' '));
      assert.deepEqual(h.out, []);
      return h;
    };
    await refused(['query', '--workspace', WS2, 'SELECT id FROM tasks'], EXIT.denied, 'workspace_denied');
    await refused(['search', `--workspace=${WS2}`, 'zebra'], EXIT.denied, 'workspace_denied');
    await refused(['schema', '--backend', OTHER_ORIGIN], EXIT.denied, 'origin_denied');
    await refused(['query', 'SELECT id FROM main.tasks'], EXIT.denied, 'scope_violation');
    await refused(['query', 'SELECT id FROM "MAIN" . "tasks"'], EXIT.denied, 'scope_violation');
    await refused(['query', 'SELECT * FROM _amb_records'], EXIT.error, 'read_only_violation');
    await refused(['query', "DELETE FROM tasks WHERE id = 't-bound'"], EXIT.error, 'read_only_violation');
    await refused(['query', "SELECT 1; UPDATE tasks SET title = 'x'"], EXIT.error, 'read_only_violation');
    await refused(['query', '--as', otherAgent.npub, 'SELECT id FROM tasks'], EXIT.unavailable, 'host_bridge_only');
    await refused(['query', '--sql-file', 'x'], EXIT.usage, 'usage');

    // Unbound job: no backend/workspace, so no local state at all.
    handlers.hello = () => hello({ context: { job_id: JOB, job_kind: 'local' } });
    const unbound = await refused(['query', 'SELECT id FROM tasks'], EXIT.denied, 'no_workspace_binding');
    assert.deepEqual(unbound.opened, [agent.npub]);
    // Helper reports a different agent than the launch environment: nothing is opened.
    handlers.hello = () => hello({ agent: { npub: otherAgent.npub } });
    const mismatch = await refused(['query', 'SELECT id FROM tasks'], EXIT.unavailable, 'bridge_protocol');
    assert.deepEqual(mismatch.opened, []);
    // Wrong session token: unauthenticated before any store is opened.
    handlers = {};
    const badToken = await refused(['query', 'SELECT id FROM tasks'], EXIT.unavailable, 'unauthenticated',
      { env: env({ AMBULANDO_HOST_SESSION: randomBytes(32).toString('base64url') }) });
    assert.deepEqual(badToken.opened, []);

    const check = openStore({ root, npub: agent.npub });
    try {
      assert.equal(check.query('SELECT count(*) AS n FROM tasks').rows[0].n, 3, 'no write reached the store');
      assert.equal(check.query("SELECT title FROM tasks WHERE id = 't-bound'").rows[0].title, 'zebra bound task');
    } finally { check.close(); }
    assert.deepEqual(seen.map(r => r.op).filter(op => op !== 'hello'), []);
  } finally { rmSync(root, { recursive: true, force: true }); reset(); }
});

test('host local reads through the real router and bin: AMBULANDO_HOME store, simulated helper, scoped results', async () => {
  reset();
  const root = seededHome();
  const notification = `notif:${WS}:${JOB}`;
  handlers.hello = () => hello({ context: { ...hello().context, job_id: notification } });
  const bin = process.env.TEST_AMBULANDO_BIN ?? fileURLToPath(new URL('../bin/ambulando.mjs', import.meta.url));
  const run = (args, mock) => new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [...(mock ? ['--import', 'data:text/javascript,' + encodeURIComponent(mock)] : []), bin, ...args], {
      env: { PATH: process.env.PATH, HOME: root, AMBULANDO_HOME: root, ...env() },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '', stderr = '';
    child.stdout.on('data', c => { stdout += c; });
    child.stderr.on('data', c => { stderr += c; });
    child.on('error', reject);
    child.on('close', code => resolvePromise({ code, stdout, stderr }));
  });
  try {
    let r = await run(['flightdeck', 'context', '--json', '--bot-crypto']);
    assert.equal(r.code, 0, r.stderr);
    assert.equal(JSON.parse(r.stdout).context.workspace_id, WS);
    assert.equal(JSON.parse(r.stdout).context.job_id, notification);
    r = await run(['nostr', 'publish', 'note']);
    assert.equal(r.code, EXIT.unavailable);
    assert.match(r.stderr, /no approved Nostr publish/);
    r = await run(['query', '--json', 'SELECT id FROM tasks ORDER BY id']);
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout).rows, [{ id: 't-bound' }]);
    r = await run(['search', 'zebra']);
    assert.equal(r.code, 0, r.stderr);
    assert.deepEqual(JSON.parse(r.stdout).results.map(x => x.id).sort(), [CHANNEL, 't-bound']);
    r = await run(['query', '--workspace', WS2, 'SELECT id FROM tasks']);
    assert.equal(r.code, EXIT.denied);
    assert.equal(JSON.parse(r.stderr.trim().split('\n').at(-1)).code, 'workspace_denied');
    r = await run(['query', '--as', otherAgent.npub, 'SELECT id FROM tasks']);
    assert.equal(r.code, EXIT.unavailable);
    assert.equal(JSON.parse(r.stderr.trim().split('\n').at(-1)).code, 'host_bridge_only');
    r = await run(['identities', 'list']);
    assert.equal(r.code, EXIT.unavailable, 'other local identity commands stay disabled');
    assert.deepEqual(seen.map(x => x.op).filter(op => op !== 'hello'), [], 'no signing was requested');
    handlers.sign_nip98 = () => ({ v: 1, ok: false, code: 'operation_denied', message: 'test stop' });
    r = await run(['flightdeck', 'doc', 'get', JOB, '--json']);
    assert.equal(r.code, EXIT.denied);
    assert.equal(seen.at(-1).url, `${ORIGIN}/api/v4/flightdeck-pg/workspaces/${WS}/docs/${JOB}/body`);
    delete handlers.sign_nip98;
    const data = JSON.stringify({ format: 'document_content_v1', content_model: { content: 'sample 🌏' } });
    const body = { encoding: 'base64', base64_data: Buffer.from(data).toString('base64') };
    const mock = 'globalThis.fetch = async () => Response.json(' + JSON.stringify({ body }) + ')';
    r = await run(['flightdeck', 'doc', 'get', JOB, '--json'], mock);
    assert.equal(r.code, 0, r.stderr);
    assert.equal(JSON.parse(r.stdout).content, 'sample 🌏');
    assert.equal(seen.at(-1).url, ORIGIN + '/api/v4/flightdeck-pg/workspaces/' + WS + '/docs/' + JOB + '/body');

    r = await run(['flightdeck', 'doc', 'get', JOB, '--json'],
      'globalThis.fetch = async () => { throw new TypeError("offline") }');
    assert.equal(r.code, 0, r.stderr);
    assert.equal(JSON.parse(r.stdout).stale, true);
    assert.equal(JSON.parse(r.stdout).content, 'sample 🌏');

    handlers.hello = () => hello({ operations: ['hello', 'nostr_publish'] });
    const content = '  exact 🌏\ntext  ';
    const result = { event_id: 'a'.repeat(64), relays: ['wss://relay.invalid'] };
    handlers.nostr_publish = () => ({ v: 1, ok: true, result });
    for (const args of [['--content', content], [content, '--json']]) {
      r = await run(['nostr', 'publish', ...args]);
      assert.equal(r.code, 0, r.stderr);
      assert.deepEqual(JSON.parse(r.stdout), { ok: true, result });
      assert.deepEqual(seen.at(-1), { v: 1, session: TOKEN, op: 'nostr_publish', content });
    }
    for (const args of [[], ['  '], ['--content', content, '--relay', 'x'], [content, '--kind', '1'], ['--pubkey', 'x']]) {
      assert.equal((await run(['nostr', 'publish', ...args])).code, EXIT.usage);
    }
    assert.equal(seen.filter(x => x.op === 'nostr_publish').length, 2);
    handlers.nostr_publish = () => ({ v: 1, ok: false, code: 'operation_denied', message: 'Rejected' });
    r = await run(['nostr', 'publish', content]);
    assert.equal(r.code, EXIT.denied);
    assert.equal(r.stdout, '');
    for (const relays of [[], [false]]) {
      handlers.nostr_publish = () => ({ v: 1, ok: true, result: { ...result, relays } });
      assert.equal((await run(['nostr', 'publish', content])).code, EXIT.unavailable);
    }
    assert.ok(!existsSync(join(root, 'identities', agent.npub, 'vault')), 'no local key material was created');
  } finally { rmSync(root, { recursive: true, force: true }); reset(); }
});

test('prefixed attachment checks canonical membership before signed storage and writes only verified bytes', async () => {
  reset();
  const { main } = await import('../core/router.mjs');
  const path = join(dir, 'private', 'image');
  const bytes = Buffer.from([255, 0, 42]);
  const attachment = { storage_object_id: JOB, sha256_hex: sha256Hex(bytes), size_bytes: bytes.length };
  const message = { workspace_id: WS, id: THREAD, attachments: [attachment] };
  const urls = [];
  const h = io({ fetch: async (url, options) => {
    urls.push(url);
    assert.match(options.headers.authorization, /^Nostr /);
    if (url === ORIGIN + '/api/v4/flightdeck-pg/workspaces/' + WS + '/messages/' + THREAD) {
      return Response.json({ message });
    }
    assert.equal(url, ORIGIN + '/api/v4/storage/' + JOB + '/content');
    const signed = JSON.parse(Buffer.from(options.headers.authorization.slice(6), 'base64'));
    assert.deepEqual(signed.tags, [['u', url], ['method', 'GET']]);
    assert.equal(Object.hasOwn(signed, 'source_message_id'), false);
    assert.equal(JSON.stringify(options.headers).includes(THREAD), false);
    assert.equal(options.headers['x-flightdeck-pg-workspace-id'], WS);
    return new Response(bytes);
  } });
  const run = () => main(['flightdeck', 'attachment', 'download', JOB, '--message', THREAD.toUpperCase(), '--workspace', WS,
    '--out', path, '--json', '--bot-crypto'], { env: env(), runHost: args => runHost(args, h.io), spawnLegacy: () => assert.fail() });
  for (const key of ['id', 'workspace_id', 'attachments']) {
    const saved = message[key];
    message[key] = key === 'attachments' ? [] : CHANNEL;
    assert.notEqual(await run(), 0);
    message[key] = saved;
  }
  assert.equal(urls.length, 3);
  for (const key of ['size_bytes', 'sha256_hex']) {
    const saved = attachment[key];
    attachment[key] = 0;
    assert.notEqual(await run(), 0);
    assert.equal(existsSync(path), false);
    attachment[key] = saved;
  }
  assert.equal(await run(), 0, JSON.stringify(h));
  assert.equal(statSync(path).mode & 0o777, 0o600);
  assert.notEqual(await run(), 0);
  assert.deepEqual(readFileSync(path), bytes);
  const requests = seen.filter(req => req.op === 'sign_nip98');
  assert.deepEqual(requests.map(req => req.url), urls);
  for (const req of requests) {
    if (req.url.endsWith('/content')) assert.equal(req.source_message_id, THREAD);
    else assert.equal(Object.hasOwn(req, 'source_message_id'), false);
  }
});

test('host binds source message metadata to canonical attachment GETs only', () => {
  const content = ORIGIN + '/api/v4/storage/' + JOB + '/content';
  const sign = (sourceMessageId, url = content, method = 'GET') => nip98Request({
    created_at: 1, tags: [['u', url], ['method', method]],
  }, { origin: ORIGIN }, { sourceMessageId });
  for (const id of [undefined, null, 'invalid', THREAD.toUpperCase()]) {
    assert.throws(() => sign(id), { code: 'operation_denied' });
  }
  for (const url of [content + '?q=x', content.replace(JOB, 'invalid'), ORIGIN + '/other']) {
    assert.throws(() => sign(THREAD, url), { code: 'operation_denied' });
  }
  assert.throws(() => sign(THREAD, content, 'DELETE'), { code: 'operation_denied' });
});

test('step data uses only the scoped host operation and fits a maximum write', async () => {
  const old = remoteContext(await openHostSession(env()));
  await assert.rejects(old.stepData({ action: 'read' }), { code: 'unsupported_op' });
  handlers.hello = () => hello({ operations: [...hello().operations, 'routine_step_data'] });
  const body = { action: 'write', data: '🌏'.repeat(131070) };
  const result = { revision: 1 };
  handlers.routine_step_data = req => {
    assert.deepEqual(JSON.parse(Buffer.from(req.body_base64, 'base64')), body);
    return { v: 1, ok: true, result };
  };
  const ctx = remoteContext(await openHostSession(env()));
  assert.deepEqual(await ctx.stepData(body), result);
  handlers.routine_step_data = () => ({ v: 1, ok: false, code: 'step_data_conflict', current_revision: 2 });
  await assert.rejects(ctx.stepData(body), { status: 409, conflict: true, details: { current_revision: 2 } });
});

test('host document body works online without cache permissions, local reads and sync still require storage', async () => {
  reset();
  const openStore = () => { throw Object.assign(new Error('denied'), { code: 'EPERM' }); };
  const fetch = async url => {
    assert.equal(url, `${ORIGIN}/api/v4/flightdeck-pg/workspaces/${WS}/docs/${JOB}/body`);
    const data = JSON.stringify({ format: 'document_content_v1', content_model: { content: 'sample' } });
    return Response.json({ body: { encoding: 'base64', base64_data: Buffer.from(data).toString('base64') } });
  };
  const h = io({ openStore, fetch });
  assert.equal(await runHost(['docs', 'show', JOB, '--body'], h.io), EXIT.ok);
  const result = JSON.parse(h.out[0]);
  assert.equal(result.content, 'sample');
  assert.equal(result.cache.stored, false);
  for (const args of [['query', 'SELECT id FROM tasks'], ['sync', 'status']]) {
    assert.equal(await runHost(args, h.io), EXIT.error);
  }
  assert.deepEqual(seen.map(r => r.op), ['hello', 'sign_nip98', 'hello', 'hello']);
});

test('publication and document edits use longer timeouts without retries', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  for (const [op, deadline] of [['hello', 30_000], ['nostr_publish', 90_000], ['doc_update', 90_000]]) {
    const socket = new Socket();
    const write = t.mock.method(socket, 'write', () => true);
    const pending = bridgeRequest({ session: TOKEN }, op, {}, { connectImpl: () => socket });
    socket.emit('connect');
    t.mock.timers.tick(deadline - 1);
    assert.equal(socket.destroyed, false);
    t.mock.timers.tick(1);
    await assert.rejects(pending, /timed out/);
    assert.equal(write.mock.callCount(), 1);
  }
});

test('document updates bind captured base and content to one host operation', async () => {
  reset();
  handlers.hello = () => hello({ operations: [...hello().operations, 'doc_update'] });
  handlers.doc_update = () => ({ v: 1, ok: true, result: { doc: { id: JOB, row_version: 3 } } });
  const h = io();
  const args = ['docs', 'update', JOB, '--row-version', '2', '--body', 'new text'];
  assert.notEqual(await runHost(args, h.io), EXIT.ok);
  assert.equal(await runHost([...args, '--base-version-id', THREAD, '--base-body-sha256-hex', 'f'.repeat(64)], h.io), EXIT.ok, h.err.join());
  assert.deepEqual(seen.map(req => req.op), ['hello', 'hello', 'doc_update']);
  assert.deepEqual(seen.at(-1), {
    v: 1, session: TOKEN, op: 'doc_update', workspace_id: WS, doc_id: JOB, row_version: 2,
    body: 'new text', base_version_id: THREAD, base_body_sha256_hex: 'f'.repeat(64),
  });
  assert.equal(JSON.parse(h.out.at(-1)).doc.row_version, 3);
});

test('document metadata edits fail closed on older hosts or denial', async () => {
  reset();
  const args = ['docs', 'update', JOB, '--row-version', '2', '--title', 'new title'];
  assert.notEqual(await runHost(args, io().io), EXIT.ok);
  handlers.hello = () => hello({ operations: [...hello().operations, 'doc_update'] });
  handlers.doc_update = () => ({ v: 1, ok: false, code: 'operation_denied' });
  assert.notEqual(await runHost(args, io().io), EXIT.ok);
  assert.deepEqual(seen.map(req => req.op), ['hello', 'hello', 'doc_update']);
  assert.equal(seen.at(-1).title, 'new title');
  assert.equal(seen.at(-1).body, undefined);
});

test('session review requires host capability, exact reply and host approval', async () => {
  reset();
  try {
    const args = ['session', 'review', JOB, '--json'];
    const denied = async (argv = args) => {
      const h = io();
      assert.notEqual(await runHost(argv, h.io), EXIT.ok);
      assert.deepEqual(h.out, []);
    };
    await denied();
    handlers.hello = () => hello({ operations: [...hello().operations, 'session_review'] });
    await denied([...args, '--thread', THREAD]);
    await denied(['session', 'review', 'latest']);
    assert.equal(seen.filter(r => r.op === 'session_review').length, 0);
    handlers.session_review = () => ({ v: 1, ok: false, code: 'operation_denied', message: 'untrusted' });
    await denied();
    handlers.session_review = () => ({ v: 1, ok: true, result: { message_id: THREAD } });
    await denied();
    handlers.session_review = req => ({ v: 1, ok: true, result: { message_id: req.message_id, events: [] } });
    const h = io();
    assert.equal(await runHost(args, h.io), EXIT.ok, h.err.join());
    assert.equal(JSON.parse(h.out[0]).session.message_id, JOB);
  } finally { reset(); }
});
test('chat and Routine share scoped content creation without raw storage fallback', async () => {
  const path = join(dir, 'report.html');
  writeFileSync(path, '<h1>Report</h1>');
  const args = ['artefacts', 'create', '--path', path, '--title', 'Report'];
  reset();
  assert.notEqual(await runHost(args, io().io), EXIT.ok);
  assert.deepEqual(seen.map(r => r.op), ['hello']);
  for (const job_kind of ['chat', 'routine']) {
    reset();
    handlers.hello = () => hello({ context: { ...hello().context, job_kind }, operations: [...hello().operations, 'content_create'] });
    handlers.content_create = req => ({ v: 1, ok: true, result: { [req.kind === 'document' ? 'doc' : 'file']: { id: JOB } } });
    assert.notEqual(await runHost([...args, '--channel', JOB], io().io), EXIT.ok);
    assert.notEqual(await runHost([...args, '--workspace', JOB], io().io), EXIT.ok);
    assert.deepEqual(seen.map(r => r.op), ['hello', 'hello']);
    const h = io();
    assert.equal(await runHost(args, h.io), EXIT.ok, h.err.join());
    assert.deepEqual(seen.at(-1), { v: 1, session: TOKEN, op: 'content_create', workspace_id: WS, channel_id: CHANNEL,
      kind: 'html', title: 'Report', content_type: 'text/html', base64_data: Buffer.from('<h1>Report</h1>').toString('base64') });
    assert.equal(await runHost(['files', 'upload', '--path', path], h.io), EXIT.ok, h.err.join());
    assert.equal(seen.at(-1).kind, 'file');
    assert.equal(await runHost(['docs', 'create', '--title', 'Report', '--body', 'body'], h.io), EXIT.ok, h.err.join());
    assert.equal(seen.at(-1).kind, 'document');
    assert.equal(JSON.parse(Buffer.from(seen.at(-1).base64_data, 'base64')).content_model.content, 'body');
    handlers.content_create = () => ({ v: 1, ok: false, code: 'operation_denied' });
    assert.notEqual(await runHost(args, h.io), EXIT.ok);
    assert.deepEqual(seen.slice(-2).map(r => r.op), ['hello', 'content_create']);
  }
});
