// Execution-mode detection and the managed Autopilot capability-broker client.
//
// Precedence (highest first):
//   1. Mac host bridge   AMBULANDO_HOST_BRIDGE set. The helper is the only signer;
//                        failures fail closed and never fall back to a local key.
//   2. Managed broker    WINGMAN_CAPABILITY set (an Autopilot agent session). Routing
//                        and identity come from the dispatch, not from ~/.ambulando.
//   3. Standalone        An enrolled Ambulando Core identity.
// An explicit `--as <npub>` selects the standalone identity inside a managed session.
// It never overrides the host bridge.
//
// The broker client mirrors Autopilot's capability client (src/mcp/capability-client.ts):
// Bearer capability + nonce, one reissue adoption on 409 capability_reissued, one refresh
// on 403 "Capability has expired". Refreshed tokens live only in memory. Tokens are
// never printed, logged or included in errors. Authorization stays with Autopilot.
import { randomUUID, createHash } from 'node:crypto';

export const MODES = Object.freeze({ host: 'host-bridge', managed: 'managed', standalone: 'standalone' });

const nonEmpty = value => typeof value === 'string' && value.trim() !== '';

/** Value of `--name value` or `--name=value` in argv, or undefined. */
export function flagValue(args, name) {
  for (let i = 0; i < args.length; i++) {
    if (args[i] === name) return args[i + 1];
    if (args[i].startsWith(`${name}=`)) return args[i].slice(name.length + 1);
  }
  return undefined;
}

/**
 * Decide which identity/transport serves this invocation.
 * Returns { mode, explicitStandalone, missing: [] } where missing lists absent
 * managed-session fields (reported as a concrete setup error, never guessed).
 */
export function detectMode(env = process.env, args = []) {
  if (nonEmpty(env.AMBULANDO_HOST_BRIDGE)) return { mode: MODES.host, explicitStandalone: false, missing: [] };
  const explicitStandalone = flagValue(args, '--as') !== undefined;
  if (nonEmpty(env.WINGMAN_CAPABILITY) && !explicitStandalone) {
    const missing = [];
    if (!nonEmpty(env.SESSION_ID) && !nonEmpty(flagValue(args, '--session-id'))) missing.push('SESSION_ID');
    if (!nonEmpty(env.WINGMAN_BROKER_URL) && !nonEmpty(env.WINGMAN_URL) && !nonEmpty(flagValue(args, '--url'))) missing.push('WINGMAN_URL');
    return { mode: MODES.managed, explicitStandalone: false, missing };
  }
  return { mode: MODES.standalone, explicitStandalone, missing: [] };
}

/** Environment for the standalone Core runtime: broker variables removed so it cannot defer to them. */
export function standaloneEnv(env = process.env) {
  const copy = { ...env };
  for (const name of ['WINGMAN_CAPABILITY', 'WINGMAN_BROKER_URL']) delete copy[name];
  return copy;
}

export function managedError(code, message, extra = {}) {
  return Object.assign(new Error(message), { code, ...extra });
}

function baseUrl(value, name) {
  let parsed;
  try { parsed = new URL(value); } catch { throw managedError('missing_context', `${name} is not a valid URL`); }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw managedError('missing_context', `${name} must use http or https`);
  return parsed.toString().replace(/\/$/, '');
}

/** Broker context from the managed-session environment (and optional --url/--session-id overrides). */
export function brokerContext(env = process.env, args = [], fetchImpl = globalThis.fetch) {
  const sessionId = (flagValue(args, '--session-id') ?? env.SESSION_ID ?? '').trim();
  const capabilityToken = (env.WINGMAN_CAPABILITY ?? '').trim();
  const wingman = (flagValue(args, '--url') ?? env.WINGMAN_URL ?? '').trim();
  const broker = (env.WINGMAN_BROKER_URL ?? '').trim() || wingman;
  const missing = [];
  if (!capabilityToken) missing.push('WINGMAN_CAPABILITY');
  if (!sessionId) missing.push('SESSION_ID');
  if (!broker) missing.push('WINGMAN_URL');
  if (missing.length) throw managedError('missing_context', `managed session is missing ${missing.join(', ')}`, { missing });
  return {
    sessionId, fetch: fetchImpl,
    brokerUrl: baseUrl(broker, env.WINGMAN_BROKER_URL ? 'WINGMAN_BROKER_URL' : 'WINGMAN_URL'),
    wingmanUrl: baseUrl(wingman || broker, 'WINGMAN_URL'),
    token: capabilityToken,
  };
}

