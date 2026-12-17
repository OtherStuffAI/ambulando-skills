import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { remote, remoteCommands } from '../core/remote.mjs';
import { validateBackend } from '../core/remote-http.mjs';
import { canonicalMentionsSha256, eventId, hexToNpub, npubToHex } from '../core/remote-nostr.mjs';
import { makeSigner, makeStore, sha256, startFakeNStack } from './remote-fixture.mjs';

const WS = '20000000-0000-4000-8000-0000000000a1';
const CH = '10000000-0000-4000-8000-0000000000c1';
const TH = '30000000-0000-4000-8000-0000000000e1';
const TASK = '50000000-0000-4000-8000-0000000000f1';
const DOC = '11111111-2222-4333-8444-555555555555';
const OBJ = '99999999-8888-4777-8666-555555555555';
const MSG = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const P = `/api/v4/flightdeck-pg/workspaces/${WS}`;

async function setup(routes) {
  const signer = makeSigner();
  const server = await startFakeNStack(routes, { pubkeyHex: signer.pubkeyHex });
  const ctx = { npub: signer.npub, backend: server.backend, workspace: WS, channel: CH, signEvent: signer.signEvent };
  return { signer, server, ctx };
}

test('backend URLs are restricted to https origins (http only on loopback)', () => {
  assert.equal(validateBackend('https://nstack.example/'), 'https://nstack.example');
  assert.equal(validateBackend('http://127.0.0.1:4000'), 'http://127.0.0.1:4000');
  for (const bad of ['http://nstack.example', 'https://u:p@nstack.example', 'https://nstack.example/api', 'https://nstack.example/?a=1', 'ftp://x', 'https://node.fips', 'nonsense']) {
    assert.throws(() => validateBackend(bad), { code: 'invalid_backend' }, bad);
  }
});

test('npub encoding round-trips and rejects corrupted checksums', () => {
  const hex = 'a'.repeat(64);
  const npub = hexToNpub(hex);
  assert.equal(npubToHex(npub), hex);
  assert.throws(() => npubToHex(npub.slice(0, -1) + (npub.endsWith('q') ? 'p' : 'q')));
  assert.throws(() => npubToHex(npub.toUpperCase()));
});

test('mention hash follows the Tower canonical form', () => {
  const a = hexToNpub('b'.repeat(64));
  const b = hexToNpub('c'.repeat(64));
  const expected = sha256(JSON.stringify([{ type: 'agent', npub: a }, { type: 'person', npub: b }].sort((x, y) => (x.npub < y.npub ? -1 : 1))));
  assert.equal(canonicalMentionsSha256([{ type: 'PERSON', npub: b }, { type: 'agent', npub: a, label: 'x' }, { type: 'agent', npub: a }, { npub: b }]), expected);
  assert.equal(canonicalMentionsSha256([]), sha256('[]'));
});

test('chat reply carries a NIP-98 request signature and a body-bound message signature', async () => {
  const { signer, server, ctx } = await setup({ [`POST ${P}/channels/:ch/messages`]: () => ({ status: 201, body: { message: { id: MSG } } }) });
  try {
    const self = [{ type: 'agent', npub: signer.npub, label: 'me' }];
    const out = await remote(['chat', 'reply', '--body', 'Hello *world*', '--thread', TH, '--mentions', JSON.stringify(self)], ctx);
    assert.equal(out.ok, true, JSON.stringify(out));
    const [req] = server.requests;
    assert.equal(req.auth.ok, true);
    const sig = req.body.message_signature;
    const ev = sig.nostr_event;
    assert.equal(ev.kind, 33358);
    assert.equal(ev.content, 'Hello *world*');
    assert.equal(ev.id, eventId(ev));
    const tag = (n) => ev.tags.find((t) => t[0] === n)?.[1];
    assert.equal(tag('protocol'), 'flightdeck_pg_message_instruction');
    assert.equal(tag('body_sha256'), sha256('Hello *world*'));
    assert.equal(sig.body_sha256, sha256('Hello *world*'));
    assert.equal(tag('workspace_id'), WS);
    assert.equal(tag('channel_id'), CH);
    assert.equal(tag('thread_id'), TH);
    assert.equal(tag('mentions_sha256'), canonicalMentionsSha256(self));
    assert.equal(sig.signer_npub, signer.npub);
    assert.equal(req.body.thread_id, TH);
    assert.equal(req.body.create_thread, undefined);
    assert.ok(req.body.client_request_id);
    assert.equal(signer.signed.length, 2, 'message signature plus NIP-98');
  } finally {
    await server.close();
  }
});

