// Ambulando Core command runtime.
//
//   export async function run(args) -> exit code (number) | null
//
// null means "not handled here": the router falls back to the legacy bundled
// CLI (managed Autopilot broker, `flightdeck` namespace, help, skills, …).
import { existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { ambulandoHome, ensurePrivateDir, layout, readConfig, updateConfig } from './service-paths.mjs';
import { deviceInfo, enrollAgent, ensureDevice, hasAgent, keyStoreName, listAgents } from './identity-vault.mjs';
import { generateSecret, normalizePublicKey, parseSecret } from './identity.mjs';
import { requireId, validateBackend } from './remote-http.mjs';
import { exitCodeFor } from './exit-codes.mjs';
import { ensureService, packageVersion, ping, remoteSigner, remoteStore, request, startService, stopService } from './service.mjs';
import { CONTEXT_FIELDS, clearSession, endSession, listSessions, newSessionId, readSession, resolveRouting, sessionIdFrom, updateSession } from './service-sessions.mjs';

const here = dirname(fileURLToPath(import.meta.url));

/** Commands implemented by the runtime (for `commands --json` in the router). */
export const commands = [
  { command: 'init', summary: 'Enrol an existing identity (hidden prompt or --secret-stdin), or --generate', local: true },
  { command: 'start', summary: 'Start the per-user local service (auto-started when needed); --foreground to supervise', local: true },
  { command: 'stop', summary: 'Stop the local service', local: true },
  { command: 'status', summary: 'Service, device, identities and managed-broker state', local: true },
  { command: 'whoami', summary: 'Active agent identity, signer, device and session', local: true },
  { command: 'doctor', summary: 'Check runtime, vault, permissions and modules', local: true },
  { command: 'context', summary: 'Show resolved routing; `context set --workspace … --channel … --thread …`, `context clear`', local: true },
  { command: 'session', summary: '`session start|show|end`; per-session routing isolation', local: true },
  { command: 'sessions list', summary: 'List sessions for the active identity', local: true },
  { command: 'identities', summary: '`identities list`, `identities use <npub>`, `identities configure [--backend] [--workspace] [--label]`', local: true },
  { command: 'device', summary: '`device show`: this machine\'s device identity', local: true },
  { command: 'devices', summary: 'Agent-device registration with NStack: devices challenge|prove|register|transfer|revoke|list|attest|self', local: false },
  { command: 'query', summary: 'Read-only SQL over local state: query [--json] "<sql>"', local: true },
  { command: 'schema', summary: 'Describe local SQL views: schema [view]', local: true },
  { command: 'search', summary: 'Full-text search of local state; `search --q <text>` searches NStack (local fallback offline)', local: true },
];

const LOCAL = new Set(['init', 'start', 'stop', 'status', 'whoami', 'doctor', 'context', 'session', 'sessions', 'identities', 'device', 'devices', 'query', 'schema', 'search']);
const PASSTHROUGH = new Set(['help', '--help', '-h', '--version', '-V', 'skills', 'flightdeck', 'commands', 'capabilities']);
const SECRET_FLAGS = ['--nsec', '--secret', '--private-key', '--key'];

class UsageError extends Error {}

function parse(args) {
  const rest = [], flags = {};
  const take = new Set(['--as', '--session', '--backend', '--label', ...CONTEXT_FIELDS.map(f => `--${f}`)]);
  const bool = new Set(['--json', '--generate', '--secret-stdin', '--default', '--foreground', '--clear']);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const eq = arg.startsWith('--') ? arg.indexOf('=') : -1;
    const name = eq > 0 ? arg.slice(0, eq) : arg;
    if (SECRET_FLAGS.includes(name)) throw new UsageError(`${name} is refused: secrets are never accepted as arguments. Use the hidden prompt or --secret-stdin.`);
    if (take.has(name)) {
      const value = eq > 0 ? arg.slice(eq + 1) : args[++i];
      if (value === undefined || (eq < 0 && value.startsWith('--'))) throw new UsageError(`${name} requires a value`);
      flags[name.slice(2)] = value;
    } else if (bool.has(name)) flags[name.slice(2)] = true;
    else rest.push(arg);
  }
  return { rest, flags };
}

