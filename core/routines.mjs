// Ambulando Routines v6 CLI client and NStack App Data v5 transport.
// Supports:
//   - Offline validation & flow/input preview (`routines validate`, `routines preview`)
//   - Standalone Core signed NStack requests (enrolled identity or host signer)
//   - Managed Autopilot session requests through the capability broker (`core/managed.mjs`)
//
// Authority invariants:
//   - Verifies standard workspace encryption mode and manifest v6 digest before reads/writes.
//   - Preserves unknown `config_json` fields and extra triggers across edit round-trips.
//   - Fails closed on unsupported step/trigger kinds, cycles, broken references, and stale versions.
//   - Never writes `routine_decisions`, `routine_assignments`, or `/execution` assignments.
//   - Returns native references `@[<Name>](mention:routine:<uuid>)`.
import { readFile, writeFile } from 'node:fs/promises';
import {
  ROUTINES_APP_SLUG,
  ROUTINES_MANIFEST_DIGEST,
  ROUTINES_MANIFEST_VERSION,
  ROUTINES_REQUIRED_TABLES,
  ROUTINES_SUPPORTED_STORAGE,
  STEP_DATA_MAX_BYTES,
  RoutinePlanError,
  applyRoutineEdit,
  buildRoutineBatchOps,
  buildRoutinePlan,
  canonicalJson,
  isEditionPayload,
  normalizeUuid,
  parseRoutineEdition,
  previewRoutine,
  reconstructDraftFromRows,
  routineMention,
} from './routines-plan.mjs';
import { NIP98_KIND, npubToHex, remoteError, sha256Hex, signChecked } from './remote-nostr.mjs';
import { buildUrl, validateBackend } from './remote-http.mjs';
import { brokerCall, brokerContext, brokerIdentity, detectMode, MODES } from './managed.mjs';

const MAX_RESPONSE_BYTES = 16 * 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_APP_NPUB = 'npub1hd37reqgfcnz3pvzj4grknd2nkzc94p9ercmunrxx22razr2rfxsw6dns5';

export const ROUTINE_SUBCOMMANDS = Object.freeze([
  ['routines list', 'List channel or workspace routines with version state and native links'],
  ['routines show', 'Show one routine definition, latest version, unknown-field-preserving draft and preview'],
  ['routines validate', 'Validate a routine definition locally (no network required)'],
  ['routines preview', 'Preview execution waves, parallel branches, joins and resolved step inputs'],
  ['routines create', 'Create a routine (proposed by default, or --draft) and return its native reference'],
  ['routines edit', 'Edit an existing routine as the next version while preserving unknown fields and extra triggers'],
  ['routines propose', 'Create or promote a routine version into an immutable edition'],
  ['routines runs', 'Inspect routine run history, per-step results and errors'],
  ['routines step-data set', 'Save structured JSON data for the active Routine step (auto-resolves execution context)'],
  ['routines step-data get', 'Read saved structured JSON data for the active or upstream Routine step'],
]);

/** Parse CLI argv into positionals and snake_case flags. */
export function parseRoutineArgs(argv) {
  const positionals = [];
  const flags = {};
  const boolFlags = new Set(['json', 'draft', 'propose', 'help', 'h', 'all', 'history', 'no_data']);
  for (let i = 0; i < argv.length; i++) {
    const token = String(argv[i]);
    if (token === '-h') { flags.help = true; continue; }
    if (!token.startsWith('--')) {
      positionals.push(token);
      continue;
    }
    const eq = token.indexOf('=');
    const name = (eq > 0 ? token.slice(2, eq) : token.slice(2)).replace(/-/g, '_');
    if (eq > 0) {
      flags[name] = token.slice(eq + 1);
    } else if (boolFlags.has(name)) {
      flags[name] = true;
    } else if (i + 1 < argv.length && !String(argv[i + 1]).startsWith('--')) {
      flags[name] = String(argv[++i]);
    } else {
      flags[name] = true;
    }
  }
  return { positionals, flags };
}

function textFlag(flags, name, { required = false } = {}) {
  const value = flags[name];
  if (value === undefined || value === true) {
    if (required) throw new RoutinePlanError('invalid_argument', `--${name.replace(/_/g, '-')} is required`, { field: name });
    return undefined;
  }
  return String(value);
}

function jsonFlag(flags, name, kind = 'object') {
  const raw = textFlag(flags, name);
  if (raw === undefined) return undefined;
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new RoutinePlanError('invalid_argument', `--${name.replace(/_/g, '-')} must be valid JSON`, { field: name });
  }
  const ok = kind === 'array' ? Array.isArray(parsed) : (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed));
  if (!ok) throw new RoutinePlanError('invalid_argument', `--${name.replace(/_/g, '-')} must be a JSON ${kind}`, { field: name });
  return parsed;
}

function parseTimeString(value) {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(value ?? '').trim());
  if (!match) throw new RoutinePlanError('invalid_argument', '--time must be HH:MM (24-hour, e.g. 06:00)', { field: 'time' });
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

function parseWeekdays(value) {
  if (!value) return [1, 2, 3, 4, 5, 6, 7];
  const nums = String(value).split(',').map(s => Number(s.trim()));
  if (nums.some(n => !Number.isInteger(n) || n < 1 || n > 7)) {
    throw new RoutinePlanError('invalid_argument', '--weekdays must be comma-separated ISO weekdays 1..7 (Monday=1)', { field: 'weekdays' });
  }
  return [...new Set(nums)].sort((a, b) => a - b);
}

async function readStdinText() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8');
}

async function loadJsonInput(flags, { jsonFlagName = 'draft_json', optional = false } = {}) {
  const filePath = textFlag(flags, 'file');
  const inlineRaw = textFlag(flags, jsonFlagName) ?? textFlag(flags, 'json_input');
  if (filePath && inlineRaw) {
    throw new RoutinePlanError('invalid_argument', `pass only one of --file or --${jsonFlagName.replace(/_/g, '-')}`);
  }
  let raw = null;
  if (filePath) {
    raw = filePath === '-' ? await readStdinText() : await readFile(filePath, 'utf8');
  } else if (inlineRaw) {
    raw = inlineRaw;
  } else {
    if (optional) return null;
    return null;
  }
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new RoutinePlanError('invalid_definition', 'routine JSON must be an object');
    }
    return parsed;
  } catch (error) {
    if (error instanceof RoutinePlanError) throw error;
    throw new RoutinePlanError('invalid_definition', `invalid JSON input: ${error.message}`);
  }
}

function buildDraftFromConvenienceFlags(flags, defaultAgent) {
  const name = textFlag(flags, 'name', { required: true });
  const summary = textFlag(flags, 'summary') ?? textFlag(flags, 'description') ?? name;
  const device = textFlag(flags, 'device', { required: true });
  const prompt = textFlag(flags, 'prompt', { required: true });
  const agent = textFlag(flags, 'agent') ?? defaultAgent;
  const stepKey = textFlag(flags, 'step_key') ?? 'step_1';
  const stepTitle = textFlag(flags, 'step_title') ?? name;
  const draft = {
    name,
    summary,
    device,
    inputs: jsonFlag(flags, 'inputs_json', 'array') ?? [],
    outputs: jsonFlag(flags, 'outputs_json', 'object') ?? {},
    steps: [{
      step_key: stepKey,
      title: stepTitle,
      kind: 'agent',
      agent,
      prompt,
      depends_on: [],
      permissions: [],
      inputs: {},
    }],
  };
  const timeRaw = textFlag(flags, 'time');
  const tzRaw = textFlag(flags, 'timezone');
  if (timeRaw || tzRaw) {
    const { hour, minute } = timeRaw ? parseTimeString(timeRaw) : { hour: 6, minute: 0 };
    const timezone = tzRaw ?? Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC';
    const weekdays = parseWeekdays(textFlag(flags, 'weekdays'));
    const missed = textFlag(flags, 'missed') ?? 'catch_up_once';
    const runs = textFlag(flags, 'runs') ? Number(textFlag(flags, 'runs')) : 1;
    draft.schedule = { timezone, weekdays, hour, minute, missed, runs };
  }
  return draft;
}

