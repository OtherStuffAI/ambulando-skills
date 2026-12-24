// Ambulando Core: standalone NStack operations for the CLI.
// NStack stays authoritative: every mutation is a signed request; local storage is a cache for reads.
import { createHash } from 'node:crypto';
import { mkdir, open, readFile, stat, writeFile } from 'node:fs/promises';
import { basename, dirname } from 'node:path';
import { buildMessageSignature, npubToHex, remoteError } from './remote-nostr.mjs';
import { RemoteHttp, requireId } from './remote-http.mjs';
import { sqlLiteral, syncStatus, syncWorkspace } from './remote-sync.mjs';
import { ROUTINE_SUBCOMMANDS, runRoutinesCommand } from './routines.mjs';

export { FAMILY_KINDS } from './remote-sync.mjs';

const PG = '/api/v4/flightdeck-pg';
const DOC_FORMAT = 'document_content_v1';
const DOC_MIME = 'application/vnd.wingman.flightdeck.document-content+json';
const MAX_PAGES = 500;
const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
// Tower's workspace search accepts limit 1-5.
const SEARCH_MAX_LIMIT = 5;
// Task metadata keys for which Tower's task PATCH checks row_version itself (Tower
// task-relationships.ts hasTaskRelationships, plus assigned_to_npub). Other fields are last-writer-wins.
const NSTACK_VERSIONED_TASK_METADATA = ['assigned_to_npub', 'parent_task_id', 'predecessor_task_ids'];

/** Parse CLI-style argv: positionals plus --flag value / --flag=value / boolean --flag. */
export function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const token = String(argv[i]);
    if (!token.startsWith('--')) {
      positionals.push(token);
      continue;
    }
    const eq = token.indexOf('=');
    const name = (eq > 0 ? token.slice(2, eq) : token.slice(2)).replace(/-/g, '_');
    if (eq > 0) flags[name] = token.slice(eq + 1);
    else if (i + 1 < argv.length && !String(argv[i + 1]).startsWith('--')) flags[name] = String(argv[++i]);
    else flags[name] = true;
  }
  return { positionals, flags };
}

function text(flags, name, { required = false } = {}) {
  const value = flags[name];
  if (value === undefined || value === true) {
    if (required) throw remoteError('invalid_argument', `--${name.replace(/_/g, '-')} is required`, { field: name });
    return undefined;
  }
  return String(value);
}

function json(flags, name, kind) {
  const raw = text(flags, name);
  if (raw === undefined) return undefined;
  let value;
  try {
    value = JSON.parse(raw);
  } catch {
    throw remoteError('invalid_argument', `--${name} must be JSON`, { field: name });
  }
  if (kind === 'array' ? !Array.isArray(value) : (!value || typeof value !== 'object' || Array.isArray(value))) {
    throw remoteError('invalid_argument', `--${name} must be a JSON ${kind}`, { field: name });
  }
  return value;
}

function positiveInt(flags, name, { required = false } = {}) {
  const raw = text(flags, name, { required });
  if (raw === undefined) return undefined;
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1) throw remoteError('invalid_argument', `--${name.replace(/_/g, '-')} must be a positive integer`, { field: name });
  return value;
}

function mentionsFlag(flags) {
  const mentions = json(flags, 'mentions', 'array');
  for (const m of mentions ?? []) {
    if (!m || typeof m !== 'object' || !['agent', 'person'].includes(m.type)) throw remoteError('invalid_argument', 'mentions entries need type agent|person', { field: 'mentions' });
    npubToHex(m.npub);
  }
  return mentions;
}

function docContentBytes(body) {
  return Buffer.from(JSON.stringify({ format: DOC_FORMAT, content_model: { content: body, content_format: null, content_blocks: [] } }), 'utf8');
}

function decodeDocBody(result) {
  const body = result?.body;
  if (!body || body.encoding !== 'base64' || typeof body.base64_data !== 'string') return null;
  try {
    const parsed = JSON.parse(Buffer.from(body.base64_data, 'base64').toString('utf8'));
    return parsed?.format === DOC_FORMAT ? parsed.content_model?.content ?? null : null;
  } catch {
    return null;
  }
}

/**
 * Refuse a task write from a version that is already stale. NStack does not compare row_version
 * for task state or title/description/priority, so this read-then-write check narrows, but cannot
 * close, the window for a concurrent writer.
 */
async function refuseStaleTask(r, f, taskId, rowVersion) {
  const current = await r.http.request('GET', `${r.ws(f)}/tasks/${taskId}`);
  const currentVersion = Number(current?.task?.row_version);
  if (Number.isSafeInteger(currentVersion) && currentVersion !== rowVersion) {
    throw remoteError('stale_row_version', `Task row_version is stale: you read ${rowVersion}, NStack has ${currentVersion}. Re-read the task and retry.`, {
      status: 409, conflict: true, details: { current_row_version: currentVersion, submitted_row_version: rowVersion },
    });
  }
}

