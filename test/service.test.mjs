// Ambulando Core: identity, vault, local service, sessions and runtime.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, statSync, existsSync, writeFileSync } from 'node:fs';
import { bech32 } from '@scure/base';
import { createServer } from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { createServer as createHttpServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { generateSecret, normalizePublicKey, npubDecode, npubEncode, parseSecret, publicKeyOf, signWithSecret, toHex, verifyEvent } from '../core/identity.mjs';
import { deviceInfo, enrollAgent, ensureDevice, openAgent, listAgents } from '../core/identity-vault.mjs';
import { ping, remoteSigner, remoteStore, request, startService, stopService } from '../core/service.mjs';
import { resolveRouting, updateSession } from '../core/service-sessions.mjs';
import { layout } from '../core/service-paths.mjs';
import { startFakeNStack } from './remote-fixture.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const homes = [];
const tempHome = () => { const dir = mkdtempSync(join(tmpdir(), 'amb-')); homes.push(dir); return dir; };
const { NODE_TEST_CONTEXT: _ignored, ...parentEnv } = process.env; // keep children out of test-runner mode
const fileEnv = home => ({ ...parentEnv, AMBULANDO_HOME: home, AMBULANDO_KEY_STORE: 'file', AMBULANDO_SYNC_INTERVAL_MS: '0',
  WINGMAN_CAPABILITY: '', WINGMAN_BROKER_URL: '', SESSION_ID: '', AMBULANDO_SESSION_ID: '', AMBULANDO_NPUB: '', AMBULANDO_HOST_SIGNER: '' });
const mode = path => statSync(path).mode & 0o777;

// Drive core/runtime.mjs exactly as the router does, in a child process.
function cli(home, args, { input, env = {} } = {}) {
  const script = `const m = await import(${JSON.stringify(join(ROOT, 'core/runtime.mjs'))});
    const code = await m.run(process.argv.slice(1)); process.exitCode = code === null ? 99 : code;`;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script, '--', ...args],
    { input: input ?? '', encoding: 'utf8', env: { ...fileEnv(home), ...env } });
  let json = null;
  try { json = JSON.parse(result.stdout); } catch {}
  return { code: result.status, stdout: result.stdout, stderr: result.stderr, json };
}

