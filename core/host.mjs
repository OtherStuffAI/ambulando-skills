// Mac host bridge adapter: `ambulando.host-bridge.v1`.
//
// When the Ambulando Mac helper (AmbulandoAgentHost) launches this CLI for a local-agent
// job it sets:
//
//   AMBULANDO_HOST_BRIDGE=v1
//   AMBULANDO_HOST_SOCKET=<absolute path of a per-user unix socket (dir 0700, socket 0600)>
//   AMBULANDO_HOST_SESSION=<per-job token: 43-char base64url of 32 random bytes>
//   AMBULANDO_AGENT_NPUB=<agent npub>  (sanity check only)
//
// The helper is the only signer. The agent key never leaves it, there is no generic
// signing, and the device key is exposed as a public npub + fingerprint only. NStack
// remains authoritative: the CLI performs every HTTP request itself.
//
// Framing: one request and one response per connection, each a 4-byte big-endian length
// followed by UTF-8 JSON, at most 1 MiB.
//   → {"v":1,"session":"<token>","op":"<op>", ...fields}
//   ← {"v":1,"ok":true, ...}  |  {"v":1,"ok":false,"code":"<code>","message":"<text>"}
//
// Operations used here:
//   hello        → agent, device, session routing context, operations, expires_at
//   routine_step_data {body_base64} → {result}
//   sign_nip98   {method,url,body_sha256,created_at,source_message_id?} → {authorization, app_npub}
//                The host signs kind 27235 with exactly [u, method, payload?] at created_at.
//   sign_message {workspace_id,channel_id,thread_id?,message_id?,revision?,mentions_sha256?,
//                 body,created_at} → {event}
//                The host signs the kind 33358 PG chat content signature with canonical tags.
//
// If AMBULANDO_HOST_BRIDGE is absent this module is inert. If it is present and anything
// fails, the CLI fails closed; it never falls back to a locally enrolled key.
// The session token is never written to disk, logs, output or error messages.
import { connect } from 'node:net';
import { lstatSync } from 'node:fs';
import { dirname, isAbsolute } from 'node:path';
import { normalizePublicKey, verifyEvent } from './identity.mjs';
import { MESSAGE_SIGNATURE_KIND, MESSAGE_SIGNATURE_PROTOCOL, NIP98_KIND, sha256Hex } from './remote-nostr.mjs';
import { requireId, validateBackend } from './remote-http.mjs';