function buildPatchFromConvenienceFlags(flags, existingPlan) {
  const patch = {};
  if (textFlag(flags, 'name')) patch.name = textFlag(flags, 'name');
  if (textFlag(flags, 'summary')) patch.summary = textFlag(flags, 'summary');
  if (textFlag(flags, 'description') && !patch.summary) patch.summary = textFlag(flags, 'description');
  if (textFlag(flags, 'device')) patch.device = textFlag(flags, 'device');

  const timeRaw = textFlag(flags, 'time');
  const tzRaw = textFlag(flags, 'timezone');
  const weekdaysRaw = textFlag(flags, 'weekdays');
  const missedRaw = textFlag(flags, 'missed');
  const runsRaw = textFlag(flags, 'runs');
  if (timeRaw || tzRaw || weekdaysRaw || missedRaw || runsRaw) {
    const cur = existingPlan.schedule ?? {
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'UTC',
      weekdays: [1, 2, 3, 4, 5, 6, 7],
      hour: 6,
      minute: 0,
      missed: 'catch_up_once',
      runs: 1,
    };
    const { hour, minute } = timeRaw ? parseTimeString(timeRaw) : { hour: cur.hour, minute: cur.minute };
    patch.schedule = {
      timezone: tzRaw ?? cur.timezone,
      weekdays: weekdaysRaw ? parseWeekdays(weekdaysRaw) : cur.weekdays,
      hour,
      minute,
      missed: missedRaw ?? cur.missed,
      runs: runsRaw ? Number(runsRaw) : cur.runs,
    };
  }

  const promptRaw = textFlag(flags, 'prompt');
  const agentRaw = textFlag(flags, 'agent');
  const stepTitleRaw = textFlag(flags, 'step_title');
  if (promptRaw || agentRaw || stepTitleRaw) {
    const targetKey = textFlag(flags, 'step_key') ?? (existingPlan.steps.length === 1 ? existingPlan.steps[0].key : null);
    if (!targetKey) {
      throw new RoutinePlanError('invalid_argument', '--step-key is required when editing prompt/agent on a multi-step routine');
    }
    if (!existingPlan.steps.some(s => s.key === targetKey)) {
      throw new RoutinePlanError('invalid_argument', `step "${targetKey}" not found in routine`);
    }
    patch.steps = existingPlan.steps.map(s => (s.key === targetKey ? {
      step_key: s.key,
      title: stepTitleRaw ?? s.title,
      kind: s.kind,
      agent: agentRaw ?? s.agent,
      prompt: promptRaw ?? s.prompt,
      depends_on: s.dependencies,
      permissions: s.permissions,
      inputs: s.inputs,
      provider: s.provider,
      action: s.action,
      function_source: s.functionSource,
    } : {
      step_key: s.key,
      title: s.title,
      kind: s.kind,
      agent: s.agent,
      prompt: s.prompt,
      depends_on: s.dependencies,
      permissions: s.permissions,
      inputs: s.inputs,
      provider: s.provider,
      action: s.action,
      function_source: s.functionSource,
    }));
  }
  return patch;
}

/** Verify NStack App Data v5 profile capabilities match pinned Ambulando Routines manifest v6 (storage 6–9, 11 and 12). */
export function verifyRoutinesProfile(profile) {
  if (!profile || typeof profile !== 'object') {
    throw new RoutinePlanError('profile_unavailable', 'App Data capabilities response is missing');
  }
  const read = profile.read_profile;
  const features = Array.isArray(profile.features) ? profile.features : [];
  const tables = Array.isArray(profile.tables) ? profile.tables : [];
  const storageVersion = String(profile.storage_manifest_version ?? '');
  const expectedStorageDigest = ROUTINES_SUPPORTED_STORAGE[storageVersion];
  const okHeader = profile.contract === 'app-data-v5'
    && profile.app_slug === ROUTINES_APP_SLUG
    && profile.ready === true
    && String(profile.manifest_version) === ROUTINES_MANIFEST_VERSION
    && typeof expectedStorageDigest === "string"
    && profile.manifest_sha256 === ROUTINES_MANIFEST_DIGEST
    && profile.storage_manifest_sha256 === expectedStorageDigest
    && read?.verified === true
    && String(read?.version) === ROUTINES_MANIFEST_VERSION
    && read?.selection === 'x-nstack-app-data-manifest-version'
    && features.includes('atomic_batch');
  if (!okHeader) {
    throw new RoutinePlanError('profile_unavailable', 'NStack workspace does not expose verified Ambulando Routines manifest v6');
  }
  for (const name of ROUTINES_REQUIRED_TABLES) {
    const entries = tables.filter(t => t?.name === name);
    if (entries.length !== 1 || entries[0]?.binding?.verified !== true || entries[0]?.binding?.state !== 'active') {
      throw new RoutinePlanError('profile_unavailable', `Routines table "${name}" binding is missing or inactive`);
    }
  }
}