// Async variant, for tests that serve HTTP from this process while the CLI runs.
function cliAsync(home, args, { env = {} } = {}) {
  const script = `const m = await import(${JSON.stringify(join(ROOT, 'core/runtime.mjs'))});
    const code = await m.run(process.argv.slice(1)); process.exitCode = code === null ? 99 : code;`;
  return new Promise(resolvePromise => {
    const child = spawn(process.execPath, ['--input-type=module', '-e', script, '--', ...args],
      { env: { ...fileEnv(home), ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', d => { stdout += d; });
    child.stderr.on('data', d => { stderr += d; });
    child.on('close', code => {
      let json = null;
      try { json = JSON.parse(stdout); } catch {}
      resolvePromise({ code, stdout, stderr, json });
    });
  });
}

test.after(async () => {
  for (const home of homes) {
    await stopService(home).catch(() => {});
    rmSync(home, { recursive: true, force: true });
  }
});

test('identity: BIP-340 signing, verification and bech32 round trips', () => {
  const secret = parseSecret('0000000000000000000000000000000000000000000000000000000000000003');
  // BIP-340 test vector 0 public key.
  assert.equal(publicKeyOf(secret).pubkey, 'f9308a019258c31049344f85f89d5229b531c845836f99b08601f113bce036f9');
  const nsec = bech32.encode('nsec', bech32.toWords(secret));
  assert.equal(toHex(parseSecret(nsec)), toHex(secret));
  assert.throws(() => parseSecret(npubEncode(toHex(secret))), /nsec or 64/);
  const event = signWithSecret({ kind: 1, content: 'hello', tags: [['t', 'x']], created_at: 1700000000 }, secret);
  assert.equal(verifyEvent(event), true);
  assert.equal(verifyEvent({ ...event, content: 'tampered' }), false);
  const { npub, pubkey } = publicKeyOf(generateSecret());
  assert.equal(npubDecode(npub), pubkey);
  assert.deepEqual(normalizePublicKey(pubkey), { pubkey, npub });
  assert.equal(npubEncode(pubkey), npub);
  assert.throws(() => parseSecret('not-a-key'), /nsec or 64-character hex/);
  assert.throws(() => parseSecret('0'.repeat(64)), /valid secp256k1/);
  assert.throws(() => signWithSecret({ kind: 1, content: 'x', pubkey: 'ab'.repeat(32) }, secret), /does not match/);
});

test('vault: keys are encrypted at rest, private, tamper-evident and device is stable', () => {
  const home = tempHome();
  const env = fileEnv(home);
  const secret = generateSecret();
  const secretHex = toHex(secret);
  const { npub } = enrollAgent(home, secret, env);
  const file = join(layout(home).vault, 'agents', `${npub}.json`);
  const raw = readFileSync(file, 'utf8');
  assert.ok(!raw.includes(secretHex), 'secret hex must not be stored in clear');
  assert.equal(mode(file), 0o600);
  assert.equal(mode(layout(home).vault), 0o700);
  assert.equal(mode(join(layout(home).keys, 'wrap.key')), 0o600);
  assert.equal(toHex(openAgent(home, npub, env)), secretHex);
  assert.equal(enrollAgent(home, secret, env).created, false);
  assert.deepEqual(listAgents(home).map(a => a.npub), [npub]);

  const first = ensureDevice(home, env);
  assert.equal(first.created, true);
  assert.notEqual(first.npub, npub);
  assert.equal(ensureDevice(home, env).npub, first.npub);
  assert.equal(deviceInfo(home).npub, first.npub);

  const record = JSON.parse(raw);
  record.pubkey = publicKeyOf(generateSecret()).pubkey; // rebind to another key: AAD mismatch
  writeFileSync(file, JSON.stringify(record));
  assert.throws(() => openAgent(home, npub, env), /cannot be opened/);
});

test('service: signs without exporting keys, proxies the store, isolates identities', async () => {
  const home = tempHome();
  const env = fileEnv(home);
  const { npub } = enrollAgent(home, generateSecret(), env);
  const opened = [];
  const fakeStore = ({ root, npub: who }) => {
    opened.push({ root, who });
    return { upsert: (kind, rows, opts) => ({ kind, count: rows.length, opts }), query: (sql, opts) => ({ columns: ['sql'], rows: [{ sql }], opts }),
      schema: name => ({ name: name ?? null }), search: (text, opts) => [{ text, opts }], close() {} };
  };
  const service = await startService({ home, env, openStore: fakeStore });
  try {
    assert.equal(mode(layout(home).socket), 0o600);
    assert.equal((await ping(home)).pid, process.pid);
    const signed = await remoteSigner(home, npub)({ kind: 27235, content: '', tags: [['u', 'https://example.invalid']] });
    assert.equal(signed.pubkey, npubDecode(npub));
    assert.equal(verifyEvent(signed), true);
    const stranger = publicKeyOf(generateSecret()).npub;
    await assert.rejects(request(home, 'signEvent', { npub: stranger, event: { kind: 1, content: '' } }), /not enrolled/);
    await assert.rejects(request(home, 'exportSecret', { npub }), /unknown method/);
    await assert.rejects(request(home, 'device.signEvent', { event: { kind: 1, content: '' } }), /may only sign/);
    const proof = await request(home, 'device.signEvent', { event: { kind: 27236, content: 'ab'.repeat(32), tags: [] } });
    assert.equal(proof.pubkey, npubDecode(deviceInfo(home).npub));

    const store = remoteStore(home, npub);
    assert.deepEqual(await store.upsert('tasks', [{ id: 1 }], { workspace: 'w' }), { kind: 'tasks', count: 1, opts: { workspace: 'w' } });
    assert.equal((await store.query('SELECT 1', { maxRows: 5 })).opts.maxRows, 5);
    assert.deepEqual(await store.schema('tasks'), { name: 'tasks' });
    assert.deepEqual(await store.search('hello', { limit: 3 }), [{ text: 'hello', opts: { limit: 3 } }]);
    await store.query('SELECT 2');
    assert.deepEqual(opened, [{ root: home, who: npub }], 'one store per identity, shared by callers');
    await assert.rejects(remoteStore(home, stranger).query('SELECT 1'), /not registered/);

    const audit = readFileSync(layout(home).audit, 'utf8');
    assert.match(audit, /"op":"sign"/);
    assert.ok(!audit.includes(toHex(openAgent(home, npub, env))));
  } finally {
    await service.shutdown('test');
  }
  assert.equal(existsSync(layout(home).socket), false);
  assert.equal(await ping(home), null);
});

test('service: a second instance for the same home is refused', async () => {
  const home = tempHome();
  const env = fileEnv(home);
  const service = await startService({ home, env, openStore: () => ({}) });
  try {
    await assert.rejects(startService({ home, env }), /another Ambulando service/);
  } finally { await service.shutdown('test'); }
});

test('retired generic host signer: AMBULANDO_HOST_SIGNER fails closed and is never used to sign', async () => {
  const home = tempHome();
  const secret = generateSecret();
  const { npub } = publicKeyOf(secret);
  const socket = join(home, 'host.sock');
  const requests = [];
  // A socket that would sign anything: the CLI must never connect to it.
  const server = createServer(sock => { requests.push('connect'); sock.end(); });
  await new Promise(r => server.listen(socket, r));
  try {
    assert.equal(cli(home, ['init', '--generate']).code, 0);
    const env = { AMBULANDO_HOST_SIGNER: socket, AMBULANDO_HOST_NPUB: npub };
    for (const args of [['whoami'], ['init', '--host'], ['tasks', 'list', '--channel', '22222222-3333-4444-8555-666666666666']]) {
      const r = cli(home, args, { env });
      assert.equal(r.code, 2, `${args.join(' ')}: ${r.stderr}`);
      assert.match(r.stderr, /host_signer_retired/);
    }
    assert.deepEqual(requests, []);
    assert.equal(existsSync(join(ROOT, 'core', 'identity-host.mjs')), false, 'the generic host signer module is removed');
    // Without the variable the vault identity works; --host is no longer an init mode.
    assert.equal(cli(home, ['whoami']).code, 0);
  } finally { server.close(); await stopService(home).catch(() => {}); }
});

test('sessions: explicit flags win, session fills gaps, no session inherits nothing', () => {
  const session = { context: { workspace: 'w1', channel: 'c1', thread: 't1' } };
  assert.deepEqual(resolveRouting({ thread: 't2' }, session).routing, { workspace: 'w1', channel: 'c1', thread: 't2' });
  assert.deepEqual(resolveRouting({}, null).routing, {});
  const home = tempHome();
  const { npub } = publicKeyOf(generateSecret());
  assert.throws(() => updateSession(home, npub, null, { thread: 't' }), /session ID is required/);
  assert.throws(() => updateSession(home, npub, '../x', { thread: 't' }), /unsafe/);
  assert.throws(() => updateSession(home, npub, 's1', { thread: 'bad value' }), /invalid thread/);
});

test('runtime: protected enrolment, lifecycle, session isolation and SQL via auto-started service', () => {
  const home = tempHome();
  const secret = generateSecret();
  const nsecLike = toHex(secret);

  assert.equal(cli(home, ['init', '--nsec', nsecLike]).code, 2, 'secrets as arguments are refused');
  assert.equal(cli(home, ['whoami']).code, 2);
  const init = cli(home, ['init', '--secret-stdin', '--backend', 'https://nstack.example.invalid'], { input: `${nsecLike}\n` });
  assert.equal(init.code, 0, init.stderr);
  assert.equal(init.json.npub, publicKeyOf(secret).npub);
  assert.ok(!init.stdout.includes(nsecLike) && !init.stderr.includes(nsecLike));
  assert.ok(init.json.device.npub.startsWith('npub1'));
  const npub = init.json.npub;

  const who = cli(home, ['whoami']);
  assert.equal(who.json.npub, npub);
  assert.equal(who.json.signer, 'vault');
  assert.equal(who.json.device.npub, init.json.device.npub);

  // Two sessions on one identity keep independent routing.
  const a = cli(home, ['session', 'start', '--channel', 'chanA', '--thread', 'threadA']).json.session.id;
  const b = cli(home, ['session', 'start', '--channel', 'chanB']).json.session.id;
  cli(home, ['context', 'set', '--thread', 'threadB'], { env: { AMBULANDO_SESSION_ID: b } });
  assert.deepEqual(cli(home, ['context'], { env: { AMBULANDO_SESSION_ID: a } }).json.routing, { channel: 'chanA', thread: 'threadA' });
  assert.deepEqual(cli(home, ['context', '--session', b]).json.routing, { channel: 'chanB', thread: 'threadB' });
  assert.deepEqual(cli(home, ['context']).json.routing, {}, 'no session ID: nothing inherited');
  assert.equal(cli(home, ['context', 'set', '--thread', 'x']).code, 2);
  assert.equal(cli(home, ['sessions', 'list']).json.sessions.length, 2);
  assert.equal(cli(home, ['session', 'end', '--session', a]).json.ended, true);

  // SQL commands auto-start the per-user service and use the real store.
  const schema = cli(home, ['schema']);
  assert.equal(schema.code, 0, schema.stderr);
  assert.ok(Array.isArray(schema.json.views));
  const status = cli(home, ['status']);
  assert.equal(status.json.service.running, true);
  const pid = status.json.service.pid;
  const query = cli(home, ['query', '--json', 'SELECT 1 AS one']);
  assert.equal(query.code, 0, query.stderr);
  assert.deepEqual(query.json.rows, [{ one: 1 }]);
  assert.notEqual(cli(home, ['query', 'DELETE FROM tasks']).code, 0, 'SQL is read-only');
  assert.equal(cli(home, ['status']).json.service.pid, pid, 'one shared service');

  const doctor = cli(home, ['doctor']);
  assert.equal(doctor.code, 0, doctor.stdout);

  assert.equal(cli(home, ['stop']).json.stopped, true);
  assert.equal(cli(home, ['status']).json.service.running, false);
  assert.deepEqual(readdirSync(layout(home).runtime).filter(f => f.startsWith('service.') && f !== 'service.log'), []);
});

test('runtime: managed broker, help and legacy namespaces fall back (null)', () => {
  const home = tempHome();
  const managed = { WINGMAN_CAPABILITY: 'cap', WINGMAN_BROKER_URL: 'http://127.0.0.1:1' };
  assert.equal(cli(home, ['tasks', 'list'], { env: managed }).code, 99);
  assert.equal(cli(home, ['whoami'], { env: managed }).code, 99);
  assert.equal(cli(home, ['flightdeck', 'context']).code, 99);
  assert.equal(cli(home, ['--help']).code, 99);
  assert.equal(cli(home, []).code, 99);
  assert.equal(cli(home, ['tasks', 'list']).code, 99, 'no enrolled identity: legacy path');
  const status = cli(home, ['status'], { env: managed });
  assert.equal(status.json.managedBroker, true);
});

test('runtime: host bridge fails closed and never uses an enrolled key', () => {
  const home = tempHome();
  assert.equal(cli(home, ['init', '--generate']).code, 0);
  for (const args of [['whoami'], ['tasks', 'list'], ['flightdeck', 'context'], []]) {
    const result = cli(home, args, { env: { AMBULANDO_HOST_BRIDGE: 'v1' } });
    assert.notEqual(result.code, 0, `${args.join(' ')} must fail closed`);
    assert.notEqual(result.code, 99, `${args.join(' ')} must not fall back`);
    assert.equal(result.stdout, '');
  }
  assert.equal(existsSync(layout(home).audit), false, 'no local signature was made');
});

test('runtime: devices subcommands use enrol with the agent and device signers', async () => {
  const home = tempHome();
  const workspace = '20000000-0000-4000-8000-0000000000a1';
  const seen = [];
  const server = createHttpServer((req, res) => {
    const auth = JSON.parse(Buffer.from(String(req.headers.authorization).replace(/^Nostr /, ''), 'base64').toString());
    seen.push({ path: req.url, auth });
    res.setHeader('content-type', 'application/json');
    if (req.url.includes('/attest')) { res.statusCode = 404; res.end(JSON.stringify({ code: 'not_attested' })); return; }
    if (req.url.endsWith('/challenge')) { res.statusCode = 403; res.end(JSON.stringify({ code: 'forbidden', error: 'workspace.manage required' })); return; }
    res.end(JSON.stringify({ agent_devices: [] }));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const backend = `http://127.0.0.1:${server.address().port}`;
  try {
    const init = cli(home, ['init', '--generate', '--backend', backend, '--workspace', workspace]);
    assert.equal(init.code, 0, init.stderr);
    const list = await cliAsync(home, ['devices', 'list']);
    assert.equal(list.code, 0, list.stderr);
    assert.deepEqual(list.json, { ok: true, action: 'list', agent_devices: [] });
    const attest = await cliAsync(home, ['devices', 'attest']);
    assert.equal(attest.code, 0, attest.stderr);
    assert.equal(attest.json.attested, false);
    assert.equal(attest.json.device_npub, init.json.device.npub);
    assert.equal((await cliAsync(home, ['devices', 'bogus'])).code, 2);
    // Owner actions are signed by the agent itself; there is no escalation to an owner/broker signer.
    const challenge = await cliAsync(home, ['devices', 'challenge', '--as', init.json.npub],
      { env: { WINGMAN_CAPABILITY: 'cap', WINGMAN_BROKER_URL: 'http://127.0.0.1:1' } });
    assert.equal(challenge.code, 77, 'an NStack 403 is a refusal (exit 77)');
    const refusal = JSON.parse(challenge.stderr);
    assert.equal(refusal.code, 'forbidden');
    assert.equal(refusal.error, 'workspace.manage required', 'NStack text is kept');
    assert.equal(refusal.status, 403);
  } finally {
    server.close();
    await stopService(home).catch(() => {});
  }
  assert.equal(seen.length, 3);
  assert.match(seen[0].path, new RegExp(`/workspaces/${workspace}/agent-devices$`));
  assert.equal(seen[0].auth.pubkey, npubDecode(cli(home, ['whoami']).json.npub), 'list signed by the agent');
  assert.equal(seen[1].auth.pubkey, npubDecode(deviceInfo(home).npub), 'attest signed by the device');
  assert.equal(seen[2].auth.pubkey, seen[0].auth.pubkey, 'challenge signed by the agent, not an owner key');
  assert.ok(seen.every(entry => verifyEvent(entry.auth) && entry.auth.kind === 27235));
});

test('runtime: sessions share one synced SQL store while keeping separate context (foreground and background sync)', async () => {
  const home = tempHome();
  const WS = '20000000-0000-4000-8000-0000000000a1';
  const CH1 = '10000000-0000-4000-8000-0000000000c1', CH2 = '40000000-0000-4000-8000-0000000000c2';
  const T1 = '30000000-0000-4000-8000-0000000000e1';
  const secret = generateSecret();
  const { pubkey } = publicKeyOf(secret);
  const P = `/api/v4/flightdeck-pg/workspaces/${WS}/record-sync`;
  const change = (family, id, version, row) => ({ family, id, operation: 'upsert', version: String(version), workspace_id: WS, scope_id: null, channel_id: CH1, row });
  const pages = {
    p0: { mode: 'snapshot', changes: [change('task', 't1', 10, { id: 't1', title: 'Draft', state: 'review', row_version: 1 }),
      change('message', 'm1', 10, { id: 'm1', thread_id: T1, body: 'hello world' })], next_cursor: 'd1', has_more: false, snapshot_complete: true },
    d1: { mode: 'delta', changes: [], next_cursor: 'd1', has_more: false, snapshot_complete: true },
  };
  const clients = new Map();
  const fake = await startFakeNStack({
    [`POST ${P}/clients/:id`]: ({ params }) => (clients.set(params.id, 0n), { body: { protocol_version: 2, client_id: params.id, initial_cursor: 'p0', checkpoint_cursor: null, checkpoint_revision: '0' } }),
    [`GET ${P}/clients/:id`]: ({ params }) => ({ body: { client_id: params.id, checkpoint_revision: String(clients.get(params.id)) } }),
    [`POST ${P}/clients/:id/ack`]: ({ params, body }) => {
      const next = clients.get(params.id) + 1n; clients.set(params.id, next);
      return { body: { client_id: params.id, checkpoint_cursor: body.cursor, checkpoint_revision: String(next) } };
    },
    [`GET ${P}`]: ({ query }) => ({ body: { protocol_version: 2, client_id: query.client_id, checkpoint_revision: String(clients.get(query.client_id)), actors: [], partitions_complete: [], ...pages[query.cursor] } }),
    [`GET /api/v4/flightdeck-pg/workspaces/${WS}/search`]: () => ({ body: { results: [{ id: 'remote-hit' }] } }),
  }, { pubkeyHex: pubkey });
  try {
    const init = cli(home, ['init', '--secret-stdin', '--backend', fake.backend, '--workspace', WS], { input: toHex(secret) });
    assert.equal(init.code, 0, init.stderr);
    const a = cli(home, ['session', 'start', '--workspace', WS, '--channel', CH1, '--thread', T1]).json.session.id;
    const b = cli(home, ['session', 'start', '--workspace', WS, '--channel', CH2]).json.session.id;
    const inA = { env: { AMBULANDO_SESSION_ID: a } }, inB = { env: { AMBULANDO_SESSION_ID: b } };

    // Session A syncs (workspace from its context, backend from config); NIP-98 checked by the fake.
    const sync = await cliAsync(home, ['sync'], inA);
    assert.equal(sync.code, 0, sync.stderr + sync.stdout);
    assert.equal(sync.json.ok, true);
    assert.ok(sync.json.changes >= 2, sync.stdout);
    assert.ok(fake.requests.every(r => r.auth.ok), 'every request carried valid NIP-98 for the agent');

    // Session B reads the same shared database; concurrent queries from both sessions agree.
    const sql = "SELECT id, title, state FROM tasks ORDER BY id";
    const [qa, qb] = await Promise.all([cliAsync(home, ['query', '--json', sql], inA), cliAsync(home, ['query', '--json', sql], inB)]);
    assert.equal(qa.code, 0, qa.stderr);
    assert.deepEqual(qa.json.rows, [{ id: 't1', title: 'Draft', state: 'review' }]);
    assert.deepEqual(qb.json.rows, qa.json.rows);
    const search = await cliAsync(home, ['search', 'hello'], inB);
    assert.equal(search.code, 0, search.stderr);
    assert.equal(search.json.source, 'local');
    assert.ok(search.json.results.some(hit => hit.id === 'm1'));
    // `search --q` is the NStack search, not shadowed by the local index.
    const remoteSearch = await cliAsync(home, ['search', '--q', 'hello'], inB);
    assert.equal(remoteSearch.code, 0, remoteSearch.stderr + remoteSearch.stdout);
    assert.equal(remoteSearch.json.command, 'search');
    assert.deepEqual(remoteSearch.json.results, [{ id: 'remote-hit' }]);
    assert.equal(fake.requests.filter(r => r.path.endsWith('/search')).at(-1).query.q, 'hello');
    const status = await cliAsync(home, ['sync', 'status'], inB);
    assert.equal(status.code, 0, status.stderr + status.stdout);
    assert.notEqual(await cliAsync(home, ['query', "UPDATE tasks SET title = 'x'"], inA).then(r => r.code), 0, 'SQL is read-only');

    // Context stays per session; a one-off flag does not leak into the session.
    assert.deepEqual(cli(home, ['context'], inA).json.routing, { workspace: WS, channel: CH1, thread: T1 });
    assert.deepEqual(cli(home, ['context', '--thread', T1], inB).json.routing, { workspace: WS, channel: CH2, thread: T1 });
    assert.deepEqual(cli(home, ['context'], inB).json.routing, { workspace: WS, channel: CH2 });
    const pids = new Set([cli(home, ['status'], inA).json.service.pid, cli(home, ['status'], inB).json.service.pid]);
    assert.equal(pids.size, 1, 'one shared service for both sessions');

    // Background sync in the service picks up a later delta without any session asking.
    cli(home, ['stop']);
    pages.d1 = { ...pages.d1, changes: [change('task', 't1', 12, { id: 't1', title: 'Final', state: 'done', row_version: 2 })] };
    const started = await cliAsync(home, ['start'], { env: { AMBULANDO_SYNC_INTERVAL_MS: '150' } });
    assert.equal(started.code, 0, started.stderr);
    let rows;
    for (let i = 0; i < 60; i++) {
      await new Promise(r => setTimeout(r, 100));
      rows = (await cliAsync(home, ['query', '--json', sql], inB)).json?.rows;
      if (rows?.[0]?.title === 'Final') break;
    }
    assert.deepEqual(rows, [{ id: 't1', title: 'Final', state: 'done' }]);
    const last = (await cliAsync(home, ['status'])).json.service.sync.last[init.json.npub];
    assert.equal(last.ok, true);
  } finally {
    await stopService(home).catch(() => {});
    await fake.close();
  }
});
