// Regressions for the shared-service concurrency review (task 7482):
//  1. a runaway query must not freeze the shared service;
//  2. a stale service.lock (PID reused, foreign content) must not block startup,
//     and concurrent starters converge on one service;
//  3. concurrent first use must keep exactly one device key;
//  4. concurrent config (and session) updates must not drop entries;
//  5. the shared service must not inherit the starting session's environment.
// Plus the device-key signing policy.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deviceInfo } from '../core/identity-vault.mjs';
import { deviceEventPolicy, ensureService, ping, request, serviceEnvironment, startService, stopService } from '../core/service.mjs';
import { layout, readConfig } from '../core/service-paths.mjs';
import { readSession } from '../core/service-sessions.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const homes = [];
const tempHome = () => { const dir = mkdtempSync(join(tmpdir(), 'amb-cc-')); homes.push(dir); return dir; };
const { NODE_TEST_CONTEXT: _ignored, ...parentEnv } = process.env;
const baseEnv = home => ({ ...parentEnv, AMBULANDO_HOME: home, AMBULANDO_KEY_STORE: 'file', AMBULANDO_SYNC_INTERVAL_MS: '0',
  WINGMAN_CAPABILITY: '', WINGMAN_BROKER_URL: '', SESSION_ID: '', AMBULANDO_SESSION_ID: '', AMBULANDO_NPUB: '',
  AMBULANDO_HOST_SIGNER: '', AMBULANDO_HOST_BRIDGE: '' });

const RUNTIME = `const m = await import(${JSON.stringify(join(ROOT, 'core/runtime.mjs'))});
  const code = await m.run(process.argv.slice(1)); process.exitCode = code === null ? 99 : code;`;

