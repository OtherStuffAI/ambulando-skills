// Incremental NStack record sync (Tower record-sync protocol v2 device checkpoints).
// One durable client_id per agent database and workspace; sessions share it.
import { randomUUID } from 'node:crypto';
import { remoteError } from './remote-nostr.mjs';
import { requireId } from './remote-http.mjs';

/**
 * Record-sync family → local store kind. Rows are canonical NStack records, never patches.
 * Mirrors Tower's `recordFamilies` (src/services/flightdeck-record-families.ts); a family
 * Tower serves that is missing here is reported as `unmapped` by sync, never dropped silently.
 */
export const FAMILY_KINDS = Object.freeze({
  scope_order: 'scope_orders',
  scope: 'scopes',
  channel: 'channels',
  thread: 'threads',
  message: 'messages',
  task: 'tasks',
  task_comment: 'task_comments',
  task_assignment: 'task_assignments',
  doc: 'docs',
  doc_comment: 'doc_comments',
  file: 'files',
  file_folder: 'file_folders',
  audio_note: 'audio_notes',
  daily_note: 'daily_notes',
  personal_wapp: 'personal_wapps',
  resource_view_state: 'resource_view_states',
  autopilot_connection: 'autopilot_connections',
  workspace_agent: 'workspace_agents',
  feed_subscription: 'feed_subscriptions',
  feed_item_state: 'feed_item_states',
  context_component: 'context_components',
  context_reference: 'context_references',
  personal_pin: 'thread_pins',
});

const SYNC_PATH = (ws) => `/api/v4/flightdeck-pg/workspaces/${ws}/record-sync`;
const STATE_FIELDS = ['workspace_id', 'backend', 'actor_npub', 'client_id', 'generation', 'initial_cursor', 'cursor', 'checkpoint_revision', 'snapshot_complete', 'mode', 'pending_ack', 'status', 'last_error', 'last_synced_at'];
const CACHE_REPAIR = new Set(['reset_required', 'history_pruned', 'client_expired', 'client_not_registered', 'page_token_invalid']);

