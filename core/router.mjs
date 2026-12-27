// Ambulando CLI router: built-in discovery, skills management, execution-mode selection
// and dispatch to the Mac host bridge, the managed Autopilot broker (bundled client and
// broker-backed Autopilot reads) or the standalone Ambulando Core runtime.
// NStack stays authoritative; this module only routes. See core/managed.mjs for precedence.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { manageSkills } from '../scripts/install-skills.mjs';
import { MODES, detectMode, flagValue, standaloneEnv } from './managed.mjs';
import { EXIT, EXIT_BY_CODE } from './exit-codes.mjs';
import { AUTOPILOT_OPERATIONS, autopilotOperation } from './managed-autopilot.mjs';
import { runAgents } from './agents.mjs';
import { ROUTINE_SUBCOMMANDS, runRoutinesCommand } from './routines.mjs';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const MIN_NODE = [22, 13, 0];
export const LEGACY_PREFIX = 'flightdeck';
export const BIN_NAMES = ['ambulando', 'ambulando-cli'];

const FD = 'flightdeck';
// Every operation the bundled client supports (audited from cli/ambulando.js and the
// Autopilot sources it was built from: src/flightdeck-pg/cli-options.ts, src/ambulando/cli-options.ts).
// Public names drop the `flightdeck` prefix; the prefixed form stays a compatibility path.
const LEGACY_FLIGHTDECK = [
  ['context', 'Resolve the current workspace, scope, channel, thread and task routing', 'identity'],
  ['status', 'Report broker and NStack connectivity', 'identity'],
  ['workspaces list', 'List accessible workspaces (may be denied in a bound session)', 'navigation'],
  ['workspace show', 'Show a workspace', 'navigation'],
  ['workspace me', 'Show your membership in a workspace', 'navigation'],
  ['scopes list', 'List scopes in a workspace', 'navigation'],
  ['scope show', 'Show a scope', 'navigation'],
  ['channels list', 'List channels in a scope', 'navigation'],
  ['channel show', 'Show a channel', 'navigation'],
  ['members list', 'List workspace members', 'navigation'],
  ['goal show', 'Show the bound goal', 'navigation'],
  ['goal get', 'Read the bound goal', 'navigation'],
  ['message show', 'Resolve a message (channel#message reference) to its canonical thread', 'communication'],
  ['threads list', 'List threads in a channel', 'communication'],
  ['thread read', 'Read every effective transcript page of a thread', 'communication'],
  ['thread create', 'Start a thread in a channel', 'communication'],
  ['thread rename', 'Rename a thread', 'communication'],
  ['chat create', 'Start a chat thread in a channel', 'communication'],
  ['chat reply', 'Reply in a thread (--mentions or --mentions-json)', 'communication'],
  ['reactions create', 'React to a message', 'communication'],
  ['audio create', 'Post an audio message', 'communication'],
  ['events poll', 'Poll agent events', 'communication'],
  ['attachment download', 'Download a verified message attachment (refuses overwrite)', 'communication'],
  ['attachment blossom', 'Show Blossom storage for a message attachment', 'communication'],
  ['attachment publish', 'Publish a message attachment publicly', 'communication'],
  ['attachment unpublish', 'Withdraw a published message attachment', 'communication'],
  ['tasks list', 'List tasks in a channel', 'work'],
  ['task show', 'Show a task', 'work'],
  ['task create', 'Create a task', 'work'],
  ['task patch', 'Update task fields from --json-file', 'work'],
  ['task state', 'Change task state', 'work'],
  ['task assign', 'Assign a task', 'work'],
  ['task move', 'Move a task to another channel', 'work'],
  ['task comment', 'Comment on a task (--mentions or --mentions-json)', 'work'],
  ['task comments', 'Read task comments', 'work'],
  ['approvals list', 'List approvals', 'work'],
  ['approval show', 'Show an approval', 'work'],
  ['docs list', 'List channel documents', 'content'],
  ['doc show', 'Show a document', 'content'],
  ['doc get', 'Read a document', 'content'],
  ['doc create', 'Create a document', 'content'],
  ['doc update', 'Update a document', 'content'],
  ['doc download', 'Download a document body', 'content'],
  ['doc move', 'Move a document to another channel', 'content'],
  ['doc comments', 'Read document comments', 'content'],
  ['doc reply', 'Reply to a document comment', 'content'],
  ['doc-download', 'Legacy document download form', 'content'],
  ['files list', 'List channel files', 'content'],
  ['file show', 'Show a file', 'content'],
  ['file get', 'Read file metadata', 'content'],
  ['file upload', 'Upload a file to a channel', 'content'],
  ['file download', 'Download a file (verifies size and SHA-256, refuses overwrite)', 'content'],
  ['file blossom', 'Show Blossom storage for a file', 'content'],
  ['file publish', 'Publish a file version publicly', 'content'],
  ['file unpublish', 'Withdraw a published file version', 'content'],
  ...['list', 'show', 'create', 'edit', 'link', 'unlink', 'add-predecessor', 'add-following', 'add-child']
    .map(action => [`goal-tree ${action}`, `Goal Tree ${action} (explicit --workspace and --channel)`, 'content']),
  ...['list', 'read', 'path', 'references', 'reference', 'create', 'update', 'link', 'unlink', 'delete-preview', 'confirmed-delete']
    .map(action => [`context-tree ${action}`, `Context Tree ${action} (explicit --workspace and --scope)`, 'content']),
  ['workrooms list', 'List workrooms', 'automation'],
  ['workrooms search', 'Search workrooms', 'automation'],
  ...['show', 'event', 'events', 'link', 'links', 'approval-request', 'production-merge-check']
    .map(action => [`workroom ${action}`, `Workroom ${action}`, 'automation']),
];
// Top-level bundled groups. All need a managed Autopilot session (dispatch, queue and forgejo also accept an operator key).
const LEGACY_TOP = [
  ...['create', 'status', 'list', 'inbox', 'acknowledge', 'close', 'retry']
    .map(action => [`dispatch ${action}`, `Supervised Autopilot dispatch: ${action}`]),
  ...['list', 'reconcile', 'consume', 'acknowledge']
    .map(action => [`session queue ${action}`, `Autopilot session prompt queue: ${action}`]),
  ...['list', 'read', 'create', 'comment'].map(action => [`forgejo issues ${action}`, `Forgejo issues: ${action}`]),
  ...['find', 'show', 'source', 'status', 'init', 'clear']
    .map(action => [`topics ${action}`, `Deterministic topic lookup over the private local index: ${action}`]),
];
// Bundled spelling → standalone Core spelling, where the operation is the same.
const CORE_SPELLING = {
  'task list': 'tasks list', 'task show': 'tasks show', 'task create': 'tasks create', 'task state': 'tasks state',
  'task comment': 'tasks comment', 'task comments': 'tasks comments',
  'doc show': 'docs show', 'doc get': 'docs show', 'doc create': 'docs create', 'doc update': 'docs update',
  'doc comments': 'docs comments',
  'file show': 'files show', 'file get': 'files show', 'file upload': 'files upload', 'file download': 'files download',
  'chat create': 'chat send', 'thread create': 'chat send', 'workspace me': 'me',
};
// Standalone Core remote operations (core/remote.mjs). Used when that module cannot be loaded.
const CORE_REMOTE_DEFAULT = ['service', 'workspaces list', 'me', 'scopes list', 'channels list', 'channel show', 'members list',
  'threads list', 'thread show', 'thread read', 'message show', 'chat send', 'chat reply', 'chat edit', 'tasks list',
  'tasks show', 'tasks create', 'tasks update', 'tasks state', 'tasks comment', 'tasks comments', 'docs list', 'docs show',
  'docs create', 'docs update', 'docs comment', 'docs comments', 'files list', 'files show', 'files upload', 'artefacts create',
  'files download', 'attachment download', 'approvals list', 'search', 'sync', 'sync status',
  ...ROUTINE_SUBCOMMANDS.map(([name]) => name)];