async function readBoundedText(response, limit = MAX_RESPONSE_BYTES) {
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

/**
 * Signed NStack App Data v5 client supporting either:
 *   - Standalone Core (`signEvent` + `npub` + `backend`)
 *   - Managed Autopilot capability broker (`brokerCtx`)
 */
export class RoutineNStackClient {
  constructor({ origin, workspaceId, appNpub, agentNpub = null, authorize, fetchImpl = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS }) {
    this.origin = validateBackend(origin);
    this.workspaceId = normalizeUuid(workspaceId, 'workspace');
    this.appNpub = appNpub ?? DEFAULT_APP_NPUB;
    this.agentNpub = agentNpub;
    this.authorize = authorize;
    this.fetch = fetchImpl;
    this.timeoutMs = timeoutMs;
    this.base = `/api/v5/workspaces/${this.workspaceId}/apps/${this.appNpub}`;
  }

  async request(method, path, { query, body, appData = true, rawText = false } = {}) {
    const url = buildUrl(this.origin, path, query);
    const bodyText = body === undefined
      ? (['POST', 'PUT', 'PATCH'].includes(method) ? '' : undefined)
      : (typeof body === 'string' ? body : canonicalJson(body));
    const authorization = await this.authorize({ url, method, bodyText });
    const headers = {
      accept: 'application/json',
      authorization,
      'x-flightdeck-pg-app-npub': this.appNpub,
    };
    if (appData && path.startsWith('/api/v5/')) {
      headers['x-nstack-app-data-manifest-version'] = this.manifestVersion ?? ROUTINES_MANIFEST_VERSION;
    }
    if (bodyText !== undefined && bodyText !== '') {
      headers['content-type'] = 'application/json';
    }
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
    const raw = await readBoundedText(response);
    if (response.ok && rawText) return raw;
    let payload = null;
    try {
      payload = raw ? JSON.parse(raw) : null;
    } catch {
      if (response.ok) throw remoteError('invalid_response', 'NStack returned non-JSON content', { status: response.status, url });
    }
    if (!response.ok) {
      const code = typeof payload?.code === 'string'
        ? payload.code
        : (typeof payload?.error === 'string' && /^[a-z0-9_]{1,128}$/.test(payload.error) ? payload.error : `http_${response.status}`);
      const details = payload && typeof payload === 'object' && !Array.isArray(payload)
        ? Object.fromEntries(Object.entries(payload).filter(([k]) => ['current_revision', 'attempt_state'].includes(k)))
        : {};
      throw remoteError(code, typeof payload?.message === 'string' ? payload.message : (typeof payload?.error === 'string' ? payload.error : `NStack request failed (${response.status})`), {
        status: response.status,
        url,
        ...(response.status === 409 ? { conflict: true } : {}),
        ...(Object.keys(details).length ? { details } : {}),
      });
    }
    return payload;
  }

  async verifyEnvironment() {
    const protection = await this.request('GET', `/api/v4/flightdeck-pg/workspaces/${this.workspaceId}/encryption/state`, { appData: false });
    if (protection?.workspace_id !== this.workspaceId || protection?.mode !== 'standard') {
      throw new RoutinePlanError('unsupported_authority', 'Routines require a standard (non-E1) workspace');
    }
    const caps = await this.request('GET', `${this.base}/capabilities`);
    verifyRoutinesProfile(caps);
  }

  async queryAll(table, { where = [], order = [], limit = 200, maxPages = 50 } = {}) {
    const rows = [];
    let after = undefined;
    for (let page = 0; page < maxPages; page++) {
      const res = await this.request('POST', `${this.base}/tables/${table}/query`, {
        body: {
          limit,
          ...(where.length ? { where } : {}),
          ...(order.length ? { order } : {}),
          ...(after ? { after } : {}),
        },
      });
      const batch = Array.isArray(res?.rows) ? res.rows : (Array.isArray(res?.items) ? res.items : []);
      for (const row of batch) {
        if (row && row.deleted_at == null) rows.push(row);
      }
      after = res?.next_cursor ?? res?.after ?? null;
      if (!after || !batch.length) break;
    }
    return rows;
  }

  async getRow(table, key) {
    const res = await this.request('GET', `${this.base}/tables/${table}/rows/${normalizeUuid(key, 'key')}`);
    return res?.row ?? res;
  }

  /** Read-only execution ledger page for one channel (`channel.read`); never admits or assigns. */
  async executionHistory(channelId, { limit = 20, cursor = null } = {}) {
    const body = { action: 'history', channel_id: normalizeUuid(channelId, 'channel'), limit };
    if (cursor) body.cursor = normalizeUuid(cursor, 'cursor');
    const page = await this.request('POST', `${this.base}/execution/admission`, { body });
    if (!Array.isArray(page?.items)) throw new RoutinePlanError('invalid_history', 'execution history response has no items');
    for (const item of page.items) {
      const admission = item?.admission;
      if (admission?.workspace_id !== this.workspaceId || admission?.channel_id !== body.channel_id) {
        throw new RoutinePlanError('routine_scope_mismatch', 'execution history item is outside the requested channel');
      }
      if (item.result != null && sha256Hex(canonicalJson(item.result)) !== item.intent?.result_sha256) {
        throw new RoutinePlanError('invalid_history', 'execution result does not match its signed completion digest');
      }
    }
    return { items: page.items, next_cursor: page.next_cursor ?? null };
  }

  async commitBatch(clientMutationId, ops, channelId) {
    const res = await this.request('POST', `${this.base}/batch`, {
      body: { client_mutation_id: clientMutationId, ops },
    });
    if (res?.status !== 'committed' || res?.client_mutation_id !== clientMutationId || !Array.isArray(res?.results) || res.results.length !== ops.length) {
      throw new RoutinePlanError('write_unconfirmed', 'NStack batch commit response did not confirm all operations');
    }
    for (let i = 0; i < ops.length; i++) {
      const op = ops[i];
      const result = res.results[i];
      const row = result?.row;
      if (!row || row.workspace_id !== this.workspaceId || row.container_id !== channelId || row.id !== op.key || result.table !== op.table) {
        throw new RoutinePlanError('write_unconfirmed', `batch result ${i} (${op.table}/${op.key}) did not match submitted scope`);
      }
      const submitted = op.data ?? {};
      const echoed = Object.fromEntries(Object.keys(submitted).map(k => [k, row[k]]));
      if (canonicalJson(echoed) !== canonicalJson(submitted)) {
        throw new RoutinePlanError('write_unconfirmed', `batch result ${i} (${op.table}/${op.key}) returned modified fields`);
      }
    }
    return res;
  }
}

function checkHostRouting(remoteCtx, flagBackend, flagWorkspace, flagAppNpub) {
  if (remoteCtx.signer === 'host-bridge') {
    if (flagBackend !== undefined && remoteCtx.backend && validateBackend(flagBackend) !== validateBackend(remoteCtx.backend)) {
      throw new RoutinePlanError('scope_violation', '--backend does not match the active host bridge origin', { field: 'backend' });
    }
    if (flagWorkspace !== undefined && remoteCtx.workspace && normalizeUuid(flagWorkspace, 'workspace') !== normalizeUuid(remoteCtx.workspace, 'workspace')) {
      throw new RoutinePlanError('scope_violation', '--workspace does not match the active host bridge workspace', { field: 'workspace' });
    }
    if (flagAppNpub !== undefined && remoteCtx.appNpub && flagAppNpub.trim() !== remoteCtx.appNpub) {
      throw new RoutinePlanError('scope_violation', '--app-npub does not match the active host bridge app', { field: 'app_npub' });
    }
  }
}

/** Resolve transport for standalone Core OR managed Autopilot broker sessions. */
export async function resolveRoutineClient({ flags = {}, remoteCtx = null, env = process.env, args = [], fetchImpl = globalThis.fetch } = {}) {
  const modeInfo = remoteCtx ? { mode: MODES.standalone } : detectMode(env, args);

  if (remoteCtx) {
    const pubkeyHex = npubToHex(remoteCtx.npub);
    const now = remoteCtx.now ?? (() => Math.floor(Date.now() / 1000));
    const flagBackend = textFlag(flags, 'backend');
    const flagWorkspace = textFlag(flags, 'workspace');
    const flagAppNpub = textFlag(flags, 'app_npub');
    checkHostRouting(remoteCtx, flagBackend, flagWorkspace, flagAppNpub);
    const origin = flagBackend ?? remoteCtx.backend;
    const workspaceId = flagWorkspace ?? remoteCtx.workspace;
    const appNpub = flagAppNpub ?? remoteCtx.appNpub ?? DEFAULT_APP_NPUB;
    if (!origin) throw new RoutinePlanError('missing_context', 'backend origin is required (--backend or enrolled identity backend)');
    if (!workspaceId) throw new RoutinePlanError('missing_context', 'workspace is required (--workspace or bound session workspace)');
    return new RoutineNStackClient({
      origin,
      workspaceId,
      appNpub,
      agentNpub: remoteCtx.npub,
      fetchImpl: remoteCtx.fetch ?? fetchImpl,
      authorize: async ({ url, method, bodyText }) => {
        const tags = [['u', url], ['method', method]];
        if (['POST', 'PUT', 'PATCH'].includes(method)) tags.push(['payload', sha256Hex(bodyText ?? '')]);
        const event = await signChecked(remoteCtx.signEvent, { kind: NIP98_KIND, created_at: now(), tags, content: '', pubkey: pubkeyHex }, pubkeyHex);
        return `Nostr ${Buffer.from(JSON.stringify(event), 'utf8').toString('base64')}`;
      },
    });
  }

  if (modeInfo.mode === MODES.managed) {
    const ctx = brokerContext(env, args, fetchImpl);
    const identity = await brokerIdentity(ctx);
    const agentNpub = identity?.botNpub ?? null;

    let origin = textFlag(flags, 'backend') ?? env.AMBULANDO_BACKEND ?? null;
    let workspaceId = textFlag(flags, 'workspace') ?? null;
    let appNpub = textFlag(flags, 'app_npub') ?? null;

    if (!origin || !workspaceId || !appNpub) {
      let bindings = [];
      try {
        const res = await brokerCall(ctx, 'GET', `/api/mcp/capabilities/app-data-bindings?sessionId=${encodeURIComponent(ctx.sessionId)}`);
        bindings = Array.isArray(res?.bindings) ? res.bindings : [];
      } catch {
        // Fall back to explicit flags if app-data-bindings endpoint is unavailable on older brokers
      }
      const filtered = bindings.filter(b =>
        (!workspaceId || b.workspaceId === workspaceId)
        && (!appNpub || b.appNpub === appNpub)
      );
      if (filtered.length === 1) {
        origin ??= filtered[0].origin;
        workspaceId ??= filtered[0].workspaceId;
        appNpub ??= filtered[0].appNpub;
      } else if (filtered.length > 1) {
        throw new RoutinePlanError('missing_context', 'multiple App Data bindings are approved; pass --workspace and --app-npub');
      }
    }

    if (!origin) throw new RoutinePlanError('missing_context', 'NStack backend origin is required (--backend or broker App Data binding)');
    if (!workspaceId) throw new RoutinePlanError('missing_context', 'workspace is required (--workspace or broker App Data binding)');
    appNpub ??= DEFAULT_APP_NPUB;

    return new RoutineNStackClient({
      origin,
      workspaceId,
      appNpub,
      agentNpub,
      fetchImpl,
      authorize: async ({ url, method, bodyText }) => {
        const bodyHash = ['POST', 'PUT', 'PATCH'].includes(method) ? sha256Hex(bodyText ?? '') : undefined;
        const signed = await brokerCall(ctx, 'POST', '/api/mcp/capabilities/nip98', {
          url,
          method,
          ...(bodyHash ? { bodyHash } : {}),
        });
        if (typeof signed?.token !== 'string') {
          throw new RoutinePlanError('bridge_protocol', 'capability broker returned no NIP-98 token');
        }
        return signed.token;
      },
    });
  }

  throw new RoutinePlanError('missing_context', 'no enrolled standalone identity or managed broker context; run `ambulando-cli init` or run inside an authorized Autopilot session');
}

function planToEditableDraft(plan) {
  return {
    base: { routine: plan.routine, version: plan.version, number: plan.number },
    name: plan.name,
    summary: plan.summary,
    device: plan.device,
    inputs: plan.inputs,
    outputs: plan.outputs,
    ...(plan.schedule ? { schedule: plan.schedule } : {}),
    steps: plan.steps.map(s => ({
      step_key: s.key,
      title: s.title,
      kind: s.kind,
      agent: s.agent,
      prompt: s.prompt,
      depends_on: s.dependencies,
      permissions: s.permissions,
      inputs: s.inputs,
      ...(s.provider ? { provider: s.provider } : {}),
      ...(s.action ? { action: s.action } : {}),
      ...(s.functionSource !== null ? { function_source: s.functionSource } : {}),
      ...(s.expectedData !== null ? { expected_data: s.expectedData } : {}),
      ...(Object.keys(s.extraConfig).length ? { extra_config: s.extraConfig } : {}),
    })),
    triggers: plan.triggers,
  };
}

async function fetchRoutineRecord(client, routineId, { versionId = null, channel = null } = {}) {
  const id = normalizeUuid(routineId, 'routine_id');
  const routineRow = await client.getRow('routines', id);
  if (!routineRow || routineRow.deleted_at != null || routineRow.workspace_id !== client.workspaceId) {
    throw new RoutinePlanError('not_found', `routine ${id} not found`);
  }
  const channelId = routineRow.container_id;
  if (channel && normalizeUuid(channel, 'channel') !== channelId) {
    throw new RoutinePlanError('routine_scope_mismatch', `routine ${id} belongs to channel ${channelId}, not ${channel}`);
  }
  const versions = (await client.queryAll('routine_versions', {
    where: [{ column: 'routine_id', op: 'eq', value: id }],
  })).sort((a, b) => (b.version_no ?? 0) - (a.version_no ?? 0));

  if (!versions.length) {
    throw new RoutinePlanError('invalid_definition', `routine ${id} has no versions`);
  }
  const selectedVersion = versionId
    ? versions.find(v => v.id === normalizeUuid(versionId, 'version'))
    : versions[0];
  if (!selectedVersion) {
    throw new RoutinePlanError('not_found', `version ${versionId} not found for routine ${id}`);
  }

  let plan;
  if (selectedVersion.state === 'proposed') {
    const editionRow = await client.getRow('routine_editions', selectedVersion.id);
    if (!editionRow?.payload) {
      throw new RoutinePlanError('invalid_definition', `proposed version ${selectedVersion.id} is missing its immutable routine_editions row`);
    }
    plan = parseRoutineEdition(editionRow.payload, {
      channel: channelId,
      expectedRoutineId: id,
      expectedVersionId: selectedVersion.id,
      expectedDigest: selectedVersion.definition_sha256,
      proposed: true,
    });
  } else {
    const [stepRows, triggerRows] = await Promise.all([
      client.queryAll('routine_steps', { where: [{ column: 'version_id', op: 'eq', value: selectedVersion.id }] }),
      client.queryAll('routine_triggers', { where: [{ column: 'version_id', op: 'eq', value: selectedVersion.id }] }),
    ]);
    plan = reconstructDraftFromRows({ routineRow, versionRow: selectedVersion, stepRows, triggerRows });
    if (selectedVersion.definition_sha256 && plan.definitionSha256 !== selectedVersion.definition_sha256) {
      throw new RoutinePlanError('digest_mismatch', 'reconstructed draft digest does not match stored definition_sha256');
    }
  }

  return {
    routineRow,
    versionRow: selectedVersion,
    allVersions: versions,
    plan,
  };
}

/** Summarise one completed ledger result: run state/error plus per-step results and errors. */
function ledgerOutcome(result) {
  if (!result || typeof result !== 'object') return null;
  const steps = result.steps && typeof result.steps === 'object' && !Array.isArray(result.steps)
    ? Object.entries(result.steps).map(([step_key, step]) => ({
      step_key,
      state: step?.state ?? null,
      result: step?.result ?? null,
      data: step?.data ?? null,
      files: step?.files ?? null,
      error: step?.error ?? null,
      error_code: step?.error_code ?? null,
      ...(step?.step_data !== undefined ? { step_data: step.step_data } : {}),
      ...(step?.data_omitted !== undefined ? { data_omitted: step.data_omitted } : {}),
      ...(step?.validation_errors !== undefined ? { validation_errors: step.validation_errors } : {}),
      ...(step?.validation_errors_truncated !== undefined ? { validation_errors_truncated: step.validation_errors_truncated } : {}),
      ...(step?.repair_attempted !== undefined ? { repair_attempted: step.repair_attempted } : {}),
    }))
    : [];
  return {
    state: result.state ?? null,
    error: result.error ?? null,
    error_code: result.error_code ?? null,
    failed_step: result.failed_step ?? null,
    steps,
  };
}

/**
 * Execution ledger entries for one routine (scheduled and manual occurrences, including failures that
 * never produced step_results rows). An unavailable ledger is reported, not hidden or fatal.
 */
async function readRoutineLedger(client, routineRow, limit) {
  const entries = [];
  let cursor = null;
  try {
    for (let page = 0; page < 5 && entries.length < limit; page++) {
      const { items, next_cursor: next } = await client.executionHistory(routineRow.container_id, { limit: 20, cursor });
      for (const item of items) {
        if (item.admission?.subject_id !== routineRow.id) continue;
        entries.push({
          occurrence_id: item.admission.occurrence_id,
          version_id: item.admission.version_id ?? null,
          trigger_kind: item.admission.kind ?? null,
          trigger_key: item.admission.trigger_key ?? null,
          admitted_at: item.admission.recorded_at ?? null,
          claimed: Boolean(item.claim_id),
          completed: Boolean(item.completion),
          outcome: ledgerOutcome(item.result),
        });
        if (entries.length >= limit) break;
      }
      if (!next) break;
      cursor = next;
    }
    return { available: true, count: entries.length, entries };
  } catch (error) {
    return { available: false, error: { code: error.code ?? 'ledger_unavailable', message: error.message, ...(error.status ? { status: error.status } : {}) }, entries };
  }
}

/**
 * Offline validate/preview: a complete edition payload keeps its routine/version identity and
 * is checked through the same canonical round-trip the clients use; anything else is a draft.
 */
function planOfflineDraft(draft, { channel, defaultAgent, proposed }) {
  if (isEditionPayload(draft)) {
    // `channel`/`channel_id` route the CLI call; they are not edition fields.
    const { channel: _channel, channel_id: _channelId, ...payload } = draft;
    return parseRoutineEdition(payload, { channel, proposed });
  }
  return buildRoutinePlan(draft, { channel, defaultAgent, proposed });
}

export function routinesHelp(prog = 'ambulando-cli') {
  return [
    `${prog} routines <subcommand> [options]`,
    '',
    'Subcommands:',
    ...ROUTINE_SUBCOMMANDS.map(([cmd, summary]) => `  ${cmd.padEnd(22)} ${summary}`),
    '',
    'Authoring & editing:',
    '  - Pass --file <path> (or "-" for stdin) or --draft-json / --patch-json for full multi-step DAGs.',
    '  - Or use --name --summary --device --agent --prompt [--time 06:00 --timezone UTC] for a single-agent routine.',
    '  - `create` proposes an immutable edition by default (use --draft for an unproposed draft).',
    '  - `edit <routine-id>` reads the current version, preserves unknown config_json fields and extra triggers,',
    '    increments version_no, and creates a new version.',
    '  - Human and agent editions need no review. New schedules start paused. Saving never assigns execution.',
    '  - Every routine reference uses the canonical tag: @[Routine Name](mention:routine:<routine-uuid>).',
  ].join('\n');
}

const STEP_KEY_RE = /^[a-z][a-z0-9_]{0,63}$/;

function validateStepDataValue(value, depth = 0) {
  if (depth > 32) throw new RoutinePlanError('invalid_step_data', 'step data exceeds maximum nesting depth of 32');
  if (value === undefined) throw new RoutinePlanError('invalid_step_data', 'step data cannot be undefined');
  if (value === null || typeof value === 'boolean') return;
  if (typeof value === 'string') {
    if (value.includes('\0')) throw new RoutinePlanError('invalid_step_data', 'step data strings cannot contain NUL bytes');
    return;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value))) {
      throw new RoutinePlanError('invalid_step_data', 'step data numbers must be finite and safe integers');
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) validateStepDataValue(item, depth + 1);
    return;
  }
  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      if (k.includes('\0')) throw new RoutinePlanError('invalid_step_data', 'step data keys cannot contain NUL bytes');
      if (v === undefined) continue;
      validateStepDataValue(v, depth + 1);
    }
    return;
  }
  throw new RoutinePlanError('invalid_step_data', `unsupported value type in step data: ${typeof value}`);
}

