// Bounded agent SQL for the shared local service.
//
// The service is one long-lived process shared by every session and identity
// of an OS user, and node:sqlite runs statements synchronously. Agent SQL
// therefore never runs inside the service: each query runs in a short-lived
// child process with a read-only connection, a wall-clock deadline (SIGKILL),
// a SQLite heap limit, a V8 heap limit and an output-size cap. The service
// also bounds how many queries run and wait at once. A runaway query fails
// with `query_timeout` and every other caller keeps working.
//
// This file is both the parent-side helper (runBoundedQuery, QueryLimiter) and,
// when executed directly, the child entrypoint.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);

export const QUERY_DEFAULTS = Object.freeze({
  timeoutMs: 15000,
  maxOutputBytes: 64 * 1024 * 1024,
  heapLimitBytes: 256 * 1024 * 1024,
  v8HeapMb: 512,
  maxConcurrent: 4,
  maxQueued: 32,
});

const queryError = (code, message) => Object.assign(new Error(message), { code });

/** Minimal child environment: nothing from the service (or any session) is inherited. */
function childEnv(env = process.env) {
  const out = {};
  for (const name of ['PATH', 'TMPDIR', 'LANG', 'TZ']) if (env[name]) out[name] = env[name];
  return out;
}

/**
 * Run one read-only query against `dbPath` in a killable child process.
 * Resolves { columns, rows, truncated }; rejects with .code query_timeout,
 * result_too_large, query_failed or a StoreError code from the child.
 */
export function runBoundedQuery({ dbPath, sql, params, maxRows, busyTimeoutMs,
  timeoutMs = QUERY_DEFAULTS.timeoutMs, maxOutputBytes = QUERY_DEFAULTS.maxOutputBytes,
  heapLimitBytes = QUERY_DEFAULTS.heapLimitBytes, v8HeapMb = QUERY_DEFAULTS.v8HeapMb,
  execPath = process.execPath, env = process.env } = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(execPath,
      [`--max-old-space-size=${v8HeapMb}`, '--disable-warning=ExperimentalWarning', SELF, '--child'],
      { stdio: ['pipe', 'pipe', 'pipe'], env: childEnv(env) });
    const chunks = [];
    let bytes = 0, stderr = '', failure = null, settled = false;
    const fail = error => {
      if (failure) return;
      failure = error;
      child.kill('SIGKILL');
    };
    const timer = setTimeout(() => fail(queryError('query_timeout', `query exceeded ${timeoutMs} ms and was stopped`)), timeoutMs);
    child.stdout.on('data', chunk => {
      bytes += chunk.length;
      if (bytes > maxOutputBytes) return fail(queryError('result_too_large', `query result exceeded ${maxOutputBytes} bytes; select fewer rows or columns`));
      chunks.push(chunk);
    });
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', text => { if (stderr.length < 4096) stderr += text; });
    child.stdin.on('error', () => {});
    child.on('error', error => fail(queryError('query_failed', `query process failed: ${error.message}`)));
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (settled) return;
      settled = true;
      if (failure) return reject(failure);
      let reply = null;
      try { reply = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch {}
      if (reply?.ok === true) return resolvePromise(reply.result);
      if (reply?.ok === false) return reject(queryError(reply.error?.code || 'query_failed', reply.error?.message || 'query failed'));
      reject(queryError('query_failed', `query process exited (${signal ?? code})${stderr ? `: ${stderr.trim().split('\n').pop()}` : ''}`));
    });
    child.stdin.end(JSON.stringify({ dbPath, sql, params, maxRows, busyTimeoutMs, heapLimitBytes }));
  });
}

/** Bounds concurrent and waiting queries in the service. */
export class QueryLimiter {
  constructor({ maxConcurrent = QUERY_DEFAULTS.maxConcurrent, maxQueued = QUERY_DEFAULTS.maxQueued } = {}) {
    this.maxConcurrent = Math.max(1, maxConcurrent);
    this.maxQueued = Math.max(0, maxQueued);
    this.active = 0;
    this.waiting = [];
  }

  async run(fn) {
    if (this.active >= this.maxConcurrent) {
      if (this.waiting.length >= this.maxQueued) throw queryError('busy', 'too many concurrent queries; retry shortly');
      await new Promise(release => this.waiting.push(release));
    } else {
      this.active++;
    }
    try { return await fn(); } finally {
      const next = this.waiting.shift();
      if (next) next(); else this.active--;
    }
  }

  stats() { return { active: this.active, waiting: this.waiting.length, maxConcurrent: this.maxConcurrent, maxQueued: this.maxQueued }; }
}

// ---------------------------------------------------------------- child

async function childMain() {
  let input = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) input += chunk;
  let reply;
  try {
    const request = JSON.parse(input);
    const { queryDatabase } = await import('./store.mjs');
    reply = { ok: true, result: queryDatabase(request) };
  } catch (error) {
    reply = { ok: false, error: { code: error.code || 'query_failed', message: error.message } };
  }
  process.stdout.write(JSON.stringify(reply), () => process.exit(0));
}

if (process.argv[1] === SELF && process.argv[2] === '--child') await childMain();
