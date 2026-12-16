// Ambulando local service: one per OS user (per AMBULANDO_HOME), started
// automatically on demand. It is the only process that holds decrypted agent
// keys; clients obtain signatures, never secrets. It also owns each identity's
// store connection so concurrent sessions share one database and sync loop.
//
// Transport: newline-delimited JSON over a Unix domain socket in the 0700
// runtime directory (socket mode 0600), i.e. same-OS-user access only.
import { createServer, connect } from 'node:net';
import { spawn } from 'node:child_process';
import { appendFileSync, chmodSync, existsSync, openSync, readFileSync, unlinkSync, utimesSync, writeFileSync, closeSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { breakStaleLock, createExclusive, ensurePrivateDir, layout, newLockContent, pidAlive, readConfig, readLockFile } from './service-paths.mjs';
import { QUERY_DEFAULTS, QueryLimiter, runBoundedQuery } from './service-query.mjs';
import { deviceInfo, ensureDevice, hasAgent, openAgent, openDevice } from './identity-vault.mjs';
import { normalizePublicKey, signWithSecret } from './identity.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const SERVICE_PROTOCOL = 1;
export const packageVersion = (() => {
  try { return JSON.parse(readFileSync(join(here, '..', 'package.json'), 'utf8')).version; } catch { return 'unknown'; }
})();

const MAX_SOCKET_PATH = 103;
const MAX_LINE = 16 * 1024 * 1024;
const DEVICE_KINDS = new Set([27235, 27236]);
// Service lock lease: the owner refreshes the lock file's mtime every
// lease/3 ms. A lock whose holder is gone, whose content is not a service
// lock, or whose lease lapsed (PID reused by another process) is stale.
export const DEFAULT_LOCK_LEASE_MS = 15000;
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const ATTEST_PATH = new RegExp(`^(?:/[^?#]*)?/api/v4/flightdeck-pg/workspaces/${UUID}/agent-devices/attest$`);
const NPUB = /^npub1[02-9ac-hj-np-z]{58}$/;
const DEVICE_NIP98_SKEW_SECONDS = 120;

// Environment passed to the shared service. The service outlives the session
// that happened to start it and serves every session and identity, so it gets
// only process basics, network/TLS settings and its own AMBULANDO_* settings;
// never session routing, broker capabilities, host-bridge credentials or tokens.
const SERVICE_ENV_NAMES = new Set([
  'PATH', 'HOME', 'USER', 'LOGNAME', 'TMPDIR', 'LANG', 'LC_ALL', 'LC_CTYPE', 'TZ',
  'SSL_CERT_FILE', 'SSL_CERT_DIR', 'NODE_EXTRA_CA_CERTS', 'NODE_USE_ENV_PROXY',
  'HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'NO_PROXY', 'no_proxy',
  'AMBULANDO_KEY_STORE', 'AMBULANDO_SYNC_INTERVAL_MS', 'AMBULANDO_SERVICE_IDLE_MS',
  'AMBULANDO_QUERY_TIMEOUT_MS', 'AMBULANDO_LOCK_LEASE_MS',
]);

export function serviceEnvironment(env, home) {
  const out = {};
  for (const [name, value] of Object.entries(env ?? {})) {
    if (SERVICE_ENV_NAMES.has(name) && typeof value === 'string' && value !== '') out[name] = value;
  }
  out.AMBULANDO_HOME = home;
  return out;
}

/**
 * The device key is for agent-device enrolment only: kind 27236 proofs
 * (empty tags, a SHA-256 statement digest) and kind 27235 NIP-98 for the
 * read-only attestation endpoint. Anything else is refused.
 */
export function deviceEventPolicy(event, nowSeconds = Math.floor(Date.now() / 1000)) {
  const deny = reason => { throw Object.assign(new Error(`device key refused: ${reason}`), { code: 'denied' }); };
  if (!DEVICE_KINDS.has(event?.kind)) deny(`may only sign kinds ${[...DEVICE_KINDS].join(', ')}`);
  const tags = event.tags ?? [];
  if (event.kind === 27236) {
    if (!Array.isArray(tags) || tags.length) deny('proofs carry no tags');
    if (!/^[0-9a-f]{64}$/.test(event.content ?? '')) deny('proof content must be a statement digest');
    return;
  }
  if ((event.content ?? '') !== '') deny('NIP-98 content must be empty');
  if (!Array.isArray(tags) || tags.length !== 2 || tags[0]?.[0] !== 'u' || tags[1]?.[0] !== 'method'
    || tags.some(t => !Array.isArray(t) || t.length !== 2)) deny('NIP-98 tags must be exactly u and method');
  if (tags[1][1] !== 'GET') deny('only GET is allowed');
  let url;
  try { url = new URL(tags[0][1]); } catch { deny('invalid u tag'); }
  if (url.username || url.password || url.hash) deny('URL must not carry credentials or a fragment');
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) deny('URL must be https (or loopback http)');
  if (!ATTEST_PATH.test(url.pathname)) deny('URL is not the agent-device attestation endpoint');
  const keys = [...url.searchParams.keys()];
  if (keys.length !== 1 || keys[0] !== 'agent_npub' || !NPUB.test(url.searchParams.get('agent_npub'))) deny('attestation query must be a single agent_npub');
  if (event.created_at !== undefined && Math.abs(event.created_at - nowSeconds) > DEVICE_NIP98_SKEW_SECONDS) deny('created_at is not current');
}