async function loadStepDataPayload(flags) {
  const filePath = textFlag(flags, 'json_file') ?? textFlag(flags, 'file');
  const inlineRaw = textFlag(flags, 'json_data');
  if (filePath && inlineRaw) {
    throw new RoutinePlanError('invalid_argument', 'pass only one of --json-file or --json-data');
  }
  let raw;
  if (filePath) {
    raw = filePath === '-' ? await readStdinText() : await readFile(filePath, 'utf8');
  } else if (inlineRaw !== undefined) {
    raw = inlineRaw;
  } else {
    throw new RoutinePlanError('invalid_argument', 'routines step-data set requires --json-file <path> or --json-data <json>');
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    throw new RoutinePlanError('invalid_step_data', `invalid JSON step data: ${error.message}`);
  }
  validateStepDataValue(parsed);
  const canonical = canonicalJson(parsed);
  const sizeBytes = Buffer.byteLength(canonical, 'utf8');
  if (sizeBytes < 1 || sizeBytes > STEP_DATA_MAX_BYTES) {
    throw new RoutinePlanError('invalid_step_data', `step data canonical UTF-8 size (${sizeBytes} bytes) exceeds ${STEP_DATA_MAX_BYTES} bytes`);
  }
  return { data: parsed, sha256: sha256Hex(canonical), sizeBytes };
}