// Local Core runtime commands (core/runtime.mjs `commands`). Used when the runtime cannot be loaded.
const RUNTIME_DEFAULT = [
  ['init', 'Enrol an existing identity (hidden prompt or --secret-stdin), or --generate'],
  ['start', 'Start the per-user local service'], ['stop', 'Stop the local service'],
  ['status', 'Local Core service, device and identities'], ['whoami', 'Active agent identity, signer, device and session'],
  ['doctor', 'Check runtime, vault, permissions and modules'], ['context', 'Resolved session routing; context set|clear'],
  ['session', 'session start|show|end'], ['sessions list', 'List sessions for the active identity'],
  ['identities', 'identities list|use <npub>'], ['device', 'device show'],
  ['devices', 'Agent-device registration with NStack: devices challenge|prove|register|transfer|revoke|list|attest|self'],
  ['query', 'Read-only SQL over local state'], ['schema', 'Describe local SQL views'], ['search', 'Full-text search of local state'],
];
// Read-only local store commands a host-bridge job may run, scoped to its bound backend and workspace.
const HOST_LOCAL_READS = new Set(['query', 'schema', 'search']);
// Local commands that never need an identity; safe in any non-bridge mode.
const IDENTITY_FREE = new Set(['init', 'start', 'stop', 'doctor', 'device', 'identities']);
// Proposed public names without an implementation in any mode. Reported, never routed.
const PLANNED = [
  ['agents list', 'List agents and their devices'],
  ['canvas read', 'Read a canvas'],
  ['triggers list', 'List Autopilot triggers (no documented Autopilot route)'],
];
const BUILTIN = [
  ['diff', 'Compare JSON files or remote row revisions (diff --help)'],
  ['help', 'Show help (--json for machine-readable help)'],
  ['commands', 'List every command, its handler in each mode, aliases and legacy path (--json)'],
  ['capabilities', 'Report installed capabilities and the detected execution mode (--json)'],
  ['skills install', 'Install bundled skills into agent harnesses'],
  ['skills check', 'Verify installed skills match the package'],
  ['skills update', 'Install bundled skills, replacing drift with backups'],
  ['--version', 'Print the package version'],
];

const PAIRS = [['tasks', 'task'], ['docs', 'doc'], ['files', 'file'], ['threads', 'thread'], ['channels', 'channel'],
  ['scopes', 'scope'], ['workspaces', 'workspace'], ['approvals', 'approval'], ['workrooms', 'workroom'],
  ['attachments', 'attachment'], ['members', 'member'], ['goals', 'goal'], ['messages', 'message'], ['routines', 'routine']];
const OTHER_FORM = new Map(PAIRS.flatMap(([plural, single]) => [[plural, single], [single, plural]]));
const FD_SET = new Set(LEGACY_FLIGHTDECK.map(([path]) => path));
const FD_AREAS = new Set(LEGACY_FLIGHTDECK.map(([path]) => path.split(' ')[0]));
const TOP_AREAS = new Set(['dispatch', 'forgejo', 'topics']);
/** Bundled top-level groups; `session`/`sessions` belong to Core except for `session queue`. */
const isTopLevel = (first, second) => TOP_AREAS.has(first) || ((first === 'session' || first === 'sessions') && second === 'queue');

/** Generated alias table: `<plural|singular> <action>` → the bundled spelling. */
function nounAliases() {
  const aliases = { 'tasks update': 'task patch', 'sessions queue': 'session queue', 'chat send': 'chat create' };
  for (const path of FD_SET) {
    const [area, ...rest] = path.split(' ');
    const other = OTHER_FORM.get(area);
    if (!other || !rest.length) continue;
    const alias = [other, ...rest].join(' ');
    if (!FD_SET.has(alias) && !aliases[alias]) aliases[alias] = path;
  }
  return aliases;
}
export const FLIGHTDECK_ALIASES = Object.freeze(nounAliases());