export const HOST_BRIDGE_VERSION = 'v1';
export const PROTOCOL_VERSION = 1;
export const MAX_FRAME_BYTES = 1024 * 1024;
export const DEFAULT_TIMEOUT_MS = 30_000;
export const NIP98_METHODS = Object.freeze(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
export const JOB_KINDS = Object.freeze(['chat', 'task', 'local', 'routine']);

// sysexits-style codes so harnesses can tell a refusal from an outage.
export const EXIT = Object.freeze({ ok: 0, error: 1, usage: 2, unavailable: 69, denied: 77 });

const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const UNAVAILABLE = new Set(['bridge_absent', 'bridge_misconfigured', 'bridge_unavailable', 'bridge_protocol', 'unauthenticated',
  'session_expired', 'signer_unavailable', 'device_unavailable', 'signer_invalid', 'core_unavailable', 'host_bridge_only']);
const DENIED = new Set(['no_workspace_binding', 'origin_denied', 'workspace_denied', 'operation_denied', 'scope_violation']);
const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH']);
const MESSAGE_TAG_ORDER = ['protocol', 'body_sha256', 'workspace_id', 'channel_id', 'thread_id', 'message_id', 'revision', 'mentions_sha256'];

export function hostError(code, message, extra = {}) {
  return Object.assign(new Error(message), { code, ...extra });
}

export function exitCodeFor(code) {
  if (code === 'usage') return EXIT.usage;
  if (UNAVAILABLE.has(code)) return EXIT.unavailable;
  if (DENIED.has(code)) return EXIT.denied;
  return EXIT.error;
}

/** Parse the launch environment. Returns null when no bridge was requested; throws when it is half-configured. */
export function hostBridgeConfig(env = process.env) {
  const bridge = env.AMBULANDO_HOST_BRIDGE;
  if (bridge === undefined || bridge === '') return null;
  if (bridge !== HOST_BRIDGE_VERSION) throw hostError('bridge_misconfigured', `unsupported AMBULANDO_HOST_BRIDGE (expected ${HOST_BRIDGE_VERSION})`);
  const socket = env.AMBULANDO_HOST_SOCKET ?? '';
  if (!socket || !isAbsolute(socket)) throw hostError('bridge_misconfigured', 'AMBULANDO_HOST_SOCKET must be an absolute path');
  const session = env.AMBULANDO_HOST_SESSION ?? '';
  if (!TOKEN.test(session)) throw hostError('bridge_misconfigured', 'AMBULANDO_HOST_SESSION is missing or malformed');
  let agent;
  try {
    agent = normalizePublicKey(env.AMBULANDO_AGENT_NPUB ?? '');
  } catch {
    throw hostError('bridge_misconfigured', 'AMBULANDO_AGENT_NPUB must be a valid npub');
  }
  // Keep the token off the enumerable surface so JSON.stringify / util.inspect never print it.
  const config = { socket, agentNpub: agent.npub, agentPubkey: agent.pubkey };
  Object.defineProperty(config, 'session', { value: session, enumerable: false });
  return config;
}

/** The socket and its directory must belong to this user and be private (dir 0700, socket 0600). */
export function checkSocketPath(path, { uid = typeof process.getuid === 'function' ? process.getuid() : null, lstat = lstatSync } = {}) {
  let dir, sock;
  try {
    dir = lstat(dirname(path));
    sock = lstat(path);
  } catch (error) {
    throw hostError('bridge_unavailable', `host bridge socket is not reachable (${error.code ?? 'error'})`);
  }
  if (!dir.isDirectory()) throw hostError('bridge_unavailable', 'host bridge socket directory is not a directory');
  if (!sock.isSocket()) throw hostError('bridge_unavailable', 'AMBULANDO_HOST_SOCKET is not a socket');
  if (uid !== null && (dir.uid !== uid || sock.uid !== uid)) throw hostError('bridge_unavailable', 'host bridge socket is owned by another user');
  if ((dir.mode & 0o077) || (sock.mode & 0o077)) throw hostError('bridge_unavailable', 'host bridge socket or its directory is accessible to other users');
}

export function encodeFrame(message) {
  const body = Buffer.from(JSON.stringify(message), 'utf8');
  if (body.length > MAX_FRAME_BYTES) throw hostError('bad_request', 'host bridge request exceeds 1 MiB');
  const header = Buffer.alloc(4);
  header.writeUInt32BE(body.length, 0);
  return Buffer.concat([header, body]);
}

/** Decode one complete frame from `buffer`. Returns null while incomplete. */
export function decodeFrame(buffer) {
  if (buffer.length < 4) return null;
  const length = buffer.readUInt32BE(0);
  if (length > MAX_FRAME_BYTES) throw hostError('bridge_protocol', 'host bridge response exceeds 1 MiB');
  if (buffer.length < 4 + length) return null;
  if (buffer.length > 4 + length) throw hostError('bridge_protocol', 'host bridge sent trailing data');
  let message;
  try {
    message = JSON.parse(buffer.subarray(4, 4 + length).toString('utf8'));
  } catch {
    throw hostError('bridge_protocol', 'host bridge response is not JSON');
  }
  if (!message || typeof message !== 'object' || Array.isArray(message)) throw hostError('bridge_protocol', 'host bridge response is not an object');
  return message;
}

/** Send one request over a fresh connection and return the successful response; host errors are rethrown with their code. */
export function bridgeRequest(config, op, fields = {}, { timeoutMs = ['nostr_publish', 'doc_update', 'content_create'].includes(op) ? 90_000 : DEFAULT_TIMEOUT_MS, connectImpl = connect } = {}) {
  const frame = encodeFrame({ ...fields, v: PROTOCOL_VERSION, session: config.session, op });
  return new Promise((resolvePromise, reject) => {
    let settled = false;
    let buffer = Buffer.alloc(0);
    const sock = connectImpl(config.socket);
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      sock.destroy();
      if (error) reject(error); else resolvePromise(value);
    };
    const timer = setTimeout(() => finish(hostError('bridge_unavailable', `host bridge ${op} timed out`)), timeoutMs);
    sock.on('connect', () => sock.write(frame));
    sock.on('error', error => finish(hostError('bridge_unavailable', `host bridge connection failed (${error.code ?? 'error'})`)));
    sock.on('data', chunk => {
      buffer = Buffer.concat([buffer, chunk]);
      if (buffer.length > 4 + MAX_FRAME_BYTES) return finish(hostError('bridge_protocol', 'host bridge response exceeds 1 MiB'));
      let reply;
      try { reply = decodeFrame(buffer); } catch (error) { return finish(error); }
      if (!reply) return;
      if (reply.v !== PROTOCOL_VERSION) return finish(hostError('bridge_protocol', 'host bridge replied with an unsupported protocol version'));
      if (reply.ok === true) return finish(null, reply);
      const code = typeof reply.code === 'string' && /^[a-z0-9_]{1,64}$/.test(reply.code) ? reply.code : 'bridge_protocol';
      const message = typeof reply.message === 'string' ? reply.message.slice(0, 500) : `host bridge refused ${op}`;
      finish(hostError(code, message, {
        op,
        ...(op === 'doc_update' && code === 'conflict' ? { conflict: true, status: 409 } : {}),
        ...(op === 'routine_step_data' && code === 'step_data_conflict' ? {
          conflict: true, status: 409,
          ...(Number.isSafeInteger(reply.current_revision) ? { details: { current_revision: reply.current_revision } } : {}),
        } : {}),
      }));
    });
    sock.on('end', () => finish(hostError('bridge_protocol', `host bridge closed the connection before answering ${op}`)));
  });
}

