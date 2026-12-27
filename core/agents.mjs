import { current, propose, readConfig, validateSpec } from './agent-proposals.mjs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { resolveRoutineClient } from './routines.mjs';
import { normalizeUuid, ROUTINES_SUPPORTED_STORAGE } from './routines-plan.mjs';

const active = row => !row.is_archived && !row.access_removed && !['deleted', 'archived'].includes(row.record_state)
  && !row.archived && !row.archived_at && !row.deleted_at && !row.revoked_at;
function check(value, message) {
  if (!value) throw new Error(message);
}

function only(rows, label) {
  check(rows.length === 1, 'Expected one current ' + label);
  return rows[0];
}

async function list(client, path, key) {
  const rows = [];
  let cursor;
  for (let page = 0; page < 100; page++) {
    const data = await client.request('GET', path, { query: { limit: 200, ...(cursor && { cursor }) } });
    check(Array.isArray(data[key]) && !data.partial && data.complete !== false, 'Incomplete ' + key);
    rows.push(...data[key].filter(active));
    cursor = data.next_cursor;
    if (!cursor && !data.has_more) return rows;
    check(cursor, 'Missing cursor');
  }
  throw new Error('Incomplete ' + key);
}

async function assignment(c, root, members, owner, caller) {
  const matches = row => {
    const meta = row.metadata?.chief_of_staff;
    return active(row) && row.workspace_id === c.workspaceId && meta?.kind === 'assignment'
      && meta.schema_version === 1 && meta.workspace_id === c.workspaceId && meta.app_npub === c.appNpub;
  };
  const scopes = (await list(c, root + '/scopes', 'scopes')).filter(s => s.kind !== 'dm');
  const channels = [];
  for (let i = 0; i < scopes.length; i += 4) {
    const pages = await Promise.all(scopes.slice(i, i + 4).map(s =>
      list(c, root + '/scopes/' + normalizeUuid(s.id, 'scope') + '/channels', 'channels')));
    channels.push(...pages.flat());
  }
  const channel = only(channels.filter(x => matches(x) && x.kind === 'channel'
    && x.metadata.system_key === 'ambulando.chief_of_staff'), 'Chief of Staff channel');
  const files = await list(c, root + '/channels/' + normalizeUuid(channel.id, 'channel') + '/files', 'files');
  const candidate = only(files.filter(matches), 'Chief of Staff File');
  const path = root + '/files/' + normalizeUuid(candidate.id, 'file');
  const { file } = await c.request('GET', path);
  const version = normalizeUuid(file.current_version_id, 'version');
  const storage = file.object?.storage_object;
  check(file.content_type?.split(';')[0] === 'application/vnd.ambulando.chief-of-staff-assignment+json'
    && matches(file) && file.id === candidate.id && file.channel_id === channel.id
    && file.current_version_id === candidate.current_version_id && storage?.is_public === false
    && Number(storage.size_bytes) <= 4194304, 'Invalid or stale assignment File');
  const raw = await c.request('GET', path + '/versions/' + version + '/object', { rawText: true });
  check(Buffer.byteLength(raw) === Number(storage.size_bytes)
    && createHash('sha256').update(raw).digest('hex') === storage.sha256_hex, 'Assignment digest mismatch');
  const envelope = JSON.parse(raw);
  const p = envelope.payload;
  const manager = id => only(members.filter(m => m.actor.actor_id === id
    && (id === owner.actor_id || m.authority?.can_manage_workspace === true)), 'assignment manager').actor;
  if (channel.created_by_actor_id) manager(channel.created_by_actor_id);
  manager(file.created_by_actor_id);
  const writer = manager(file.current_version?.created_by_actor_id ?? file.updated_by_actor_id ?? file.created_by_actor_id);
  check(envelope.envelope_version === 1 && envelope.encryption?.mode === 'none'
    && p?.schema === 'ambulando.chief_of_staff.assignment' && p.schema_version === 1
    && Number.isSafeInteger(p.assignment_revision) && p.assignment_revision > 0
    && p.updated_by_actor_id === writer.actor_id && p.updated_by_npub === writer.npub
    && p.workspace_id === c.workspaceId && p.workspace_owner_npub === owner.npub && p.app_npub === c.appNpub
    && p.assigned_actor_id === caller.actor_id && p.assigned_npub === caller.npub,
  'Caller is not the current Chief of Staff');
  return async () => {
    const latest = (await c.request('GET', path)).file;
    check(matches(latest) && latest.current_version_id === version && latest.channel_id === channel.id,
      'Chief of Staff assignment changed');
  };
}

async function machineRows(c) {
  const rows = [];
  let after;
  for (let page = 0; page < 50; page++) {
    const result = await c.request('POST', `${c.base}/tables/agent_machines/query`, {
      body: { limit: 200, ...(after && { after }) },
    });
    const batch = result?.rows ?? result?.items;
    check(Array.isArray(batch), 'Invalid machine page');
    rows.push(...batch.filter(row => row && row.deleted_at == null));
    after = result.next_cursor ?? result.after;
    if (!after && !result.has_more) return rows;
    check(after && batch.length, 'Incomplete machine list');
  }
  throw new Error('Incomplete machine list');
}