/** Rename the mentions flag between the bundled (`--mentions-json`) and Core (`--mentions`) spellings. */
export function renameMentions(args, to) {
  const from = to === '--mentions' ? '--mentions-json' : '--mentions';
  return args.map(arg => arg === from ? to : arg.startsWith(`${from}=`) ? `${to}${arg.slice(from.length)}` : arg);
}

const leadingPair = args => (args[1] && !args[1].startsWith('-') ? `${args[0]} ${args[1]}` : null);

/**
 * Translate public CLI arguments into bundled-client arguments, or null when the
 * bundled client has no equivalent. Options and their values are passed through,
 * with `--mentions` renamed to the bundled `--mentions-json`.
 */
export function toLegacyArgs(args) {
  if (!args.length) return null;
  const [first, second, ...rest] = args;
  let out = null;
  if (first === FD) out = [...args];
  else if (first === 'sessions' && second === 'queue') out = ['session', 'queue', ...rest];
  else if (isTopLevel(first, second)) out = [...args];
  else {
    const pair = leadingPair(args);
    if (pair && FLIGHTDECK_ALIASES[pair]) out = [FD, ...FLIGHTDECK_ALIASES[pair].split(' '), ...rest];
    else if (FD_AREAS.has(first) || (OTHER_FORM.has(first) && FD_AREAS.has(OTHER_FORM.get(first)))) {
      const area = FD_AREAS.has(first) ? first : OTHER_FORM.get(first);
      // The bundled parser rejects `<area> --help` without an action; show the group help.
      if (args.some(arg => arg === '--help' || arg === '-h') && (!second || second.startsWith('-'))) {
        return area === 'context-tree' ? [FD, 'context-tree', 'help'] : [FD, '--help'];
      }
      out = [FD, area, ...args.slice(1)];
    }
  }
  return out && renameMentions(out, '--mentions-json');
}

/**
 * Translate public CLI arguments into the standalone Core spelling: plural nouns,
 * `chat send`, `me`, and `--mentions`. Unknown spellings are returned unchanged.
 */
export function toCoreArgs(args, coreRemote = CORE_REMOTE_DEFAULT) {
  const known = new Set(coreRemote);
  let out = [...args];
  if (out[0] === FD) out = out.slice(1);
  const triple = out[1] && !out[1].startsWith('-') && out[2] && !out[2].startsWith('-') ? `${out[0]} ${out[1]} ${out[2]}` : null;
  if (triple && !known.has(triple) && OTHER_FORM.has(out[0]) && known.has(`${OTHER_FORM.get(out[0])} ${out[1]} ${out[2]}`)) {
    out = [OTHER_FORM.get(out[0]), ...out.slice(1)];
  } else {
    const pair = leadingPair(out);
    if (pair && !known.has(pair)) {
      const mapped = CORE_SPELLING[pair] ?? (OTHER_FORM.has(out[0]) && known.has(`${OTHER_FORM.get(out[0])} ${out[1]}`)
        ? `${OTHER_FORM.get(out[0])} ${out[1]}` : null);
      if (mapped) out = [...mapped.split(' '), ...out.slice(2)];
      if (pair === 'doc get' && !out.includes('--body')) out.push('--body');
    }
  }
  return renameMentions(out, '--mentions');
}

function legacyCoreName(path, coreRemote) {
  if (coreRemote.includes(path)) return path;
  return CORE_SPELLING[path] && coreRemote.includes(CORE_SPELLING[path]) ? CORE_SPELLING[path] : null;
}

/**
 * Every command with its handler in each execution mode (null = unavailable there).
 * handlers: { 'host-bridge', managed, standalone } ∈ builtin | core | core-remote | host | bundled | broker | null.
 */
