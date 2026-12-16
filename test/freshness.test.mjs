// Sync freshness: never-synced checkpoints read as stale, and `status` reports per-identity freshness.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openStore } from '../core/store.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const NPUB = 'npub15kj6tfd95kj6tfd95kj6tfd95kj6tfd95kj6tfd95kj6tfd95kjs9mhh8g';
const BACKEND = 'https://nstack.example';
const WS = '11111111-2222-4333-8444-555555555555';
const { NODE_TEST_CONTEXT: _ignored, ...parentEnv } = process.env;

function runtime(home, args) {
  const script = `const m = await import(${JSON.stringify(join(ROOT, 'core/runtime.mjs'))});
    const code = await m.run(process.argv.slice(1)); process.exitCode = code === null ? 99 : code;`;
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', script, '--', ...args], {
    encoding: 'utf8', input: '',
    env: { ...parentEnv, AMBULANDO_HOME: home, AMBULANDO_KEY_STORE: 'file', AMBULANDO_SYNC_INTERVAL_MS: '0',
      WINGMAN_CAPABILITY: '', WINGMAN_BROKER_URL: '', SESSION_ID: '', AMBULANDO_SESSION_ID: '', AMBULANDO_NPUB: '', AMBULANDO_HOST_SIGNER: '' },
  });
  let json = null;
  try { json = JSON.parse(result.stdout); } catch {}
  return { code: result.status, json, stderr: result.stderr };
}

test('a checkpoint registered before any successful sync is stale, not fresh', () => {
  const root = mkdtempSync(join(tmpdir(), 'amb-fresh-'));
  try {
    const store = openStore({ root, npub: NPUB });
    store.upsert('sync_state', [{ client_id: 'c1', cursor: null, status: 'registered', last_synced_at: null }], { backend: BACKEND, workspace: WS });
    let f = store.freshness('records', { backend: BACKEND, workspace: WS });
    assert.equal(f.syncedAt, null);
    assert.equal(f.stale, true);
    store.upsert('sync_state', [{ client_id: 'c1', cursor: 'c2', status: 'ok', last_synced_at: new Date().toISOString() }], { backend: BACKEND, workspace: WS });
    f = store.freshness('records', { backend: BACKEND, workspace: WS });
    assert.equal(f.stale, false);
    // Plain cursor states without the field keep their write time.
    store.upsert('sync_state', [{ stream: 'other', cursor: 'x' }], { backend: BACKEND, workspace: WS });
    assert.equal(store.freshness('other', { backend: BACKEND, workspace: WS }).stale, false);
    store.close();
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('status reports per-identity sync freshness without starting the service or the network', () => {
  const home = mkdtempSync(join(tmpdir(), 'amb-fresh-home-'));
  try {
    const init = runtime(home, ['init', '--generate', '--backend', `${BACKEND}/`, '--workspace', WS]);
    assert.equal(init.code, 0, init.stderr);
    const npub = init.json.npub;
    let status = runtime(home, ['status', '--json']);
    assert.equal(status.code, 0, status.stderr);
    assert.equal(status.json.service.running, false, 'status must not start the service');
    assert.deepEqual(status.json.sync.map(s => [s.npub, s.state, s.stale]), [[npub, 'never_synced', true]]);

    const store = openStore({ root: home, npub });
    store.upsert('sync_state', [{ client_id: 'c1', cursor: 'c', status: 'ok', last_synced_at: new Date(Date.now() - 3600_000).toISOString() }],
      { backend: BACKEND, workspace: WS });
    store.close();
    status = runtime(home, ['status', '--json']);
    const [row] = status.json.sync;
    assert.equal(row.state, 'stale');
    assert.ok(row.ageSeconds >= 3600 && row.maxAgeSeconds === 300, JSON.stringify(row));

    const again = openStore({ root: home, npub });
    again.upsert('sync_state', [{ client_id: 'c1', cursor: 'd', status: 'ok', last_synced_at: new Date().toISOString() }], { backend: BACKEND, workspace: WS });
    again.close();
    assert.equal(runtime(home, ['status']).json.sync[0].state, 'fresh');
  } finally {
    runtime(home, ['stop']);
    rmSync(home, { recursive: true, force: true });
  }
});