/** Workspace id from a Tower workspace summary (identity.workspace_id) or a flat row. */
export function workspaceIdOf(w) {
  const raw = w?.identity?.workspace_id ?? w?.workspace_id ?? w?.id;
  return typeof raw === 'string' && raw ? raw : null;
}

class Remote {
  constructor(ctx) {
    if (!ctx || typeof ctx !== 'object') throw remoteError('invalid_context', 'remote context is required');
    this.npub = String(ctx.npub ?? '');
    this.pubkeyHex = npubToHex(this.npub);
    this.ctx = ctx;
    this.store = ctx.store ?? null;
    this.now = ctx.now ?? (() => Math.floor(Date.now() / 1000));
    this.http = new RemoteHttp({ backend: ctx.backend, npub: this.npub, pubkeyHex: this.pubkeyHex, signEvent: ctx.signEvent, appNpub: ctx.appNpub, fetchImpl: ctx.fetch, now: this.now, timeoutMs: ctx.timeoutMs });
  }

  workspace(flags) {
    return requireId(text(flags, 'workspace') ?? this.ctx.workspace, 'workspace');
  }
  channel(flags) {
    return requireId(text(flags, 'channel') ?? this.ctx.channel, 'channel');
  }
  scope(flags) {
    return requireId(text(flags, 'scope') ?? this.ctx.scope, 'scope');
  }
  thread(flags, { optional = false } = {}) {
    const value = text(flags, 'thread') ?? this.ctx.thread;
    if (value === undefined || value === null || value === '') {
      if (optional) return null;
      throw remoteError('missing_context', 'thread is required (pass --thread or bind a session thread)');
    }
    return requireId(value, 'thread');
  }
  ws(flags) {
    return `${PG}/workspaces/${this.workspace(flags)}`;
  }

  /**
   * Write to the local cache without ever losing a successful NStack read: NStack is authoritative,
   * so a cache failure is reported alongside the payload instead of replacing it.
   */
  async cacheWrite(kind, rows, scope) {
    if (!this.store) return null;
    try {
      await this.store.upsert(kind, rows, scope);
      return null;
    } catch (error) {
      return { stored: false, kind, code: error.code ?? 'cache_write_failed', message: error.message };
    }
  }

  /** Signed GET with response caching and offline fallback to the last cached response. */
  async read(path, query, { workspace = null } = {}) {
    const key = `GET ${path}?${new URLSearchParams(Object.entries(query ?? {}).filter(([, v]) => v !== undefined && v !== null && v !== '')).toString()}`;
    let payload;
    try {
      payload = await this.http.request('GET', path, { query });
    } catch (error) {
      if (!error.offline || !this.store) throw error;
      const rows = await this.store.query(`SELECT body, fetched_at FROM remote_cache WHERE key = ${sqlLiteral(key)} AND backend = ${sqlLiteral(this.http.origin)}`);
      const row = Array.isArray(rows) ? rows[0] : rows?.rows?.[0];
      if (!row) throw error;
      return { ...JSON.parse(row.body), offline: true, stale: true, cached_at: row.fetched_at };
    }
    const cacheError = await this.cacheWrite('remote_cache', [{ key, backend: this.http.origin, workspace_id: workspace, path, fetched_at: new Date().toISOString(), body: JSON.stringify(payload) }], { workspace, backend: this.http.origin });
    return cacheError && payload && typeof payload === 'object' && !Array.isArray(payload) ? { ...payload, cache: cacheError } : payload;
  }

  async readAll(path, query, key, options) {
    const items = [];
    let cursor = query.cursor;
    let last = null;
    for (let page = 0; page < MAX_PAGES; page++) {
      last = await this.read(path, { ...query, cursor }, options);
      items.push(...(Array.isArray(last?.[key]) ? last[key] : []));
      cursor = last?.next_cursor;
      if (!cursor || last.offline) break;
      if (page === MAX_PAGES - 1) return { [key]: items, complete: false, next_cursor: cursor };
    }
    return { [key]: items, complete: !last?.offline, next_cursor: null, ...(last?.offline ? { offline: true, stale: true } : {}) };
  }

  write(method, path, body, query) {
    return this.http.request(method, path, { body, query });
  }

  createContent(workspace, channel, kind, title, contentType, bytes, options = {}) {
    return this.ctx.createContent({
      workspace_id: workspace, channel_id: channel, kind, title, content_type: contentType,
      base64_data: bytes.toString('base64'), ...options,
    });
  }

