// Filesystem layout and small durable-file helpers shared by the Ambulando
// local service, identity vault and session store.
//
//   $AMBULANDO_HOME (default ~/.ambulando)
//   ├── config.json                 non-secret configuration
//   ├── runtime/  (0700)            service.sock, service.pid, service.log, audit.log
//   ├── vault/    (0700)            encrypted device and agent keys
//   ├── keys/     (0700)            wrapping key when the file key store is used
//   └── identities/<npub>/          state.sqlite (store.mjs), sessions/<id>.json
//
// Existing native agent folders (~/.ambulando/<slug>/) are left untouched.
import { chmodSync, linkSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync, unlinkSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { randomBytes } from 'node:crypto';

export function ambulandoHome(env = process.env) {
  return resolve(env.AMBULANDO_HOME || join(homedir(), '.ambulando'));
}

export function layout(home) {
  const runtime = join(home, 'runtime');
  return {
    home,
    config: join(home, 'config.json'),
    runtime,
    socket: join(runtime, 'service.sock'),
    pid: join(runtime, 'service.pid'),
    lock: join(runtime, 'service.lock'),
    log: join(runtime, 'service.log'),
    audit: join(runtime, 'audit.log'),
    vault: join(home, 'vault'),
    keys: join(home, 'keys'),
    identities: join(home, 'identities'),
    identity: npub => join(home, 'identities', safeSegment(npub)),
    sessions: npub => join(home, 'identities', safeSegment(npub), 'sessions'),
  };
}

export function safeSegment(value) {
  const text = String(value ?? '');
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(text) || text === '.' || text === '..') throw new Error(`unsafe path segment: ${text}`);
  return text;
}

export function ensurePrivateDir(path) {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  chmodSync(path, 0o700);
  return path;
}

export function readJson(path, fallback = null) {
  try { return JSON.parse(readFileSync(path, 'utf8')); } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw new Error(`cannot read ${path}: ${error.message}`);
  }
}

/** Atomic write with private permissions (temp file + rename). */
export function writeJsonAtomic(path, value, mode = 0o600) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const tmp = `${path}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  try {
    writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { mode, flag: 'wx' });
    renameSync(tmp, path);
  } catch (error) {
    if (existsSync(tmp)) unlinkSync(tmp);
    throw error;
  }
}

/**
 * Create `path` with `content` only if it does not exist. The content is
 * written to a private temp file first and published with link(2), so readers
 * never see a partially written file and exactly one concurrent creator wins.
 * Returns true if this call created the file, false if it already existed.
 */
export function createExclusive(path, content, mode = 0o600) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  const tmp = `${path}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
  writeFileSync(tmp, content, { mode, flag: 'wx' });
  try {
    linkSync(tmp, path);
    return true;
  } catch (error) {
    if (error.code === 'EEXIST') return false;
    throw error;
  } finally {
    try { unlinkSync(tmp); } catch {}
  }
}

/** JSON variant of createExclusive (private mode). */
export function writeJsonExclusive(path, value, mode = 0o600) {
  return createExclusive(path, `${JSON.stringify(value, null, 2)}\n`, mode);
}

const sleepCell = new Int32Array(new SharedArrayBuffer(4));
export function sleepSync(ms) {
  Atomics.wait(sleepCell, 0, 0, Math.max(0, ms));
}

export function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; }
}

/** Read a lock file: { raw, info (parsed JSON or null), mtimeMs } or null if absent. */
export function readLockFile(path) {
  try {
    const raw = readFileSync(path, 'utf8');
    const { mtimeMs } = statSync(path);
    let info = null;
    try {
      const parsed = JSON.parse(raw);
      if (parsed && Number.isInteger(parsed.pid) && typeof parsed.nonce === 'string') info = parsed;
    } catch {}
    return { raw, info, mtimeMs };
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

export function newLockContent(extra = {}) {
  return JSON.stringify({ pid: process.pid, nonce: randomBytes(12).toString('hex'), at: new Date().toISOString(), ...extra });
}

const BREAK_STALE_MS = 5000;

/**
 * Remove a lock judged stale from the `snapshot` read earlier. Breakers are
 * serialised by `<path>.break`, and the lock is only removed while its content
 * is still byte-identical to the snapshot, so a lock created after the
 * staleness decision is never removed. Returns true if it removed the lock.
 */
export function breakStaleLock(path, snapshot) {
  const breaker = `${path}.break`;
  if (!createExclusive(breaker, newLockContent())) {
    const other = readLockFile(breaker);
    if (other && Date.now() - other.mtimeMs > BREAK_STALE_MS) {
      try { unlinkSync(breaker); } catch {}
    }
    return false;
  }
  try {
    const current = readLockFile(path);
    if (!current || current.raw !== snapshot.raw) return false;
    unlinkSync(path);
    return true;
  } finally {
    try { unlinkSync(breaker); } catch {}
  }
}

/**
 * Run `fn` while holding a cross-process lock file. Short critical sections
 * only (config/session read-modify-write). A holder that died, or held the lock
 * for longer than `staleMs` (PID reuse cannot keep it alive), is broken.
 */
export function withFileLock(path, fn, { timeoutMs = 10000, staleMs = 30000 } = {}) {
  const deadline = Date.now() + timeoutMs;
  const content = newLockContent();
  let delay = 2;
  for (;;) {
    if (createExclusive(path, content)) break;
    const held = readLockFile(path);
    if (held && (!held.info || !pidAlive(held.info.pid) || Date.now() - held.mtimeMs > staleMs)) {
      breakStaleLock(path, held);
      continue;
    }
    if (Date.now() > deadline) throw Object.assign(new Error(`timed out waiting for lock ${path}`), { code: 'ELOCKTIMEOUT' });
    sleepSync(delay + Math.random() * delay);
    delay = Math.min(delay * 2, 50);
  }
  try {
    return fn();
  } finally {
    try { if (readFileSync(path, 'utf8') === content) unlinkSync(path); } catch {}
  }
}

export function readConfig(home) {
  const config = readJson(layout(home).config, null) ?? {};
  return { version: 1, identities: {}, ...config };
}

/** Serialised read-modify-write of config.json across processes. */
export function updateConfig(home, mutate) {
  const path = layout(home).config;
  return withFileLock(`${path}.lock`, () => {
    const config = readConfig(home);
    const next = mutate(config) ?? config;
    writeJsonAtomic(path, next);
    return next;
  });
}
