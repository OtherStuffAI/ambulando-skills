// Nostr identity primitives for Ambulando Core.
// Signing uses the audited @noble/curves BIP-340 implementation; bech32 uses the
// audited @scure/base. Hashing uses Node's built-in crypto. Secret bytes never
// leave this module except through the vault (identity-vault.mjs).
import { createHash, randomBytes } from 'node:crypto';
import { schnorr } from '@noble/curves/secp256k1.js';
import { bech32 } from '@scure/base';

const HEX64 = /^[0-9a-f]{64}$/;

export const toHex = bytes => Buffer.from(bytes).toString('hex');
export const fromHex = hex => {
  if (typeof hex !== 'string' || hex.length % 2 || !/^[0-9a-f]*$/i.test(hex)) throw new Error('invalid hex');
  return Uint8Array.from(Buffer.from(hex, 'hex'));
};

function encode(prefix, bytes) {
  return bech32.encode(prefix, bech32.toWords(bytes), 1000);
}

function decode(value, prefix) {
  let decoded;
  try { decoded = bech32.decode(String(value).trim(), 1000); } catch { throw new Error(`invalid ${prefix}`); }
  if (decoded.prefix !== prefix) throw new Error(`expected ${prefix}, got ${decoded.prefix}`);
  const bytes = Uint8Array.from(bech32.fromWords(decoded.words));
  if (bytes.length !== 32) throw new Error(`invalid ${prefix} length`);
  return bytes;
}

export const npubEncode = pubkeyHex => encode('npub', fromHex(pubkeyHex));
export const npubDecode = npub => toHex(decode(npub, 'npub'));

/** Accept either an npub or 64-char hex pubkey; return { pubkey, npub }. */
export function normalizePublicKey(value) {
  const text = String(value ?? '').trim();
  if (HEX64.test(text.toLowerCase())) return { pubkey: text.toLowerCase(), npub: npubEncode(text.toLowerCase()) };
  const pubkey = npubDecode(text);
  return { pubkey, npub: npubEncode(pubkey) };
}

/** Parse an nsec or hex secret into validated secret-key bytes. */
export function parseSecret(value) {
  const text = String(value ?? '').trim();
  const bytes = text.startsWith('nsec1') ? decode(text, 'nsec')
    : HEX64.test(text.toLowerCase()) ? fromHex(text) : null;
  if (!bytes) throw new Error('secret must be an nsec or 64-character hex key');
  try { schnorr.getPublicKey(bytes); } catch { throw new Error('secret is not a valid secp256k1 key'); }
  return bytes;
}

export function generateSecret() {
  return schnorr.utils.randomSecretKey();
}

export function publicKeyOf(secret) {
  const pubkey = toHex(schnorr.getPublicKey(secret));
  return { pubkey, npub: npubEncode(pubkey) };
}

function serialize(event) {
  return JSON.stringify([0, event.pubkey, event.created_at, event.kind, event.tags, event.content]);
}

export function eventId(event) {
  return createHash('sha256').update(serialize(event)).digest('hex');
}

function validateUnsigned(event) {
  if (!event || typeof event !== 'object') throw new Error('event must be an object');
  if (!Number.isInteger(event.kind) || event.kind < 0 || event.kind > 65535) throw new Error('event.kind must be an integer 0-65535');
  if (typeof (event.content ?? '') !== 'string') throw new Error('event.content must be a string');
  const tags = event.tags ?? [];
  if (!Array.isArray(tags) || tags.some(t => !Array.isArray(t) || t.some(v => typeof v !== 'string'))) {
    throw new Error('event.tags must be an array of string arrays');
  }
  if (event.created_at !== undefined && !Number.isInteger(event.created_at)) throw new Error('event.created_at must be an integer');
}

/** Sign an unsigned event with secret bytes; returns a new signed event. */
export function signWithSecret(unsigned, secret) {
  validateUnsigned(unsigned);
  const { pubkey } = publicKeyOf(secret);
  if (unsigned.pubkey && unsigned.pubkey !== pubkey) throw new Error('event.pubkey does not match signer');
  const event = {
    pubkey,
    created_at: unsigned.created_at ?? Math.floor(Date.now() / 1000),
    kind: unsigned.kind,
    tags: unsigned.tags ?? [],
    content: unsigned.content ?? '',
  };
  event.id = eventId(event);
  event.sig = toHex(schnorr.sign(fromHex(event.id), secret, randomBytes(32)));
  return event;
}

export function verifyEvent(event) {
  try {
    if (!HEX64.test(event?.id ?? '') || !HEX64.test(event?.pubkey ?? '')) return false;
    if (eventId(event) !== event.id) return false;
    return schnorr.verify(fromHex(event.sig), fromHex(event.id), fromHex(event.pubkey));
  } catch { return false; }
}