  async upload(workspace, fileName, contentType, bytes) {
    if (bytes.byteLength > MAX_UPLOAD_BYTES) throw remoteError('file_too_large', `uploads are limited to ${MAX_UPLOAD_BYTES} bytes`);
    const prepared = await this.write('POST', `${PG}/workspaces/${workspace}/storage/prepare`, { file_name: fileName, content_type: contentType, size_bytes: bytes.byteLength });
    const objectId = requireId(prepared?.object_id, 'object_id');
    await this.write('PUT', `/api/v4/storage/${objectId}`, { base64_data: Buffer.from(bytes).toString('base64') });
    const completed = await this.write('POST', `/api/v4/storage/${objectId}/complete`, { size_bytes: bytes.byteLength, sha256_hex: createHash('sha256').update(bytes).digest('hex') });
    return { ...prepared, ...completed, object_id: objectId };
  }

  async acquireDocLease(workspace, docId) {
    const base = `${PG}/workspaces/${workspace}/edit-leases`;
    const inspection = await this.http.request('GET', base, { query: { entity_type: 'document', entity_id: docId } });
    const concurrent = Array.isArray(inspection?.document_edit_protocols) && inspection.document_edit_protocols.includes('document_concurrent_edit_v1');
    const editorSessionId = concurrent ? crypto.randomUUID() : undefined;
    const result = await this.write('POST', `${base}/acquire`, {
      entity_type: 'document', entity_id: docId, ttl_seconds: 120,
      ...(concurrent ? { document_edit_protocol: 'document_concurrent_edit_v1', editor_session_id: editorSessionId } : {}),
    });
    if (concurrent && (result?.document_edit_protocol !== 'document_concurrent_edit_v1' || result?.lease?.editor_session_id !== editorSessionId)) {
      throw remoteError('edit_protocol_unconfirmed', 'NStack did not confirm the concurrent document edit session; update refused');
    }
    const token = result?.lease?.lease_token;
    if (typeof token !== 'string' || !token.trim()) throw remoteError('edit_lease_missing', 'edit lease acquire returned no lease_token');
    return token;
  }
}