function optionalId(value, name) {
  return value === undefined || value === null ? undefined : requireId(value, name);
}

/** Validate a `hello` reply against the launch environment and normalise it. */
export function validateHello(reply, config) {
  const agentNpub = reply?.agent?.npub;
  if (agentNpub !== config.agentNpub) throw hostError('bridge_protocol', 'host bridge agent does not match AMBULANDO_AGENT_NPUB');
  const ops = Array.isArray(reply.operations) ? reply.operations.filter(op => typeof op === 'string') : [];
  const raw = reply.context;
  if (!raw || typeof raw !== 'object') throw hostError('bridge_protocol', 'host bridge hello has no session context');
  if (!JOB_KINDS.includes(raw.job_kind)) throw hostError('bridge_protocol', 'host bridge hello has an unknown job_kind');
  // The Mac host also emits notif:<binding>:<notification> for correlation.
  const jobId = raw.job_id;
  if (typeof jobId !== 'string' || !jobId.trim() || Buffer.byteLength(jobId) > 256 ||
      !jobId.isWellFormed() || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(jobId)) {
    throw hostError('bridge_protocol', 'host bridge hello has an invalid job_id');
  }
  const context = { job_id: jobId, job_kind: raw.job_kind };
  try {
    if (raw.origin !== undefined || raw.workspace_id !== undefined || raw.app_npub !== undefined) {
      context.origin = validateBackend(raw.origin);
      context.workspace_id = requireId(raw.workspace_id, 'workspace_id');
      context.app_npub = normalizePublicKey(raw.app_npub).npub;
    }
    for (const field of ['scope_id', 'channel_id', 'thread_id', 'task_id', 'trigger_message_id',
      'routine_id', 'version_id', 'occurrence_id', 'attempt_id']) {
      const id = optionalId(raw[field], field);
      if (id) context[field] = id;
    }
    if (raw.step_key !== undefined && raw.step_key !== null) {
      if (typeof raw.step_key !== 'string' || !/^[a-z][a-z0-9_]{0,63}$/.test(raw.step_key)) {
        throw new Error('step_key must be a valid routine step key');
      }
      context.step_key = raw.step_key;
    }
    if (raw.attempt_no !== undefined && raw.attempt_no !== null) {
      if (!Number.isInteger(raw.attempt_no) || raw.attempt_no < 1) {
        throw new Error('attempt_no must be a positive integer');
      }
      context.attempt_no = raw.attempt_no;
    }
    if (raw.upstream_steps !== undefined && raw.upstream_steps !== null) {
      if (!Array.isArray(raw.upstream_steps) || !raw.upstream_steps.every(s => typeof s === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(s))) {
        throw new Error('upstream_steps must be an array of routine step keys');
      }
      context.upstream_steps = [...raw.upstream_steps];
    }
    if (raw.repair_only !== undefined && raw.repair_only !== null) {
      if (typeof raw.repair_only !== 'boolean') throw new Error('repair_only must be a boolean');
      context.repair_only = raw.repair_only;
    }
  } catch (error) {
    throw hostError('bridge_protocol', `host bridge session context is invalid: ${error.message}`);
  }
  let device = null;
  if (reply.device && typeof reply.device === 'object') {
    try {
      const { npub, pubkey } = normalizePublicKey(reply.device.npub);
      if (reply.device.fingerprint !== sha256Hex(Buffer.from(pubkey, 'hex'))) throw new Error('fingerprint mismatch');
      device = { npub, fingerprint: reply.device.fingerprint };
    } catch (error) {
      throw hostError('bridge_protocol', `host bridge device identity is invalid: ${error.message}`);
    }
  }
  const expiresAt = Number.isInteger(reply.expires_at) ? reply.expires_at : null;
  return {
    agent: { npub: config.agentNpub, ...(typeof reply.agent.id === 'string' ? { id: reply.agent.id } : {}) },
    device,
    ...(device ? {} : { device_error: typeof reply.device_error === 'string' ? reply.device_error : 'device_unavailable' }),
    context,
    operations: ops,
    expires_at: expiresAt,
  };
}