function checkSocketPath(path) {
  if (Buffer.byteLength(path) > MAX_SOCKET_PATH) throw new Error(`service socket path is too long (${path}); set a shorter AMBULANDO_HOME`);
}

// ---------------------------------------------------------------- client

export function request(home, method, params = {}, { timeoutMs = 30000 } = {}) {
  const { socket } = layout(home);
  checkSocketPath(socket);
  return new Promise((resolvePromise, reject) => {
    const id = `${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const sock = connect(socket);
    let buffer = '';
    const timer = setTimeout(() => { sock.destroy(); reject(Object.assign(new Error(`service ${method} timed out`), { code: 'ETIMEDOUT' })); }, timeoutMs);
    sock.setEncoding('utf8');
    sock.on('error', error => { clearTimeout(timer); reject(error); });
    sock.on('data', chunk => {
      buffer += chunk;
      const newline = buffer.indexOf('\n');
      if (newline < 0) return;
      clearTimeout(timer);
      sock.end();
      let reply;
      try { reply = JSON.parse(buffer.slice(0, newline)); } catch { return reject(new Error('invalid service response')); }
      if (reply.id !== id) return reject(new Error('mismatched service response'));
      if (reply.error) return reject(Object.assign(new Error(reply.error.message), { code: reply.error.code }));
      resolvePromise(reply.result);
    });
    sock.on('connect', () => sock.write(`${JSON.stringify({ id, method, params })}\n`));
  });
}

export async function ping(home) {
  try { return await request(home, 'ping', {}, { timeoutMs: 3000 }); } catch (error) {
    if (['ENOENT', 'ECONNREFUSED', 'ETIMEDOUT', 'ENOTSOCK'].includes(error.code)) return null;
    throw error;
  }
}

/** Return a running service, starting one in the background if needed. */
export async function ensureService(home, { env = process.env, waitMs = 8000 } = {}) {
  const running = await ping(home);
  if (running) return { ...running, started: false };
  const paths = layout(home);
  ensurePrivateDir(paths.runtime);
  checkSocketPath(paths.socket);
  const logFd = openSync(paths.log, 'a', 0o600);
  const child = spawn(process.execPath, [join(here, 'service-main.mjs')], {
    detached: true, stdio: ['ignore', logFd, logFd],
    env: serviceEnvironment(env, home),
  });
  child.unref();
  closeSync(logFd);
  const deadline = Date.now() + waitMs;
  let delay = 50;
  while (Date.now() < deadline) {
    await new Promise(r => setTimeout(r, delay));
    delay = Math.min(delay * 1.5, 250);
    const info = await ping(home);
    if (info) return { ...info, started: child.exitCode === null };
    // Exit 75 means another starter holds the lock: keep waiting for it to listen.
    if (child.exitCode !== null && child.exitCode !== 75) {
      throw new Error(`service exited during start (code ${child.exitCode}); see ${paths.log}`);
    }
  }
  const holder = readLockFile(paths.lock);
  const owner = holder?.info?.pid ? ` (lock held by pid ${holder.info.pid})` : '';
  throw Object.assign(new Error(`service did not respond within ${waitMs}ms${owner}; see ${paths.log}`), { code: 'service_unavailable' });
}

export async function stopService(home) {
  const info = await ping(home);
  if (!info) return { running: false, stopped: false };
  await request(home, 'shutdown').catch(() => {});
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline && pidAlive(info.pid)) await new Promise(r => setTimeout(r, 50));
  return { running: false, stopped: true, pid: info.pid };
}

/** Store facade with the openStore() interface, proxied through the service. */
export function remoteStore(home, npub) {
  const call = (method, params) => request(home, method, { npub, ...params }, { timeoutMs: 120000 });
  return {
    upsert: (kind, rows, options = {}) => call('store.upsert', { kind, rows, options }),
    query: (sql, options = {}) => call('store.query', { sql, options }),
    schema: name => call('store.schema', { name }),
    search: (text, options = {}) => call('store.search', { text, options }),
    close: async () => {},
  };
}

/** signEvent bound to an enrolled identity; the key stays in the service. */
export function remoteSigner(home, npub) {
  return unsignedEvent => request(home, 'signEvent', { npub, event: unsignedEvent });
}

// ---------------------------------------------------------------- server

function lockIsLive(lock, leaseMs) {
  if (!lock?.info) return false; // absent, partial or foreign content (e.g. a bare PID)
  if (!pidAlive(lock.info.pid)) return false;
  return Date.now() - lock.mtimeMs < leaseMs;
}

/** Take the per-home service lock. Returns the lock content, or null if another live service holds it. */
async function acquireLock(home, paths, leaseMs) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const content = newLockContent({ kind: 'ambulando-service' });
    if (createExclusive(paths.lock, content)) return content;
    const held = readLockFile(paths.lock);
    if (!held) continue;
    if (lockIsLive(held, leaseMs)) return null;
    // A service that still answers on the socket (e.g. an older build) keeps the home.
    if (await ping(home)) return null;
    breakStaleLock(paths.lock, held);
  }
  return null;
}

export async function startService({ home, env = process.env, idleMs, log = () => {}, openStore, lockLeaseMs, queryTimeoutMs, queryLimits = {} } = {}) {
  const paths = layout(home);
  ensurePrivateDir(paths.runtime);
  checkSocketPath(paths.socket);
  const leaseMs = Math.max(300, Number(lockLeaseMs ?? env.AMBULANDO_LOCK_LEASE_MS ?? DEFAULT_LOCK_LEASE_MS) || DEFAULT_LOCK_LEASE_MS);
  const lockContent = await acquireLock(home, paths, leaseMs);
  if (!lockContent) throw Object.assign(new Error('another Ambulando service owns this home'), { code: 'ELOCKED' });
  const ownsLock = () => { try { return readFileSync(paths.lock, 'utf8') === lockContent; } catch { return false; } };
  if (existsSync(paths.socket)) unlinkSync(paths.socket);
  const queryTimeout = Math.max(100, Number(queryTimeoutMs ?? env.AMBULANDO_QUERY_TIMEOUT_MS ?? QUERY_DEFAULTS.timeoutMs) || QUERY_DEFAULTS.timeoutMs);
  const limiter = new QueryLimiter(queryLimits);

  const device = ensureDevice(home, env);
  const secrets = new Map();
  let deviceSecret = null;
  const stores = new Map();
  const startedAt = new Date().toISOString();
  let storeModule, remoteModule;
  let idleTimer = null;
  let syncTimer = null;
  let leaseTimer = null;
  const idle = Number(idleMs ?? env.AMBULANDO_SERVICE_IDLE_MS ?? 0);

  const audit = entry => {
    try { appendFileSync(paths.audit, `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`, { mode: 0o600 }); } catch {}
  };

  const identity = npub => {
    const normalized = normalizePublicKey(npub).npub;
    if (!hasAgent(home, normalized)) throw Object.assign(new Error(`identity ${normalized} is not enrolled on this device`), { code: 'not_enrolled' });
    return normalized;
  };

  // Host-signed identities (native vault) may use the local store without a key here.
  const storeIdentity = npub => {
    const normalized = normalizePublicKey(npub).npub;
    if (hasAgent(home, normalized) || readConfig(home).identities?.[normalized]?.signer === 'host') return normalized;
    throw Object.assign(new Error(`identity ${normalized} is not registered on this device`), { code: 'not_enrolled' });
  };

  const secretFor = npub => {
    if (!secrets.has(npub)) secrets.set(npub, openAgent(home, npub, env));
    return secrets.get(npub);
  };

  const storeFor = async npub => {
    if (stores.has(npub)) return stores.get(npub);
    storeModule ??= openStore ? { openStore } : await import('./store.mjs').catch(error => {
      throw Object.assign(new Error(`local store unavailable: ${error.message}`), { code: 'store_unavailable' });
    });
    const opened = Promise.resolve().then(() => storeModule.openStore({ root: home, npub }));
    stores.set(npub, opened);
    opened.catch(() => stores.delete(npub));
    return opened;
  };

  const methods = {
    ping: () => ({ protocol: SERVICE_PROTOCOL, version: packageVersion, pid: process.pid, home, startedAt }),
    status: () => ({
      protocol: SERVICE_PROTOCOL, version: packageVersion, pid: process.pid, home, startedAt,
      uptimeSeconds: Math.round(process.uptime()), device: deviceInfo(home),
      unlockedIdentities: [...secrets.keys()], openStores: [...stores.keys()],
      sync: { scheduled: Boolean(syncTimer), last: lastSync },
      queries: { ...limiter.stats(), timeoutMs: queryTimeout },
    }),
    getPublicKey: ({ npub }) => normalizePublicKey(identity(npub)),
    signEvent: ({ npub, event }) => {
      const id = identity(npub);
      const signed = signWithSecret(event, secretFor(id));
      audit({ op: 'sign', npub: id, kind: signed.kind, id: signed.id });
      return signed;
    },
    'store.upsert': async ({ npub, kind, rows, options }) => (await storeFor(storeIdentity(npub))).upsert(kind, rows, options ?? {}),
    'store.query': async ({ npub, sql, options }) => {
      if (typeof sql !== 'string' || !sql.trim()) throw new Error('query requires SQL text');
      const store = await storeFor(storeIdentity(npub));
      const dbPath = store?.paths?.dbPath;
      // Stores without a database file (injected test doubles) are queried in-process.
      if (!dbPath) return store.query(sql, options ?? {});
      return limiter.run(() => runBoundedQuery({ dbPath, sql, params: options?.params, maxRows: options?.maxRows,
        timeoutMs: queryTimeout, env, ...queryLimits }));
    },
    'store.schema': async ({ npub, name }) => (await storeFor(storeIdentity(npub))).schema(name ?? undefined),
    'store.search': async ({ npub, text, options }) => (await storeFor(storeIdentity(npub))).search(String(text ?? ''), options ?? {}),
    // Device key: proofs and NIP-98 only (agent-device enrolment, attestation).
    'device.signEvent': ({ event }) => {
      deviceEventPolicy(event);
      deviceSecret ??= openDevice(home, env);
      const signed = signWithSecret(event, deviceSecret);
      audit({ op: 'device-sign', npub: device.npub, kind: signed.kind, id: signed.id });
      return signed;
    },
    shutdown: () => { setImmediate(() => shutdown('requested')); return { stopping: true }; },
  };

  const server = createServer(sock => {
    let buffer = '';
    sock.setEncoding('utf8');
    sock.on('error', () => {});
    sock.on('data', async chunk => {
      buffer += chunk;
      if (buffer.length > MAX_LINE) { sock.destroy(); return; }
      let newline;
      while ((newline = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        touch();
        let message;
        try { message = JSON.parse(line); } catch { sock.write(`${JSON.stringify({ id: null, error: { code: 'bad_request', message: 'invalid JSON' } })}\n`); continue; }
        const handler = Object.hasOwn(methods, message.method) ? methods[message.method] : null;
        try {
          if (!handler) throw Object.assign(new Error(`unknown method ${message.method}`), { code: 'unknown_method' });
          const result = await handler(message.params ?? {});
          sock.write(`${JSON.stringify({ id: message.id, result: result ?? null })}\n`);
        } catch (error) {
          sock.write(`${JSON.stringify({ id: message.id, error: { code: error.code || 'error', message: error.message } })}\n`);
        }
      }
    });
  });

  function touch() {
    if (!idle) return;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => shutdown('idle'), idle);
    idleTimer.unref?.();
  }

  let closing = false;
  async function shutdown(reason) {
    if (closing) return;
    closing = true;
    log(`ambulando service stopping (${reason})`);
    clearTimeout(idleTimer);
    clearInterval(syncTimer);
    clearInterval(leaseTimer);
    server.close();
    for (const [, pending] of stores) { try { await (await pending).close?.(); } catch {} }
    for (const [, secret] of secrets) secret.fill(0);
    deviceSecret?.fill(0);
    secrets.clear();
    // Only remove the socket, PID file and lock if this instance still owns the home.
    if (ownsLock()) {
      try { unlinkSync(paths.socket); } catch {}
      try { unlinkSync(paths.pid); } catch {}
      try { unlinkSync(paths.lock); } catch {}
    }
    resolveClosed();
  }
  let resolveClosed;
  const closed = new Promise(r => { resolveClosed = r; });

  // Background sync: `remote(['sync'])` per vault identity with a backend and
  // default workspace configured. One store (one sync client) per identity.
  let syncing = false;
  async function syncOnce() {
    if (syncing) return;
    syncing = true;
    try {
      remoteModule ??= await import('./remote.mjs').catch(() => ({}));
      if (typeof remoteModule.remote !== 'function') return;
      const config = readConfig(home);
      for (const [npub, entry] of Object.entries(config.identities ?? {})) {
        if (!entry?.backend || !entry.workspace || entry.signer !== 'vault' || !hasAgent(home, npub)) continue;
        const result = await remoteModule.remote(['sync'], { npub, backend: entry.backend, workspace: entry.workspace,
          signEvent: event => methods.signEvent({ npub, event }), store: await storeFor(npub) }).catch(error => ({ ok: false, error }));
        lastSync[npub] = { at: new Date().toISOString(), ok: result?.ok !== false, ...(result?.ok === false ? { error: result.error?.code ?? result.error?.message } : {}) };
        if (result?.ok === false) log(`sync ${npub} failed: ${JSON.stringify(result.error)}`);
      }
    } finally { syncing = false; }
  }
  const lastSync = {};

  await new Promise((resolvePromise, reject) => {
    server.once('error', reject);
    server.listen(paths.socket, () => { server.off('error', reject); resolvePromise(); });
  });
  chmodSync(paths.socket, 0o600);
  writeFileSync(paths.pid, String(process.pid), { mode: 0o600 });
  // Renew the lease; if another instance took the home over, step down.
  leaseTimer = setInterval(() => {
    if (!ownsLock()) { log('service lock lost; stopping'); shutdown('lock lost'); return; }
    try { const now = new Date(); utimesSync(paths.lock, now, now); } catch {}
  }, Math.max(100, Math.floor(leaseMs / 3)));
  leaseTimer.unref?.();
  const syncMs = Number(env.AMBULANDO_SYNC_INTERVAL_MS ?? 60000);
  if (syncMs > 0) {
    syncTimer = setInterval(() => { syncOnce().catch(() => {}); }, syncMs);
    syncTimer.unref?.();
    setTimeout(() => { syncOnce().catch(() => {}); }, 1000).unref?.();
  }
  touch();
  log(`ambulando service ${packageVersion} listening pid=${process.pid} device=${device.npub}`);
  return { socket: paths.socket, pid: process.pid, shutdown, closed };
}