const OPERATIONS = {
  'service': { summary: 'NStack service discovery and capabilities', run: (r) => r.http.request('GET', `${PG}/service`) },
  'workspaces list': {
    summary: 'Workspaces accessible to this identity',
    async run(r) {
      const result = await r.read(`${PG}/workspaces`, {});
      if (!Array.isArray(result?.workspaces) || result.offline) return result;
      // Tower carries the workspace id in the summary's identity block (identity.workspace_id).
      const rows = [];
      const skipped = [];
      for (const w of result.workspaces) {
        const id = workspaceIdOf(w);
        if (id) rows.push({ ...w, id, workspace_id: id });
        else skipped.push(w?.label ?? null);
      }
      const cacheError = rows.length ? await r.cacheWrite('workspaces', rows, { workspace: null, backend: r.http.origin }) : null;
      return {
        ...result,
        workspaces: result.workspaces.map((w) => ({ ...w, id: workspaceIdOf(w) })),
        ...(cacheError ? { cache: cacheError } : {}),
        ...(skipped.length ? { cache_skipped: { count: skipped.length, reason: 'workspace summary has no identity.workspace_id' } } : {}),
      };
    },
  },
  'me': { summary: 'Current actor and permissions in the workspace', run: (r, f) => r.read(`${r.ws(f)}/me`, {}, { workspace: r.workspace(f) }) },
  'scopes list': { summary: 'Scopes in the workspace', run: (r, f) => r.read(`${r.ws(f)}/scopes`, { limit: 200 }, { workspace: r.workspace(f) }) },
  'channels list': { summary: 'Channels in a scope (--scope)', run: (r, f) => r.read(`${r.ws(f)}/scopes/${r.scope(f)}/channels`, { limit: 200 }, { workspace: r.workspace(f) }) },
  'channel show': { summary: 'One channel', run: (r, f) => r.read(`${r.ws(f)}/channels/${r.channel(f)}`, {}, { workspace: r.workspace(f) }) },
  'members list': { summary: 'Workspace members', run: (r, f) => r.read(`${r.ws(f)}/members`, { limit: 200 }, { workspace: r.workspace(f) }) },
  'threads list': { summary: 'Threads in a channel', run: (r, f) => r.read(`${r.ws(f)}/channels/${r.channel(f)}/threads`, { include_archived: f.include_archived ? 'true' : undefined, limit: 200 }, { workspace: r.workspace(f) }) },
  'thread show': { summary: 'Thread metadata', run: (r, f) => r.read(`${r.ws(f)}/threads/${r.thread(f)}`, {}, { workspace: r.workspace(f) }) },
  'thread read': {
    summary: 'Full effective transcript of a thread, all pages',
    run: (r, f) => r.readAll(`${r.ws(f)}/channels/${r.channel(f)}/messages`, { thread_id: r.thread(f), effective_transcript: 'true', limit: 200 }, 'messages', { workspace: r.workspace(f) }),
  },
  'message show': { summary: 'One message with canonical channel/thread', run: (r, f, [id]) => r.read(`${r.ws(f)}/messages/${requireId(id, 'message')}`, {}, { workspace: r.workspace(f) }) },
  'chat send': { summary: 'Post a signed chat message (new thread unless --thread)', mutation: true, run: (r, f) => chatSend(r, f, false) },
  'chat reply': { summary: 'Reply in the bound or given thread', mutation: true, run: (r, f) => chatSend(r, f, true) },
  'chat edit': {
    summary: 'Edit own message (--body, --row-version)',
    mutation: true,
    async run(r, f, [id]) {
      const messageId = requireId(id, 'message');
      const rowVersion = positiveInt(f, 'row_version', { required: true });
      const body = text(f, 'body', { required: true });
      const mentions = mentionsFlag(f);
      const current = await r.http.request('GET', `${r.ws(f)}/messages/${messageId}`);
      const message = current?.message ?? current;
      const workspace = r.workspace(f);
      const signature = await buildMessageSignature({
        signEvent: r.ctx.signEvent, npub: r.npub, pubkeyHex: r.pubkeyHex, body, workspaceId: workspace,
        channelId: requireId(message?.channel_id, 'channel_id'), threadId: message?.thread_id ? requireId(message.thread_id, 'thread_id') : null,
        messageId, revision: rowVersion + 1, mentions, now: r.now,
      });
      return r.write('PATCH', `${r.ws(f)}/messages/${messageId}`, { body, row_version: rowVersion, message_signature: signature, ...(mentions ? { mentions } : {}) });
    },
  },
  'tasks list': {
    summary: 'Tasks in a channel (--channel, --state) or scope (--scope)',
    run(r, f) {
      const state = text(f, 'state');
      if (text(f, 'scope') && !text(f, 'channel')) return r.read(`${r.ws(f)}/scopes/${r.scope(f)}/tasks`, { state, limit: 200 }, { workspace: r.workspace(f) });
      return r.readAll(`${r.ws(f)}/channels/${r.channel(f)}/tasks`, { state, limit: 200 }, 'tasks', { workspace: r.workspace(f) });
    },
  },
  'tasks show': { summary: 'One task', run: (r, f, [id]) => r.read(`${r.ws(f)}/tasks/${requireId(id, 'task')}`, {}, { workspace: r.workspace(f) }) },
  'tasks create': {
    summary: 'Create a task in a channel',
    mutation: true,
    run(r, f) {
      const state = text(f, 'state');
      const thread = r.thread(f, { optional: true });
      const mentions = mentionsFlag(f);
      return r.write('POST', `${r.ws(f)}/channels/${r.channel(f)}/tasks`, {
        title: text(f, 'title', { required: true }),
        ...(text(f, 'description') !== undefined ? { description: text(f, 'description') } : {}),
        ...(state ? { state } : {}),
        ...(text(f, 'priority') ? { priority: text(f, 'priority') } : {}),
        ...(thread ? { thread_id: thread } : {}),
        ...(mentions ? { mentions } : {}),
        ...(json(f, 'metadata', 'object') ? { metadata: json(f, 'metadata', 'object') } : {}),
        client_request_id: text(f, 'client_request_id') ?? crypto.randomUUID(),
      });
    },
  },
  'tasks update': {
    summary: 'Update task fields from the --row-version you read (stale versions are refused before writing)',
    mutation: true,
    async run(r, f, [id]) {
      const taskId = requireId(id, 'task');
      const rowVersion = positiveInt(f, 'row_version', { required: true });
      const body = { row_version: rowVersion };
      for (const field of ['title', 'description', 'priority']) if (text(f, field) !== undefined) body[field] = text(f, field);
      const metadata = json(f, 'metadata', 'object');
      if (metadata) body.metadata = metadata;
      const mentions = mentionsFlag(f);
      if (mentions) body.mentions = mentions;
      if (Object.keys(body).length === 1) throw remoteError('invalid_argument', 'nothing to update');
      // NStack enforces row_version on task PATCH only for relationship metadata and assignee
      // changes; title/description/priority are last-writer-wins there.
      await refuseStaleTask(r, f, taskId, rowVersion);
      const nstackEnforced = Boolean(metadata && NSTACK_VERSIONED_TASK_METADATA.some((k) => Object.hasOwn(metadata, k)));
      const result = await r.write('PATCH', `${r.ws(f)}/tasks/${taskId}`, body);
      return { ...result, row_version_check: nstackEnforced ? 'nstack' : 'client_precheck' };
    },
  },
  'tasks state': {
    summary: 'Change task state (--state; optional --row-version refuses a stale version before writing)',
    mutation: true,
    async run(r, f, [id]) {
      const taskId = requireId(id, 'task');
      const state = text(f, 'state', { required: true });
      const rowVersion = positiveInt(f, 'row_version');
      // NStack's state route does not compare row_version for ordinary callers (last writer wins).
      if (rowVersion) await refuseStaleTask(r, f, taskId, rowVersion);
      const result = await r.write('POST', `${r.ws(f)}/tasks/${taskId}/state`, { state, ...(rowVersion ? { row_version: rowVersion } : {}) });
      return rowVersion ? { ...result, row_version_check: 'client_precheck' } : result;
    },
  },
  'tasks comment': {
    summary: 'Comment on a task',
    mutation: true,
    run(r, f, [id]) {
      const mentions = mentionsFlag(f);
      return r.write('POST', `${r.ws(f)}/tasks/${requireId(id, 'task')}/comments`, { body: text(f, 'body', { required: true }), ...(mentions ? { mentions } : {}) });
    },
  },
  'tasks comments': { summary: 'All comments on a task', run: (r, f, [id]) => r.readAll(`${r.ws(f)}/tasks/${requireId(id, 'task')}/comments`, { limit: 200 }, 'comments', { workspace: r.workspace(f) }) },
  'docs list': { summary: 'Documents in a channel', run: (r, f) => r.read(`${r.ws(f)}/channels/${r.channel(f)}/docs`, { archived: f.archived ? 'true' : undefined, limit: 200 }, { workspace: r.workspace(f) }) },
  'docs show': {
    summary: 'Document metadata, or --body for content and the captured edit base',
    async run(r, f, [id]) {
      const docId = requireId(id, 'document');
      const result = await r.read(`${r.ws(f)}/docs/${docId}${f.body ? '/body' : ''}`, {}, { workspace: r.workspace(f) });
      if (!f.body) return result;
      const v = result?.canonical_version;
      const capturedBase = v?.version_id && /^[0-9a-f]{64}$/i.test(v.body_sha256_hex ?? '') && v.row_version === result?.doc?.row_version
        ? { row_version: v.row_version, base_version_id: v.version_id, base_body_sha256_hex: v.body_sha256_hex } : null;
      const { body: _encoded, ...rest } = result ?? {};
      return { ...rest, content: decodeDocBody(result), captured_base: capturedBase };
    },
  },
  'docs create': {
    summary: 'Create a document (--title, --body)',
    mutation: true,
    async run(r, f) {
      const workspace = r.workspace(f);
      const channel = r.channel(f);
      const title = text(f, 'title', { required: true });
      const bytes = docContentBytes(text(f, 'body', { required: true }));
      if (r.ctx.signer === 'host-bridge') {
        return r.createContent(workspace, channel, 'document', title, DOC_MIME, bytes, { summary: text(f, 'summary') });
      }
      const uploaded = await r.upload(workspace, `${title.replace(/[^\w.-]+/g, '-').slice(0, 80) || 'document'}.document.json`, DOC_MIME, bytes);
      return r.write('POST', `${PG}/workspaces/${workspace}/channels/${channel}/docs`, {
        title, storage_object_id: uploaded.object_id,
        ...(text(f, 'summary') !== undefined ? { summary: text(f, 'summary') } : {}),
      });
    },
  },
  'docs update': {
    summary: 'Update a document from its captured base (--row-version --base-version-id --base-body-sha256-hex)',
    mutation: true,
    async run(r, f, [id]) {
      const workspace = r.workspace(f);
      const docId = requireId(id, 'document');
      const rowVersion = positiveInt(f, 'row_version', { required: true });
      const body = text(f, 'body');
      const request = { row_version: rowVersion };
      if (text(f, 'title')) request.title = text(f, 'title');
      if (text(f, 'summary') !== undefined) request.summary = text(f, 'summary');
      if (body !== undefined) {
        const baseVersionId = text(f, 'base_version_id', { required: true });
        const baseHash = text(f, 'base_body_sha256_hex', { required: true });
        if (!/^[0-9a-f]{64}$/i.test(baseHash)) throw remoteError('invalid_argument', '--base-body-sha256-hex must be 64 hex characters');
        Object.assign(request, { base_version_id: baseVersionId, base_body_sha256_hex: baseHash });
      }
      if (Object.keys(request).length === 1) throw remoteError('invalid_argument', 'nothing to update');
      if (r.ctx.signer === 'host-bridge') {
        // The host binds the upload and lease to the verified document. Never request raw storage signatures.
        return r.ctx.updateDoc({ workspace_id: workspace, doc_id: docId, ...request, ...(body !== undefined ? { body } : {}) });
      }
      if (body !== undefined) {
        const uploaded = await r.upload(workspace, `${docId}.document.json`, DOC_MIME, docContentBytes(body));
        request.storage_object_id = uploaded.object_id;
      }
      request.lease_token = await r.acquireDocLease(workspace, docId);
      return r.write('PATCH', `${PG}/workspaces/${workspace}/docs/${docId}`, request);
    },
  },
  'docs comment': {
    summary: 'Comment on a document (--body, --parent)',
    mutation: true,
    run(r, f, [id]) {
      const parent = text(f, 'parent');
      const mentions = mentionsFlag(f);
      return r.write('POST', `${r.ws(f)}/docs/${requireId(id, 'document')}/comments`, {
        body: text(f, 'body', { required: true }),
        ...(parent ? { parent_comment_id: requireId(parent, 'parent') } : {}),
        ...(mentions ? { mentions } : {}),
      });
    },
  },
  'docs comments': { summary: 'All comments on a document', run: (r, f, [id]) => r.readAll(`${r.ws(f)}/docs/${requireId(id, 'document')}/comments`, { limit: 200 }, 'comments', { workspace: r.workspace(f) }) },
  'files list': { summary: 'Files in a channel', run: (r, f) => r.read(`${r.ws(f)}/channels/${r.channel(f)}/files`, { archived: f.archived ? 'true' : undefined, limit: 200 }, { workspace: r.workspace(f) }) },
  'files show': { summary: 'File metadata', run: (r, f, [id]) => r.read(`${r.ws(f)}/files/${requireId(id, 'file')}`, {}, { workspace: r.workspace(f) }) },
  'artefacts create': {
    summary: 'Create a self-contained HTML artefact (--path, --title)',
    mutation: true,
    async run(r, f) {
      const workspace = r.workspace(f);
      const channel = r.channel(f);
      const path = text(f, 'path', { required: true });
      const title = text(f, 'title') ?? basename(path);
      if ((text(f, 'type') ?? 'html') !== 'html' || title.length > 200) {
        throw remoteError('invalid_argument', 'Expected HTML and a title of at most 200 characters');
      }
      const info = await stat(path);
      if (!info.isFile() || info.size > 4 * 1024 * 1024) {
        throw remoteError('invalid_argument', 'Expected a regular HTML file of at most 4 MiB');
      }
      const bytes = await readFile(path);
      if (!bytes.length || bytes.includes(0) || !Buffer.from(bytes.toString('utf8')).equals(bytes)) {
        throw remoteError('invalid_argument', 'Expected non-empty UTF-8 HTML');
      }
      if (r.ctx.signer === 'host-bridge') {
        return r.createContent(workspace, channel, 'html', title, 'text/html', bytes);
      }
      const uploaded = await r.upload(workspace, 'index.html', 'text/html', bytes);
      return r.write('POST', `${PG}/workspaces/${workspace}/channels/${channel}/files`, {
        storage_object_id: uploaded.object_id, display_name: title,
        metadata: { html_artifact: true, artefact: { schema_version: 1, type: 'html', format_version: 1, editor_id: 'builtin.html' } },
      });
    },
  },
  'files upload': {
    summary: 'Upload a local file to a channel (--path, --name, --content-type)',
    mutation: true,
    async run(r, f) {
      const path = text(f, 'path', { required: true });
      const info = await stat(path);
      if (!info.isFile()) throw remoteError('invalid_argument', '--path must be a regular file');
      if (info.size > MAX_UPLOAD_BYTES) throw remoteError('file_too_large', `uploads are limited to ${MAX_UPLOAD_BYTES} bytes`);
      const workspace = r.workspace(f);
      const channel = r.channel(f);
      const name = text(f, 'name') ?? basename(path);
      const folder = text(f, 'folder');
      if (r.ctx.signer === 'host-bridge') {
        return r.createContent(workspace, channel, 'file', name, text(f, 'content_type') ?? 'application/octet-stream',
          await readFile(path), { description: text(f, 'description'), folder_id: folder ? requireId(folder, 'folder') : undefined });
      }
      const uploaded = await r.upload(workspace, name, text(f, 'content_type') ?? 'application/octet-stream', await readFile(path));
      return r.write('POST', `${PG}/workspaces/${workspace}/channels/${channel}/files`, {
        storage_object_id: uploaded.object_id, display_name: name,
        ...(text(f, 'description') !== undefined ? { description: text(f, 'description') } : {}),
        ...(folder ? { folder_id: requireId(folder, 'folder') } : {}),
      });
    },
  },
  'attachment download': {
    summary: 'Download a verified message attachment to a new path (--message, --out)',
    async run(r, f, [id]) {
      const workspaceId = r.workspace(f);
      if (r.ctx.signer === 'host-bridge' && workspaceId !== r.ctx.workspace) {
        throw remoteError('workspace_denied', 'Attachment workspace differs from the host job');
      }
      const messageId = requireId(text(f, 'message', { required: true }), 'message');
      const storageObjectId = requireId(id, 'storage-object');
      const outPath = text(f, 'out', { required: true });
      // Membership must come from a fresh signed read, never the local cache.
      const source = await r.http.request('GET', `${r.ws(f)}/messages/${messageId}`);
      const message = source?.message;
      const attachment = message?.id === messageId && message.workspace_id === workspaceId
        && Array.isArray(message.attachments) && message.attachments.find(item =>
          (item?.storage_object_id ?? item?.storageObjectId ?? item?.object_id) === storageObjectId);
      if (!attachment) throw remoteError('attachment_not_found', 'Object is not attached to the specified workspace message');
      const { response } = await r.http.request('GET', `/api/v4/storage/${storageObjectId}/content`, {
        raw: true, accept: '*/*', workspaceId,
        ...(r.ctx.signer === 'host-bridge' ? { sourceMessageId: messageId } : {}),
      });
      const bytes = Buffer.from(await response.arrayBuffer());
      const sha256 = createHash('sha256').update(bytes).digest('hex');
      if ((attachment.sha256_hex != null && String(attachment.sha256_hex).toLowerCase() !== sha256)
          || (attachment.size_bytes != null && attachment.size_bytes !== bytes.length)) {
        throw remoteError('integrity_mismatch', 'Attachment hash or size mismatch');
      }
      await mkdir(dirname(outPath), { recursive: true, mode: 0o700 });
      await writeFile(outPath, bytes, { flag: 'wx', mode: 0o600 });
      return { workspaceId, messageId, storageObjectId, outPath, sizeBytes: bytes.length, sha256,
        contentType: response.headers.get('content-type') ?? 'application/octet-stream' };
    },
  },
  'files download': {
    summary: 'Download file bytes to a new path (--out); refuses to overwrite',
    async run(r, f, [id]) {
      const out = text(f, 'out', { required: true });
      const fileId = requireId(id, 'file');
      const { response } = await r.http.request('GET', `${r.ws(f)}/files/${fileId}/object`, { raw: true, accept: 'application/json, */*' });
      let bytes;
      let expected = null;
      if ((response.headers.get('content-type') ?? '').includes('application/json')) {
        const payload = await response.json();
        if (payload?.object?.encoding !== 'base64') throw remoteError('invalid_response', 'file object response had no base64 content');
        bytes = Buffer.from(payload.object.base64_data, 'base64');
        expected = payload.object.sha256_hex ?? null;
      } else {
        bytes = Buffer.from(await response.arrayBuffer());
      }
      const actual = createHash('sha256').update(bytes).digest('hex');
      if (expected && expected !== actual) throw remoteError('integrity_mismatch', 'downloaded bytes do not match the recorded sha256');
      const handle = await open(out, 'wx'); // wx: never overwrite an existing path
      try {
        await handle.writeFile(bytes);
      } finally {
        await handle.close();
      }
      return { file_id: fileId, out, size_bytes: bytes.byteLength, sha256_hex: actual, verified: Boolean(expected) };
    },
  },
  'approvals list': { summary: 'Approvals visible in the workspace', run: (r, f) => r.read(`${r.ws(f)}/approvals`, { limit: 200 }, { workspace: r.workspace(f) }) },
  'search': {
    summary: 'Search NStack (--q, optional --scope with --mode subtree|outside_subtree, --limit 1-5); local store offline',
    async run(r, f, positionals) {
      const q = text(f, 'q') ?? positionals.join(' ');
      if (q.trim().length < 2) throw remoteError('invalid_argument', 'search text needs at least two characters', { field: 'q' });
      // Tower's search contract: q, scope_id, mode (workspace|subtree|outside_subtree), limit 1-5 (default 5).
      const limit = positiveInt(f, 'limit');
      if (limit !== undefined && limit > SEARCH_MAX_LIMIT) throw remoteError('invalid_argument', `--limit must be 1-${SEARCH_MAX_LIMIT} (NStack search limit)`, { field: 'limit' });
      const scope = text(f, 'scope');
      try {
        return await r.http.request('GET', `${r.ws(f)}/search`, { query: { q, scope_id: scope ? requireId(scope, 'scope') : undefined, mode: text(f, 'mode'), limit } });
      } catch (error) {
        if (!error.offline || !r.store) throw error;
        return { results: await r.store.search(q), offline: true, stale: true, source: 'local' };
      }
    },
  },
  'sync': {
    summary: 'Incrementally sync the workspace into the local store (--max-pages, --repair)',
    run(r, f) {
      if (!r.store) throw remoteError('store_required', 'sync requires a local store');
      return syncWorkspace({ http: r.http, store: r.store, workspace: r.workspace(f), maxPages: positiveInt(f, 'max_pages') ?? 50, repair: Boolean(f.repair) });
    },
  },
  'sync status': {
    summary: 'Local sync freshness for the workspace',
    offline: true,
    run(r, f) {
      if (!r.store) throw remoteError('store_required', 'sync status requires a local store');
      return syncStatus(r.store, r.workspace(f), r.http.origin);
    },
  },
};

