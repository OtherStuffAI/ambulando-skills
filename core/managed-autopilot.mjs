// Autopilot operations available to a managed agent session through the capability broker.
//
// Each operation maps to a documented Autopilot route (src/api-docs/endpoint-catalog.ts).
// Autopilot decides access; a denial is reported with its code and never retried through
// another identity or transport. Outside a managed session these operations are
// unavailable: they need an authorised Autopilot connection.
import { autopilotRequest, brokerContext, brokerIdentity, managedError } from './managed.mjs';

const id = (value, name) => {
  if (typeof value !== 'string' || !/^[A-Za-z0-9._:-]{1,200}$/.test(value)) throw managedError('invalid_argument', `${name} id is required`);
  return encodeURIComponent(value);
};

export const AUTOPILOT_OPERATIONS = Object.freeze({
  'pipelines list': { summary: 'List pipeline definitions available to this session', route: 'GET /api/pipelines/definitions',
    run: ctx => autopilotRequest(ctx, 'GET', '/api/pipelines/definitions') },
  'pipelines show': { summary: 'Read one pipeline definition', route: 'GET /api/pipelines/definitions/{id}',
    run: (ctx, [defId]) => autopilotRequest(ctx, 'GET', `/api/pipelines/definitions/${id(defId, 'definition')}`) },
  'pipelines runs': { summary: 'List visible pipeline runs', route: 'GET /api/pipelines/runs',
    run: ctx => autopilotRequest(ctx, 'GET', '/api/pipelines/runs') },
  'pipelines steps': { summary: 'List the steps of a pipeline run', route: 'GET /api/pipelines/runs/{id}/steps',
    run: (ctx, [runId]) => autopilotRequest(ctx, 'GET', `/api/pipelines/runs/${id(runId, 'run')}/steps`) },
  'sessions list': { summary: 'List visible Autopilot agent sessions', route: 'GET /api/sessions',
    run: ctx => autopilotRequest(ctx, 'GET', '/api/sessions') },
  'sessions show': { summary: 'Read one Autopilot agent session', route: 'GET /api/sessions/{id}',
    run: (ctx, [sessionId]) => autopilotRequest(ctx, 'GET', `/api/sessions/${id(sessionId, 'session')}`) },
  'apps list': { summary: 'List managed Autopilot apps', route: 'GET /api/apps',
    run: ctx => autopilotRequest(ctx, 'GET', '/api/apps') },
  'scheduler jobs': { summary: 'List caller-owned scheduled jobs', route: 'GET /api/scheduler/jobs',
    run: ctx => autopilotRequest(ctx, 'GET', '/api/scheduler/jobs') },
  'whoami': { summary: 'Agent identity of this managed session (from the broker)', route: 'GET /api/mcp/capabilities/identity',
    run: async ctx => {
      const identity = await brokerIdentity(ctx);
      return { npub: identity.botNpub ?? null, pubkey: identity.botPubkeyHex ?? null, owner: identity.ownerNpub ?? null,
        identityType: identity.identityType ?? null, signer: 'managed-broker', session: ctx.sessionId };
    } },
});

/** Operation name for argv (two words, then one), or null. */
export function autopilotOperation(args) {
  // Leading positional words only, so flag values (e.g. `--url <x>`) are never read as ids.
  const end = args.findIndex(arg => arg.startsWith('-'));
  const words = end < 0 ? [...args] : args.slice(0, end);
  for (const width of [2, 1]) {
    const name = words.slice(0, width).join(' ');
    if (AUTOPILOT_OPERATIONS[name]) return { name, rest: words.slice(width) };
  }
  return null;
}

/** Run one broker-backed Autopilot operation. Resolves to a JSON result; throws coded errors. */
export async function runAutopilot(args, { env = process.env, fetch = globalThis.fetch } = {}) {
  const found = autopilotOperation(args);
  if (!found) throw managedError('unknown_command', `unsupported Autopilot operation: ${args.join(' ')}`);
  const ctx = brokerContext(env, args, fetch);
  const result = await AUTOPILOT_OPERATIONS[found.name].run(ctx, found.rest);
  return { ok: true, command: found.name, via: 'managed-broker',
    ...(result && typeof result === 'object' && !Array.isArray(result) ? result : { result }) };
}