/** args without the runtime-only selectors, for delegation to remote.mjs. */
function stripSelectors(args) {
  const out = [];
  for (let i = 0; i < args.length; i++) {
    const [name] = args[i].split('=');
    if (name === '--as' || name === '--session') { if (!args[i].includes('=')) i++; continue; }
    out.push(args[i]);
  }
  return out;
}

const managed = env => Boolean(env.WINGMAN_CAPABILITY || env.WINGMAN_BROKER_URL);
const print = value => { process.stdout.write(`${JSON.stringify(value, null, 2)}\n`); };

// Standalone signing uses only the vault key enrolled on this device. Ambulando-launched agents use
// the scoped Mac host bridge (core/host.mjs, AMBULANDO_HOST_BRIDGE): NIP-98 and message signatures
// only, never generic event signing. The former generic host signer socket is retired.
function activeIdentity(home, flags, env) {
  const config = readConfig(home);
  const chosen = flags.as || env.AMBULANDO_NPUB || config.defaultNpub
    || (listAgents(home).length === 1 ? listAgents(home)[0].npub : null);
  if (!chosen) return null;
  const { npub } = normalizePublicKey(chosen);
  const entry = config.identities?.[npub] ?? null;
  const signer = hasAgent(home, npub) ? 'vault' : null;
  return { npub, signer, entry, config };
}

function requireIdentity(home, flags, env) {
  const id = activeIdentity(home, flags, env);
  if (!id) throw new UsageError('no identity enrolled; run `ambulando init`');
  if (!id.signer) throw new UsageError(`identity ${id.npub} is not enrolled on this device`);
  return id;
}

async function readHiddenLine(prompt) {
  const { stdin, stderr } = process;
  if (!stdin.isTTY) throw new UsageError('no terminal for a hidden prompt; pipe the secret with --secret-stdin');
  stderr.write(prompt);
  stdin.setRawMode(true);
  stdin.resume();
  stdin.setEncoding('utf8');
  return new Promise((resolvePromise, reject) => {
    let value = '';
    const done = error => {
      stdin.setRawMode(false); stdin.pause(); stdin.off('data', onData); stderr.write('\n');
      error ? reject(error) : resolvePromise(value);
    };
    const onData = chunk => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n' || ch === '\u0004') return done();
        if (ch === '\u0003') return done(new UsageError('cancelled'));
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1); else value += ch;
      }
    };
    stdin.on('data', onData);
  });
}

async function readStdin() {
  if (process.stdin.isTTY) throw new UsageError('--secret-stdin expects piped input');
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8').trim();
}

async function init(home, flags, env) {
  ensurePrivateDir(home);
  const modes = [flags.generate, flags['secret-stdin']].filter(Boolean).length;
  if (modes > 1) throw new UsageError('choose one of --generate or --secret-stdin');
  const secret = flags.generate ? generateSecret()
    : parseSecret(flags['secret-stdin'] ? await readStdin() : await readHiddenLine('Agent nsec (input hidden): '));
  let enrolled;
  try { enrolled = enrollAgent(home, secret, env); } finally { secret.fill(0); }
  const device = ensureDevice(home, env);
  registerIdentity(home, enrolled.npub, 'vault', flags);
  return {
    ok: true, npub: enrolled.npub, signer: 'vault', created: enrolled.created, keyStore: keyStoreName(home, env),
    device: { npub: device.npub, created: device.created,
      registration: 'local_only: NStack device registration requires approval by a human with workspace.manage' },
    backend: readConfig(home).identities[enrolled.npub].backend ?? null,
  };
}