async function chatSend(r, f, reply) {
  const workspace = r.workspace(f);
  const channel = r.channel(f);
  const thread = r.thread(f, { optional: !reply });
  const body = text(f, 'body', { required: true });
  if (!body.trim()) throw remoteError('invalid_argument', '--body must not be empty');
  const mentions = mentionsFlag(f);
  const signature = await buildMessageSignature({ signEvent: r.ctx.signEvent, npub: r.npub, pubkeyHex: r.pubkeyHex, body, workspaceId: workspace, channelId: channel, threadId: thread, mentions, now: r.now });
  return r.write('POST', `${PG}/workspaces/${workspace}/channels/${channel}/messages`, {
    body,
    ...(mentions?.length ? { mentions } : {}),
    message_signature: signature,
    ...(thread ? { thread_id: thread } : { create_thread: true }),
    client_request_id: text(f, 'client_request_id') ?? crypto.randomUUID(),
  });
}

/** Self-description for `commands --json`. */
export function remoteCommands() {
  const base = Object.entries(OPERATIONS).map(([name, op]) => ({ name, summary: op.summary, mutation: Boolean(op.mutation), requires_network: !op.offline }));
  const routines = ROUTINE_SUBCOMMANDS.map(([name, summary]) => ({
    name,
    summary,
    mutation: ['routines create', 'routines edit', 'routines propose', 'routines step-data set'].includes(name),
    requires_network: !['routines validate'].includes(name),
  }));
  return [...base, ...routines];
}