function run(args, env, { script = RUNTIME } = {}) {
  return new Promise(resolvePromise => {
    const started = Date.now();
    const child = spawn(process.execPath, ['--input-type=module', '--disable-warning=ExperimentalWarning', '-e', script, '--', ...args],
      { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', d => { stdout += d; });
    child.stderr.on('data', d => { stderr += d; });
    child.on('close', code => {
      let json = null;
      try { json = JSON.parse(stdout); } catch {}
      resolvePromise({ code, stdout, stderr, json, ms: Date.now() - started });
    });
  });
}
const cli = (home, args, env = {}) => run(args, { ...baseEnv(home), ...env });

// Run `body` (an async function source taking (lib, i)) in N processes released together.
async function race(n, imports, body, env) {
  const at = Date.now() + 700;
  const script = `${imports}
    const i = Number(process.argv[1]);
    while (Date.now() < ${at}) {}
    const out = await (${body})(i);
    process.stdout.write(JSON.stringify(out ?? null));`;
  const results = await Promise.all(Array.from({ length: n }, (_, i) => run([String(i)], env, { script })));
  for (const r of results) assert.equal(r.code, 0, r.stderr);
  return results.map(r => r.json);
}
const imp = (names, file) => `import { ${names} } from ${JSON.stringify(join(ROOT, 'core', file))};`;

test.after(async () => {
  for (const home of homes) {
    await stopService(home).catch(() => {});
    rmSync(home, { recursive: true, force: true });
  }
});

test('1. a runaway query is stopped and never blocks other sessions or identities', async () => {
  const home = tempHome();
  const env = { AMBULANDO_QUERY_TIMEOUT_MS: '1500' };
  const first = await cli(home, ['init', '--generate'], env);
  assert.equal(first.code, 0, first.stderr);
  const second = await cli(home, ['init', '--generate'], env);
  assert.equal(second.code, 0, second.stderr);
  assert.equal((await cli(home, ['query', '--json', 'SELECT COUNT(*) AS n FROM tasks'], env)).code, 0);
  const servicePid = (await ping(home)).pid;

  const runaway = cli(home, ['query', '--json', 'WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x + 1 FROM c) SELECT COUNT(*) FROM c'], env);
  await new Promise(r => setTimeout(r, 400));
  // While it runs: the service answers, the same identity and another identity can query.
  const t0 = Date.now();
  assert.ok(await ping(home));
  assert.ok(Date.now() - t0 < 1000, 'ping must stay responsive');
  const [same, other] = await Promise.all([
    cli(home, ['query', '--json', 'SELECT 1 AS one'], env),
    cli(home, ['query', '--json', '--as', second.json.npub, 'SELECT 2 AS two'], env),
  ]);
  assert.equal(same.code, 0, same.stderr);
  assert.deepEqual(same.json.rows, [{ one: 1 }]);
  assert.equal(other.code, 0, other.stderr);
  assert.deepEqual(other.json.rows, [{ two: 2 }]);

  const stopped = await runaway;
  assert.notEqual(stopped.code, 0);
  assert.match(stopped.stdout + stopped.stderr, /query_timeout|exceeded 1500 ms/);
  assert.ok(stopped.ms < 8000, `runaway query took ${stopped.ms} ms`);
  assert.equal((await ping(home)).pid, servicePid, 'the shared service survives');
  const status = await request(home, 'status');
  assert.equal(status.queries.active, 0);
  // Write attempts and raw tables are still refused in the isolated query process.
  const write = await cli(home, ['query', '--json', 'DELETE FROM tasks'], env);
  assert.notEqual(write.code, 0);
  assert.match(write.stdout + write.stderr, /read_only|read-only|Only/i);
});

test('1b. queries beyond the concurrency and queue bounds fail fast with busy', async () => {
  const { QueryLimiter } = await import('../core/service-query.mjs');
  const limiter = new QueryLimiter({ maxConcurrent: 1, maxQueued: 1 });
  let release;
  const blocker = limiter.run(() => new Promise(r => { release = r; }));
  const queued = limiter.run(async () => 'queued-ran');
  await assert.rejects(limiter.run(async () => 'x'), error => error.code === 'busy');
  assert.deepEqual(limiter.stats(), { active: 1, waiting: 1, maxConcurrent: 1, maxQueued: 1 });
  release('done');
  assert.equal(await blocker, 'done');
  assert.equal(await queued, 'queued-ran');
  assert.equal(limiter.stats().active, 0);
});

test('2. a stale service.lock with a reused PID or foreign content does not block startup', async () => {
  // Reviewer repro: `echo 1 > service.lock` (PID 1 is always alive).
  const home = tempHome();
  const enrolled = await cli(home, ['init', '--generate']);
  assert.equal(enrolled.code, 0, enrolled.stderr);
  const paths = layout(home);
  mkdirSync(paths.runtime, { recursive: true, mode: 0o700 });
  writeFileSync(paths.lock, '1\n');
  const result = await cli(home, ['query', '--json', 'SELECT 1 AS one']);
  assert.equal(result.code, 0, result.stderr);
  assert.ok(result.ms < 6000, `startup took ${result.ms} ms`);
  const info = await ping(home);
  assert.equal(JSON.parse(readFileSync(paths.lock, 'utf8')).pid, info.pid);
  await stopService(home);

  // A well-formed lock whose PID is alive but now belongs to another process:
  // refused while its lease is fresh, taken over once the lease has lapsed.
  const env = { ...baseEnv(home), AMBULANDO_SYNC_INTERVAL_MS: '0' };
  writeFileSync(paths.lock, JSON.stringify({ pid: process.pid, nonce: 'reused', at: new Date().toISOString() }));
  await assert.rejects(startService({ home, env, lockLeaseMs: 2000 }), /another Ambulando service/);
  const old = new Date(Date.now() - 10000);
  utimesSync(paths.lock, old, old);
  const service = await startService({ home, env, lockLeaseMs: 2000 });
  try { assert.equal((await ping(home)).pid, process.pid); } finally { await service.shutdown('test'); }
});

test('2b. an instance that lost its lock steps down without removing the new owner\'s files', async () => {
  const home = tempHome();
  const env = { ...baseEnv(home) };
  const service = await startService({ home, env, lockLeaseMs: 600 });
  const paths = layout(home);
  writeFileSync(paths.lock, JSON.stringify({ pid: process.pid, nonce: 'usurper', at: new Date().toISOString() }));
  const outcome = await Promise.race([service.closed.then(() => 'stopped'), new Promise(r => setTimeout(() => r('still running'), 3000))]);
  assert.equal(outcome, 'stopped');
  assert.equal(JSON.parse(readFileSync(paths.lock, 'utf8')).nonce, 'usurper');
});

test('2c. concurrent starters converge on one service', async () => {
  const home = tempHome();
  assert.equal((await cli(home, ['init', '--generate'])).code, 0);
  const results = await Promise.all(Array.from({ length: 6 }, () => cli(home, ['query', '--json', 'SELECT 1 AS one'])));
  for (const r of results) assert.equal(r.code, 0, r.stderr);
  const owner = JSON.parse(readFileSync(layout(home).lock, 'utf8')).pid;
  assert.equal((await ping(home)).pid, owner);
  // No second daemon survives for this home.
  const daemons = spawnSync('pgrep', ['-f', 'service-main.mjs'], { encoding: 'utf8' }).stdout.trim().split('\n').filter(Boolean).map(Number)
    .filter(pid => spawnSync('ps', ['eww', '-o', 'command=', '-p', String(pid)], { encoding: 'utf8' }).stdout.includes(`AMBULANDO_HOME=${home}`));
  if (daemons.length) assert.deepEqual(daemons, [owner]);
});

test('3. concurrent first use keeps exactly one device key', async () => {
  for (let round = 0; round < 3; round++) {
    const home = tempHome();
    const env = baseEnv(home);
    const npubs = await race(8, imp('ensureDevice, openDevice', 'identity-vault.mjs') + imp('publicKeyOf', 'identity.mjs'),
      `async () => {
        const d = ensureDevice(${JSON.stringify(home)}, process.env);
        // The wrapping key every process ends up with must open the kept record.
        return [d.npub, publicKeyOf(openDevice(${JSON.stringify(home)}, process.env)).npub];
      }`, env);
    const kept = deviceInfo(home).npub;
    assert.deepEqual([...new Set(npubs.flat())], [kept], `round ${round}: ${JSON.stringify(npubs)}`);
  }
});

test('4. concurrent config and session updates keep every entry', async () => {
  for (let round = 0; round < 3; round++) {
    const home = tempHome();
    const env = baseEnv(home);
    await race(8, imp('updateConfig', 'service-paths.mjs'), `async i => {
      for (let j = 0; j < 5; j++) updateConfig(${JSON.stringify(home)}, c => { c.identities['id-' + i + '-' + j] = { n: j }; });
    }`, env);
    assert.equal(Object.keys(readConfig(home).identities).length, 40, `round ${round}`);
  }
  const home = tempHome();
  const npub = 'npub1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq';
  await race(6, imp('updateSession, CONTEXT_FIELDS', 'service-sessions.mjs'), `async i => {
    updateSession(${JSON.stringify(home)}, ${JSON.stringify(npub)}, 's1', { [CONTEXT_FIELDS[i]]: 'v' + i });
  }`, baseEnv(home));
  assert.equal(Object.keys(readSession(home, npub, 's1').context).length, 6);
});

test('5. the shared service does not inherit the starting session\'s environment', async () => {
  const leaky = {
    PATH: process.env.PATH, HOME: process.env.HOME, AMBULANDO_KEY_STORE: 'file', AMBULANDO_SYNC_INTERVAL_MS: '0',
    SESSION_ID: 'session-a', AMBULANDO_SESSION_ID: 'session-a', WINGMAN_URL: 'http://127.0.0.1:1', WINGMAN_CAPABILITY: 'cap-secret',
    WINGMAN_BROKER_URL: 'http://127.0.0.1:2', AMBULANDO_HOST_BRIDGE: '/tmp/x', AMBULANDO_NPUB: 'npub1x', GITHUB_TOKEN: 'ghp-secret',
    OPENAI_API_KEY: 'sk-secret', AMBULANDO_HOME: '/elsewhere',
  };
  const home = tempHome();
  const clean = serviceEnvironment(leaky, home);
  assert.deepEqual(Object.keys(clean).sort(), ['AMBULANDO_HOME', 'AMBULANDO_KEY_STORE', 'AMBULANDO_SYNC_INTERVAL_MS', 'HOME', 'PATH'].filter(k => clean[k] !== undefined).sort());
  assert.equal(clean.AMBULANDO_HOME, home);

  // End to end: inspect the real daemon's environment (macOS/BSD `ps eww`).
  const info = await ensureService(home, { env: leaky });
  const ps = spawnSync('ps', ['eww', '-o', 'command=', '-p', String(info.pid)], { encoding: 'utf8' });
  if (ps.status !== 0 || !/\bPATH=/.test(ps.stdout)) return; // environment not observable here
  for (const marker of ['SESSION_ID=', 'WINGMAN_URL=', 'WINGMAN_CAPABILITY=', 'WINGMAN_BROKER_URL=', 'AMBULANDO_HOST_BRIDGE=',
    'AMBULANDO_NPUB=', 'GITHUB_TOKEN=', 'OPENAI_API_KEY=', 'session-a', 'secret']) {
    assert.ok(!ps.stdout.includes(marker), `service environment contains ${marker}`);
  }
  assert.ok(ps.stdout.includes(`AMBULANDO_HOME=${home}`));
});

test('device key signs only enrolment proofs and attestation NIP-98', () => {
  const now = Math.floor(Date.now() / 1000);
  const ws = '2e5caefd-dd65-45d2-b747-ee874e8e5fc9';
  const agent = 'npub1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq';
  const attest = `https://nstack.example/api/v4/flightdeck-pg/workspaces/${ws}/agent-devices/attest?agent_npub=${agent}`;
  const nip98 = (u, method = 'GET', extra = {}) => ({ kind: 27235, created_at: now, content: '', tags: [['u', u], ['method', method]], ...extra });
  assert.doesNotThrow(() => deviceEventPolicy(nip98(attest), now));
  assert.doesNotThrow(() => deviceEventPolicy({ kind: 27236, created_at: now, content: 'ab'.repeat(32), tags: [] }, now));
  const refused = [
    { kind: 1, content: 'hi', tags: [] },
    { kind: 27236, content: 'arbitrary text', tags: [] },
    { kind: 27236, content: 'ab'.repeat(32), tags: [['p', 'x']] },
    nip98(`https://nstack.example/api/v4/flightdeck-pg/workspaces/${ws}/messages`),
    nip98(`https://evil.example/anything`),
    nip98(attest, 'POST'),
    nip98(`${attest}&extra=1`),
    nip98(attest.replace('https:', 'http:')),
    nip98(attest, 'GET', { tags: [['u', attest], ['method', 'GET'], ['payload', 'ab'.repeat(32)]] }),
    nip98(attest, 'GET', { created_at: now - 3600 }),
  ];
  for (const event of refused) assert.throws(() => deviceEventPolicy(event, now), error => error.code === 'denied', JSON.stringify(event));
});