export function commandInventory({ runtimeCommands, coreRemote = CORE_REMOTE_DEFAULT } = {}) {
  const aliasesFor = target => Object.entries(FLIGHTDECK_ALIASES).filter(([, to]) => to === target).map(([alias]) => alias).sort();
  const runtime = (runtimeCommands?.length ? runtimeCommands.map(c => [c.command, c.summary]) : RUNTIME_DEFAULT);
  const entries = new Map();
  const add = (command, fields) => {
    const prev = entries.get(command);
    entries.set(command, prev ? { ...prev, ...fields, handlers: { ...prev.handlers, ...fields.handlers } } : {
      command, summary: '', group: 'cli', aliases: [], legacy: null, coreName: null, requires: [], available: true, ...fields,
    });
  };
  const modes = (host, managed, standalone) => ({ [MODES.host]: host, [MODES.managed]: managed, [MODES.standalone]: standalone });

  add('artefacts create', { summary: 'Create a self-contained HTML artefact (--path, --title)', group: 'content',
    handlers: modes('host', null, 'core-remote') });
  add('nostr publish', { summary: 'Request Mac approval to publish a kind 1 note as the bound bot',
    handlers: modes('host', null, null) });
  for (const [command, summary] of BUILTIN) add(command, { summary, handlers: modes('builtin', 'builtin', 'builtin') });
  for (const [command, summary] of runtime) {
    const managed = IDENTITY_FREE.has(command) ? 'core' : null;
    const host = command === 'doctor' ? 'core' : HOST_LOCAL_READS.has(command) ? 'host-local' : null;
    add(command, { summary, group: 'core', handlers: modes(host, managed, 'core'),
      ...(managed ? {} : { note: 'In a managed session, pass --as <npub> to use the standalone identity.' }) });
  }
  for (const [command, summary, group] of LEGACY_FLIGHTDECK) {
    const coreName = legacyCoreName(command, coreRemote);
    add(command, { summary, group, legacy: `${FD} ${command}`, aliases: aliasesFor(command), coreName,
      handlers: modes(coreName ? 'host' : null, 'bundled', coreName ? 'core-remote' : null) });
  }
  // Mode-specific meanings of identity commands.
  add('status', { summary: 'Managed: broker and NStack connectivity (bundled). Standalone: local Core service. --local forces the Core view.',
    handlers: modes('host', 'bundled', 'core') });
  add('context', { summary: 'Managed: dispatch routing (bundled). Host bridge: job routing. Standalone: session routing; context set|clear.',
    handlers: modes('host', 'bundled', 'core') });
  add('session review', { summary: 'Review a trusted agent reply by message UUID in the bound thread', handlers: modes('host', null, null) });
  add('whoami', { summary: 'Agent identity: broker identity when managed, host job agent on the Mac bridge, enrolled identity standalone.',
    handlers: modes('host', 'broker', 'core') });
  for (const [command, summary] of [['agents machines', 'List workspace machines and models'], ['agents status', 'Read latest approval or host event'], ['agents revise', 'Resubmit requested changes'], ['agents create', 'Submit a draft for owner approval']]) {
    add(command, { summary, group: 'automation', handlers: modes(null, 'broker', null) });
  }
  for (const [command, summary] of ROUTINE_SUBCOMMANDS) {
    add(command, {
      summary,
      group: 'automation',
      coreName: command,
      aliases: [command.replace(/^routines /, 'routine ')],
      handlers: modes('host', 'broker', 'core-remote'),
    });
  }
  for (const name of coreRemote) {
    if (entries.has(name) || Object.values(CORE_SPELLING).includes(name) && [...entries.values()].some(e => e.coreName === name)) continue;
    const legacyAlias = FLIGHTDECK_ALIASES[name];
    add(name, { summary: `Standalone Core: ${name}`, group: 'content', coreName: name,
      ...(legacyAlias ? { legacy: `${FD} ${legacyAlias}`, note: `Managed sessions use the bundled \`${legacyAlias}\` (its options differ).` } : {}),
      handlers: modes('host', legacyAlias ? 'bundled' : null, 'core-remote') });
  }
  for (const [command, { summary, route }] of Object.entries(AUTOPILOT_OPERATIONS)) {
    if (command === 'whoami') continue;
    add(command, { summary, group: 'automation', route, requires: ['managed-session'],
      handlers: modes(null, 'broker', command === 'sessions list' ? 'core' : null),
      ...(command === 'sessions list' ? { note: 'Managed: Autopilot sessions. Standalone: local Core sessions.' } : {}) });
  }
  for (const [command, summary] of LEGACY_TOP) {
    add(command, { summary, group: 'automation', legacy: command, requires: [command.startsWith('forgejo') ? 'forgejo' : 'autopilot', 'managed-session'],
      aliases: command.startsWith('session queue') ? [command.replace('session queue', 'sessions queue')] : [],
      handlers: modes(null, 'bundled', null) });
  }
  for (const [command, summary] of PLANNED) {
    add(command, { summary, group: 'planned', available: false, handlers: modes(null, null, null) });
  }
  return [...entries.values()];
}

export function nodeSupported(version = process.versions.node) {
  const parts = version.split('.').map(Number);
  for (let i = 0; i < MIN_NODE.length; i++) if (parts[i] !== MIN_NODE[i]) return (parts[i] ?? 0) > MIN_NODE[i];
  return true;
}

export function skillTargets(env = process.env, home = homedir()) {
  const config = env.XDG_CONFIG_HOME || join(home, '.config');
  return {
    codex: env.CODEX_HOME ? join(env.CODEX_HOME, 'skills') : join(home, '.agents/skills'),
    claude: join(env.CLAUDE_CONFIG_DIR || join(home, '.claude'), 'skills'),
    opencode: join(config, 'opencode/skills'),
    goose: join(config, 'goose/skills'),
    pi: join(env.PI_CODING_AGENT_DIR || join(home, '.pi/agent'), 'skills'),
    antigravity: join(home, '.gemini/config/skills'),
  };
}
const HARNESSES = Object.keys(skillTargets({}, '/'));
const TARGET_NAMES = ['both', 'all', ...HARNESSES];
const DIRECTORY_FLAGS = HARNESSES.map(name => `--${name}-dir`);

function skillsHelp(prog) {
  return `${prog} skills install|check|update [--target ${TARGET_NAMES.join('|')}] [--skill <name>] [--replace]
  Defaults to both (Claude and Codex). Use all for all six harnesses.
  Override a harness skill directory with ${DIRECTORY_FLAGS.join(', ')}.
  Install refuses drift unless --replace; update replaces drift. Backups live outside skill loading.`;
}

export function parseSkillsArgs(args, env = process.env, home = homedir()) {
  const action = args[0];
  if (!['install', 'check', 'update'].includes(action)) throw new Error('Use skills install, skills check or skills update.');
  const values = new Map(), selected = [];
  for (let i = 1; i < args.length; i++) {
    const flag = args[i];
    if (flag === '--replace' || flag === '--json') { values.set(flag, true); continue; }
    if (!['--target', '--skill', ...DIRECTORY_FLAGS].includes(flag)) throw new Error(`Unknown option ${flag}`);
    const value = args[++i];
    if (!value || value.startsWith('--')) throw new Error(`${flag} requires a value`);
    if (flag === '--skill') selected.push(value);
    else { if (values.has(flag)) throw new Error(`Duplicate option ${flag}`); values.set(flag, value); }
  }
  const target = values.get('--target') ?? 'both';
  if (!TARGET_NAMES.includes(target)) throw new Error(`--target must be one of: ${TARGET_NAMES.join(', ')}`);
  const names = target === 'all' ? HARNESSES : target === 'both' ? ['codex', 'claude'] : [target];
  const dirs = skillTargets(env, home);
  const targets = [...new Set(names.map(name => resolve(values.get(`--${name}-dir`) ?? dirs[name])))];
  return { action: action === 'update' ? 'install' : action, replace: action === 'update' || values.has('--replace'), targets, selected };
}