function resolve(positionals) {
  for (const width of [2, 1]) {
    const name = positionals.slice(0, width).join(' ');
    if (OPERATIONS[name]) return { name, rest: positionals.slice(width) };
  }
  return null;
}

/**
 * Run one NStack operation. `args` is CLI argv (e.g. ['tasks','list','--channel',id]).
 * Context: { npub, backend, workspace, scope, channel, thread, signEvent, store, appNpub?, fetch?, now? }.
 * Always resolves to JSON: the NStack payload, or { ok:false, error:{ code, message, status? } }.
 */
export async function remote(args, ctx) {
  try {
    const { positionals, flags } = parseArgs(Array.isArray(args) ? args : []);
    if (positionals[0] === 'commands') return { ok: true, commands: remoteCommands() };
    if (positionals[0] === 'routines' || positionals[0] === 'routine') {
      return await runRoutinesCommand(args, { remoteCtx: ctx, fetchImpl: ctx?.fetch ?? globalThis.fetch });
    }
    const found = resolve(positionals);
    if (!found) throw remoteError('unknown_command', `unsupported command: ${positionals.join(' ') || '(none)'}`);
    // Legacy positional routing must not silently read the session default.
    if (found.rest.length && ['channel show', 'thread read', 'thread show'].includes(found.name)) {
      const field = positionals[0];
      const id = requireId(found.rest[0], field);
      if (flags[field] !== undefined && requireId(flags[field], field) !== id) {
        throw remoteError('invalid_argument', `Conflicting ${field} IDs`);
      }
      flags[field] = id;
    }
    const r = new Remote(ctx);
    const result = await OPERATIONS[found.name].run(r, flags, found.rest);
    if (found.name === 'sync' && result?.status !== 'current') {
      // A sync that did not reach `current` failed; downloaded rows are kept, but it is not ok.
      const code = result?.code ?? result?.status ?? 'sync_failed';
      return { ok: false, command: found.name, ...result, error: { code, message: result?.message ?? `sync ended with status ${result?.status}`, sync_status: result?.status, ...(result?.hint ? { hint: result.hint } : {}) } };
    }
    return { ok: true, command: found.name, ...(result && typeof result === 'object' && !Array.isArray(result) ? result : { result }) };
  } catch (error) {
    return {
      ok: false,
      error: {
        code: error.code ?? 'internal_error',
        message: error.message,
        ...(error.status ? { status: error.status } : {}),
        ...(error.field ? { field: error.field } : {}),
        ...(error.errors ? { errors: error.errors } : {}),
        ...(error.reset ? { reset: error.reset } : {}),
        ...(error.conflict ? { conflict: true } : {}),
        ...(error.details ? { details: error.details } : {}),
        ...(error.offline ? { offline: true, hint: 'Mutations require connectivity to NStack.' } : {}),
      },
    };
  }
}