function registerIdentity(home, npub, signer, flags) {
  ensurePrivateDir(layout(home).sessions(npub));
  updateConfig(home, config => {
    const previous = config.identities[npub] ?? {};
    config.identities[npub] = {
      ...previous, signer,
      ...(flags.backend ? { backend: flags.backend } : {}),
      ...(flags.workspace ? { workspace: flags.workspace } : {}),
      ...(flags.label ? { label: flags.label } : {}),
      enrolledAt: previous.enrolledAt ?? new Date().toISOString(),
    };
    if (!config.defaultNpub || flags.default) config.defaultNpub = npub;
  });
}

async function doctor(home, env) {
  const checks = [];
  const check = async (name, fn) => {
    try { const detail = await fn(); checks.push({ name, ok: true, ...(detail ? { detail } : {}) }); }
    catch (error) { checks.push({ name, ok: false, detail: error.message }); }
  };
  await check('node', () => {
    const [major, minor] = process.versions.node.split('.').map(Number);
    if (major < 22 || (major === 22 && minor < 13)) throw new Error(`Node ${process.versions.node}; 22.13+ required`);
    return process.versions.node;
  });
  await check('node:sqlite', async () => { await import('node:sqlite'); return 'available'; });
  await check('crypto libraries', async () => { await import('@noble/curves/secp256k1.js'); await import('@scure/base'); return '@noble/curves, @scure/base'; });
  await check('home permissions', () => {
    const paths = layout(home);
    for (const dir of [paths.runtime, paths.vault, paths.keys]) {
      if (existsSync(dir) && (statSync(dir).mode & 0o077)) throw new Error(`${dir} is accessible to other users`);
    }
    return home;
  });
  await check('key store', () => keyStoreName(home, env));
  await check('device identity', () => deviceInfo(home)?.npub ?? 'not yet created (created on first start)');
  await check('store module', () => { if (!existsSync(join(here, 'store.mjs'))) throw new Error('core/store.mjs missing'); return 'present'; });
  await check('remote module', () => { if (!existsSync(join(here, 'remote.mjs'))) throw new Error('core/remote.mjs missing'); return 'present'; });
  await check('service', async () => { const info = await ping(home); return info ? `running pid ${info.pid}` : 'stopped (starts on demand)'; });
  return { ok: checks.every(c => c.ok), managedBroker: managed(env), checks };
}

function formatRows(result) {
  const rows = Array.isArray(result) ? result : Array.isArray(result?.rows) ? result.rows : null;
  if (!rows) return JSON.stringify(result, null, 2);
  if (!rows.length) return '(0 rows)';
  const columns = Object.keys(rows[0]);
  const cell = v => v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v).replace(/[\t\n]/g, ' ');
  return [columns.join('\t'), ...rows.map(row => columns.map(c => cell(row[c])).join('\t'))].join('\n');
}

/** Freshness of each enrolled identity's record sync, read in-process (no service start, no network). */
async function syncFreshness(home, env) {
  const config = readConfig(home);
  const interval = Number(env.AMBULANDO_SYNC_INTERVAL_MS ?? 60000);
  const maxAgeMs = Math.max(300000, interval > 0 ? interval * 3 : 0);
  const out = [];
  for (const [npub, entry] of Object.entries(config.identities ?? {})) {
    const row = { npub, backend: entry?.backend ?? null, workspace: entry?.workspace ?? null };
    if (!row.backend || !row.workspace) { out.push({ ...row, state: 'not_configured', stale: true }); continue; }
    let origin;
    try { origin = new URL(row.backend).origin; } catch { out.push({ ...row, state: 'invalid_backend', stale: true }); continue; }
    if (!existsSync(join(home, 'identities', npub, 'state.sqlite'))) { out.push({ ...row, state: 'never_synced', stale: true }); continue; }
    let store;
    try {
      store = (await import('./store.mjs')).openStore({ root: home, npub });
      const f = store.freshness('records', { backend: origin, workspace: row.workspace, maxAgeMs });
      out.push({ ...row, state: f.syncedAt ? (f.stale ? 'stale' : 'fresh') : 'never_synced', syncedAt: f.syncedAt,
        ageSeconds: f.ageMs === null ? null : Math.round(f.ageMs / 1000), maxAgeSeconds: Math.round(maxAgeMs / 1000),
        stale: f.stale, complete: f.complete, lastError: f.lastError, lastErrorAt: f.lastErrorAt });
    } catch (error) {
      out.push({ ...row, state: 'unreadable', stale: true, error: error.code ?? error.message });
    } finally { store?.close(); }
  }
  return out;
}