function bundledSkills(root) {
  try {
    return readdirSync(join(root, 'skills'), { withFileTypes: true })
      .filter(entry => entry.isDirectory() && existsSync(join(root, 'skills', entry.name, 'SKILL.md')))
      .map(entry => entry.name).sort();
  } catch (error) { if (error.code === 'ENOENT') return []; throw error; }
}

function readJson(path) { return JSON.parse(readFileSync(path, 'utf8')); }

/** Load core/runtime.mjs. Returns null only when that exact module is absent. */
export async function loadRuntime(url = new URL('./runtime.mjs', import.meta.url)) {
  if (!existsSync(fileURLToPath(url))) return null;
  const module = await import(url.href);
  if (typeof module.run !== 'function') throw new Error('core/runtime.mjs must export run(args).');
  return module;
}

/** Names of the standalone Core remote operations, or the audited defaults when unavailable. */
async function defaultCoreRemote() {
  try {
    const module = await import('./remote.mjs');
    if (typeof module.remoteCommands === 'function') return module.remoteCommands().map(c => c.name);
  } catch (error) { if (error.code !== 'ERR_MODULE_NOT_FOUND') throw error; }
  return CORE_REMOTE_DEFAULT;
}

/** Host-bridge io: jobs share the agent's local store (sync, offline reads, search) like standalone sessions. */
export async function hostBridgeIo(io = {}) {
  const { ambulandoHome } = await import('./service-paths.mjs');
  const home = ambulandoHome(io.env ?? process.env);
  return { openStore: async ({ npub }) => (await import('./store.mjs')).openStore({ root: home, npub }), ...io };
}

async function defaultRunHost(args, io) {
  const { runHost } = await import('./host.mjs');
  return runHost(args, await hostBridgeIo(io));
}

async function defaultRunAutopilot(args, io) {
  const { runAutopilot } = await import('./managed-autopilot.mjs');
  return runAutopilot(args, io);
}

function defaultBunVersion() {
  const result = spawnSync('bun', ['--version'], { encoding: 'utf8' });
  return result.status === 0 ? result.stdout.trim() : null;
}

/** Replace the bundled client's `ambulando flightdeck …` wording with the public command names. */
export function flattenLegacyText(text, prog = 'ambulando') {
  return text
    .replace(/\b(?:bun clis\/ambulando\.ts|ambulando(?:-cli)?) flightdeck (?=[a-z-])/g, `${prog} `)
    .replace(/\b(?:bun clis\/ambulando\.ts|ambulando(?:-cli)?) flightdeck <command>/g, `${prog} <command>`)
    .replace(/\bUse ambulando --help\b/g, `Use ${prog} --help`)
    .replace(/\bUse ambulando flightdeck --help\b/g, `Use ${prog} --help`);
}

const isHelpRequest = args => args.includes('--help') || args.includes('-h') || args[1] === 'help' || args[2] === 'help';

/**
 * Run the bundled client. With `flatten`, help output and errors are rewritten to the
 * public command names; ordinary stdout (record data) is streamed unchanged.
 */
