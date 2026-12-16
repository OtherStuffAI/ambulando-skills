// Encrypted standalone key vault for Ambulando Core.
//
// Each key is sealed with AES-256-GCM (Node/OpenSSL). The per-record key is
// HKDF-SHA256 of a 32-byte wrapping key, bound by AAD to the record kind and
// public key. The wrapping key lives in a 0600 file inside a 0700 directory
// (default) or, opt-in with AMBULANDO_KEY_STORE=keychain, the macOS login
// Keychain. The choice is recorded in config.json at first use. Raw secrets are never printed, logged or exported:
// callers outside the local service receive only public keys and signatures.
import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createExclusive, ensurePrivateDir, layout, readConfig, readJson, updateConfig, writeJsonExclusive } from './service-paths.mjs';
import { generateSecret, publicKeyOf } from './identity.mjs';

const VERSION = 1;
const KEYCHAIN_SERVICE = 'studio.otherstuff.ambulando.cli.vault-wrap.v1';

function keychainAccount(home) {
  return `home-${createHash('sha256').update(home).digest('hex').slice(0, 16)}`;
}

const keyStores = {
  file: {
    read(home) {
      const path = join(layout(home).keys, 'wrap.key');
      if (!existsSync(path)) return null;
      const key = Buffer.from(readFileSync(path, 'utf8').trim(), 'hex');
      if (key.length !== 32) throw new Error('vault wrapping key file is corrupt');
      return key;
    },
    write(home, key) {
      const dir = ensurePrivateDir(layout(home).keys);
      // Published atomically: a concurrent reader never sees a partial key.
      if (!createExclusive(join(dir, 'wrap.key'), `${key.toString('hex')}\n`)) throw Object.assign(new Error('wrapping key already exists'), { code: 'EEXIST' });
    },
  },
  keychain: {
    read(home) {
      const result = spawnSync('/usr/bin/security',
        ['find-generic-password', '-a', keychainAccount(home), '-s', KEYCHAIN_SERVICE, '-w'], { encoding: 'utf8' });
      if (result.status === 44) return null; // errSecItemNotFound
      if (result.status !== 0) throw new Error(`keychain read failed (status ${result.status})`);
      const key = Buffer.from(result.stdout.trim(), 'hex');
      if (key.length !== 32) throw new Error('vault wrapping key in keychain is corrupt');
      return key;
    },
    write(home, key) {
      // Commands go through stdin (`security -i`) so the key never appears in argv.
      const command = `add-generic-password -a ${keychainAccount(home)} -s ${KEYCHAIN_SERVICE} -l "Ambulando CLI vault" -w ${key.toString('hex')}\n`;
      const result = spawnSync('/usr/bin/security', ['-i'], { input: command, encoding: 'utf8' });
      if (result.status !== 0 || /error/i.test(result.stderr || '')) throw new Error('keychain write failed');
      if (!keyStores.keychain.read(home)?.equals(key)) throw new Error('keychain write could not be verified');
    },
  },
};

export function keyStoreName(home, env = process.env) {
  const configured = readConfig(home).keyStore;
  if (configured) return configured;
  // 'file' is the default; the macOS Keychain store is opt-in (AMBULANDO_KEY_STORE=keychain)
  // until it has been verified on a live login keychain.
  const requested = env.AMBULANDO_KEY_STORE || 'file';
  if (requested === 'keychain' && process.platform !== 'darwin') throw new Error('AMBULANDO_KEY_STORE=keychain is only available on macOS');
  if (!keyStores[requested]) throw new Error(`AMBULANDO_KEY_STORE must be one of: ${Object.keys(keyStores).join(', ')}`);
  return requested;
}

function wrappingKey(home, { create = false, env = process.env } = {}) {
  const name = keyStoreName(home, env);
  const store = keyStores[name];
  let key = store.read(home);
  if (!key && create) {
    key = randomBytes(32);
    try { store.write(home, key); } catch (error) {
      // A concurrent first use may have created it; prefer the stored key.
      key = store.read(home);
      if (!key) throw error;
    }
    updateConfig(home, config => { config.keyStore = name; });
  }
  if (!key) throw new Error('vault is not initialised; run `ambulando init`');
  return key;
}

function aad(kind, pubkey) {
  return Buffer.from(`ambulando.vault.v${VERSION}:${kind}:${pubkey}`);
}

