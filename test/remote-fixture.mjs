// Test doubles: a local fake NStack that enforces the Tower NIP-98 contract, a deterministic signer,
// and a node:sqlite store implementing the agreed store interface.
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { eventId, hexToNpub } from '../core/remote-nostr.mjs';

export const sha256 = (v) => createHash('sha256').update(v).digest('hex');

export function makeSigner(pubkeyHex = randomBytes(32).toString('hex')) {
  const signed = [];
  const signEvent = async (unsigned) => {
    const event = { ...unsigned, pubkey: pubkeyHex };
    event.id = eventId(event);
    event.sig = sha256(`sig:${event.id}`) + sha256(`sig2:${event.id}`); // shape only; Schnorr is verified by Tower
    signed.push(event);
    return event;
  };
  return { pubkeyHex, npub: hexToNpub(pubkeyHex), signEvent, signed };
}

/** Fake Tower. `routes` maps "METHOD /path" (path may contain :params) to handler(req) → {status, body, headers}. */
export async function startFakeNStack(routes, { pubkeyHex } = {}) {
  const requests = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const rawBody = Buffer.concat(chunks).toString('utf8');
    const url = new URL(req.url, `http://${req.headers.host}`);
    const auth = verifyNip98(req, url, rawBody, pubkeyHex);
    const entry = { method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), headers: req.headers, rawBody, body: rawBody ? JSON.parse(rawBody) : null, auth };
    requests.push(entry);
    if (!auth.ok) return send(res, 401, { error: 'nip98 auth required', reason: auth.reason });
    for (const [key, handler] of Object.entries(routes)) {
      const [method, pattern] = key.split(' ');
      const params = match(pattern, url.pathname);
      if (method === req.method && params) {
        const out = await handler({ ...entry, params });
        if (out?.raw) {
          res.writeHead(out.status ?? 200, out.headers ?? {});
          return res.end(out.raw);
        }
        return send(res, out?.status ?? 200, out?.body ?? {}, out?.headers);
      }
    }
    send(res, 404, { error: 'not_found' });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const backend = `http://127.0.0.1:${server.address().port}`;
  return { backend, requests, close: () => new Promise((r) => server.close(r)) };
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
}

function match(pattern, path) {
  const a = pattern.split('/');
  const b = path.split('/');
  if (a.length !== b.length) return null;
  const params = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith(':')) params[a[i].slice(1)] = decodeURIComponent(b[i]);
    else if (a[i] !== b[i]) return null;
  }
  return params;
}

/** Mirrors Tower src/auth.ts checks other than Schnorr verification. */
function verifyNip98(req, url, rawBody, pubkeyHex) {
  const header = req.headers.authorization ?? '';
  if (!header.startsWith('Nostr ')) return { ok: false, reason: 'missing' };
  let event;
  try {
    event = JSON.parse(Buffer.from(header.slice(6), 'base64').toString('utf8'));
  } catch {
    return { ok: false, reason: 'encoding' };
  }
  if (event.kind !== 27235) return { ok: false, reason: 'kind' };
  if (event.id !== eventId(event)) return { ok: false, reason: 'id' };
  if (pubkeyHex && event.pubkey !== pubkeyHex) return { ok: false, reason: 'pubkey' };
  const u = event.tags.filter((t) => t[0] === 'u');
  if (u.length !== 1 || new URL(u[0][1]).toString() !== url.toString()) return { ok: false, reason: 'url' };
  const m = event.tags.filter((t) => t[0] === 'method');
  if (m.length !== 1 || m[0][1] !== req.method) return { ok: false, reason: 'method' };
  if (Math.abs(Math.floor(Date.now() / 1000) - event.created_at) > 300) return { ok: false, reason: 'stale' };
  if (['POST', 'PUT', 'PATCH'].includes(req.method)) {
    const p = event.tags.find((t) => t[0] === 'payload');
    if (!p || p[1] !== sha256(rawBody)) return { ok: false, reason: 'payload' };
  }
  return { ok: true, event };
}

const KEYS = { sync_state: ['workspace_id', 'backend'], remote_cache: ['key'], actors: ['actor_id'] };

/** Minimal store: one table per kind, columns grow with row keys; record kinds keep the newest version. */
export function makeStore() {
  const db = new DatabaseSync(':memory:');
  const columns = new Map();
  const upserts = [];
  const cell = (v) => (v === null || v === undefined ? null : typeof v === 'object' ? JSON.stringify(v) : typeof v === 'boolean' ? Number(v) : v);
  return {
    upserts,
    async upsert(kind, rows, scope) {
      upserts.push({ kind, rows, scope });
      if (!/^[a-z_]+$/.test(kind)) throw new Error('bad kind');
      const keyCols = KEYS[kind] ?? ['id'];
      for (const input of rows) {
        // Like the real store's sync_state view, checkpoints carry a stream (default 'records').
        const row = kind === 'sync_state' ? { stream: 'records', ...input } : input;
        const cols = columns.get(kind) ?? new Set();
        if (!columns.has(kind)) {
          db.exec(`CREATE TABLE ${kind} (pk TEXT PRIMARY KEY)`);
          columns.set(kind, cols);
        }
        for (const c of Object.keys(row)) if (!cols.has(c)) {
          db.exec(`ALTER TABLE ${kind} ADD COLUMN "${c}"`);
          cols.add(c);
        }
        const pk = keyCols.map((k) => String(row[k])).join('|');
        if (row.version !== undefined) {
          const prev = db.prepare(`SELECT version FROM ${kind} WHERE pk = ?`).get(pk);
          if (prev && BigInt(prev.version) > BigInt(row.version)) continue;
        }
        const names = Object.keys(row);
        db.prepare(`INSERT OR REPLACE INTO ${kind} (pk, ${names.map((n) => `"${n}"`).join(',')}) VALUES (?, ${names.map(() => '?').join(',')})`)
          .run(pk, ...names.map((n) => cell(row[n])));
      }
    },
    async query(sql) {
      try {
        return db.prepare(sql).all();
      } catch (error) {
        if (/no such table/.test(error.message)) return [];
        throw error;
      }
    },
    async schema() {
      return [...columns.keys()];
    },
    async search(text) {
      if (!columns.has('messages')) return [];
      return db.prepare(`SELECT id, row FROM messages WHERE row LIKE ?`).all(`%${text}%`);
    },
    close() {
      db.close();
    },
  };
}