function tagMap(tags, allowed) {
  if (!Array.isArray(tags)) throw hostError('operation_denied', 'event tags must be an array');
  const map = new Map();
  for (const tag of tags) {
    if (!Array.isArray(tag) || tag.length !== 2 || tag.some(v => typeof v !== 'string')) throw hostError('operation_denied', 'event tags must be [name, value] string pairs');
    if (!allowed.includes(tag[0])) throw hostError('operation_denied', `host bridge does not sign the "${tag[0]}" tag`);
    if (map.has(tag[0])) throw hostError('operation_denied', `duplicate "${tag[0]}" tag`);
    map.set(tag[0], tag[1]);
  }
  return map;
}

function requireCreatedAt(unsigned) {
  if (!Number.isInteger(unsigned.created_at)) throw hostError('operation_denied', 'event created_at must be an integer');
  return unsigned.created_at;
}

/** Translate an unsigned NIP-98 event into a `sign_nip98` request, enforcing the session origin locally first. */
export function nip98Request(unsigned, context, { sourceMessageId } = {}) {
  if ((unsigned.content ?? '') !== '') throw hostError('operation_denied', 'NIP-98 events have empty content');
  const tags = tagMap(unsigned.tags, ['u', 'method', 'payload']);
  const order = (unsigned.tags ?? []).map(tag => tag[0]).join(',');
  if (!['u,method', 'u,method,payload'].includes(order)) throw hostError('operation_denied', 'NIP-98 tags must be u, method, then optional payload');
  const method = tags.get('method');
  if (!NIP98_METHODS.includes(method)) throw hostError('operation_denied', `method ${method} is not signable`);
  let url;
  try { url = new URL(tags.get('u')); } catch { throw hostError('operation_denied', 'NIP-98 u tag must be an absolute URL'); }
  if (url.username || url.password || url.hash) throw hostError('operation_denied', 'NIP-98 URL must not contain credentials or a fragment');
  if (!context.origin) throw hostError('no_workspace_binding', 'this host job has no workspace binding, so NStack requests cannot be signed');
  if (url.origin !== context.origin) throw hostError('origin_denied', 'request origin differs from the host session origin');
  const payload = tags.get('payload') ?? null;
  if (payload !== null && !HEX64.test(payload)) throw hostError('operation_denied', 'payload tag must be a sha256 hex digest');
  if (BODY_METHODS.has(method) && payload === null) throw hostError('operation_denied', `${method} requests must carry a payload hash`);
  const fields = { method, url: tags.get('u'), body_sha256: payload, created_at: requireCreatedAt(unsigned) };
  const storage = /^\/api\/v4\/storage\/([^/]+)\/content$/.exec(url.pathname);
  if (storage || sourceMessageId !== undefined) {
    if (!storage || method !== 'GET' || payload !== null || fields.url !== url.origin + url.pathname) {
      throw hostError('operation_denied', 'Attachment signing requires a canonical storage content GET');
    }
    requireIdOr(storage[1], 'storage object');
    fields.source_message_id = requireIdOr(sourceMessageId, 'source message');
  }
  return fields;
}

