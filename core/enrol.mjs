// Agent device enrolment against the NStack agent-devices contract (Tower task 7482).
//
// NStack is authoritative. This module never grants anything locally: every
// mutation is a NIP-98 request signed by the caller and authorised by Tower.
// Register, transfer and revoke require a human with workspace.manage; the
// agent and device only contribute single-use proofs over the owner's nonce.
//
// Flow (owner approval and delegation):
//   1. owner:  enrol challenge                      -> {nonce, tower_service_npub, workspace_id, expires_at}
//   2. agent:  enrol prove --challenge <json>       -> bundle with agent_proof + device_proof (60 s freshness)
//   3. owner:  enrol register|transfer --bundle <json>
//   Other:     enrol revoke <registrationId> | list | attest | self
//
// ctx (one remote): { npub, backend, workspace, signEvent, deviceNpub, signDeviceEvent, request?, now? }
//   npub/signEvent         the caller identity (owner for mutations, agent for prove/self)
//   deviceNpub/signDeviceEvent  this machine's device identity (prove, attest)
//   request({method,url,headers,body}) -> fetch Response or {status, body|json}; defaults to fetch
//   now() -> unix seconds (tests)
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { normalizePublicKey, verifyEvent } from './identity.mjs';
import { httpError } from './remote-http.mjs';

export const NIP98_KIND = 27235;
export const PROOF_KIND = 27236;
export const STATEMENT_TAG = 'nstack.agent-device.v1';
export const PROOF_MAX_SKEW_SECONDS = 60;
export const ACTIONS = ['challenge', 'prove', 'register', 'transfer', 'revoke', 'list', 'attest', 'self'];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RECORD_ID = /^[A-Za-z0-9_-]{1,128}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);
const REQUEST_TIMEOUT_MS = 30000;

export function enrolError(code, message, extra = {}) {
  return Object.assign(new Error(message), { code, ...extra });
}

const sha256Hex = text => createHash('sha256').update(Buffer.from(text, 'utf8')).digest('hex');

function canonicalNpub(value, field) {
  try { return normalizePublicKey(value); } catch { throw enrolError('invalid_argument', `${field} must be a valid npub`); }
}

function deviceName(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 200 || /[\u0000-\u001f\u007f]/.test(value)) {
    throw enrolError('invalid_argument', value === undefined ? '--device-name is required: a 1-200 character name for this machine, shown to the approving owner' : 'device_name must be 1-200 printable characters', { field: 'device_name' });
  }
  return value;
}

function recordId(value, field) {
  if (typeof value !== 'string' || !RECORD_ID.test(value)) throw enrolError('invalid_argument', `${field} must be a record id`);
  return value;
}