function defaultSpawnLegacy(root, legacyArgs, { flatten = null, env } = {}) {
  const help = flatten && isHelpRequest(legacyArgs);
  const stdio = flatten ? ['inherit', help ? 'pipe' : 'inherit', 'pipe'] : 'inherit';
  const result = spawnSync('bun', [join(root, 'cli/ambulando.js'), ...legacyArgs], { stdio, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (result.error?.code === 'ENOENT') throw Object.assign(new Error('Bun is required for this Ambulando operation. Install Bun, then retry; no service restart is needed.'), { code: 'bun_unavailable' });
  if (result.error) throw result.error;
  if (help && result.stdout) process.stdout.write(flattenLegacyText(result.stdout, flatten));
  if (flatten && result.stderr) process.stderr.write(flattenLegacyText(result.stderr, flatten));
  return result.status ?? 1;
}

export function capabilities({ root = ROOT, runtimePresent, bunVersion, env = process.env, home = homedir(), mode } = {}) {
  const pkg = readJson(join(root, 'package.json'));
  const legacyBundle = existsSync(join(root, 'cli/ambulando.js'));
  let provenance = null;
  try { provenance = readJson(join(root, 'cli/provenance.json')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const detected = mode ?? detectMode(env, []);
  return {
    ok: true,
    name: pkg.name,
    version: pkg.version,
    bins: Object.keys(pkg.bin ?? {}),
    node: { version: process.versions.node, required: `>=${MIN_NODE.join('.')}`, supported: nodeSupported() },
    authority: 'NStack is authoritative; mutations go through supported commands, never local SQL.',
    mode: { current: detected.mode, missing: detected.missing,
      precedence: [MODES.host, MODES.managed, MODES.standalone], standaloneOverride: '--as <npub> (not on the host bridge)' },
    core: { runtime: runtimePresent, module: 'core/runtime.mjs' },
    autopilot: { operations: Object.keys(AUTOPILOT_OPERATIONS), requires: 'managed session (WINGMAN_CAPABILITY, SESSION_ID, WINGMAN_URL)' },
    legacy: {
      bundle: legacyBundle, bun: bunVersion, available: legacyBundle && Boolean(bunVersion),
      commit: provenance?.commit ?? null, compatibilityPrefix: FD,
    },
    planned: PLANNED.map(([command]) => command),
    skills: { bundled: bundledSkills(root), harnesses: skillTargets(env, home), targets: TARGET_NAMES },
    discovery: ['help --json', 'commands --json', 'capabilities --json', 'context --json', 'doctor --json'],
  };
}

function helpText(prog, inventory, mode) {
  const groups = {};
  for (const item of inventory) (groups[item.group] ??= []).push(item);
  const lines = [`Ambulando CLI (${BIN_NAMES.join(', ')})`, '', `Usage: ${prog} <command> [options]`,
    `Current mode: ${mode.mode} (precedence: Mac host bridge, managed Autopilot session, standalone identity).`, ''];
  for (const [group, items] of Object.entries(groups)) {
    lines.push(`${group}:`);
    for (const item of items) {
      const here = item.handlers[mode.mode];
      const tag = !item.available ? ' [planned]' : here ? '' : ` [not in ${mode.mode} mode]`;
      lines.push(`  ${item.command.padEnd(32)} ${item.summary}${tag}`);
    }
    lines.push('');
  }
  lines.push(skillsHelp(prog), '',
    'Singular and plural nouns are interchangeable (task show = tasks show). --mentions and --mentions-json are aliases.',
    `In a managed session, --as <npub> selects the standalone identity. "${prog} ${FD} <command>" uses the Mac bridge in host jobs and the bundled client elsewhere.`,
    `Machine-readable: ${prog} commands --json, ${prog} capabilities --json, ${prog} help --json.`);
  return lines.join('\n');
}

const commandName = args => {
  const end = args.findIndex(arg => arg.startsWith('-'));
  return (end < 0 ? args : args.slice(0, end)).slice(0, 2).join(' ');
};
const matchCoreRemote = (args, coreRemote) => {
  const end = args.findIndex(arg => arg.startsWith('-'));
  const words = end < 0 ? args : args.slice(0, end);
  for (const width of [3, 2, 1]) {
    if (words.length < width) continue;
    const candidate = words.slice(0, width).join(' ');
    if (coreRemote.includes(candidate)) return candidate;
  }
  return null;
};
/** True when bundled-client args name an operation the bundled client implements (or ask for its help). */
function legacyKnows(legacyArgs) {
  if (legacyArgs[0] !== FD) return true;
  const words = legacyArgs.slice(1);
  const end = words.findIndex(arg => arg.startsWith('-'));
  const lead = end < 0 ? words : words.slice(0, end);
  return isHelpRequest(legacyArgs) || FD_SET.has(lead.slice(0, 2).join(' ')) || FD_SET.has(lead[0] ?? '');
}
const operatorKey = (args, env) => flagValue(args, '--key') !== undefined || Boolean(env.WINGMAN_NSEC?.trim());
const withoutFlag = (args, name) => args.filter(arg => arg !== name);

/**
 * Route one invocation. Returns the numeric exit code.
 * io: { stdout, stderr, env, home, root, prog, loadRuntime, spawnLegacy, bunVersion, runHost, runAutopilot, coreRemote, fetch }
 */
export async function main(args, io = {}) {
  const out = io.stdout ?? (text => process.stdout.write(`${text}\n`));
  const err = io.stderr ?? (text => process.stderr.write(`${text}\n`));
  const env = io.env ?? process.env, home = io.home ?? homedir(), root = io.root ?? ROOT;
  const prog = io.prog ?? (BIN_NAMES.includes(basename(process.argv[1] ?? '')) ? basename(process.argv[1]) : 'ambulando');
  const json = args.includes('--json');
  const fail = (message, code = 'error', extra = {}) => {
    err(JSON.stringify({ ok: false, code, error: message, ...extra }));
    return EXIT_BY_CODE[code] ?? EXIT.error;
  };
  try {
    const mode = detectMode(env, args);
    // A compatibility prefix must never switch a helper-bound job to Bun.
    if (mode.mode === MODES.host && args[0] === FD) {
      args = args.slice(1);
      if (args.includes('--help') || args.includes('-h')) args = ['help'];
      if ([FD, 'skills'].includes(args[0])) return fail('Unsupported Flight Deck command', 'unknown_command');
    }
    const [first, second] = args;
    if (first === '--version' || first === '-V') { out(readJson(join(root, 'package.json')).version); return 0; }
    if (!(io.nodeSupported ?? nodeSupported)()) {
      return fail(`Node.js >=${MIN_NODE.join('.')} is required (found ${process.versions.node}).`, 'unsupported_node');
    }
    if (first === 'diff') {
      const usage = `${prog} diff OLD.json NEW.json [--json]\n${prog} diff --workspace UUID --app NPUB --namespace APP_SLUG --table TABLE --record [ACTOR_UUID/]ID --from VERSION [--to VERSION|latest] [--json]`;
      if (args.includes('--help') || args.includes('-h')) {
        const help = 'Offline snapshot comparison. Object keys sorted, arrays positional. JSON Pointer paths ("" for root). Missing sides omitted in JSON. Both outcomes exit 0. Remote reads retained row versions, defaulting to latest. Quick Data compares decoded payload_json.';
        out(json ? JSON.stringify({ ok: true, usage, help }) : usage + '\n' + help);
        return 0;
      }
      const files = args.slice(1).filter(arg => arg !== '--json');
      const remote = files.some(file => file.startsWith('--'));
      if (!remote && (files.length !== 2 || files.some(file => file.startsWith('-')))) return fail(usage, 'usage');
      const { diffFiles, formatDiff } = await import('./diff.mjs');
      try {
        const result = remote
          ? await (await import('./history.mjs')).historyDiff(files, { mode: mode.mode, env, root, fetch: io.fetch })
          : diffFiles(...files);
        out(json ? JSON.stringify(result) : formatDiff(result));
        return 0;
      } catch (error) {
        return fail(error.message, remote && error.code || 'diff_error');
      }
    }
    const runtimeLoader = io.loadRuntime ?? loadRuntime;
    const bunVersion = () => (io.bunVersion ?? defaultBunVersion)();
    const inventory = async () => {
      const runtime = await runtimeLoader().catch(() => null);
      return commandInventory({ runtimeCommands: runtime?.commands, coreRemote: io.coreRemote ?? await defaultCoreRemote() });
    };
    if (!first || first === 'help' || first === '--help' || first === '-h') {
      if (json) out(JSON.stringify({ ok: true, usage: `${prog} <command> [options]`, bins: BIN_NAMES, mode: mode.mode,
        compatibilityPrefix: FD, commands: await inventory(), skills: skillsHelp(prog) }, null, 2));
      else out(helpText(prog, await inventory(), mode));
      return 0;
    }
    if (first === 'commands') {
      const commands = await inventory();
      if (json) out(JSON.stringify({ ok: true, mode: mode.mode, commands, aliases: FLIGHTDECK_ALIASES }, null, 2));
      else out(commands.map(item => `${item.command.padEnd(32)} ${String(item.handlers[mode.mode] ?? (item.available ? 'unavailable' : 'planned')).padEnd(12)} ${item.legacy ?? ''}`).join('\n'));
      return 0;
    }
    if (first === 'capabilities') {
      const runtime = await runtimeLoader();
      const result = capabilities({ root, runtimePresent: Boolean(runtime), bunVersion: bunVersion(), env, home, mode });
      out(json ? JSON.stringify(result, null, 2) : Object.entries(result).map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join('\n'));
      return 0;
    }
    if (first === 'skills') {
      if (!second || ['help', '--help', '-h'].includes(second) || args.includes('--help')) { out(skillsHelp(prog)); return 0; }
      const plan = parseSkillsArgs(args.slice(1), env, home);
      const result = await manageSkills({ source: join(root, 'skills'), ...plan,
        backupRoot: join(home, '.local/state/ambulando/skill-backups') });
      out(JSON.stringify(result, null, 2));
      return result.ok ? 0 : 1;
    }
    const spawnLegacy = (legacyArgs, flatten) => (io.spawnLegacy ?? defaultSpawnLegacy)(root, legacyArgs, { flatten: flatten ? prog : null, env });
    // Explicit compatibility path: unchanged bundled behaviour.
    if (first === FD) return spawnLegacy([...args], false);

    const name = commandName(args);
    if (first === 'agents' && ['machines', 'create', 'revise', 'status', '--help', '-h'].includes(second)) {
      if (args.includes('--help') || args.includes('-h')) {
        out(`ambulando agents machines
ambulando agents create --agent UUID --event UUID --config FILE
ambulando agents revise --agent UUID --event UUID --previous CHANGE_REQUEST_UUID --revision NEXT_NUMBER --config FILE
ambulando agents status --agent UUID
Machines support v7 through v9, v11 and v12. Create, revise and status require workspace manifest v9, v11 or v12.
Managed workspace only. All commands support --json. Chief of Staff proposals require owner approval.
Generate fresh UUIDs for a new agent and each event. Keep agent ID on revision. Retry identical files and IDs only.
Use a private chmod 600 JSON file without secrets. Match harness/model_id to an offered machine.
Use model_id "default" for bare codex or claude_code offers.
{"machine_binding_id":"UUID","name":"Scout","harness":"codex","model_id":"example","instructions":"Research only","working_folder":"/work/scout","folders":[{"path":"/work/scout","mode":"read_only"}],"internet":"off","instructors":[]}
Folders allow read_only or read_write. Internet allows off, 24h, 7d or always. Instructors are npubs.
Approval waits for a target claim. Only provisioned confirms completion. Check reason for changes or failure.`);
        return 0;
      }
      if (mode.mode !== MODES.managed) return fail('Managed session required', 'missing_context');
      out(JSON.stringify(await runAgents(args, env, root), null, 2));
      return 0;
    }
    const planned = PLANNED.find(([path]) => name === path || first === path);
    if (planned) return fail(`${planned[0]} is not implemented yet: ${planned[1]}.`, 'not_implemented');
    const isRoutineCommand = first === 'routines' || first === 'routine';
    const runRoutines = async () => {
      const result = await (io.runRoutines ?? runRoutinesCommand)(args, { env, fetchImpl: io.fetch ?? globalThis.fetch });
      if (result.ok === false) {
        return fail(result.error?.message ?? 'routine command failed', result.error?.code ?? 'error',
          result.error?.status ? { status: result.error.status } : {});
      }
      if (result.command === 'routines help' && !json) out(result.help);
      else out(JSON.stringify(result, null, 2));
      return 0;
    };
    if (isRoutineCommand) {
      const offlineRoutine = !second || second === 'help' || args.includes('--help') || args.includes('-h')
        || second === 'validate'
        || (second === 'preview' && (args.includes('--file') || args.includes('--draft-json') || args.includes('--name')));
      if (offlineRoutine) return runRoutines();
    }
    const autopilot = autopilotOperation(args);
    const runAutopilot = async () => {
      try {
        const result = await (io.runAutopilot ?? defaultRunAutopilot)(args, { env, fetch: io.fetch ?? globalThis.fetch });
        out(JSON.stringify(result, null, 2));
        return 0;
      } catch (error) {
        return fail(error.message, error.code ?? 'error', error.status ? { status: error.status } : {});
      }
    };
    const runtimeRun = async (runtimeArgs, runtimeEnv) => {
      const runtime = await runtimeLoader();
      if (!runtime) return { missing: true };
      const code = await runtime.run([...runtimeArgs], { env: runtimeEnv });
      if (code === null || code === undefined) return { declined: true };
      if (!Number.isInteger(code)) throw new Error('core/runtime.mjs run(args) must return an integer exit code or null.');
      return { code };
    };

    // 1. Mac host bridge: the helper signs; nothing falls back to a local identity.
    if (mode.mode === MODES.host) {
      if (args.some(arg => arg === '--key' || arg.startsWith('--key='))) {
        return fail('--key is refused inside a Mac host bridge job.', 'host_bridge_only');
      }
      if (args.some(arg => arg === '--as' || arg.startsWith('--as='))) {
        return fail('--as is refused inside a Mac host bridge job: the job runs only as its helper-signed agent.', 'host_bridge_only');
      }
      if (first === 'host' || (first === 'session' && second === 'review')) return (io.runHost ?? defaultRunHost)(args, { env });
      if (['context', 'status', 'whoami'].includes(first)) {
        return (io.runHost ?? defaultRunHost)(['host', first === 'context' ? 'context' : 'status', ...args.slice(1).filter(a => a.startsWith('-'))], { env });
      }
      if (first === 'doctor') {
        const result = await runtimeRun(args, env);
        return result.code ?? fail('doctor needs the Ambulando Core runtime, which is not installed.', 'core_unavailable');
      }
      if (autopilot || isTopLevel(first, second)) {
        return fail(`${name} needs a managed Autopilot session; the Mac host bridge does not provide one.`, 'requires_managed_session');
      }
      // Local reads of the helper-authenticated agent's store, limited to the job's backend and workspace.
      if (HOST_LOCAL_READS.has(first)) return (io.runHost ?? defaultRunHost)(args, { env });
      if (RUNTIME_DEFAULT.some(([path]) => path.split(' ')[0] === first)) {
        return fail(`${first} uses a local Ambulando identity, which is disabled inside a Mac host bridge job.`, 'host_bridge_only');
      }
      return (io.runHost ?? defaultRunHost)(toCoreArgs(args, io.coreRemote ?? await defaultCoreRemote()), { env });
    }

    // 2. Managed Autopilot session: dispatch routing and the broker identity win.
    if (mode.mode === MODES.managed) {
      if (IDENTITY_FREE.has(first)) {
        // Local administration; doctor keeps the broker variables so it can report them.
        const result = await runtimeRun(args, first === 'doctor' ? env : standaloneEnv(env));
        if (result.code !== undefined) return result.code;
        return fail(`${first} needs the Ambulando Core runtime, which ${result.missing ? 'is not installed' : 'declined it'}.`, 'core_unavailable');
      }
      if (first === 'status' && args.includes('--local')) {
        const result = await runtimeRun(withoutFlag(args, '--local'), env);
        if (result.code !== undefined) return result.code;
        return fail('status --local needs the Ambulando Core runtime, which is not installed.', 'core_unavailable');
      }
      if (mode.missing.length) {
        return fail(`managed session is missing ${mode.missing.join(', ')}; set it or pass --as <npub> for the standalone identity.`,
          'missing_context', { missing: mode.missing });
      }
      if (first === 'context' && second && !second.startsWith('-') && second !== 'show') {
        return fail(`context ${second} is unavailable in a managed session: routing comes from the dispatch. Pass explicit --workspace/--channel/--thread flags, or --as <npub> for a standalone session.`, 'managed_session');
      }
      if (autopilot) return runAutopilot();
      if (isRoutineCommand) return runRoutines();
      const legacyArgs = toLegacyArgs(first === 'context' ? ['context', ...args.slice(second === 'show' ? 2 : 1)] : args);
      if (legacyArgs && legacyKnows(legacyArgs)) return spawnLegacy(legacyArgs, true);
      if (RUNTIME_DEFAULT.some(([path]) => path.split(' ')[0] === first)) {
        return fail(`${first} uses the standalone identity; in a managed session pass --as <npub> to select it.`, 'managed_session');
      }
      const coreRemote = io.coreRemote ?? await defaultCoreRemote();
      const core = matchCoreRemote(toCoreArgs(args, coreRemote), coreRemote);
      if (core) {
        return fail(`${core} is a standalone Core operation; in a managed session pass --as <npub> to run it with the standalone identity.`, 'managed_session');
      }
      // Unrecognised action in a bundled area: let the bundled client report its own usage.
      if (legacyArgs) return spawnLegacy(legacyArgs, true);
      return fail(`Unknown command: ${args.join(' ')}. Use ${prog} commands --json.`, 'unknown_command');
    }

    // 3. Standalone Ambulando Core identity (also a managed session with --as).
    const coreRemote = io.coreRemote ?? await defaultCoreRemote();
    // whoami and sessions list have standalone Core meanings; other Autopilot reads need the broker.
    if (autopilot && !['whoami', 'sessions list'].includes(autopilot.name)) {
      return fail(`${autopilot.name} needs an authorised Autopilot connection (a managed agent session).`, 'requires_managed_session');
    }
    if (isTopLevel(first, second)) {
      // The topic index reads through the capability broker only; an operator key cannot serve it.
      if (operatorKey(args, env) && first !== 'topics') return spawnLegacy(toLegacyArgs(args), true);
      return fail(`${name} needs a managed Autopilot session (WINGMAN_CAPABILITY and SESSION_ID).`, 'requires_managed_session');
    }
    const coreArgs = toCoreArgs(withoutFlag(args, '--local'), coreRemote);
    const result = await runtimeRun(coreArgs, standaloneEnv(env));
    if (result.code !== undefined) return result.code;
    const matchedCore = matchCoreRemote(coreArgs, coreRemote);
    const coreName = matchedCore ?? commandName(coreArgs);
    // Operator-key compatibility: the bundled client accepts --key / WINGMAN_NSEC.
    if (operatorKey(args, env)) {
      const legacyArgs = toLegacyArgs(args);
      if (legacyArgs) return spawnLegacy(legacyArgs, true);
    }
    if (result.missing && (matchedCore || RUNTIME_DEFAULT.some(([path]) => path.split(' ')[0] === coreArgs[0]))) {
      return fail(`${coreName} needs the Ambulando Core runtime, which is not installed.`, 'core_unavailable');
    }
    if (matchedCore || RUNTIME_DEFAULT.some(([path]) => path.split(' ')[0] === coreArgs[0])) {
      return fail(`${coreName} needs an enrolled identity. Run \`${prog} init\`, select one with --as <npub>, or run inside a managed session.`, 'no_identity');
    }
    if (toLegacyArgs(args)) {
      return fail(`${name} is only available in a managed Autopilot session; standalone Core does not implement it.`, 'standalone_unsupported');
    }
    return fail(`Unknown command: ${args.join(' ')}. Use ${prog} commands --json.`, 'unknown_command');
  } catch (error) {
    return fail(error.message, typeof error.code === 'string' && /^[a-z0-9_]{1,64}$/.test(error.code) ? error.code : 'error');
  }
}