/** Translate an unsigned PG chat content signature (kind 33358) into a `sign_message` request. */
export function messageRequest(unsigned, context) {
  const content = unsigned.content ?? '';
  if (typeof content !== 'string') throw hostError('operation_denied', 'message content must be a string');
  const tags = tagMap(unsigned.tags, MESSAGE_TAG_ORDER);
  const names = (unsigned.tags ?? []).map(tag => tag[0]);
  const expected = MESSAGE_TAG_ORDER.filter(name => tags.has(name));
  if (names.join(',') !== expected.join(',')) throw hostError('operation_denied', 'message signature tags are not in canonical order');
  if (tags.get('protocol') !== MESSAGE_SIGNATURE_PROTOCOL) throw hostError('operation_denied', 'unsupported message signature protocol');
  if (tags.get('body_sha256') !== sha256Hex(content)) throw hostError('operation_denied', 'body_sha256 does not match the message body');
  if (!context.workspace_id) throw hostError('no_workspace_binding', 'this host job has no workspace binding, so messages cannot be signed');
  const request = { workspace_id: requireIdOr(tags.get('workspace_id'), 'workspace_id'), channel_id: requireIdOr(tags.get('channel_id'), 'channel_id') };
  if (request.workspace_id !== context.workspace_id) throw hostError('workspace_denied', 'message workspace differs from the host session workspace');
  for (const name of ['thread_id', 'message_id']) if (tags.has(name)) request[name] = requireIdOr(tags.get(name), name);
  if (tags.has('revision')) {
    if (!/^(0|[1-9][0-9]{0,15})$/.test(tags.get('revision'))) throw hostError('operation_denied', 'revision must be a non-negative integer');
    request.revision = Number(tags.get('revision'));
  }
  if (tags.has('mentions_sha256')) {
    if (!HEX64.test(tags.get('mentions_sha256'))) throw hostError('operation_denied', 'mentions_sha256 must be a sha256 hex digest');
    request.mentions_sha256 = tags.get('mentions_sha256');
  }
  return { ...request, body: content, created_at: requireCreatedAt(unsigned) };
}

function requireIdOr(value, name) {
  let id = null;
  try { id = requireId(value, name); } catch { /* reported below */ }
  // The host re-derives tags from these fields, so only canonical lowercase IDs round-trip exactly.
  if (id === null || id !== value) throw hostError('operation_denied', `${name} must be a lowercase UUID`);
  return id;
}

/** The host's signed event must be exactly the requested event, by the agent key, with a valid Schnorr signature. */
export function checkSignedEvent(event, unsigned, pubkey) {
  if (!event || typeof event !== 'object') throw hostError('signer_invalid', 'host bridge returned no event');
  if (event.pubkey !== pubkey) throw hostError('signer_invalid', 'host bridge signed with a key other than the agent key');
  if (event.kind !== unsigned.kind || event.created_at !== unsigned.created_at || event.content !== (unsigned.content ?? '')
    || JSON.stringify(event.tags) !== JSON.stringify(unsigned.tags ?? [])) {
    throw hostError('signer_invalid', 'host bridge signed a different event than requested');
  }
  if (!verifyEvent(event)) throw hostError('signer_invalid', 'host bridge returned an invalid signature');
  return { id: event.id, pubkey: event.pubkey, created_at: event.created_at, kind: event.kind, tags: event.tags, content: event.content, sig: event.sig };
}

function decodeAuthorization(header) {
  const match = /^Nostr ([A-Za-z0-9+/]+={0,2})$/.exec(String(header ?? ''));
  if (!match) throw hostError('signer_invalid', 'host bridge returned a malformed Authorization header');
  try {
    return JSON.parse(Buffer.from(match[1], 'base64').toString('utf8'));
  } catch {
    throw hostError('signer_invalid', 'host bridge Authorization header is not a Nostr event');
  }
}

/**
 * Build a `signEvent(unsigned)` that routes the only two signable kinds through the host.
 * Anything else is refused locally: the bridge offers no generic signing.
 */
export function hostSignEvent(config, hello, { request = bridgeRequest, requestOptions } = {}) {
  const { context } = hello;
  return async function signEvent(unsigned, metadata) {
    if (!unsigned || typeof unsigned !== 'object') throw hostError('operation_denied', 'signEvent requires an event');
    if (unsigned.pubkey !== undefined && unsigned.pubkey !== config.agentPubkey) throw hostError('operation_denied', 'event pubkey is not the host agent key');
    const event = { ...unsigned, pubkey: config.agentPubkey, content: unsigned.content ?? '', tags: unsigned.tags ?? [] };
    if (event.kind === NIP98_KIND) {
      const reply = await request(config, 'sign_nip98', nip98Request(event, context, metadata), requestOptions);
      if (reply.app_npub !== undefined && reply.app_npub !== context.app_npub) throw hostError('signer_invalid', 'host bridge signed for a different app');
      return checkSignedEvent(decodeAuthorization(reply.authorization), event, config.agentPubkey);
    }
    if (event.kind === MESSAGE_SIGNATURE_KIND) {
      if (!hello.operations.includes('sign_message')) throw hostError('unsupported_op', 'this host does not offer structured chat signing (sign_message)');
      const reply = await request(config, 'sign_message', messageRequest(event, context), requestOptions);
      return checkSignedEvent(reply.event, event, config.agentPubkey);
    }
    throw hostError('operation_denied', `host bridge does not sign kind ${event.kind}`);
  };
}