function resolveStepDataContext(flags, remoteCtx, { allowDifferentStep = false } = {}) {
  const hostRoutine = remoteCtx?.signer === 'host-bridge' ? remoteCtx.routine ?? null : null;
  const checkBound = (flagName, rawFlag, boundVal, normalizer) => {
    const parsedFlag = rawFlag !== undefined ? normalizer(rawFlag, flagName) : null;
    if (hostRoutine && boundVal) {
      if (parsedFlag && parsedFlag !== boundVal) {
        throw new RoutinePlanError('scope_violation', `--${flagName.replace(/_/g, '-')} does not match the active Routine execution context`, { field: flagName });
      }
      return boundVal;
    }
    return parsedFlag ?? boundVal ?? null;
  };
  const channelId = checkBound('channel', textFlag(flags, 'channel'), remoteCtx?.channel ?? null, normalizeUuid);
  const routineId = checkBound('routine', textFlag(flags, 'routine') ?? textFlag(flags, 'subject'), hostRoutine?.routineId ?? null, normalizeUuid);
  const occurrenceId = checkBound('occurrence', textFlag(flags, 'occurrence') ?? textFlag(flags, 'run'), hostRoutine?.occurrenceId ?? null, normalizeUuid);
  const attemptId = checkBound('attempt', textFlag(flags, 'attempt'), hostRoutine?.attemptId ?? null, normalizeUuid);

  const rawStep = textFlag(flags, 'step');
  if (rawStep !== undefined && !STEP_KEY_RE.test(rawStep)) {
    throw new RoutinePlanError('invalid_argument', `--step must be a valid snake_case step key`, { field: 'step' });
  }
  let stepKey = rawStep ?? hostRoutine?.stepKey ?? null;
  if (!allowDifferentStep && hostRoutine?.stepKey && rawStep && rawStep !== hostRoutine.stepKey) {
    throw new RoutinePlanError('scope_violation', `cannot write step "${rawStep}" from active step "${hostRoutine.stepKey}"`, { field: 'step' });
  }
  if (!channelId) throw new RoutinePlanError('missing_context', 'channel is required (--channel or Routine execution context)');
  if (!routineId) throw new RoutinePlanError('missing_context', 'routine is required (--routine or Routine execution context)');
  if (!occurrenceId) throw new RoutinePlanError('missing_context', 'occurrence is required (--occurrence or Routine execution context)');
  return { channelId, routineId, occurrenceId, stepKey, attemptId, hostRoutine };
}