async function readBody(response) {
  const text = await response.text();
  if (!text) return {};
  try { return JSON.parse(text); } catch { return { error: text.slice(0, 500) }; }
}

/** Map an HTTP failure to a stable error code. 401/403 are denials and are never retried elsewhere. */
export function failureFor(status, payload, what) {
  const message = typeof payload?.error === 'string' ? payload.error : `${what} failed (${status})`;
  const code = status === 401 ? 'unauthenticated'
    : status === 403 ? 'denied'
    : status === 404 ? 'not_found'
    : status === 429 ? 'rate_limited'
    : status >= 500 ? 'autopilot_unavailable'
    : typeof payload?.code === 'string' && /^[a-z0-9_]{1,64}$/.test(payload.code) ? payload.code : 'request_failed';
  return managedError(code, message, { status });
}

async function capabilityFetch(ctx, method, path, body) {
  const headers = { authorization: `Bearer ${ctx.token}`, 'x-wingman-capability-nonce': randomUUID() };
  const init = { method, headers };
  if (body !== undefined) {
    headers['content-type'] = 'application/json';
    init.body = JSON.stringify({ ...body, sessionId: ctx.sessionId });
  }
  try {
    return await ctx.fetch(`${ctx.brokerUrl}${path}`, init);
  } catch (error) {
    throw managedError('autopilot_unavailable', `capability broker is unreachable (${error.cause?.code ?? error.code ?? 'network error'})`);
  }
}

async function renewToken(ctx, path) {
  const response = await capabilityFetch(ctx, 'POST', path, {});
  const payload = await readBody(response);
  if (!response.ok || typeof payload.token !== 'string') throw failureFor(response.status, payload, 'capability renewal');
  ctx.token = payload.token;
}

/** Call a broker endpoint, adopting a reissued or refreshed capability once. */
export async function brokerCall(ctx, method, path, body) {
  let response = await capabilityFetch(ctx, method, path, body);
  if (response.status === 409) {
    const payload = await readBody(response.clone());
    if (payload.code === 'capability_reissued') {
      await renewToken(ctx, '/api/mcp/capabilities/reissue-adopt');
      response = await capabilityFetch(ctx, method, path, body);
    }
  }
  if (response.status === 403) {
    const payload = await readBody(response.clone());
    if (payload.error === 'Capability has expired') {
      await renewToken(ctx, '/api/mcp/capabilities/refresh');
      response = await capabilityFetch(ctx, method, path, body);
    }
  }
  const payload = await readBody(response);
  if (!response.ok) throw failureFor(response.status, payload, `capability broker ${path}`);
  return payload;
}

/** The managed session's agent identity, as the broker reports it. */
export function brokerIdentity(ctx) {
  return brokerCall(ctx, 'GET', `/api/mcp/capabilities/identity?sessionId=${encodeURIComponent(ctx.sessionId)}`);
}

/** NIP-98 request to Autopilot signed by the broker for this session's agent. */
export async function autopilotRequest(ctx, method, path, body) {
  const url = `${ctx.wingmanUrl}${path}`;
  const bodyText = body === undefined ? undefined : JSON.stringify(body);
  const bodyHash = bodyText === undefined ? undefined : createHash('sha256').update(bodyText).digest('hex');
  const signed = await brokerCall(ctx, 'POST', '/api/mcp/capabilities/nip98', { url, method, ...(bodyHash ? { bodyHash } : {}) });
  if (typeof signed.token !== 'string') throw managedError('bridge_protocol', 'capability broker returned no NIP-98 token');
  let response;
  try {
    response = await ctx.fetch(url, {
      method, body: bodyText,
      headers: { authorization: signed.token, ...(bodyText ? { 'content-type': 'application/json' } : {}) },
    });
  } catch (error) {
    throw managedError('autopilot_unavailable', `Autopilot is unreachable (${error.cause?.code ?? error.code ?? 'network error'})`);
  }
  const payload = await readBody(response);
  if (!response.ok) throw failureFor(response.status, payload, `${method} ${path}`);
  return payload;
}