/** Connect, authenticate with `hello` and return everything a remote operation needs. */
export async function openHostSession(env = process.env, { request = bridgeRequest, requestOptions, checkSocket = checkSocketPath } = {}) {
  const config = hostBridgeConfig(env);
  if (!config) return null;
  checkSocket(config.socket);
  const hello = validateHello(await request(config, 'hello', {}, requestOptions), config);
  if (hello.expires_at !== null && hello.expires_at <= Math.floor(Date.now() / 1000)) throw hostError('session_expired', 'host bridge session has expired');
  async function createContent(fields) {
    if (!hello.operations.includes('content_create')) {
      throw hostError('unsupported_op', 'Update the Ambulando Mac host to create channel content.');
    }
    if (!hello.context.workspace_id || fields.workspace_id !== hello.context.workspace_id ||
        !hello.context.channel_id || fields.channel_id !== hello.context.channel_id) {
      throw hostError('scope_denied', 'Content must belong to the job workspace and channel.');
    }
    const { result } = await request(config, 'content_create', fields, requestOptions);
    const record = fields.kind === 'document' ? result?.doc : result?.file;
    if (!record?.id || (record.channel_id && record.channel_id !== fields.channel_id) ||
        (record.workspace_id && record.workspace_id !== fields.workspace_id)) {
      throw hostError('bridge_protocol', 'Missing or mismatched content result. Check the channel before retrying.');
    }
    return result;
  }
  async function updateDoc(fields) {
    if (!hello.operations.includes('doc_update')) {
      throw hostError('unsupported_op', 'Update the Ambulando Mac host to edit documents.');
    }
    if (!hello.context.workspace_id || fields.workspace_id !== hello.context.workspace_id) {
      throw hostError('workspace_denied', 'Document must belong to the job workspace.');
    }
    const { result } = await request(config, 'doc_update', fields, requestOptions);
    if (!result || typeof result !== 'object' || Array.isArray(result)) {
      throw hostError('bridge_protocol', 'Missing document update result. Check the revision before retrying.');
    }
    return result;
  }
  async function stepData(body) {
    if (!hello.operations.includes('routine_step_data')) {
      throw hostError('unsupported_op', 'This host does not offer Routine step data');
    }
    const body_base64 = Buffer.from(JSON.stringify(body)).toString('base64');
    const reply = await request(config, 'routine_step_data', { body_base64 }, requestOptions);
    const { result } = reply;
    if (!result || typeof result !== 'object' || Array.isArray(result)) {
      throw hostError('bridge_protocol', 'Missing Routine step data result');
    }
    return result;
  }
  async function publishNote(content) {
    if (!hello.operations.includes('nostr_publish')) {
      throw hostError('host_bridge_only', 'This host offers no approved Nostr publish operation.');
    }
    // Only the host may obtain consent, recheck the binding and publish. Never retry.
    let result;
    try {
      ({ result } = await request(config, 'nostr_publish', { content }, requestOptions));
    } catch (error) {
      if (['bridge_unavailable', 'bridge_protocol'].includes(error.code)) {
        throw hostError(error.code, `${error.message}. Publication status unknown. Check delivery before retrying.`);
      }
      throw error;
    }
    const { event_id, relays } = result ?? {};
    if (typeof event_id !== 'string' || !HEX64.test(event_id) || !Array.isArray(relays) ||
        !relays.length || !relays.every(value => typeof value === 'string' && value.trim())) {
      throw hostError('bridge_protocol', 'Invalid host publication receipt. Publication status unknown.');
    }
    return { event_id, relays };
  }
  return { config, hello, createContent, updateDoc, stepData, publishNote, signEvent: hostSignEvent(config, hello, { request, requestOptions }) };
}

/** The `remote(args, ctx)` context for a host-launched job. Session routing supplies defaults only. */
export function remoteContext(session, { store = null, fetch } = {}) {
  const { context } = session.hello;
  return {
    npub: session.config.agentNpub,
    backend: context.origin ?? null,
    appNpub: context.app_npub ?? null,
    workspace: context.workspace_id ?? null,
    scope: context.scope_id ?? null,
    channel: context.channel_id ?? null,
    thread: context.thread_id ?? null,
    task: context.task_id ?? null,
    triggerMessage: context.trigger_message_id ?? null,
    signEvent: session.signEvent,
    createContent: session.createContent,
    updateDoc: session.updateDoc,
    stepData: session.stepData,
    store,
    ...(fetch ? { fetch } : {}),
    signer: 'host-bridge',
    device: session.hello.device,
    job: { id: context.job_id, kind: context.job_kind },
    ...(context.routine_id || context.occurrence_id || context.step_key || context.attempt_id ? {
      routine: {
        routineId: context.routine_id ?? null,
        versionId: context.version_id ?? null,
        occurrenceId: context.occurrence_id ?? null,
        stepKey: context.step_key ?? null,
        attemptId: context.attempt_id ?? null,
        attemptNo: context.attempt_no ?? null,
        upstreamSteps: context.upstream_steps ?? [],
        repairOnly: context.repair_only === true,
      },
    } : {}),
  };
}