async function signerFor(home, id, env) {
  await ensureService(home, { env });
  return remoteSigner(home, id.npub);
}

async function handle(home, rest, flags, env, rawArgs) {
  const [command, sub] = rest;
  const sessionId = sessionIdFrom({ flag: flags.session, env });
  const explicit = Object.fromEntries(CONTEXT_FIELDS.filter(f => flags[f] != null).map(f => [f, flags[f]]));

  switch (command) {
    case 'init': return print(await init(home, flags, env));
    case 'start': {
      if (flags.foreground) {
        const service = await startService({ home, env, log: m => console.error(m) });
        for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => service.shutdown(s));
        await service.closed;
        return;
      }
      ensureDevice(home, env);
      return print({ ok: true, ...(await ensureService(home, { env })) });
    }
    case 'stop': return print({ ok: true, ...(await stopService(home)) });
    case 'status': {
      const info = await ping(home);
      const service = info ? await request(home, 'status') : { running: false };
      const id = activeIdentity(home, flags, env);
      return print({ ok: true, version: packageVersion, home, managedBroker: managed(env),
        service: info ? { running: true, ...service } : service, device: deviceInfo(home),
        active: id ? { npub: id.npub, signer: id.signer } : null, identities: listAgents(home).map(a => a.npub),
        sync: await syncFreshness(home, env), session: sessionId });
    }
    case 'whoami': {
      const id = requireIdentity(home, flags, env);
      return print({ ok: true, npub: id.npub, pubkey: normalizePublicKey(id.npub).pubkey, signer: id.signer,
        label: id.entry?.label ?? null, backend: id.entry?.backend ?? null, device: deviceInfo(home), session: sessionId });
    }
    case 'doctor': { const result = await doctor(home, env); print(result); return result.ok ? 0 : 1; }
    case 'identities': {
      if (!sub || sub === 'list') {
        const config = readConfig(home);
        return print({ ok: true, default: config.defaultNpub ?? null,
          identities: Object.entries(config.identities).map(([npub, e]) => ({ npub, ...e, enrolled: hasAgent(home, npub) })) });
      }
      if (sub === 'use') {
        const { npub } = normalizePublicKey(rest[2]);
        if (!readConfig(home).identities[npub]) throw new UsageError(`identity ${npub} is not registered`);
        updateConfig(home, c => { c.defaultNpub = npub; });
        return print({ ok: true, default: npub });
      }
      if (sub === 'configure') {
        // Persist the backend/workspace/label for an enrolled identity, so --backend is not needed on every call.
        const id = requireIdentity(home, flags, env);
        const changes = {};
        if (flags.backend !== undefined) changes.backend = validateBackend(flags.backend);
        if (flags.workspace !== undefined) changes.workspace = requireId(flags.workspace, 'workspace');
        if (flags.label !== undefined) changes.label = String(flags.label);
        if (!Object.keys(changes).length) throw new UsageError('identities configure needs --backend, --workspace or --label');
        updateConfig(home, c => { c.identities[id.npub] = { ...(c.identities[id.npub] ?? { signer: 'vault' }), ...changes }; });
        return print({ ok: true, npub: id.npub, ...readConfig(home).identities[id.npub] });
      }
      throw new UsageError('identities list|use <npub>|configure [--backend <origin>] [--workspace <uuid>] [--label <text>]');
    }
    case 'device': {
      if (sub && sub !== 'show') throw new UsageError('device show');
      return print({ ok: true, device: deviceInfo(home) ?? ensureDevice(home, env) });
    }
    case 'context': {
      const id = requireIdentity(home, flags, env);
      if (sub === 'set') {
        if (!sessionId) throw new UsageError('context set needs a session: use `session start`, --session or AMBULANDO_SESSION_ID');
        if (!Object.keys(explicit).length) throw new UsageError(`context set needs at least one of ${CONTEXT_FIELDS.map(f => `--${f}`).join(', ')}`);
        return print({ ok: true, session: updateSession(home, id.npub, sessionId, explicit) });
      }
      if (sub === 'clear') return print({ ok: true, session: clearSession(home, id.npub, sessionId) });
      if (sub && sub !== 'show') throw new UsageError('context [show|set|clear]');
      const session = readSession(home, id.npub, sessionId);
      return print({ ok: true, npub: id.npub, session: sessionId, ...resolveRouting(explicit, session),
        ...(sessionId ? {} : { note: 'no session ID: only explicit flags apply (set AMBULANDO_SESSION_ID or use `session start`)' }) });
    }
    case 'session': {
      const id = requireIdentity(home, flags, env);
      if (sub === 'start') {
        const sid = flags.session ?? newSessionId();
        const session = updateSession(home, id.npub, sessionIdFrom({ flag: sid, env: {} }), explicit);
        return print({ ok: true, session, export: `AMBULANDO_SESSION_ID=${session.id}` });
      }
      if (sub === 'end') {
        if (!sessionId) throw new UsageError('session end needs --session or AMBULANDO_SESSION_ID');
        return print({ ok: true, ended: endSession(home, id.npub, sessionId) });
      }
      if (!sub || sub === 'show') return print({ ok: true, session: readSession(home, id.npub, sessionId) });
      throw new UsageError('session start|show|end');
    }
    case 'sessions': {
      if (sub && sub !== 'list') return null; // e.g. Autopilot `sessions …` stays with the legacy CLI
      const id = requireIdentity(home, flags, env);
      return print({ ok: true, npub: id.npub, current: sessionId, sessions: listSessions(home, id.npub) });
    }
    case 'devices': {
      // Standalone agent-device registration (NStack agent-devices contract) via enrol.mjs.
      // `rest` is argv after `devices` minus runtime selectors (--as/--session/routing), i.e.
      // args.slice(1) for enrol. Every action is signed by the active agent (or the device key);
      // there is no escalation to an owner/human or broker signer. NStack decides authority.
      const { enrol, ACTIONS } = await import('./enrol.mjs');
      if (!ACTIONS.includes(sub)) throw new UsageError(`devices ${ACTIONS.join('|')}`);
      const id = requireIdentity(home, flags, env);
      const ctx = await remoteContext(home, id, flags, env);
      ensureDevice(home, env);
      const result = await enrol(rest.slice(1), {
        ...ctx, deviceNpub: deviceInfo(home).npub,
        signDeviceEvent: event => request(home, 'device.signEvent', { event }),
      });
      return print(result);
    }
    case 'query': case 'schema': case 'search': {
      // `search --q` is the NStack search (remote.mjs, with its own offline fallback); positional text is local.
      if (command === 'search' && rest.some(a => a === '--q' || a.startsWith('--q='))) return delegateRemote(home, rawArgs, flags, env);
      const id = requireIdentity(home, flags, env);
      await ensureService(home, { env });
      const store = remoteStore(home, id.npub);
      const text = rest.slice(1).join(' ');
      if (command === 'query') {
        if (!text.trim()) throw new UsageError('query "<sql>"');
        const result = await store.query(text);
        if (flags.json) return print(result);
        process.stdout.write(`${formatRows(result)}\n`);
        return;
      }
      if (command === 'schema') return print(await store.schema(text || undefined));
      if (!text.trim()) throw new UsageError('search <text>');
      return print({ ok: true, source: 'local', query: text, results: await store.search(text) });
    }
  }
  return null;
}