/** Validate backend/workspace and return the agent-devices base URL. */
export function agentDevicesBase(backend, workspace) {
  let url;
  try { url = new URL(String(backend ?? '')); } catch { throw enrolError('invalid_transport', 'backend must be an absolute URL'); }
  if (url.username || url.password || url.search || url.hash) throw enrolError('invalid_transport', 'backend must not carry credentials, query or fragment');
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOOPBACK.has(url.hostname))) {
    throw enrolError('invalid_transport', 'backend must use https (http only for loopback)');
  }
  if (typeof workspace !== 'string' || !UUID.test(workspace)) throw enrolError('invalid_argument', 'workspace must be a workspace UUID');
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}/api/v4/flightdeck-pg/workspaces/${workspace.toLowerCase()}/agent-devices`;
}

/** The exact statement array whose JSON sha256 is each proof's content. */
export function proofStatement({ role, tower_service_npub, workspace_id, action, agent_npub, device_npub, device_name, nonce, previous_registration_id }) {
  return [STATEMENT_TAG, role, tower_service_npub, workspace_id, action, agent_npub, device_npub, device_name, nonce, previous_registration_id ?? null];
}

export const proofContent = fields => sha256Hex(JSON.stringify(proofStatement(fields)));

/** Sign through a caller signer and require the identical event, by the expected key, with a valid Schnorr signature. */
async function signVerified(signer, unsigned, pubkeyHex, label) {
  if (typeof signer !== 'function') throw enrolError('signer_required', `${label} signer is required`);
  const signed = await signer(structuredClone(unsigned));
  if (!signed || signed.pubkey !== pubkeyHex) throw enrolError('signer_mismatch', `${label} signer used a different key`);
  if (signed.kind !== unsigned.kind || signed.created_at !== unsigned.created_at || signed.content !== unsigned.content
    || JSON.stringify(signed.tags) !== JSON.stringify(unsigned.tags)) {
    throw enrolError('signer_altered_event', `${label} signer changed the event`);
  }
  if (!verifyEvent(signed)) throw enrolError('signer_invalid', `${label} signer returned an invalid signature`);
  return signed;
}

function nowSeconds(ctx) {
  const value = typeof ctx.now === 'function' ? ctx.now() : Math.floor(Date.now() / 1000);
  if (!Number.isInteger(value)) throw enrolError('invalid_clock', 'now() must return integer seconds');
  return value;
}

async function readResponse(result) {
  if (!result || !Number.isInteger(result.status)) throw enrolError('invalid_transport', 'request returned no status');
  let body = result.body ?? result.json ?? null;
  if (typeof result.text === 'function') {
    const text = await result.text();
    try { body = text ? JSON.parse(text) : null; } catch { body = null; }
  } else if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = null; }
  }
  return { status: result.status, body };
}

function defaultRequest({ method, url, headers, body }) {
  return fetch(url, { method, headers, body, redirect: 'error', signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
}

/** Send one NIP-98 request signed directly by the given signer. Non-2xx throws unless allowed. */
async function nip98(ctx, { method, url, body, signer, pubkey, label, allow = [] }) {
  const payload = body === undefined ? undefined : JSON.stringify(body);
  const tags = [['u', url], ['method', method]];
  if (payload !== undefined) tags.push(['payload', sha256Hex(payload)]);
  const auth = await signVerified(signer, { kind: NIP98_KIND, created_at: nowSeconds(ctx), tags, content: '', pubkey }, pubkey, label);
  const headers = { authorization: `Nostr ${Buffer.from(JSON.stringify(auth)).toString('base64')}`, accept: 'application/json' };
  if (payload !== undefined) headers['content-type'] = 'application/json';
  const request = ctx.request ?? defaultRequest;
  if (typeof request !== 'function') throw enrolError('invalid_transport', 'request must be a function');
  const response = await readResponse(await request({ method, url, headers, body: payload }));
  if ((response.status >= 200 && response.status < 300) || allow.includes(response.status)) return response;
  throw httpError(response.status, response.body, null, url);
}

function caller(ctx) {
  const id = canonicalNpub(ctx.npub, 'ctx.npub');
  return { ...id, signer: ctx.signEvent, label: 'caller' };
}

function device(ctx) {
  const id = canonicalNpub(ctx.deviceNpub, 'ctx.deviceNpub');
  return { ...id, signer: ctx.signDeviceEvent, label: 'device' };
}

/** Require a returned agent_device that belongs to this workspace (and agent, when known). */
function checkDevice(record, ctx, agentNpub) {
  if (!record || typeof record !== 'object') throw enrolError('invalid_response', 'NStack returned no agent_device');
  if (String(record.workspace_id).toLowerCase() !== ctx.workspace.toLowerCase()) throw enrolError('invalid_response', 'agent_device is for another workspace');
  if (agentNpub && record.agent_npub !== agentNpub) throw enrolError('invalid_response', 'agent_device is for another agent');
  return record;
}

// The command whose output carries each input: `devices challenge` → {challenge}, `devices prove` → {bundle}.
const PRODUCER = { challenge: 'challenge', bundle: 'prove' };

/**
 * Read a JSON input given inline, as @path, or as @- (stdin). The full output of the producing
 * command is accepted as well as its inner object, so `devices challenge > c.json` then
 * `devices prove --challenge @c.json` (and likewise `prove` → `register --bundle`) chain directly.
 */
function parseJsonInput(value, field, { readStdin = () => readFileSync(0, 'utf8') } = {}) {
  let parsed = value && typeof value === 'object' ? value : undefined;
  if (parsed === undefined) {
    if (typeof value !== 'string' || !value) throw enrolError('invalid_argument', `${field} is required`);
    const text = value === '@-' ? readStdin() : value.startsWith('@') ? readFileSync(value.slice(1), 'utf8') : value;
    try { parsed = JSON.parse(text); } catch { throw enrolError('invalid_argument', `${field} must be JSON (inline, @path to a JSON file, or @- for stdin)`); }
  }
  return unwrapCommandOutput(parsed, field);
}

export function unwrapCommandOutput(parsed, field) {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || !Object.hasOwn(parsed, 'ok')) return parsed;
  const producer = PRODUCER[field];
  if (parsed.ok !== true) throw enrolError('invalid_argument', `${field} input is a failed command result (${parsed.error?.code ?? parsed.code ?? 'error'}), not a ${field}`);
  if (parsed.action !== producer || !parsed[field] || typeof parsed[field] !== 'object') {
    throw enrolError('invalid_argument', `${field} input is the output of \`devices ${parsed.action ?? '?'}\`; expected the output of \`devices ${producer}\``);
  }
  return parsed[field];
}