/** Public description of the host session; never contains the session token. */
export function describeSession(session) {
  const { hello } = session;
  return {
    ok: true,
    bridge: HOST_BRIDGE_VERSION,
    signer: 'host-bridge',
    agent: hello.agent,
    device: hello.device,
    ...(hello.device_error ? { device_error: hello.device_error } : {}),
    context: hello.context,
    operations: hello.operations,
    expires_at: hello.expires_at,
  };
}

const HOST_USAGE = 'Usage: ambulando host [status|hello|context] [--json]\n'
  + 'Inside a job launched by the Ambulando Mac helper, every other command runs as the job\'s agent, signed by the helper.\n'
  + '`query`, `schema` and `search <text>` read the agent\'s local store, limited to the job\'s backend and workspace.';

export const LOCAL_READS = Object.freeze(['query', 'schema', 'search']);

/** True for the local store reads served inside a host job; `search --q` stays an NStack search. */
export function isLocalRead(argv) {
  return LOCAL_READS.includes(argv[0]) && !(argv[0] === 'search' && argv.some(a => a === '--q' || a.startsWith('--q=')));
}

function parseLocalRead(argv) {
  const words = [];
  const flags = {};
  for (let i = 1; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--json') continue;
    const eq = /^--(workspace|backend|limit)=(.*)$/s.exec(arg);
    if (eq) { flags[eq[1]] = eq[2]; continue; }
    if (['--workspace', '--backend', '--limit'].includes(arg)) {
      if (i + 1 >= argv.length) throw hostError('usage', `${arg} needs a value`);
      flags[arg.slice(2)] = argv[++i];
      continue;
    }
    if (arg.startsWith('--')) throw hostError('usage', `${argv[0]} does not accept ${arg.split('=')[0]} inside a host job`);
    words.push(arg);
  }
  return { text: words.join(' '), flags };
}

/**
 * Read-only local SQL, schema and search over the authenticated agent's store, limited to the
 * backend and workspace the helper bound to this job. No signing and no NStack request happen here.
 */
export async function hostLocalRead(argv, session, store) {
  const { context } = session.hello;
  if (!context.origin || !context.workspace_id) {
    throw hostError('no_workspace_binding', 'this host job has no workspace binding, so local state cannot be read');
  }
  const { text, flags } = parseLocalRead(argv);
  if (flags.backend !== undefined && flags.backend.replace(/\/+$/, '') !== context.origin) {
    throw hostError('origin_denied', 'local reads are limited to the host session backend');
  }
  if (flags.workspace !== undefined && flags.workspace !== context.workspace_id) {
    throw hostError('workspace_denied', 'local reads are limited to the host session workspace');
  }
  if (!store) throw hostError('core_unavailable', 'the local store is not available to this host job');
  const scope = { backend: context.origin, workspace: context.workspace_id };
  const scoped = { source: 'local', scope: { backend: scope.backend, workspace_id: scope.workspace } };
  const command = argv[0];
  if (command === 'schema') return { ok: true, ...scoped, ...(await store.schema(text || undefined)) };
  if (!text.trim()) throw hostError('usage', command === 'query' ? 'query "<sql>"' : 'search <text>');
  if (command === 'query') return { ok: true, ...scoped, ...(await store.query(text, { scope })) };
  const limit = flags.limit === undefined ? undefined : Number(flags.limit);
  return { ok: true, ...scoped, query: text, results: await store.search(text, { ...scope, ...(limit ? { limit } : {}) }) };
}

async function defaultRemote() {
  try {
    const module = await import('./remote.mjs');
    if (typeof module.remote !== 'function') throw new Error('core/remote.mjs does not export remote()');
    return module.remote;
  } catch (error) {
    if (error.code === 'ERR_MODULE_NOT_FOUND' && String(error.message).includes('remote.mjs')) {
      throw hostError('core_unavailable', 'core/remote.mjs is not installed');
    }
    throw error;
  }
}

/**
 * Run one CLI invocation through the host bridge. Returns the numeric exit code.
 * `host status|hello|context` describe the session; any other command is passed to
 * remote(args, ctx) with the host signer. io: { env, stdout, stderr, remote, store, openStore, fetch, request, requestOptions, checkSocket }.
 */
