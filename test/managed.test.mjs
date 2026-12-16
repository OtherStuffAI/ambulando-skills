import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { autopilotRequest, brokerCall, brokerContext, detectMode, standaloneEnv } from '../core/managed.mjs';
import { AUTOPILOT_OPERATIONS, autopilotOperation, runAutopilot } from '../core/managed-autopilot.mjs';

const ENV = { WINGMAN_CAPABILITY: 'cap-1', SESSION_ID: 'sess-1', WINGMAN_URL: 'http://autopilot.test/' };

/** Fake fetch: routes are `${method} ${path}` → (request) => [status, body]. */
function fakeFetch(routes) {
  const calls = [];
  const fetch = async (url, init = {}) => {
    const { pathname, search } = new URL(url);
    const method = init.method ?? 'GET';
    const call = { method, url, path: pathname, search, headers: init.headers ?? {}, body: init.body ? JSON.parse(init.body) : undefined };
    calls.push(call);
    const handler = routes[`${method} ${pathname}`];
    if (!handler) return new Response(JSON.stringify({ error: 'no route' }), { status: 404 });
    const [status, body] = handler(call, calls);
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  };
  return { fetch, calls };
}

test('mode precedence: host bridge, then managed broker, then standalone; --as overrides only the broker', () => {
  assert.equal(detectMode({}).mode, 'standalone');
  assert.equal(detectMode(ENV).mode, 'managed');
  assert.deepEqual(detectMode(ENV).missing, []);
  assert.equal(detectMode({ ...ENV, AMBULANDO_HOST_BRIDGE: 'v1' }).mode, 'host-bridge');
  assert.equal(detectMode({ ...ENV, AMBULANDO_HOST_BRIDGE: 'v1' }, ['--as', 'npub1x']).mode, 'host-bridge');
  assert.deepEqual(detectMode(ENV, ['context', '--as', 'npub1x']), { mode: 'standalone', explicitStandalone: true, missing: [] });
  assert.deepEqual(detectMode({ WINGMAN_CAPABILITY: 'c' }).missing, ['SESSION_ID', 'WINGMAN_URL']);
  assert.deepEqual(detectMode({ WINGMAN_CAPABILITY: 'c' }, ['--session-id', 's', '--url', 'http://x']).missing, []);
  assert.equal(detectMode({ WINGMAN_CAPABILITY: '  ' }).mode, 'standalone');
  assert.equal(detectMode({ WINGMAN_BROKER_URL: 'http://b' }).mode, 'standalone');
  assert.deepEqual(standaloneEnv({ WINGMAN_CAPABILITY: 'c', WINGMAN_BROKER_URL: 'b', HOME: '/h' }), { HOME: '/h' });
});

test('broker context validates URLs and reports missing fields without the token', () => {
  assert.throws(() => brokerContext({ SESSION_ID: 's' }), err => err.code === 'missing_context' && /WINGMAN_CAPABILITY, WINGMAN_URL/.test(err.message));
  assert.throws(() => brokerContext({ ...ENV, WINGMAN_URL: 'file:///etc' }), { code: 'missing_context' });
  const ctx = brokerContext({ ...ENV, WINGMAN_BROKER_URL: 'http://broker.test' });
  assert.equal(ctx.brokerUrl, 'http://broker.test');
  assert.equal(ctx.wingmanUrl, 'http://autopilot.test');
});

test('Autopilot reads are signed by the broker for the exact URL and method', async () => {
  const { fetch, calls } = fakeFetch({
    'POST /api/mcp/capabilities/nip98': () => [200, { token: 'Nostr signed' }],
    'GET /api/pipelines/definitions': () => [200, { definitions: [{ id: 'p1' }] }],
  });
  const result = await runAutopilot(['pipelines', 'list', '--json'], { env: ENV, fetch });
  assert.deepEqual(result, { ok: true, command: 'pipelines list', via: 'managed-broker', definitions: [{ id: 'p1' }] });
  assert.equal(calls[0].headers.authorization, 'Bearer cap-1');
  assert.ok(calls[0].headers['x-wingman-capability-nonce']);
  assert.deepEqual(calls[0].body, { url: 'http://autopilot.test/api/pipelines/definitions', method: 'GET', sessionId: 'sess-1' });
  assert.equal(calls[1].headers.authorization, 'Nostr signed');
});

test('request bodies are hashed for the NIP-98 payload tag', async () => {
  const { fetch, calls } = fakeFetch({
    'POST /api/mcp/capabilities/nip98': () => [200, { token: 'Nostr t' }],
    'POST /api/x': () => [200, { done: true }],
  });
  const ctx = brokerContext(ENV, [], fetch);
  assert.deepEqual(await autopilotRequest(ctx, 'POST', '/api/x', { a: 1 }), { done: true });
  assert.equal(calls[0].body.bodyHash, createHash('sha256').update('{"a":1}').digest('hex'));
  assert.deepEqual(calls[1].body, { a: 1 });
});