test('chat send without a thread starts one and omits thread and mention tags', async () => {
  const { server, ctx } = await setup({ [`POST ${P}/channels/:ch/messages`]: () => ({ status: 201, body: {} }) });
  try {
    const other = [{ type: 'agent', npub: hexToNpub('d'.repeat(64)) }];
    const out = await remote(['chat', 'send', '--body', 'hi', '--mentions', JSON.stringify(other)], ctx);
    assert.equal(out.ok, true);
    const { body } = server.requests[0];
    assert.equal(body.create_thread, true);
    assert.equal(body.message_signature.nostr_event.tags.some((t) => t[0] === 'thread_id' || t[0] === 'mentions_sha256'), false);
    const reply = await remote(['chat', 'reply', '--body', 'x'], ctx);
    assert.equal(reply.error.code, 'missing_context');
  } finally {
    await server.close();
  }
});

test('chat edit signs message_id and the next revision', async () => {
  const { server, ctx } = await setup({
    [`GET ${P}/messages/:id`]: () => ({ body: { message: { id: MSG, channel_id: CH, thread_id: TH, row_version: 3 } } }),
    [`PATCH ${P}/messages/:id`]: () => ({ body: { message: { id: MSG, row_version: 4 } } }),
  });
  try {
    const out = await remote(['chat', 'edit', MSG, '--body', 'fixed', '--row-version', '3'], ctx);
    assert.equal(out.ok, true, JSON.stringify(out));
    const patch = server.requests.find((r) => r.method === 'PATCH');
    const tags = Object.fromEntries(patch.body.message_signature.nostr_event.tags);
    assert.equal(tags.message_id, MSG);
    assert.equal(tags.revision, '4');
    assert.equal(tags.thread_id, TH);
    assert.equal(patch.body.row_version, 3);
  } finally {
    await server.close();
  }
});

test('a signer that uses another key is refused before any request', async () => {
  const { server, ctx } = await setup({});
  try {
    const other = makeSigner();
    const out = await remote(['tasks', 'show', TASK], { ...ctx, signEvent: other.signEvent });
    assert.equal(out.error.code, 'signer_mismatch');
    assert.equal(server.requests.length, 0);
    const altered = await remote(['tasks', 'show', TASK], { ...ctx, signEvent: async (e) => ({ ...(await makeSigner(other.pubkeyHex).signEvent(e)), pubkey: npubToHex(ctx.npub) }) });
    assert.equal(altered.error.code, 'signer_invalid');
  } finally {
    await server.close();
  }
});

test('task operations use the Tower routes with signed payloads', async () => {
  const { server, ctx } = await setup({
    [`POST ${P}/channels/:ch/tasks`]: ({ body }) => ({ status: 201, body: { task: { id: TASK, title: body.title } } }),
    [`PATCH ${P}/tasks/:id`]: () => ({ body: { task: { id: TASK, row_version: 2 } } }),
    [`GET ${P}/tasks/:id`]: () => ({ body: { task: { id: TASK, row_version: 1 } } }),
    [`POST ${P}/tasks/:id/state`]: () => ({ body: { task: { id: TASK, state: 'review' } } }),
    [`POST ${P}/tasks/:id/comments`]: () => ({ status: 201, body: { comment: { id: MSG } } }),
    [`GET ${P}/tasks/:id/comments`]: ({ query }) => ({ body: query.cursor ? { comments: [{ id: 2 }], next_cursor: null } : { comments: [{ id: 1 }], next_cursor: 'c2' } }),
  });
  try {
    const created = await remote(['tasks', 'create', '--title', 'Ship it', '--priority', 'rock', '--metadata', '{"k":1}'], ctx);
    assert.equal(created.task.title, 'Ship it');
    assert.deepEqual(server.requests[0].body.metadata, { k: 1 });
    const updated = await remote(['tasks', 'update', TASK, '--row-version', '1', '--title', 'New'], ctx);
    assert.equal(updated.ok, true);
    assert.equal(updated.row_version_check, 'client_precheck', 'title updates are not row-version checked by NStack');
    // A stale --row-version is refused before any write (NStack would let the title PATCH win).
    const patchesBefore = server.requests.filter((r) => r.method === 'PATCH').length;
    const stale = await remote(['tasks', 'update', TASK, '--row-version', '3', '--title', 'Lost update'], ctx);
    assert.equal(stale.ok, false);
    assert.equal(stale.error.code, 'stale_row_version');
    assert.equal(stale.error.status, 409);
    assert.deepEqual(stale.error.details, { current_row_version: 1, submitted_row_version: 3 });
    assert.equal(server.requests.filter((r) => r.method === 'PATCH').length, patchesBefore);
    // The state route is last-writer-wins on NStack too: a stale --row-version is refused locally.
    const staleState = await remote(['tasks', 'state', TASK, '--state', 'done', '--row-version', '2'], ctx);
    assert.equal(staleState.error.code, 'stale_row_version');
    assert.equal(staleState.error.conflict, true);
    assert.equal((await remote(['tasks', 'state', TASK, '--state', 'done', '--row-version', '1'], ctx)).row_version_check, 'client_precheck');
    const assigned = await remote(['tasks', 'update', TASK, '--row-version', '1', '--metadata', '{"assigned_to_npub":null}'], ctx);
    assert.equal(assigned.row_version_check, 'nstack');
    assert.equal((await remote(['tasks', 'state', TASK, '--state', 'review'], ctx)).task.state, 'review');
    assert.equal((await remote(['tasks', 'comment', TASK, '--body', 'done'], ctx)).ok, true);
    const comments = await remote(['tasks', 'comments', TASK], ctx);
    assert.deepEqual(comments.comments.map((c) => c.id), [1, 2]);
    assert.equal(comments.complete, true);
    assert.ok(server.requests.every((r) => r.auth.ok));
    assert.equal((await remote(['tasks', 'update', TASK, '--title', 'x'], ctx)).error.field, 'row_version');
    assert.equal((await remote(['tasks', 'show', 'not-a-uuid'], ctx)).error.code, 'invalid_argument');
  } finally {
    await server.close();
  }
});