function validateChallenge(challenge, ctx, now) {
  if (!challenge || typeof challenge !== 'object') throw enrolError('invalid_challenge', 'challenge must be an object');
  if (!HEX64.test(String(challenge.nonce))) throw enrolError('invalid_challenge', 'challenge nonce must be 64 lowercase hex');
  if (String(challenge.workspace_id).toLowerCase() !== ctx.workspace.toLowerCase()) throw enrolError('invalid_challenge', 'challenge is for another workspace');
  const service = canonicalNpub(challenge.tower_service_npub, 'tower_service_npub').npub;
  if (challenge.expires_at !== undefined && challenge.expires_at !== null) {
    const expires = Date.parse(challenge.expires_at);
    if (Number.isNaN(expires)) throw enrolError('invalid_challenge', 'challenge expires_at is not a timestamp');
    if (expires <= now * 1000) throw enrolError('challenge_expired', 'challenge has expired; ask the owner for a new one');
  }
  return { nonce: challenge.nonce, tower_service_npub: service, workspace_id: challenge.workspace_id, expires_at: challenge.expires_at ?? null };
}

/** Verify a proof against the recomputed statement, signer key, kind, tags and freshness. */
function checkProof(event, role, fields, expectedHex, now) {
  if (!event || typeof event !== 'object') throw enrolError('invalid_proof', `${role}_proof is missing`);
  if (event.kind !== PROOF_KIND || !Array.isArray(event.tags) || event.tags.length) throw enrolError('invalid_proof', `${role}_proof has the wrong kind or tags`);
  if (event.pubkey !== expectedHex) throw enrolError('invalid_proof', `${role}_proof is signed by the wrong key`);
  if (event.content !== proofContent({ ...fields, role })) throw enrolError('invalid_proof', `${role}_proof does not match this ${fields.action}`);
  if (!Number.isInteger(event.created_at) || Math.abs(now - event.created_at) > PROOF_MAX_SKEW_SECONDS) {
    throw enrolError('proof_stale', `${role}_proof is older than ${PROOF_MAX_SKEW_SECONDS} s; collect fresh proofs`);
  }
  if (!verifyEvent(event)) throw enrolError('invalid_proof', `${role}_proof signature is invalid`);
  return event;
}

function bundleFields(bundle, ctx, now) {
  if (!bundle || typeof bundle !== 'object') throw enrolError('invalid_bundle', 'bundle must be an object');
  if (!['register', 'transfer'].includes(bundle.action)) throw enrolError('invalid_bundle', 'bundle action must be register or transfer');
  const challenge = validateChallenge(bundle, ctx, now);
  const agent = canonicalNpub(bundle.agent_npub, 'agent_npub');
  const dev = canonicalNpub(bundle.device_npub, 'device_npub');
  if (agent.pubkey === dev.pubkey) throw enrolError('invalid_bundle', 'device key must differ from the agent key');
  const previous = bundle.action === 'transfer' ? recordId(bundle.previous_registration_id, 'previous_registration_id') : null;
  if (bundle.action === 'register' && bundle.previous_registration_id != null) throw enrolError('invalid_bundle', 'register bundles have no previous_registration_id');
  const fields = {
    tower_service_npub: challenge.tower_service_npub, workspace_id: challenge.workspace_id, action: bundle.action,
    agent_npub: agent.npub, device_npub: dev.npub, device_name: deviceName(bundle.device_name), nonce: challenge.nonce,
    previous_registration_id: previous,
  };
  checkProof(bundle.agent_proof, 'agent', fields, agent.pubkey, now);
  checkProof(bundle.device_proof, 'device', fields, dev.pubkey, now);
  return fields;
}