export async function runHost(args, io = {}) {
  const out = io.stdout ?? (text => process.stdout.write(`${text}\n`));
  const err = io.stderr ?? (text => process.stderr.write(`${text}\n`));
  const fail = error => {
    const code = typeof error?.code === 'string' && /^[a-z0-9_]{1,64}$/.test(error.code) ? error.code : 'error';
    err(JSON.stringify({ ok: false, code, error: error?.message ?? String(error), signer: 'host-bridge' }));
    return exitCodeFor(code);
  };
  try {
    const argv = [...args];
    if (argv[0] === 'host') {
      const sub = argv.find((arg, index) => index > 0 && !arg.startsWith('-')) ?? 'status';
      if (argv.includes('--help') || argv.includes('-h') || sub === 'help') { out(HOST_USAGE); return EXIT.ok; }
      if (!['status', 'hello', 'context'].includes(sub)) return fail(hostError('usage', `unknown host command "${sub}". ${HOST_USAGE}`));
    } else if (argv.length === 0) {
      return fail(hostError('usage', HOST_USAGE));
    }
    const env = io.env ?? process.env;
    const session = await openHostSession(env, io);
    if (!session) return fail(hostError('bridge_absent', 'AMBULANDO_HOST_BRIDGE is not set; this process was not launched by the Ambulando host'));
    if (argv[0] === 'host') {
      const described = describeSession(session);
      const sub = argv.find((arg, index) => index > 0 && !arg.startsWith('-')) ?? 'status';
      out(JSON.stringify(sub === 'context' ? { ok: true, context: described.context } : described, null, 2));
      return EXIT.ok;
    }
    if (argv[0] === 'session' && argv[1] === 'review') {
      if (argv.at(-1) === '--json') argv.pop();
      if (argv.length !== 3) throw hostError('usage', 'ambulando session review <reply-uuid> [--json]');
      const message_id = requireIdOr(argv[2], 'reply');
      const { context, operations } = session.hello;
      if (!context.workspace_id || !context.channel_id || !context.thread_id) {
        throw hostError('operation_denied', 'Session review requires a bound thread');
      }
      if (!operations.includes('session_review')) throw hostError('unsupported_op', 'This host does not offer session review');
      const { result } = await (io.request ?? bridgeRequest)(session.config, 'session_review', { message_id }, io.requestOptions);
      if (result?.message_id !== message_id) throw hostError('bridge_protocol', 'Session reply mismatch');
      out(JSON.stringify({ ok: true, session: result }, null, 2));
      return EXIT.ok;
    }
    if (argv[0] === 'nostr' && argv[1] === 'publish') {
      const values = argv.slice(2);
      if (values.at(-1) === '--json') values.pop();
      if (values[0] === '--content') values.shift();
      const [content] = values;
      if (values.length !== 1 || !content.trim() || content.startsWith('-')) {
        return fail(hostError('usage', 'Usage: ambulando nostr publish [--content] "text" [--json]'));
      }
      out(JSON.stringify({ ok: true, result: await session.publishNote(content) }));
      return EXIT.ok;
    }
    const local = isLocalRead(argv);
    if (local && argv.some(a => a === '--as' || a.startsWith('--as='))) {
      return fail(hostError('host_bridge_only', '--as is refused inside a Mac host bridge job: local state is read only as the job\'s agent.'));
    }
    const remote = local ? null : io.remote ?? await defaultRemote();
    // The store is opened only after `hello` authenticated the job, and only for the helper-confirmed agent.
    let store = io.store ?? null;
    let cacheFailure;
    if (!store && io.openStore) {
      try {
        store = await io.openStore({ npub: session.config.agentNpub });
      } catch (error) {
        // Online requests can proceed without a cache. Never substitute another identity or directory.
        if (local || argv[0] === 'sync' || !['EPERM', 'EACCES', 'EROFS'].includes(error.code)) throw error;
        cacheFailure = { stored: false, code: error.code, message: 'Local cache unavailable in this host job' };
      }
    }
    try {
      const result = local ? await hostLocalRead(argv, session, store)
        : await remote(argv, remoteContext(session, { store, fetch: io.fetch }));
      out(JSON.stringify(cacheFailure && result?.ok ? { ...result, cache: cacheFailure } : result, null, 2));
      return result && typeof result === 'object' && result.ok === false ? exitCodeFor(result.error?.code ?? result.code) : EXIT.ok;
    } finally {
      if (!io.store && store && typeof store.close === 'function') await store.close();
    }
  } catch (error) {
    return fail(error);
  }
}
