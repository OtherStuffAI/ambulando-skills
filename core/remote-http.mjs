// Validated, NIP-98 signed HTTP transport to an NStack (Tower) backend.
import { NIP98_KIND, remoteError, sha256Hex, signChecked } from './remote-nostr.mjs';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);
const MAX_JSON_BYTES = 16 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 30_000;

/**
 * Accept only an origin: https anywhere, http only on loopback, no credentials, path, query or fragment.
 * Returns the canonical origin used both for the request and the signed NIP-98 `u` tag.
 */
export function validateBackend(backend) {
  let url;
  try {
    url = new URL(String(backend ?? '').trim());
  } catch {
    throw remoteError('invalid_backend', 'backend must be an absolute https URL');
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && LOOPBACK.has(url.hostname))) {
    throw remoteError('invalid_backend', 'backend must use https (http is allowed only for loopback hosts)');
  }
  if (url.username || url.password) throw remoteError('invalid_backend', 'backend must not contain credentials');
  if ((url.pathname && url.pathname !== '/') || url.search || url.hash) {
    throw remoteError('invalid_backend', 'backend must be an origin without path, query or fragment');
  }
  if (url.hostname.endsWith('.fips')) {
    throw remoteError('invalid_backend', 'FIPS backends require the bound Autopilot transport, not standalone requests');
  }
  return url.origin;
}

export function requireId(value, name) {
  const id = String(value ?? '').trim();
  if (!UUID.test(id)) throw remoteError('invalid_argument', `${name} must be a UUID`, { field: name });
  return id.toLowerCase();
}

export function buildUrl(origin, path, query = {}) {
  const url = new URL(path, origin);
  if (url.origin !== origin) throw remoteError('invalid_url', 'request escaped the configured backend origin');
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== null && String(value) !== '') url.searchParams.set(key, String(value));
  }
  return url.toString();
}

export class RemoteHttp {
  constructor({ backend, npub, pubkeyHex, signEvent, appNpub, fetchImpl, now, timeoutMs }) {
    this.origin = validateBackend(backend);
    this.npub = npub;
    this.pubkeyHex = pubkeyHex;
    this.signEvent = signEvent;
    this.appNpub = appNpub ?? null;
    this.fetch = fetchImpl ?? globalThis.fetch;
    this.now = now ?? (() => Math.floor(Date.now() / 1000));
    this.timeoutMs = timeoutMs ?? DEFAULT_TIMEOUT_MS;
  }

  async authorization(url, method, bodyText, sourceMessageId) {
    const tags = [['u', url], ['method', method]];
    // Tower requires a payload hash on every POST/PUT/PATCH, including the empty string.
    if (['POST', 'PUT', 'PATCH'].includes(method)) tags.push(['payload', sha256Hex(bodyText ?? '')]);
    // Bridge metadata stays outside the signed event and HTTP headers.
    const signer = sourceMessageId === undefined ? this.signEvent : event => this.signEvent(event, { sourceMessageId });
    const event = await signChecked(signer, { kind: NIP98_KIND, created_at: this.now(), tags, content: '', pubkey: this.pubkeyHex }, this.pubkeyHex);
    return `Nostr ${Buffer.from(JSON.stringify(event), 'utf8').toString('base64')}`;
  }

  /** Signed request. `body` undefined sends no body; for POST/PUT/PATCH an empty string body is signed. */
  async request(method, path, { query, body, manifestVersion, raw = false, workspaceId, sourceMessageId, accept = 'application/json' } = {}) {
    const url = buildUrl(this.origin, path, query);
    const bodyText = body === undefined ? (['POST', 'PUT', 'PATCH'].includes(method) ? '' : undefined) : typeof body === 'string' ? body : JSON.stringify(body);
    const headers = { accept, authorization: await this.authorization(url, method, bodyText, sourceMessageId) };
    if (bodyText !== undefined && bodyText !== '') headers['content-type'] = 'application/json';
    if (manifestVersion) headers['x-nstack-app-data-manifest-version'] = String(manifestVersion);
    if (this.appNpub) headers['x-flightdeck-pg-app-npub'] = this.appNpub;
    if (workspaceId) headers['x-flightdeck-pg-workspace-id'] = requireId(workspaceId, 'workspace');
    let response;
    try {
      response = await this.fetch(url, {
        method,
        headers,
        ...(bodyText !== undefined ? { body: bodyText } : {}),
        redirect: 'manual',
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (cause) {
      throw remoteError('network_unavailable', `NStack request failed: ${cause?.message ?? cause}`, { offline: true, url });
    }
    if (response.status >= 300 && response.status < 400) {
      throw remoteError('unexpected_redirect', 'NStack responded with a redirect; signed requests are not followed', { status: response.status, url });
    }
    if (raw && response.ok) return { response, url };
    const text = await readBounded(response, MAX_JSON_BYTES);
    let payload = null;
    try {
      payload = text ? JSON.parse(text) : null;
    } catch {
      if (response.ok) throw remoteError('invalid_response', 'NStack returned non-JSON content', { status: response.status, url });
    }
    if (!response.ok) throw httpError(response.status, payload, text, url);
    return payload;
  }
}

const CODE = /^[a-z0-9_]{1,128}$/;
// Envelope fields already surfaced as code/message/status, or routing noise; everything else is detail.
const ENVELOPE = new Set(['code', 'error', 'message', 'status', 'identity', 'errors', 'reset', 'protocol_version']);
const MAX_DETAIL_BYTES = 16 * 1024;

/**
 * Map a Tower error body to an error. Tower uses two shapes: `{error: <message>, code, status, ...}`
 * (jsonError) and `{code, message, ...detail}` (e.g. 409 document_recovery_created with current_head
 * and recovery). Keep NStack's own code and text, and conflict detail such as the current head.
 */
export function httpError(status, payload, text, url) {
  const body = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : null;
  const code = typeof body?.code === 'string' && CODE.test(body.code) ? body.code
    : typeof body?.error === 'string' && CODE.test(body.error) ? body.error : `http_${status}`;
  const message = [body?.message, body?.error].find((m) => typeof m === 'string' && m.trim() && m !== code)
    ?? (body ? null : (typeof text === 'string' && text.trim() ? text.trim().slice(0, 300) : null))
    ?? (typeof body?.error === 'string' ? body.error : null)
    ?? `NStack request failed with ${status}`;
  let details = null;
  if (body) {
    // Tower's validationError nests field errors under `details`; flatten one level.
    const nested = body.details && typeof body.details === 'object' && !Array.isArray(body.details) ? body.details : {};
    const rest = { ...Object.fromEntries(Object.entries(body).filter(([k]) => !ENVELOPE.has(k) && k !== 'details')), ...nested };
    if (Object.keys(rest).length) {
      const encoded = JSON.stringify(rest);
      details = encoded.length <= MAX_DETAIL_BYTES ? rest : { truncated: true, keys: Object.keys(rest) };
    }
  }
  return remoteError(code, message, {
    status, url,
    ...(status === 409 ? { conflict: true } : {}),
    ...(body?.errors ? { errors: body.errors } : {}),
    ...(body?.reset ? { reset: body.reset } : {}),
    ...(details ? { details } : {}),
  });
}

async function readBounded(response, limit) {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw remoteError('response_too_large', `NStack response exceeded ${limit} bytes`);
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}