const handlers = {
  /** Owner: obtain a single-use nonce bound to the owner's manage authority. */
  async challenge(opts, ctx, base) {
    const me = caller(ctx);
    const { body } = await nip98(ctx, { method: 'POST', url: `${base}/challenge`, body: {}, ...me });
    const now = nowSeconds(ctx);
    return { ok: true, action: 'challenge', challenge: validateChallenge(body, ctx, now) };
  },

  /** Agent machine: sign agent and device proofs over the owner's challenge. Sends nothing. */
  async prove(opts, ctx) {
    const now = nowSeconds(ctx);
    const challenge = validateChallenge(parseJsonInput(opts.challenge, 'challenge'), ctx, now);
    const action = opts.for ?? (opts.registration_id ? 'transfer' : 'register');
    if (!['register', 'transfer'].includes(action)) throw enrolError('invalid_argument', '--for must be register or transfer');
    const agent = caller(ctx);
    const dev = device(ctx);
    if (agent.pubkey === dev.pubkey) throw enrolError('invalid_argument', 'device key must differ from the agent key');
    const fields = {
      tower_service_npub: challenge.tower_service_npub, workspace_id: challenge.workspace_id, action,
      agent_npub: agent.npub, device_npub: dev.npub, device_name: deviceName(opts.device_name), nonce: challenge.nonce,
      previous_registration_id: action === 'transfer' ? recordId(opts.registration_id, 'registration_id') : null,
    };
    const sign = (role, id) => signVerified(id.signer, { kind: PROOF_KIND, created_at: now, tags: [], content: proofContent({ ...fields, role }), pubkey: id.pubkey }, id.pubkey, role);
    const agent_proof = await sign('agent', agent);
    const device_proof = await sign('device', dev);
    return { ok: true, action: 'prove', bundle: { ...fields, expires_at: challenge.expires_at, agent_proof, device_proof }, valid_for_seconds: PROOF_MAX_SKEW_SECONDS };
  },

  async register(opts, ctx, base) { return submit('register', opts, ctx, base); },
  async transfer(opts, ctx, base) { return submit('transfer', opts, ctx, base); },

  /** Owner: permanently revoke a registration. */
  async revoke(opts, ctx, base) {
    const id = recordId(opts.registration_id, 'registration_id');
    const { body } = await nip98(ctx, { method: 'POST', url: `${base}/${encodeURIComponent(id)}/revoke`, body: {}, ...caller(ctx) });
    return { ok: true, action: 'revoke', agent_device: checkDevice(body?.agent_device, ctx) };
  },

  /** Any member with workspace.read. */
  async list(opts, ctx, base) {
    const query = new URLSearchParams();
    const agent = opts.agent_npub ? canonicalNpub(opts.agent_npub, 'agent_npub').npub : null;
    if (agent) query.set('agent_npub', agent);
    if (opts.include_revoked) query.set('include_revoked', 'true');
    const url = query.size ? `${base}?${query}` : base;
    const { body } = await nip98(ctx, { method: 'GET', url, ...caller(ctx) });
    if (!Array.isArray(body?.agent_devices)) throw enrolError('invalid_response', 'NStack returned no agent_devices list');
    return { ok: true, action: 'list', agent_devices: body.agent_devices.map(record => checkDevice(record, ctx, agent)) };
  },

  /** Device: prove this machine is the agent's current active device. Neutral 404 means not attested. */
  async attest(opts, ctx, base) {
    const agent = canonicalNpub(opts.agent_npub ?? ctx.npub, 'agent_npub').npub;
    const dev = device(ctx);
    const url = `${base}/attest?${new URLSearchParams({ agent_npub: agent })}`;
    const { status, body } = await nip98(ctx, { method: 'GET', url, ...dev, allow: [404] });
    if (status === 404) return { ok: true, action: 'attest', attested: false, code: body?.code ?? 'unavailable', agent_npub: agent, device_npub: dev.npub };
    const record = checkDevice(body?.agent_device, ctx, agent);
    if (record.device_npub !== dev.npub || record.status !== 'active') throw enrolError('invalid_response', 'attestation is not for this active device');
    return { ok: true, action: 'attest', attested: true, agent_device: record };
  },

  /** Agent: read its own current registration (or null). */
  async self(opts, ctx, base) {
    const me = caller(ctx);
    const { body } = await nip98(ctx, { method: 'GET', url: `${base}/self`, ...me });
    const record = body?.agent_device ?? null;
    return { ok: true, action: 'self', agent_device: record === null ? null : checkDevice(record, ctx, me.npub) };
  },
};