function seal(home, kind, secret, env) {
  const { pubkey, npub } = publicKeyOf(secret);
  const salt = randomBytes(16), iv = randomBytes(12);
  const key = Buffer.from(hkdfSync('sha256', wrappingKey(home, { create: true, env }), salt, aad(kind, pubkey), 32));
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(aad(kind, pubkey));
  const ct = Buffer.concat([cipher.update(secret), cipher.final()]);
  key.fill(0);
  return { version: VERSION, kind, pubkey, npub, alg: 'A256GCM+HKDF-SHA256',
    salt: salt.toString('base64'), iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'), ct: ct.toString('base64'),
    createdAt: new Date().toISOString() };
}

function open(home, record, env) {
  if (record?.version !== VERSION) throw new Error('unsupported vault record');
  const key = Buffer.from(hkdfSync('sha256', wrappingKey(home, { env }), Buffer.from(record.salt, 'base64'), aad(record.kind, record.pubkey), 32));
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(record.iv, 'base64'));
    decipher.setAAD(aad(record.kind, record.pubkey));
    decipher.setAuthTag(Buffer.from(record.tag, 'base64'));
    const secret = Uint8Array.from(Buffer.concat([decipher.update(Buffer.from(record.ct, 'base64')), decipher.final()]));
    if (publicKeyOf(secret).pubkey !== record.pubkey) throw new Error('vault record public key mismatch');
    return secret;
  } catch (error) {
    throw new Error(`vault record for ${record.npub} cannot be opened: ${error.message}`);
  } finally { key.fill(0); }
}

const deviceFile = home => join(layout(home).vault, 'device.json');
const agentFile = (home, npub) => join(layout(home).vault, 'agents', `${npub}.json`);

/** Store an agent secret. Refuses to replace a different existing key for the same npub. */
export function enrollAgent(home, secret, env = process.env) {
  ensurePrivateDir(layout(home).vault);
  ensurePrivateDir(join(layout(home).vault, 'agents'));
  const { npub, pubkey } = publicKeyOf(secret);
  const device = readJson(deviceFile(home));
  if (device?.pubkey === pubkey) throw new Error('agent identity must differ from the device identity');
  const path = agentFile(home, npub);
  if (readJson(path)) return { npub, pubkey, created: false };
  // Exclusive create: concurrent enrolments of the same key keep the first record.
  return { npub, pubkey, created: writeJsonExclusive(path, seal(home, 'agent', secret, env)) };
}

export function hasAgent(home, npub) {
  return existsSync(agentFile(home, npub));
}

export function listAgents(home) {
  const dir = join(layout(home).vault, 'agents');
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(name => name.endsWith('.json'))
    .map(name => readJson(join(dir, name))).filter(Boolean).map(({ npub, pubkey, createdAt }) => ({ npub, pubkey, createdAt }));
}

export function openAgent(home, npub, env = process.env) {
  const record = readJson(agentFile(home, npub));
  if (!record) throw new Error(`identity ${npub} is not enrolled on this device`);
  return open(home, record, env);
}

/** Device identity: created on first use, independent of human and agent identities. */
export function ensureDevice(home, env = process.env) {
  ensurePrivateDir(layout(home).vault);
  const existing = readJson(deviceFile(home));
  if (existing) return { npub: existing.npub, pubkey: existing.pubkey, createdAt: existing.createdAt, created: false };
  const secret = generateSecret();
  const record = seal(home, 'device', secret, env);
  secret.fill(0);
  // Exclusive create: when several processes start at once exactly one device
  // key is kept, and every caller returns that key rather than its own.
  if (!writeJsonExclusive(deviceFile(home), record)) {
    const kept = readJson(deviceFile(home));
    return { npub: kept.npub, pubkey: kept.pubkey, createdAt: kept.createdAt, created: false };
  }
  return { npub: record.npub, pubkey: record.pubkey, createdAt: record.createdAt, created: true };
}

export function deviceInfo(home) {
  const record = readJson(deviceFile(home));
  return record ? { npub: record.npub, pubkey: record.pubkey, createdAt: record.createdAt } : null;
}

export function openDevice(home, env = process.env) {
  const record = readJson(deviceFile(home));
  if (!record) throw new Error('device identity has not been created');
  return open(home, record, env);
}