/**
 * Execute one `routines <subcommand>` (or singular `routine <subcommand>`) invocation.
 * Always resolves to a JSON-serializable object: `{ ok: true, ... }` or `{ ok: false, error: { code, message } }`.
 */
export async function runRoutinesCommand(args, { remoteCtx = null, env = process.env, fetchImpl = globalThis.fetch } = {}) {
  try {
    const { positionals, flags } = parseRoutineArgs(args);
    // Strip leading `routines` / `routine` if caller passed full argv
    const rest = (positionals[0] === 'routines' || positionals[0] === 'routine') ? positionals.slice(1) : positionals;
    const [sub, idArg] = rest;

    if (!sub || sub === 'help' || flags.help) {
      return { ok: true, command: 'routines help', help: routinesHelp(), commands: ROUTINE_SUBCOMMANDS.map(([command, summary]) => ({ command, summary })) };
    }

    if (sub === 'step-data') {
      const action = idArg;
      if (action !== 'set' && action !== 'get') {
        throw new RoutinePlanError('invalid_argument', 'use `ambulando routines step-data set` or `ambulando routines step-data get`');
      }
      const routine = remoteCtx?.routine;
      if (remoteCtx?.signer !== 'host-bridge' || remoteCtx.job?.kind !== 'routine' || !remoteCtx.channel || !routine?.routineId ||
          !routine.occurrenceId || !routine.stepKey || !routine.attemptId || !remoteCtx.stepData) {
        throw new RoutinePlanError('missing_context', 'Step data requires an active Routine host job');
      }
      checkHostRouting(remoteCtx, textFlag(flags, 'backend'), textFlag(flags, 'workspace'), textFlag(flags, 'app_npub'));
      if (action === 'set') {
        const ctxInfo = resolveStepDataContext(flags, remoteCtx, { allowDifferentStep: false });
        if (!ctxInfo.stepKey) throw new RoutinePlanError('missing_context', 'step key is required (--step or Routine execution context)');
        if (!ctxInfo.attemptId) throw new RoutinePlanError('missing_context', 'active attempt is required (--attempt or Routine execution context)');
        const payload = await loadStepDataPayload(flags);
        const revRaw = textFlag(flags, 'expected_revision');
        let expectedRevision;
        if (revRaw !== undefined) {
          if (!/^(0|[1-9][0-9]*)$/.test(revRaw)) {
            throw new RoutinePlanError('invalid_argument', '--expected-revision must be a non-negative integer', { field: 'expected_revision' });
          }
          expectedRevision = Number(revRaw);
        } else {
          const current = await remoteCtx.stepData({
            action: 'read',
            channel_id: ctxInfo.channelId,
            subject_id: ctxInfo.routineId,
            occurrence_id: ctxInfo.occurrenceId,
            step_key: ctxInfo.stepKey,
            attempt_id: ctxInfo.attemptId,
          });
          expectedRevision = Number.isInteger(current?.revision) ? current.revision : 0;
        }
        const saved = await remoteCtx.stepData({
          action: 'write',
          channel_id: ctxInfo.channelId,
          subject_id: ctxInfo.routineId,
          occurrence_id: ctxInfo.occurrenceId,
          step_key: ctxInfo.stepKey,
          attempt_id: ctxInfo.attemptId,
          expected_revision: expectedRevision,
          data: payload.data,
        });
        if (saved?.data_sha256 !== payload.sha256 || !Number.isInteger(saved?.revision)) {
          throw new RoutinePlanError('write_unconfirmed', 'Host step-data write receipt did not match submitted digest');
        }
        return {
          ok: true,
          command: 'routines step-data set',
          ...saved,
        };
      }

      // action === 'get'
      const ctxInfo = resolveStepDataContext(flags, remoteCtx, { allowDifferentStep: true });
      if (flags.all ? routine.repairOnly : ctxInfo.stepKey !== routine.stepKey &&
          (routine.repairOnly || !routine.upstreamSteps?.includes(ctxInfo.stepKey))) {
        throw new RoutinePlanError('scope_violation', 'Read outside the active Routine step scope');
      }
      if (flags.all) {
        const conflicting = [];
        if (flags.step !== undefined) conflicting.push('--step');
        if (flags.out !== undefined) conflicting.push('--out');
        if (flags.history) conflicting.push('--history');
        if (conflicting.length) {
          throw new RoutinePlanError('invalid_argument', `--all cannot be combined with ${conflicting.join(', ')}`);
        }
        const includeData = !flags.no_data;
        const listed = await remoteCtx.stepData({
          action: 'list',
          channel_id: ctxInfo.channelId,
          subject_id: ctxInfo.routineId,
          occurrence_id: ctxInfo.occurrenceId,
          ...(ctxInfo.attemptId ? { attempt_id: ctxInfo.attemptId } : {}),
          include_data: includeData,
        });
        if (includeData) {
          for (const entry of listed?.steps ?? []) {
            if (entry.data !== undefined && sha256Hex(canonicalJson(entry.data)) !== entry.data_sha256) {
              throw new RoutinePlanError('invalid_response', `step "${entry.step_key}" data_sha256 verification failed`);
            }
          }
        }
        return { ok: true, command: 'routines step-data get', ...listed };
      }
      if (flags.no_data) {
        throw new RoutinePlanError('invalid_argument', '--no-data is only valid with --all');
      }
      if (!ctxInfo.stepKey) throw new RoutinePlanError('missing_context', 'step key is required (--step, --all, or Routine execution context)');
      const readRes = await remoteCtx.stepData({
        action: 'read',
        channel_id: ctxInfo.channelId,
        subject_id: ctxInfo.routineId,
        occurrence_id: ctxInfo.occurrenceId,
        step_key: ctxInfo.stepKey,
        ...(ctxInfo.attemptId ? { attempt_id: ctxInfo.attemptId } : {}),
        ...(flags.history ? { include_history: true } : {}),
      });
      if (readRes?.found === true) {
        if (sha256Hex(canonicalJson(readRes.data)) !== readRes.data_sha256) {
          throw new RoutinePlanError('invalid_response', `step "${ctxInfo.stepKey}" data_sha256 verification failed`);
        }
        const outPath = textFlag(flags, 'out');
        if (outPath) {
          await writeFile(outPath, `${JSON.stringify(readRes.data, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
        }
      }
      return { ok: true, command: 'routines step-data get', ...readRes };
    }

    if (sub === 'validate') {
      const jsonInput = await loadJsonInput(flags, { jsonFlagName: 'draft_json', optional: true });
      const defaultAgent = textFlag(flags, 'agent') ?? remoteCtx?.npub ?? null;
      const draft = jsonInput ?? buildDraftFromConvenienceFlags(flags, defaultAgent);
      const channel = textFlag(flags, 'channel') ?? draft.channel ?? draft.channel_id ?? remoteCtx?.channel ?? '00000000-0000-4000-8000-000000000000';
      const proposed = !flags.draft;
      const plan = planOfflineDraft(draft, { channel, defaultAgent, proposed });
      const preview = previewRoutine(plan, {
        sampleInputs: jsonFlag(flags, 'sample_inputs_json', 'object') ?? {},
        sampleReplies: jsonFlag(flags, 'sample_replies_json', 'object') ?? {},
      });
      return {
        ok: true,
        command: 'routines validate',
        valid: true,
        routine_id: plan.routine,
        version_id: plan.version,
        version_no: plan.number,
        state: plan.proposed ? 'proposed' : 'draft',
        name: plan.name,
        mention: plan.mention,
        order: plan.order.map(s => s.key),
        waves: preview.waves,
        branches: preview.branches,
        joins: preview.joins,
        permissions: plan.permissions,
        definition_sha256: plan.definitionSha256,
        permissions_sha256: plan.permissionsSha256,
        payload: plan.payload,
      };
    }

    if (sub === 'preview') {
      const sampleInputs = jsonFlag(flags, 'sample_inputs_json', 'object') ?? {};
      const sampleReplies = jsonFlag(flags, 'sample_replies_json', 'object') ?? {};
      const jsonInput = await loadJsonInput(flags, { jsonFlagName: 'draft_json', optional: true });
      if (jsonInput || (!idArg && textFlag(flags, 'name'))) {
        const defaultAgent = textFlag(flags, 'agent') ?? remoteCtx?.npub ?? null;
        const draft = jsonInput ?? buildDraftFromConvenienceFlags(flags, defaultAgent);
        const channel = textFlag(flags, 'channel') ?? draft.channel ?? draft.channel_id ?? remoteCtx?.channel ?? '00000000-0000-4000-8000-000000000000';
        const plan = planOfflineDraft(draft, { channel, defaultAgent, proposed: !flags.draft });
        return { ok: true, command: 'routines preview', ...previewRoutine(plan, { sampleInputs, sampleReplies }) };
      }
      if (!idArg) {
        throw new RoutinePlanError('invalid_argument', 'pass <routine-id>, --file <path>, or --draft-json <json>');
      }
      const client = await resolveRoutineClient({ flags, remoteCtx, env, args, fetchImpl });
      await client.verifyEnvironment();
      const loaded = await fetchRoutineRecord(client, idArg, { versionId: textFlag(flags, 'version'), channel: textFlag(flags, 'channel') ?? remoteCtx?.channel ?? null });
      return { ok: true, command: 'routines preview', ...previewRoutine(loaded.plan, { sampleInputs, sampleReplies }) };
    }

    // All remaining subcommands require NStack access
    const client = await resolveRoutineClient({ flags, remoteCtx, env, args, fetchImpl });
    await client.verifyEnvironment();

    if (sub === 'list') {
      const channelFilter = textFlag(flags, 'channel') ?? (flags.all ? null : (remoteCtx?.channel ?? null));
      const stateFilter = textFlag(flags, 'state');
      const [routines, versions] = await Promise.all([
        client.queryAll('routines'),
        client.queryAll('routine_versions'),
      ]);
      const versionsByRoutine = new Map();
      for (const v of versions) {
        if (!versionsByRoutine.has(v.routine_id)) versionsByRoutine.set(v.routine_id, []);
        versionsByRoutine.get(v.routine_id).push(v);
      }
      const filtered = routines
        .filter(r => (!channelFilter || r.container_id === normalizeUuid(channelFilter, 'channel')))
        .filter(r => (!stateFilter || r.state === stateFilter))
        .map(r => {
          const rVersions = (versionsByRoutine.get(r.id) ?? []).sort((a, b) => (b.version_no ?? 0) - (a.version_no ?? 0));
          const latest = rVersions[0] ?? null;
          return {
            id: r.id,
            name: r.name,
            description: r.description,
            state: r.state,
            channel_id: r.container_id,
            mention: routineMention(r.id, r.name),
            assigned_device_id: latest?.assigned_device_id ?? r.assigned_device_id ?? null,
            latest_version_id: latest?.id ?? null,
            latest_version_no: latest?.version_no ?? null,
            latest_state: latest?.state ?? null,
            approval_required: false,
            max_concurrent_runs: r.max_concurrent_runs,
            missed_schedule: r.missed_schedule,
            updated_at: r.updated_at,
          };
        })
        .sort((a, b) => String(b.updated_at ?? '').localeCompare(String(a.updated_at ?? '')));

      return { ok: true, command: 'routines list', count: filtered.length, routines: filtered };
    }

    if (sub === 'show') {
      if (!idArg) throw new RoutinePlanError('invalid_argument', 'routines show requires <routine-id>');
      const loaded = await fetchRoutineRecord(client, idArg, {
        versionId: textFlag(flags, 'version'),
        channel: textFlag(flags, 'channel') ?? null,
      });
      return {
        ok: true,
        command: 'routines show',
        routine: loaded.routineRow,
        version: loaded.versionRow,
        versions_count: loaded.allVersions.length,
        approval_required: false,
        base: { routine: loaded.plan.routine, version: loaded.plan.version, number: loaded.plan.number },
        mention: loaded.plan.mention,
        definition_sha256: loaded.plan.definitionSha256,
        permissions_sha256: loaded.plan.permissionsSha256,
        draft: planToEditableDraft(loaded.plan),
        payload: loaded.plan.payload,
        preview: previewRoutine(loaded.plan),
      };
    }

    if (sub === 'create' || (sub === 'propose' && !idArg)) {
      const jsonInput = await loadJsonInput(flags, { jsonFlagName: 'draft_json', optional: true });
      const defaultAgent = textFlag(flags, 'agent') ?? client.agentNpub ?? null;
      const draft = jsonInput ?? buildDraftFromConvenienceFlags(flags, defaultAgent);
      if (isEditionPayload(draft) && !draft.base) {
        throw new RoutinePlanError('invalid_argument',
          `this file is an existing edition (routine ${draft.routine_id}); use "routines edit ${draft.routine_id} --file <patch.json>" to change it, or remove routine_id/version_id/version_no to create a new routine`);
      }
      const channel = textFlag(flags, 'channel') ?? draft.channel ?? draft.channel_id ?? remoteCtx?.channel;
      if (!channel) throw new RoutinePlanError('missing_context', 'channel is required (--channel or bound session channel)');
      const proposed = sub === 'propose' ? true : !flags.draft;

      // If draft includes `base`, verify base version exists on NStack before creating next version
      let existingRoutineRow = null;
      if (draft.base) {
        const prior = await client.getRow('routine_versions', draft.base.version);
        if (!prior || prior.deleted_at != null || prior.workspace_id !== client.workspaceId
          || prior.container_id !== normalizeUuid(channel, 'channel')
          || prior.routine_id !== normalizeUuid(draft.base.routine, 'base.routine')
          || prior.version_no !== draft.base.number
          || !['draft', 'proposed'].includes(prior.state)) {
          throw new RoutinePlanError('stale_version', 'base routine version is stale, missing, or not editable');
        }
        existingRoutineRow = await client.getRow('routines', draft.base.routine);
        if (!existingRoutineRow || existingRoutineRow.deleted_at != null || existingRoutineRow.state === 'archived'
          || existingRoutineRow.workspace_id !== client.workspaceId || existingRoutineRow.container_id !== prior.container_id) {
          throw new RoutinePlanError('stale_version', 'base routine is missing, deleted or outside the requested scope');
        }
      }

      const plan = buildRoutinePlan(draft, { channel, defaultAgent, proposed });
      const ops = buildRoutineBatchOps(plan, { existingRoutineRow });
      await client.commitBatch(plan.version, ops, plan.channel);

      return {
        ok: true,
        command: `routines ${sub}`,
        routine_id: plan.routine,
        version_id: plan.version,
        version_no: plan.number,
        state: plan.proposed ? 'proposed' : 'draft',
        base: { routine: plan.routine, version: plan.version, number: plan.number },
        mention: plan.mention,
        definition_sha256: plan.definitionSha256,
        permissions_sha256: plan.permissionsSha256,
        approval_required: false,
        preview: previewRoutine(plan),
      };
    }

    if (sub === 'propose' && idArg) {
      // Promote an existing draft routine into a proposed edition (creates next version_no with immutable routine_editions)
      const loaded = await fetchRoutineRecord(client, idArg, {
        versionId: textFlag(flags, 'version'),
        channel: textFlag(flags, 'channel') ?? null,
      });
      if (loaded.routineRow.state === 'archived') {
        throw new RoutinePlanError('stale_version', 'archived routines cannot be changed');
      }
      if (!['draft', 'proposed'].includes(loaded.versionRow.state)) {
        throw new RoutinePlanError('stale_version', `version state "${loaded.versionRow.state}" cannot be proposed`);
      }
      const nextPlan = applyRoutineEdit(loaded.plan, {}, {
        proposed: true,
        defaultAgent: textFlag(flags, 'agent') ?? client.agentNpub ?? null,
      });
      const ops = buildRoutineBatchOps(nextPlan, { existingRoutineRow: loaded.routineRow });
      await client.commitBatch(nextPlan.version, ops, nextPlan.channel);
      return {
        ok: true,
        command: 'routines propose',
        routine_id: nextPlan.routine,
        version_id: nextPlan.version,
        version_no: nextPlan.number,
        supersedes_version_id: loaded.plan.version,
        state: 'proposed',
        base: { routine: nextPlan.routine, version: nextPlan.version, number: nextPlan.number },
        mention: nextPlan.mention,
        definition_sha256: nextPlan.definitionSha256,
        permissions_sha256: nextPlan.permissionsSha256,
        approval_required: false,
        preserved_unknown_fields: true,
        preview: previewRoutine(nextPlan),
      };
    }

    if (sub === 'edit') {
      if (!idArg) throw new RoutinePlanError('invalid_argument', 'routines edit requires <routine-id>');
      const loaded = await fetchRoutineRecord(client, idArg, {
        versionId: textFlag(flags, 'base_version') ?? textFlag(flags, 'version'),
        channel: textFlag(flags, 'channel') ?? null,
      });
      if (loaded.routineRow.state === 'archived') {
        throw new RoutinePlanError('stale_version', 'archived routines cannot be changed');
      }
      if (!['draft', 'proposed'].includes(loaded.versionRow.state)) {
        throw new RoutinePlanError('stale_version', `version state "${loaded.versionRow.state}" is not editable`);
      }
      const expectedBaseNo = textFlag(flags, 'base_number') ? Number(textFlag(flags, 'base_number')) : null;
      if (expectedBaseNo !== null && loaded.versionRow.version_no !== expectedBaseNo) {
        throw new RoutinePlanError('stale_version', `expected base version ${expectedBaseNo}, found ${loaded.versionRow.version_no}`);
      }
      const patchInput = await loadJsonInput(flags, { jsonFlagName: 'patch_json', optional: true })
        ?? await loadJsonInput(flags, { jsonFlagName: 'draft_json', optional: true });
      const patch = patchInput ?? buildPatchFromConvenienceFlags(flags, loaded.plan);
      if (!Object.keys(patch).length) {
        throw new RoutinePlanError('invalid_argument', 'nothing to edit; pass --file, --patch-json, or edit flags (--name, --summary, --prompt, --time, --timezone, --device)');
      }
      const proposed = flags.draft ? false : true;
      const nextPlan = applyRoutineEdit(loaded.plan, patch, {
        proposed,
        defaultAgent: textFlag(flags, 'agent') ?? client.agentNpub ?? null,
      });
      const ops = buildRoutineBatchOps(nextPlan, { existingRoutineRow: loaded.routineRow });
      await client.commitBatch(nextPlan.version, ops, nextPlan.channel);

      return {
        ok: true,
        command: 'routines edit',
        routine_id: nextPlan.routine,
        version_id: nextPlan.version,
        version_no: nextPlan.number,
        supersedes_version_id: loaded.plan.version,
        state: nextPlan.proposed ? 'proposed' : 'draft',
        base: { routine: nextPlan.routine, version: nextPlan.version, number: nextPlan.number },
        mention: nextPlan.mention,
        definition_sha256: nextPlan.definitionSha256,
        permissions_sha256: nextPlan.permissionsSha256,
        approval_required: false,
        preserved_unknown_fields: true,
        preview: previewRoutine(nextPlan),
      };
    }

    if (sub === 'runs') {
      if (!idArg) throw new RoutinePlanError('invalid_argument', 'routines runs requires <routine-id>');
      const routineId = normalizeUuid(idArg, 'routine_id');
      const routineRow = await client.getRow('routines', routineId);
      if (!routineRow || routineRow.deleted_at != null) {
        throw new RoutinePlanError('not_found', `routine ${routineId} not found`);
      }
      const limit = textFlag(flags, 'limit') ? Math.max(1, Math.min(200, Number(textFlag(flags, 'limit')))) : 20;
      const runs = (await client.queryAll('routine_runs', {
        where: [{ column: 'routine_id', op: 'eq', value: routineId }],
        order: [{ column: 'queued_at', direction: 'desc' }],
        limit,
        maxPages: 5,
      })).slice(0, limit);

      const enriched = await Promise.all(runs.map(async run => {
        const steps = await client.queryAll('step_results', {
          where: [{ column: 'run_id', op: 'eq', value: run.id }],
        });
        return {
          ...run,
          steps: steps.map(s => ({
            step_key: s.step_key,
            attempt: s.attempt,
            state: s.state,
            result: s.result,
            data_json: s.data_json,
            dir_ref_id: s.dir_ref_id ?? null,
            started_at: s.started_at,
            finished_at: s.finished_at,
          })),
        };
      }));

      const ledger = await readRoutineLedger(client, routineRow, limit);
      return {
        ok: true,
        command: 'routines runs',
        routine_id: routineId,
        name: routineRow.name,
        mention: routineMention(routineId, routineRow.name),
        count: enriched.length,
        runs: enriched,
        ledger,
      };
    }

    throw new RoutinePlanError('unknown_command', `unknown routines subcommand "${sub}". Use routines --help.`);
  } catch (error) {
    return {
      ok: false,
      error: {
        code: error.code ?? 'internal_error',
        message: error.message,
        ...(error.status ? { status: error.status } : {}),
        ...(error.field ? { field: error.field } : {}),
        ...(error.step_key ? { step_key: error.step_key } : {}),
        ...(error.missing_dependency ? { missing_dependency: error.missing_dependency } : {}),
        ...(error.cycle ? { cycle: error.cycle } : {}),
        ...(error.conflict ? { conflict: true } : {}),
        ...(error.details ? { details: error.details } : {}),
        ...(error.offline ? { offline: true } : {}),
      },
    };
  }
}
