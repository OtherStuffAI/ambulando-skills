// Nostr helpers for standalone NStack requests. Built-ins only: signing stays with the caller's signEvent.
import { createHash } from 'node:crypto';

const BECH32_ALPHABET = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
const HEX64 = /^[0-9a-f]{64}$/;

export const NIP98_KIND = 27235;
export const MESSAGE_SIGNATURE_KIND = 33358;
export const MESSAGE_SIGNATURE_PROTOCOL = 'flightdeck_pg_message_instruction';

export function sha256Hex(value) {
  return createHash('sha256').update(typeof value === 'string' ? Buffer.from(value, 'utf8') : value).digest('hex');
}

function polymod(values) {
  const generators = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  let chk = 1;
  for (const value of values) {
    const top = chk >>> 25;
    chk = ((chk & 0x1ffffff) << 5) ^ value;
    for (let i = 0; i < 5; i++) if ((top >>> i) & 1) chk ^= generators[i];
  }
  return chk;
}

function hrpExpand(hrp) {
  return [...[...hrp].map((c) => c.charCodeAt(0) >> 5), 0, ...[...hrp].map((c) => c.charCodeAt(0) & 31)];
}

function convertBits(data, from, to, pad) {
  let acc = 0;
  let bits = 0;
  const out = [];
  const maxv = (1 << to) - 1;
  for (const value of data) {
    acc = (acc << from) | value;
    bits += from;
    while (bits >= to) {
      bits -= to;
      out.push((acc >> bits) & maxv);
    }
  }
  if (pad) {
    if (bits > 0) out.push((acc << (to - bits)) & maxv);
  } else if (bits >= from || ((acc << (to - bits)) & maxv)) {
    throw new Error('invalid bech32 padding');
  }
  return out;
}

/** Decode a canonical lowercase npub to its 32-byte hex public key; throws on any malformed value. */
export function npubToHex(npub) {
  const value = String(npub ?? '');
  if (value !== value.toLowerCase() || !value.startsWith('npub1') || value.length !== 63) throw new Error('invalid npub');
  const data = [...value.slice(5)].map((c) => BECH32_ALPHABET.indexOf(c));
  if (data.some((d) => d < 0)) throw new Error('invalid npub');
  if (polymod([...hrpExpand('npub'), ...data]) !== 1) throw new Error('invalid npub checksum');
  const bytes = convertBits(data.slice(0, -6), 5, 8, false);
  if (bytes.length !== 32) throw new Error('invalid npub length');
  return Buffer.from(bytes).toString('hex');
}

export function hexToNpub(hex) {
  if (!HEX64.test(String(hex))) throw new Error('invalid public key');
  const data = convertBits([...Buffer.from(hex, 'hex')], 8, 5, true);
  const values = [...hrpExpand('npub'), ...data, 0, 0, 0, 0, 0, 0];
  const mod = polymod(values) ^ 1;
  const checksum = Array.from({ length: 6 }, (_, i) => (mod >> (5 * (5 - i))) & 31);
  return `npub1${[...data, ...checksum].map((d) => BECH32_ALPHABET[d]).join('')}`;
}

export function eventId(event) {
  return sha256Hex(JSON.stringify([0, event.pubkey, event.created_at, event.kind, event.tags, event.content]));
}

/**
 * Sign through the caller and verify the result is the same event, by the expected key, with a correct id.
 * Schnorr verification remains Tower's job; this guards against a signer returning a different payload.
 */
export async function signChecked(signEvent, unsigned, pubkeyHex) {
  if (typeof signEvent !== 'function') throw remoteError('signer_required', 'signEvent is required for NStack requests');
  const signed = await signEvent(structuredClone(unsigned));
  if (!signed || typeof signed !== 'object') throw remoteError('signer_invalid', 'signEvent returned no event');
  if (signed.pubkey !== pubkeyHex) throw remoteError('signer_mismatch', 'signEvent signed with a different key than the configured npub');
  if (signed.kind !== unsigned.kind || signed.content !== unsigned.content || signed.created_at !== unsigned.created_at
    || JSON.stringify(signed.tags) !== JSON.stringify(unsigned.tags)) {
    throw remoteError('signer_altered_event', 'signEvent changed the event it was asked to sign');
  }
  if (signed.id !== eventId(signed) || !/^[0-9a-f]{128}$/.test(String(signed.sig))) {
    throw remoteError('signer_invalid', 'signEvent returned an event with an invalid id or signature encoding');
  }
  return signed;
}

/** Tower contract: lowercase {type,npub}, deduplicated, sorted by npub then type, hashed as JSON. */
export function canonicalMentionsSha256(mentions) {
  const seen = new Map();
  for (const entry of Array.isArray(mentions) ? mentions : []) {
    if (!entry || typeof entry !== 'object') continue;
    const type = String(entry.type ?? '').toLowerCase();
    const npub = String(entry.npub ?? '').toLowerCase();
    if (type && npub) seen.set(`${npub}\u0000${type}`, { type, npub });
  }
  const sorted = [...seen.values()].sort((a, b) => (a.npub < b.npub ? -1 : a.npub > b.npub ? 1 : a.type < b.type ? -1 : a.type > b.type ? 1 : 0));
  return sha256Hex(JSON.stringify(sorted));
}

export function mentionsAddressSelf(mentions, selfNpub) {
  const self = String(selfNpub).toLowerCase();
  return (Array.isArray(mentions) ? mentions : []).some((m) => m && typeof m === 'object'
    && String(m.type ?? '').toLowerCase() === 'agent' && String(m.npub ?? '').toLowerCase() === self);
}

/** The second (content) signature carried inside PG chat writes; NIP-98 signs the HTTP request separately. */
export async function buildMessageSignature({ signEvent, npub, pubkeyHex, body, workspaceId, channelId, threadId, messageId, revision, mentions, now }) {
  const bodySha256 = sha256Hex(body);
  const tags = [
    ['protocol', MESSAGE_SIGNATURE_PROTOCOL],
    ['body_sha256', bodySha256],
    ['workspace_id', workspaceId],
    ['channel_id', channelId],
  ];
  if (threadId) tags.push(['thread_id', threadId]);
  if (messageId) tags.push(['message_id', messageId]);
  if (revision !== undefined) tags.push(['revision', String(revision)]);
  if (mentionsAddressSelf(mentions, npub)) tags.push(['mentions_sha256', canonicalMentionsSha256(mentions)]);
  const event = await signChecked(signEvent, {
    kind: MESSAGE_SIGNATURE_KIND,
    created_at: now(),
    tags,
    content: body,
    pubkey: pubkeyHex,
  }, pubkeyHex);
  return { version: 1, protocol: MESSAGE_SIGNATURE_PROTOCOL, kind: MESSAGE_SIGNATURE_KIND, signer_npub: npub, body_sha256: bodySha256, nostr_event: event };
}

export function remoteError(code, message, extra = {}) {
  return Object.assign(new Error(message), { code, ...extra });
}