test('reissued and expired capabilities are renewed once, in memory only', async () => {
  let nip98 = 0;
  const { fetch, calls } = fakeFetch({
    'POST /api/mcp/capabilities/nip98': call => {
      nip98++;
      if (call.headers.authorization === 'Bearer cap-1') return [409, { code: 'capability_reissued' }];
      if (call.headers.authorization === 'Bearer cap-2') return [403, { error: 'Capability has expired' }];
      return [200, { token: 'Nostr ok' }];
    },
    'POST /api/mcp/capabilities/reissue-adopt': () => [200, { token: 'cap-2' }],
    'POST /api/mcp/capabilities/refresh': () => [200, { token: 'cap-3' }],
    'GET /api/apps': () => [200, { apps: [] }],
  });
  const env = { ...ENV };
  const result = await runAutopilot(['apps', 'list'], { env, fetch });
  assert.deepEqual(result.apps, []);
  assert.equal(nip98, 3);
  assert.equal(env.WINGMAN_CAPABILITY, 'cap-1');
  assert.deepEqual(calls.map(c => c.path), ['/api/mcp/capabilities/nip98', '/api/mcp/capabilities/reissue-adopt',
    '/api/mcp/capabilities/nip98', '/api/mcp/capabilities/refresh', '/api/mcp/capabilities/nip98', '/api/apps']);
});

test('denials are coded, not retried, and never contain the capability token', async () => {
  const broker = fakeFetch({ 'POST /api/mcp/capabilities/nip98': () => [403, { error: 'Operation not permitted for this session' }] });
  await assert.rejects(runAutopilot(['sessions', 'list'], { env: ENV, fetch: broker.fetch }),
    err => err.code === 'denied' && err.status === 403 && !err.message.includes('cap-1'));
  assert.equal(broker.calls.length, 1);

  const target = fakeFetch({
    'POST /api/mcp/capabilities/nip98': () => [200, { token: 'Nostr t' }],
    'GET /api/scheduler/jobs': () => [401, { error: 'Unauthorized' }],
  });
  await assert.rejects(runAutopilot(['scheduler', 'jobs'], { env: ENV, fetch: target.fetch }), { code: 'unauthenticated', status: 401 });
  assert.equal(target.calls.length, 2);

  const down = async () => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }); };
  await assert.rejects(runAutopilot(['apps', 'list'], { env: ENV, fetch: down }), { code: 'autopilot_unavailable' });
});

test('whoami reports the broker identity; ids are validated and encoded', async () => {
  const { fetch, calls } = fakeFetch({
    'GET /api/mcp/capabilities/identity': () => [200, { identityType: 'agent', botNpub: 'npub1bot', botPubkeyHex: 'ab', ownerNpub: 'npub1own' }],
    'POST /api/mcp/capabilities/nip98': () => [200, { token: 'Nostr t' }],
    'GET /api/pipelines/runs/r-1/steps': () => [200, { steps: [] }],
  });
  const me = await runAutopilot(['whoami'], { env: ENV, fetch });
  assert.equal(me.npub, 'npub1bot');
  assert.equal(me.signer, 'managed-broker');
  assert.equal(calls[0].search, '?sessionId=sess-1');
  assert.deepEqual((await runAutopilot(['pipelines', 'steps', 'r-1'], { env: ENV, fetch })).steps, []);
  await assert.rejects(runAutopilot(['pipelines', 'steps', '../x'], { env: ENV, fetch }), { code: 'invalid_argument' });
  await assert.rejects(runAutopilot(['pipelines', 'steps'], { env: ENV, fetch }), { code: 'invalid_argument' });
});

test('operation lookup reads only leading positional words', () => {
  assert.equal(autopilotOperation(['sessions', 'list', '--url', 'apps']).name, 'sessions list');
  assert.deepEqual(autopilotOperation(['pipelines', 'show', 'p1', '--json']).rest, ['p1']);
  assert.equal(autopilotOperation(['--url', 'x', 'apps', 'list']), null);
  assert.equal(autopilotOperation(['tasks', 'list']), null);
  for (const op of Object.values(AUTOPILOT_OPERATIONS)) assert.match(op.route, /^GET \/api\//);
});

test('a bare broker call surfaces non-JSON failures as text', async () => {
  const fetch = async () => new Response('gateway exploded', { status: 502 });
  await assert.rejects(brokerCall(brokerContext(ENV, [], fetch), 'GET', '/x'), { code: 'autopilot_unavailable', message: 'gateway exploded' });
});
