// Per-session working context. Sessions share an identity's database and
// service but each has its own routing (workspace, scope, channel, thread,
// task, goal) stored in identities/<npub>/sessions/<session-id>.json.
// Without a session ID nothing is inherited, so one session can never redirect
// another session's replies through shared "current" state.
import { randomUUID } from 'node:crypto';
import { existsSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { layout, readJson, safeSegment, withFileLock, writeJsonAtomic } from './service-paths.mjs';

export const CONTEXT_FIELDS = ['workspace', 'scope', 'channel', 'thread', 'task', 'goal'];

export function sessionIdFrom({ flag, env = process.env } = {}) {
  const value = flag || env.AMBULANDO_SESSION_ID || env.SESSION_ID || null;
  return value == null || value === '' ? null : safeSegment(value);
}

export function newSessionId() {
  return randomUUID();
}

const sessionPath = (home, npub, id) => join(layout(home).sessions(npub), `${safeSegment(id)}.json`);

export function readSession(home, npub, id) {
  return id ? readJson(sessionPath(home, npub, id)) : null;
}

function validateValue(field, value) {
  if (value === null) return null;
  const text = String(value);
  if (field === 'goal') {
    if (text.length > 2000) throw new Error('goal must be at most 2000 characters');
    return text;
  }
  if (!/^[A-Za-z0-9:._#-]{1,200}$/.test(text)) throw new Error(`invalid ${field} id: ${text}`);
  return text;
}

/** Merge fields into a session's context (null clears a field). */
export function updateSession(home, npub, id, fields = {}) {
  if (!id) throw new Error('a session ID is required (use `session start`, --session or AMBULANDO_SESSION_ID)');
  // Validate before taking the lock; apply under a per-session lock so two
  // concurrent context changes to the same session both survive.
  const changes = [];
  for (const [field, value] of Object.entries(fields)) {
    if (!CONTEXT_FIELDS.includes(field)) throw new Error(`unknown context field ${field}`);
    if (value === undefined) continue;
    changes.push([field, validateValue(field, value)]);
  }
  const path = sessionPath(home, npub, id);
  return withFileLock(`${path}.lock`, () => {
    const now = new Date().toISOString();
    const current = readSession(home, npub, id) ?? { id, npub, createdAt: now, context: {} };
    const context = { ...current.context };
    for (const [field, valid] of changes) {
      if (valid === null) delete context[field]; else context[field] = valid;
    }
    const next = { ...current, context, updatedAt: now };
    writeJsonAtomic(path, next);
    return next;
  });
}

export function clearSession(home, npub, id) {
  if (!id) throw new Error('a session ID is required');
  const existing = readSession(home, npub, id);
  if (!existing) return null;
  return updateSession(home, npub, id, Object.fromEntries(Object.keys(existing.context ?? {}).map(k => [k, null])));
}

export function endSession(home, npub, id) {
  const path = sessionPath(home, npub, id);
  if (!existsSync(path)) return false;
  unlinkSync(path);
  return true;
}

export function listSessions(home, npub) {
  const dir = layout(home).sessions(npub);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(name => name.endsWith('.json'))
    .map(name => readJson(join(dir, name))).filter(Boolean)
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
}

/** Explicit values win; session context fills gaps; each value records its source. */
export function resolveRouting(explicit = {}, session = null) {
  const routing = {}, sources = {};
  for (const field of CONTEXT_FIELDS) {
    if (explicit[field] != null) { routing[field] = explicit[field]; sources[field] = 'flag'; }
    else if (session?.context?.[field] != null) { routing[field] = session.context[field]; sources[field] = 'session'; }
  }
  return { routing, sources };
}