async function machines(c, owner) {
  const latest = new Map();
  for (const row of await machineRows(c)) {
    if (row.owner_id !== owner || row.created_by_actor_id !== owner) continue;
    check(active(row) && row.workspace_id === c.workspaceId && row.created_at && normalizeUuid(row.id, 'row'), 'Invalid machine scope');
    const previous = latest.get(row.binding_id);
    if (!previous || row.created_at > previous.created_at
      || (row.created_at === previous.created_at && row.id > previous.id)) latest.set(row.binding_id, row);
  }
  return [...latest.values()].map(row => {
    const p = row.payload;
    check(p?.schema === 'ambulando.agent-machine.v1' && p.binding_id === normalizeUuid(row.binding_id, 'binding')
      && Object.keys(p).length === 6 && typeof p.offered === 'boolean'
      && typeof p.label === 'string' && p.label.trim() === p.label && p.label.length > 0 && p.label.length <= 80
      && typeof p.models_reported_at === 'string' && p.models_reported_at.length <= 40
      && Array.isArray(p.model_ids) && p.model_ids.length <= 256 && new Set(p.model_ids).size === p.model_ids.length
      && p.model_ids.every(id => typeof id === 'string' && /^[a-zA-Z0-9][\w.:/@+-]{0,127}$/.test(id)), 'Invalid machine offer');
    return p;
  });
}

export async function agents(c, options) {
  const root = '/api/v4/flightdeck-pg/workspaces/' + c.workspaceId;

  const state = await c.request('GET', root + '/encryption/state');
  check(state.workspace_id === c.workspaceId && state.mode === 'standard'
    && state.identity.workspace_id === c.workspaceId && state.identity.app_npub === c.appNpub, 'Invalid workspace');
  const discovery = await c.request('GET', c.base + '/capabilities', { appData: false });
  const version = String(discovery.storage_manifest_version);
  const digest = ROUTINES_SUPPORTED_STORAGE[version];
  check(['7', '8', '9', '11', '12'].includes(version) && discovery.storage_manifest_sha256 === digest,
    'Unsupported Agents storage profile');
  check(!options || ['9', '11', '12'].includes(version),
    `Workspace upgrade required. Agents create, revise and status require manifest v9, v11 or v12 (currently v${version}). Machines remain available.`);
  c.manifestVersion = version;
  const caps = await c.request('GET', c.base + '/capabilities');
  const required = options ? ['agent_remote_events', 'agent_machines'] : ['agent_machines'];
  check(caps.contract === 'app-data-v5' && caps.app_slug === 'ambulando' && caps.ready === true
    && caps.manifest_sha256 === digest && caps.storage_manifest_sha256 === digest
    && String(caps.storage_manifest_version) === version && String(caps.manifest_version) === version
    && caps.read_profile?.verified === true && String(caps.read_profile.version) === version
    && caps.read_profile.selection === 'x-nstack-app-data-manifest-version'
    && Array.isArray(caps.tables) && required.every(name => caps.tables.some(t => t.name === name
      && t.binding?.verified === true && t.binding.state === 'active')), 'Verified Agents profile required');
  const members = (await list(c, root + '/members', 'members')).filter(m => active(m.membership)
    && m.membership.workspace_id === c.workspaceId && m.actor.actor_id === m.membership.actor_id);
  const actor = npub => only(members.filter(m => npub && m.actor.npub === npub), 'workspace member').actor;
  const owner = actor(state.identity.workspace_owner_npub);
  const caller = actor(c.agentNpub);
  const delegated = owner.actor_id !== caller.actor_id;
  if (!options) return { machines: await machines(c, owner.actor_id) };
  const agent_id = normalizeUuid(options.agent, 'agent');
  if (options.command === 'status') return current(c, owner.actor_id, agent_id);
  check(delegated, 'Chief of Staff required');
  const event = normalizeUuid(options.event, 'event');
  const revise = options.command === 'revise';
  const previous_id = revise ? normalizeUuid(options.previous, 'previous') : '';
  const revision_no = revise ? Number(options.revision) : 1;
  check(!revise || (Number.isSafeInteger(revision_no) && revision_no > 1), 'Invalid revision');
  const { spec } = options;
  validateSpec(spec);
  const recheck = await assignment(c, root, members, owner, caller);
  const offer = only((await machines(c, owner.actor_id)).filter(m => m.binding_id === spec.machine_binding_id), 'machine');
  check(offer.offered, 'Machine has not opted in');
  // Mac RemoteReview reserves this nonempty v9 wire value for the harness default.
  const bare = ['codex', 'claude_code'].includes(spec.harness) && spec.model_id === 'default';
  check(offer.model_ids.includes(bare ? spec.harness : spec.harness + '/' + spec.model_id), 'Model unavailable');
  await recheck();
  return propose(c, caller.actor_id, event, { owner_id: owner.actor_id, agent_id, previous_id,
    revision_no, action: 'propose', reason: '', spec });
}

export async function runAgents(args, env, root) {
  const command = args[1];
  const write = command === 'create' || command === 'revise';
  const string = { type: 'string' };
  const { values } = parseArgs({ args: args.slice(2), options: {
    json: { type: 'boolean' }, ...(command !== 'machines' && { agent: string }),
    ...(write && { event: string, config: string }),
    ...(command === 'revise' && { previous: string, revision: string }),
  } });
  if (write) values.spec = readConfig(values.config);
  const context = JSON.parse(execFileSync('bun', [root + '/cli/ambulando.js', 'flightdeck', 'context', '--json'],
    { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
  const { workspaceId, sourceAppNpub, backendBaseUrl } = context.workspace ?? {};
  check(context.ok && workspaceId && sourceAppNpub && backendBaseUrl, 'Current workspace required');
  const client = await resolveRoutineClient({ env, flags: {
    workspace: workspaceId, app_npub: sourceAppNpub, backend: backendBaseUrl,
  } });
  return agents(client, command === 'machines' ? null : { command, ...values });
}