test('documents upload content through storage and update under an edit lease from the captured base', async () => {
  const uploaded = [];
  const { server, ctx } = await setup({
    [`POST ${P}/storage/prepare`]: ({ body }) => ({ body: { object_id: OBJ, file_name: body.file_name } }),
    'PUT /api/v4/storage/:id': ({ body }) => (uploaded.push(Buffer.from(body.base64_data, 'base64').toString('utf8')), { body: { ok: true } }),
    'POST /api/v4/storage/:id/complete': ({ body }) => ({ body: { sha256_hex: body.sha256_hex } }),
    [`POST ${P}/channels/:ch/docs`]: ({ body }) => ({ status: 201, body: { doc: { id: DOC, storage_object_id: body.storage_object_id } } }),
    [`GET ${P}/edit-leases`]: () => ({ body: { document_edit_protocols: ['document_concurrent_edit_v1'] } }),
    [`POST ${P}/edit-leases/acquire`]: ({ body }) => ({ body: { document_edit_protocol: body.document_edit_protocol, lease: { lease_token: 'lease-1', editor_session_id: body.editor_session_id } } }),
    [`PATCH ${P}/docs/:id`]: ({ body }) => ({ body: { doc: { id: DOC, row_version: body.row_version + 1 } } }),
    [`GET ${P}/docs/:id/body`]: () => ({ body: { doc: { id: DOC, row_version: 2 }, canonical_version: { version_id: 'v2', row_version: 2, body_sha256_hex: 'f'.repeat(64) }, body: { encoding: 'base64', base64_data: Buffer.from(JSON.stringify({ format: 'document_content_v1', content_model: { content: '# Hi' } })).toString('base64') } } }),
  });
  try {
    const created = await remote(['docs', 'create', '--title', 'Plan', '--body', '# Plan'], ctx);
    assert.equal(created.doc.storage_object_id, OBJ);
    assert.deepEqual(JSON.parse(uploaded[0]), { format: 'document_content_v1', content_model: { content: '# Plan', content_format: null, content_blocks: [] } });
    const complete = server.requests.find((r) => r.path.endsWith('/complete'));
    assert.equal(complete.body.sha256_hex, sha256(uploaded[0]));

    const shown = await remote(['docs', 'show', DOC, '--body'], ctx);
    assert.equal(shown.content, '# Hi');
    assert.deepEqual(shown.captured_base, { row_version: 2, base_version_id: 'v2', base_body_sha256_hex: 'f'.repeat(64) });

    const missingBase = await remote(['docs', 'update', DOC, '--row-version', '2', '--body', 'x'], ctx);
    assert.equal(missingBase.error.field, 'base_version_id');
    const updated = await remote(['docs', 'update', DOC, '--row-version', '2', '--body', 'x', '--base-version-id', 'v2', '--base-body-sha256-hex', 'f'.repeat(64)], ctx);
    assert.equal(updated.ok, true, JSON.stringify(updated));
    const patch = server.requests.find((r) => r.method === 'PATCH');
    assert.equal(patch.body.lease_token, 'lease-1');
    assert.equal(patch.body.base_version_id, 'v2');
    assert.equal(patch.body.storage_object_id, OBJ);
  } finally {
    await server.close();
  }
});