/** Owner: submit a proof bundle. The owner's NIP-98 signature is the authorisation; proofs cannot bypass it. */
async function submit(action, opts, ctx, base) {
  const bundle = parseJsonInput(opts.bundle, 'bundle');
  const fields = bundleFields(bundle, ctx, nowSeconds(ctx));
  if (fields.action !== action) throw enrolError('invalid_bundle', `bundle was collected for ${fields.action}, not ${action}`);
  const payload = {
    device_npub: fields.device_npub, device_name: fields.device_name, nonce: fields.nonce,
    agent_proof: bundle.agent_proof, device_proof: bundle.device_proof,
  };
  const url = action === 'register' ? base : `${base}/${encodeURIComponent(fields.previous_registration_id)}/transfer`;
  const body = action === 'register' ? { action: 'register', agent_npub: fields.agent_npub, ...payload } : payload;
  const response = await nip98(ctx, { method: 'POST', url, body, ...caller(ctx) });
  const record = checkDevice(response.body?.agent_device, ctx, fields.agent_npub);
  if (record.device_npub !== fields.device_npub) throw enrolError('invalid_response', 'NStack registered a different device');
  const result = { ok: true, action, agent_device: record };
  if (action === 'transfer') result.previous = response.body?.previous ? checkDevice(response.body.previous, ctx, fields.agent_npub) : null;
  return result;
}

const FLAGS = {
  '--agent': 'agent_npub', '--device-name': 'device_name', '--challenge': 'challenge', '--bundle': 'bundle',
  '--registration': 'registration_id', '--for': 'for',
};

/** Parse CLI argv (`<action> [registrationId] [--flags]`) or accept an options object with `action`. */
export function parseEnrolArgs(args) {
  if (args && !Array.isArray(args) && typeof args === 'object') return { ...args };
  if (!Array.isArray(args)) throw enrolError('invalid_argument', 'args must be an array or object');
  const [action, ...rest] = args;
  const opts = { action };
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i];
    if (arg === '--json') continue;
    if (arg === '--include-revoked') { opts.include_revoked = true; continue; }
    if (FLAGS[arg]) {
      const value = rest[++i];
      if (value === undefined || value.startsWith('--')) throw enrolError('invalid_argument', `${arg} requires a value`);
      if (opts[FLAGS[arg]] !== undefined) throw enrolError('invalid_argument', `duplicate ${arg}`);
      opts[FLAGS[arg]] = value;
      continue;
    }
    if (arg.startsWith('-')) throw enrolError('invalid_argument', `unknown option ${arg}`);
    if (opts.registration_id !== undefined) throw enrolError('invalid_argument', `unexpected argument ${arg}`);
    opts.registration_id = arg;
  }
  return opts;
}

/** Entry point. Returns a JSON-serialisable result; throws errors with a `code` (and `status` for HTTP). */
export async function enrol(args, ctx) {
  const opts = parseEnrolArgs(args);
  if (!ACTIONS.includes(opts.action)) throw enrolError('invalid_argument', `enrol action must be one of: ${ACTIONS.join(', ')}`);
  if (!ctx || typeof ctx !== 'object') throw enrolError('invalid_context', 'ctx is required');
  const base = agentDevicesBase(ctx.backend, ctx.workspace);
  return handlers[opts.action](opts, ctx, base);
}
