import { constants, openSync, closeSync, fstatSync, readSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { posix } from 'node:path';
import { npubToHex } from './remote-nostr.mjs';
import { normalizeUuid } from './routines-plan.mjs';

function check(ok, message = 'Invalid proposal configuration') {
  if (!ok) throw new Error(message);
}

export function readConfig(path) {
  let fd;
  try {
    fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    const stat = fstatSync(fd);
    check(stat.isFile() && stat.size <= 65536 && !(stat.mode & 0o077) && stat.uid === process.getuid());
    const bytes = Buffer.alloc(stat.size + 1);
    check(readSync(fd, bytes) === stat.size);
    return JSON.parse(new TextDecoder('utf8', { fatal: true }).decode(bytes.subarray(0, stat.size)));
  } catch {
    throw new Error('Use an owned private regular JSON file (chmod 600, max 64 KiB)');
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

export function validateSpec(s) {
  const text = (v, max) => typeof v === 'string' && v.trim() && v.isWellFormed()
    && !v.includes('\0') && [...v].length <= max;
  const path = v => text(v, 1024) && v.startsWith('/') && v !== '/' && posix.normalize(v) === v
    && !v.endsWith('/') && !/\p{Cc}/u.test(v);
  check(s && Object.keys(s).length === 9 && normalizeUuid(s.machine_binding_id, 'machine') === s.machine_binding_id);
  check(text(s.name, 80) && s.name === s.name.trim() && !/[\p{Cc}\p{Cf}]/u.test(s.name), 'Invalid name');
  check(['codex','opencode','pi','claude_code','antigravity'].includes(s.harness)
    && text(s.model_id,128) && text(s.instructions,8192) && ['off','24h','7d','always'].includes(s.internet));
  check(Array.isArray(s.instructors) && s.instructors.length <= 50
    && s.instructors.every(v => typeof v === 'string' && npubToHex(v)));
  check(Array.isArray(s.folders) && s.folders.length <= 50
    && s.folders.every(f => f && Object.keys(f).length === 2 && path(f.path) && ['read_only','read_write'].includes(f.mode))
    && new Set(s.folders.map(f => f.path)).size === s.folders.length
    && s.folders.some(f => f.path === s.working_folder));
  check(Buffer.byteLength(JSON.stringify(s)) <= 32768);
}

const table = '/tables/agent_remote_events';

export async function current(c, owner, agent) {
  const chain = new Map();
  let after;
  for (let page = 0; ; page++) {
    check(page < 100, 'Incomplete status');
    const result = await c.request('POST', c.base + table + '/query', { body: after ? { after } : {} });
    check(Array.isArray(result.rows) && !result.partial && result.complete !== false, 'Incomplete status');
    for (const row of result.rows) {
      if (row.agent_id !== agent) continue;
      check(row.workspace_id === c.workspaceId && row.owner_id === owner && !row.deleted_at
        && !chain.has(row.previous_id) && normalizeUuid(row.id, 'event') === row.id, 'Invalid event chain');
      chain.set(row.previous_id, row);
    }
    after = result.after;
    if (!after && !result.has_more) break;
    check(after && result.rows.length, 'Incomplete status');
  }
  const transitions = new Map([
    ['start', ['propose']], ['propose', ['approve', 'reject', 'request_changes']],
    ['request_changes', ['propose']], ['approve', ['claim', 'revoke']], ['claim', ['provisioned', 'failed']],
  ]);
  let head;
  while (chain.size) {
    const previous = head?.id ?? '';
    const next = chain.get(previous);
    check(next && transitions.get(head?.action ?? 'start')?.includes(next.action)
      && next.revision_no === (head?.revision_no ?? 0) + Number(next.action === 'propose'),
    'Invalid event chain');
    head = next;
    chain.delete(previous);
  }
  check(head, 'Agent not found');
  return { agent_id: agent, event_id: head.id, revision_no: head.revision_no, action: head.action, reason: head.reason };
}

export async function propose(c, caller, event, data) {
  const body = { client_mutation_id: event, expected_row_version: '0', data };
  let result;
  try {
    result = await c.request('POST', c.base + table + '/rows/' + event, { body });
  } catch (err) {
    if (err.status === 409) throw new Error('Conflict. Refresh status before revising.');
    if (err.status === 404) throw new Error('Proposal denied or unavailable');
    if (err.status >= 400 && err.status < 500) throw new Error('Proposal rejected. Check configuration and authority.');
    throw new Error('Proposal unconfirmed. Check status and retry unchanged with the same IDs.');
  }
  const row = result?.row;
  check(!result?.unavailable && result?.status === 'committed' && result.client_mutation_id === event && row?.id === event
    && row.workspace_id === c.workspaceId && row.created_by_actor_id === caller
    && Object.entries(data).every(([k,v]) => isDeepStrictEqual(row[k], v)),
  'Unconfirmed proposal. Check status before retrying with the same IDs and file.');
  return { agent_id: data.agent_id, event_id: event, revision_no: data.revision_no,
    submitted: true, owner_approval_required: true, replayed: result.replayed === true };
}