test('file upload and verified, non-overwriting download', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'remote-test-'));
  const bytes = Buffer.from('file bytes');
  const { server, ctx } = await setup({
    [`POST ${P}/storage/prepare`]: () => ({ body: { object_id: OBJ } }),
    'PUT /api/v4/storage/:id': () => ({ body: {} }),
    'POST /api/v4/storage/:id/complete': () => ({ body: {} }),
    [`POST ${P}/channels/:ch/files`]: ({ body }) => ({ status: 201, body: { file: { id: TASK, display_name: body.display_name } } }),
    [`GET ${P}/files/:id/object`]: () => ({ body: { object: { encoding: 'base64', base64_data: bytes.toString('base64'), sha256_hex: sha256(bytes) } } }),
  });
  try {
    const src = join(dir, 'in.txt');
    await writeFile(src, bytes);
    const up = await remote(['files', 'upload', '--path', src, '--content-type', 'text/plain'], ctx);
    assert.equal(up.file.display_name, 'in.txt');
    assert.equal(server.requests[0].body.content_type, 'text/plain');
    const out = join(dir, 'out.txt');
    const down = await remote(['files', 'download', TASK, '--out', out], ctx);
    assert.equal(down.verified, true);
    assert.deepEqual(await readFile(out), bytes);
    const again = await remote(['files', 'download', TASK, '--out', out], ctx);
    assert.equal(again.error.code, 'EEXIST');
  } finally {
    await server.close();
    await rm(dir, { recursive: true, force: true });
  }
});

test('reads are cached and served stale offline; mutations require connectivity', async () => {
  const store = makeStore();
  const { server, ctx } = await setup({ [`GET ${P}/scopes`]: () => ({ body: { scopes: [{ id: 's1' }] } }) });
  const live = await remote(['scopes', 'list'], { ...ctx, store });
  assert.deepEqual(live.scopes, [{ id: 's1' }]);
  await server.close();
  const offline = await remote(['scopes', 'list'], { ...ctx, store });
  assert.equal(offline.ok, true);
  assert.equal(offline.offline, true);
  assert.deepEqual(offline.scopes, [{ id: 's1' }]);
  const write = await remote(['tasks', 'comment', TASK, '--body', 'x'], { ...ctx, store });
  assert.equal(write.error.code, 'network_unavailable');
  assert.equal(write.error.offline, true);
  const uncached = await remote(['members', 'list'], { ...ctx, store });
  assert.equal(uncached.error.code, 'network_unavailable');
  store.close();
});

test('errors keep the Tower code and status; redirects are not followed', async () => {
  const { server, ctx } = await setup({
    [`GET ${P}/tasks/:id`]: () => ({ status: 403, body: { error: 'Actor lacks task.read', code: 'permission_denied' } }),
    [`GET ${P}/me`]: () => ({ status: 302, body: {}, headers: { location: 'https://elsewhere.example/' } }),
  });
  try {
    const denied = await remote(['tasks', 'show', TASK], ctx);
    assert.deepEqual([denied.error.code, denied.error.status], ['permission_denied', 403]);
    assert.equal((await remote(['me'], ctx)).error.code, 'unexpected_redirect');
    assert.equal((await remote(['nope'], ctx)).error.code, 'unknown_command');
    assert.equal((await remote(['me'], { ...ctx, backend: 'http://example.com' })).error.code, 'invalid_backend');
  } finally {
    await server.close();
  }
});

test('commands are self-describing', async () => {
  const listed = await remote(['commands'], {});
  assert.equal(listed.ok, true);
  const names = remoteCommands().map((c) => c.name);
  for (const name of ['chat send', 'chat reply', 'thread read', 'tasks create', 'docs update', 'files download', 'sync', 'search']) assert.ok(names.includes(name), name);
});

test('positional channel and thread IDs override defaults and reject conflicting flags', async () => {
  const { ctx, server } = await setup({
    [`GET ${P}/channels/${CH}/messages`]: () => ({ body: { messages: [] } }),
    [`GET ${P}/channels/${CH}`]: () => ({ body: { id: CH } }),
  });
  try {
    assert.equal((await remote(['thread', 'read', TH], { ...ctx, thread: MSG })).ok, true);
    assert.equal(server.requests[0].query.thread_id, TH);
    assert.equal((await remote(['channel', 'show', CH], { ...ctx, channel: MSG })).id, CH);
    assert.equal((await remote(['thread', 'read', TH, '--thread', MSG], ctx)).error.code, 'invalid_argument');
    assert.equal(server.requests.length, 2);
  } finally { await server.close(); }
});