export function sqlLiteral(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

export async function readSyncState(store, workspace, backend) {
  const rows = await store.query(`SELECT * FROM sync_state WHERE workspace_id = ${sqlLiteral(workspace)} AND backend = ${sqlLiteral(backend)} AND stream = 'records'`);
  const row = Array.isArray(rows) ? rows[0] : rows?.rows?.[0];
  if (!row) return null;
  // Stores may expose the full checkpoint as a JSON `state` column alongside extracted fields.
  let full = {};
  if (typeof row.state === 'string' && row.state) {
    try {
      full = JSON.parse(row.state) ?? {};
    } catch {
      full = {};
    }
  }
  const state = Object.fromEntries(STATE_FIELDS.map((k) => [k, full[k] ?? row[k] ?? null]));
  const pendingSource = full.pending_ack ?? row.pending_ack;
  state.pending_ack = typeof pendingSource === 'string' && pendingSource ? JSON.parse(pendingSource) : pendingSource ?? null;
  const complete = full.snapshot_complete ?? row.snapshot_complete;
  state.snapshot_complete = complete === true || Number(complete) === 1;
  return state;
}

async function writeSyncState(store, state, scope) {
  await store.upsert('sync_state', [{ ...state, pending_ack: state.pending_ack ? JSON.stringify(state.pending_ack) : null }], scope);
}

/**
 * Tower's actor sidecar is keyed by `actor_id` ({actor_id, npub, display_name, kind}); the store keys
 * every record by `id`. Rows without a usable actor id are rejected rather than stored under a guess.
 */
export function actorRow(actor, syncedAt) {
  const id = actor?.actor_id ?? actor?.id;
  if (typeof id !== 'string' || !id) throw remoteError('invalid_response', 'record-sync actor has no actor_id');
  return { ...actor, id, synced_at: syncedAt };
}

/** Store one page: canonical changes grouped by kind, actor sidecar, then the cursor (last, so a crash replays). */
async function materialise(store, page, scope, syncedAt, unmapped) {
  const byKind = new Map();
  for (const change of page.changes ?? []) {
    const kind = FAMILY_KINDS[change.family];
    if (!kind) {
      // A family this CLI does not know yet: keep a count so the caller sees it, never guess a table.
      unmapped[change.family] = (unmapped[change.family] ?? 0) + 1;
      continue;
    }
    const list = byKind.get(kind) ?? [];
    list.push({
      id: String(change.id),
      version: String(change.version),
      deleted: change.operation === 'delete',
      workspace_id: change.workspace_id ?? scope.workspace,
      scope_id: change.scope_id ?? null,
      channel_id: change.channel_id ?? null,
      row: change.operation === 'delete' ? null : change.row,
      synced_at: syncedAt,
    });
    byKind.set(kind, list);
  }
  for (const [kind, rows] of byKind) await store.upsert(kind, rows, scope);
  if (Array.isArray(page.actors) && page.actors.length) {
    await store.upsert('actors', page.actors.map((a) => actorRow(a, syncedAt)), scope);
  }
  return [...byKind].reduce((n, [, rows]) => n + rows.length, 0);
}

/**
 * Sync one workspace into the agent store. Resumes from the locally committed cursor, acknowledges each
 * page only after it is stored, and never discards downloaded rows on errors.
 */
export async function syncWorkspace({ http, store, workspace, maxPages = 50, limit = 200, repair = false, now = () => new Date().toISOString() }) {
  const ws = requireId(workspace, 'workspace');
  const backend = http.origin;
  const scope = { workspace: ws, backend };
  const path = SYNC_PATH(ws);
  let state = await readSyncState(store, ws, backend);

  if (state && state.status === 'repair_required' && !repair) {
    return { workspace: ws, status: 'repair_required', code: state.last_error, client_id: state.client_id, hint: 'Rerun sync with --repair to replace this cache registration.' };
  }
  if (state && repair && state.status === 'repair_required') {
    // Replacement cache generation: retire the old registration (best effort), keep downloaded rows.
    await http.request('DELETE', `${path}/clients/${state.client_id}`, { query: { protocol_version: 2 } }).catch(() => null);
    state = { ...state, client_id: null, cursor: null, pending_ack: null, generation: Number(state.generation ?? 0) + 1 };
  }
  if (!state?.client_id) {
    const clientId = randomUUID();
    const registration = await http.request('POST', `${path}/clients/${clientId}`, { query: { protocol_version: 2 }, body: '' });
    state = {
      workspace_id: ws,
      backend,
      actor_npub: http.npub,
      client_id: clientId,
      generation: Number(state?.generation ?? 1),
      initial_cursor: registration.initial_cursor,
      cursor: null,
      checkpoint_revision: String(registration.checkpoint_revision ?? '0'),
      snapshot_complete: false,
      mode: 'snapshot',
      pending_ack: null,
      status: 'syncing',
      last_error: null,
      last_synced_at: null,
    };
    await writeSyncState(store, state, scope);
  }

  const unmapped = {};
  const summary = { workspace: ws, client_id: state.client_id, pages: 0, changes: 0, acked: 0, status: 'syncing', unmapped_families: unmapped };
  try {
    if (state.pending_ack) {
      state = await acknowledge(http, path, state, state.pending_ack);
      await writeSyncState(store, state, scope);
      summary.acked++;
    }
    for (let page = 0; page < maxPages; page++) {
      const cursor = state.cursor ?? state.initial_cursor;
      const response = await http.request('GET', path, { query: { protocol_version: 2, client_id: state.client_id, cursor, limit } });
      if (response.client_id && response.client_id !== state.client_id) throw remoteError('client_mismatch', 'record-sync page belongs to another client');
      const syncedAt = now();
      summary.changes += await materialise(store, response, scope, syncedAt, unmapped);
      summary.pages++;
      const pendingAck = { cursor: response.next_cursor, expected_revision: String(response.checkpoint_revision) };
      state = {
        ...state,
        cursor: response.next_cursor,
        mode: response.mode,
        snapshot_complete: Boolean(state.snapshot_complete || (response.mode === 'snapshot' && response.snapshot_complete) || response.mode === 'delta'),
        pending_ack: pendingAck,
        last_synced_at: syncedAt,
        last_error: null,
        status: 'syncing',
      };
      await writeSyncState(store, state, scope);
      state = await acknowledge(http, path, state, pendingAck);
      await writeSyncState(store, state, scope);
      summary.acked++;
      if (!response.has_more && response.mode === 'delta') break;
    }
    state = { ...state, status: 'current' };
    await writeSyncState(store, state, scope);
  } catch (error) {
    const code = error.code ?? 'sync_failed';
    const status = error.offline ? 'offline'
      : error.status === 403 ? 'access_denied'
        : CACHE_REPAIR.has(code) ? 'repair_required' : 'error';
    state = { ...state, status, last_error: code };
    await writeSyncState(store, state, scope);
    return { ...summary, status, code, message: error.message, preserved_local_rows: true };
  }
  return { ...summary, status: state.status, cursor_committed: true, snapshot_complete: state.snapshot_complete, checkpoint_revision: state.checkpoint_revision, last_synced_at: state.last_synced_at };
}

/** Ack a committed local position. On conflict re-read the checkpoint and keep the local cursor for replay. */
async function acknowledge(http, path, state, pending) {
  try {
    const result = await http.request('POST', `${path}/clients/${state.client_id}/ack`, { query: { protocol_version: 2 }, body: { cursor: pending.cursor, expected_revision: pending.expected_revision } });
    return { ...state, pending_ack: null, checkpoint_revision: String(result.checkpoint_revision) };
  } catch (error) {
    if (error.code === 'checkpoint_conflict' || error.code === 'checkpoint_regression') {
      const current = await http.request('GET', `${path}/clients/${state.client_id}`, { query: { protocol_version: 2 } });
      // The next page from the local cursor is issued at the current revision and can then be acked.
      return { ...state, pending_ack: null, checkpoint_revision: String(current.checkpoint_revision) };
    }
    throw error;
  }
}

export async function syncStatus(store, workspace, backend) {
  const state = await readSyncState(store, requireId(workspace, 'workspace'), backend);
  if (!state) return { workspace, status: 'never_synced' };
  const { pending_ack, ...rest } = state;
  return { ...rest, pending_ack: Boolean(pending_ack) };
}