/** The usual remote context: identity, backend, session routing, signer and shared store. */
async function remoteContext(home, id, flags, env) {
  const sessionId = sessionIdFrom({ flag: flags.session, env });
  const explicit = Object.fromEntries(CONTEXT_FIELDS.filter(f => flags[f] != null).map(f => [f, flags[f]]));
  const { routing } = resolveRouting(explicit, readSession(home, id.npub, sessionId));
  const signEvent = await signerFor(home, id, env);
  await ensureService(home, { env });
  return {
    npub: id.npub, backend: flags.backend || id.entry?.backend || env.AMBULANDO_BACKEND || null,
    workspace: routing.workspace ?? id.entry?.workspace ?? null, scope: routing.scope ?? null,
    channel: routing.channel ?? null, thread: routing.thread ?? null, task: routing.task ?? null,
    session: sessionId, signEvent, store: remoteStore(home, id.npub),
  };
}

async function delegateRemote(home, args, flags, env) {
  const id = activeIdentity(home, flags, env);
  if (!id?.signer) return null;
  if (!existsSync(join(here, 'remote.mjs'))) return null;
  const { remote } = await import('./remote.mjs');
  if (typeof remote !== 'function') return null;
  const result = await remote(stripSelectors(args), await remoteContext(home, id, flags, env));
  if (result === null || result === undefined) return null;
  // Operations remote.mjs does not implement stay with the legacy CLI.
  if (result?.ok === false && result.error?.code === 'unknown_command') return null;
  print(result);
  return result?.ok === false ? exitCodeFor(result.error?.code, result.error?.status) : 0;
}

export async function run(args, { env = process.env } = {}) {
  const home = ambulandoHome(env);
  // Launched by the Ambulando Mac host: the host bridge is the only signer. Fail closed;
  // never fall back to an enrolled key, the managed broker or the legacy CLI.
  if (env.AMBULANDO_HOST_BRIDGE) {
    const { runHost } = await import('./host.mjs');
    return runHost(args, { env, openStore: async ({ npub }) => (await import('./store.mjs')).openStore({ root: home, npub }) });
  }
  if (!args.length || PASSTHROUGH.has(args[0])) return null;
  if (env.AMBULANDO_HOST_SIGNER) {
    // Fail closed rather than quietly switching to a vault key the launcher did not intend.
    process.stderr.write(`${JSON.stringify({ ok: false, code: 'host_signer_retired', error: 'AMBULANDO_HOST_SIGNER (generic host signing) is retired. Ambulando-launched agents use the scoped host bridge (AMBULANDO_HOST_BRIDGE=v1); standalone agents enrol with `init`. Unset AMBULANDO_HOST_SIGNER.' })}\n`);
    return exitCodeFor('host_signer_retired');
  }
  try {
    const { rest, flags } = parse(args);
    const command = rest[0];
    const explicitStandalone = Boolean(flags.as || env.AMBULANDO_NPUB);
    if (LOCAL.has(command)) {
      // In a managed Autopilot session, identity-bound local commands defer to the
      // broker unless a standalone identity is selected or already enrolled.
      const needsIdentity = !['init', 'start', 'stop', 'status', 'doctor', 'device'].includes(command);
      if (managed(env) && needsIdentity && !explicitStandalone && !activeIdentity(home, flags, env)?.signer) return null;
      const code = await handle(home, rest, flags, env, args);
      return code === null ? null : (code ?? 0);
    }
    if (managed(env) && !explicitStandalone) return null;
    return await delegateRemote(home, args, flags, env);
  } catch (error) {
    process.stderr.write(`${JSON.stringify({ ok: false, error: error.message, ...(error.code ? { code: error.code } : {}),
      ...(error.status ? { status: error.status } : {}), ...(error.details ? { details: error.details } : {}) })}\n`);
    return error instanceof UsageError ? 2 : exitCodeFor(error.code, error.status);
  }
}

export async function historyIdentity(env) {
  const home = ambulandoHome(env);
  const id = requireIdentity(home, {}, env);
  return { npub: id.npub, backend: id.entry?.backend || env.AMBULANDO_BACKEND,
    signEvent: await signerFor(home, id, env) };
}
