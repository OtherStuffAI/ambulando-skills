// Documentation tests: every `ambulando-cli` command shown in the packaged skills and
// README must resolve to a command the router actually serves, with options the
// serving client accepts. Commands are never executed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { ROOT, commandInventory, toLegacyArgs } from '../core/router.mjs';

function markdownFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return markdownFiles(path);
    return entry.name.endsWith('.md') ? [path] : [];
  });
}

const DOCS = [...markdownFiles(join(ROOT, 'skills')), join(ROOT, 'README.md')];

/** Shell-like split that keeps quoted strings together. */
function tokens(line) {
  return [...line.matchAll(/'[^']*'|"[^"]*"|\S+/g)].map(match => match[0]);
}

/** { file, line, source: 'block'|'inline', args } for each documented invocation. */
function documentedCommands() {
  const found = [];
  for (const file of DOCS) {
    const text = readFileSync(file, 'utf8');
    const rel = relative(ROOT, file);
    let inBlock = false, pending = '';
    for (const raw of text.split('\n')) {
      if (/^\s*```/.test(raw)) { inBlock = !inBlock; pending = ''; continue; }
      if (inBlock) {
        const line = pending + raw.trim();
        if (line.endsWith('\\')) { pending = `${line.slice(0, -1)} `; continue; }
        pending = '';
        if (line.startsWith('ambulando-cli ')) found.push({ file: rel, line, source: 'block', args: tokens(line).slice(1) });
        continue;
      }
      for (const match of raw.matchAll(/`(ambulando-cli [^`]+)`/g)) {
        found.push({ file: rel, line: match[1], source: 'inline', args: tokens(match[1]).slice(1) });
      }
    }
  }
  return found;
}

/** Leading command words, stopping at options, placeholders, quoted values and ellipses. */
function commandWords(args) {
  const words = [];
  for (const arg of args) {
    if (/^[-<'"…]/.test(arg) || arg.includes('…')) break;
    words.push(arg);
  }
  return words;
}

function options(args) {
  return args.filter(arg => arg.startsWith('--')).map(arg => arg.slice(2).split('=')[0]);
}

/** Per-command option table of the bundled Flight Deck client (cli/ambulando.js). */
function legacyOptionTable() {
  const source = readFileSync(join(ROOT, 'cli/ambulando.js'), 'utf8');
  // Top-level (`var x = {` … `\n};`) or lazily initialised module (`  x = {` … `\n  };`).
  const block = name => {
    const match = new RegExp(`^( *)(?:var )?${name} = \\{`, 'm').exec(source);
    assert.ok(match, `bundle defines ${name}`);
    return source.slice(match.index, source.indexOf(`\n${match[1]}};`, match.index));
  };
  // Goal Tree commands share flag strings, including goalEdit = goalFields + " ...".
  function sharedFlags(name) {
    const match = new RegExp(`\\b${name} = (?:(goalFields) \\+ )?"([^"]*)"`).exec(source);
    assert.ok(match, `bundle defines ${name}`);
    return (match[1] ? sharedFlags(match[1]) : '') + match[2];
  }
  const entries = text => Object.fromEntries([...text.matchAll(/^\s*"?([a-z][a-z _-]*?)"?: (?:"([^"]*)"|(goalFields|goalEdit|goalLink)\b)/gm)]
    .map(([, command, flags, shared]) => [command, (flags ?? sharedFlags(shared)).split(' ').filter(Boolean)]));
  const common = source.match(/var common = "([^"]*)"/)[1].split(' ');
  // The bundle applies freshAppCommandOptions over commands with Object.assign.
  return { common, commands: { ...entries(block('commands')), ...entries(block('freshAppCommandOptions')) } };
}

// Options read by the bundled dispatch and session queue parsers (clis/dispatch.ts,
// session-queue in cli/ambulando.js). Update with the bundle.
const TOP_OPTIONS = {
  dispatch: ['agent', 'prompt', 'prompt-file', 'directory', 'name', 'callback', 'callback-session', 'url'],
  'session queue': ['session', 'revision', 'reason', 'url', 'claim-token', 'resolution', 'json', 'bot-crypto'],
};
// Goal Tree options from Autopilot (src/flightdeck-pg/cli-options.ts), used when the
// checked-in public bundle predates Goal Tree; bundles with Goal Tree take precedence.
const GOAL_TREE_FIELDS = ['channel', 'name', 'description', 'start', 'deadline', 'status', 'blocker', 'deliverable', 'x', 'y'];
const GOAL_TREE_EDIT = [...GOAL_TREE_FIELDS, 'expected-revision'];
const GOAL_TREE_LINK = ['channel', 'relation', 'other', 'expected-revision'];
const GOAL_TREE_OPTIONS = {
  'goal-tree list': ['channel'],
  'goal-tree show': ['channel'],
  'goal-tree create': GOAL_TREE_FIELDS,
  'goal-tree edit': GOAL_TREE_EDIT,
  'goal-tree link': GOAL_TREE_LINK,
  'goal-tree unlink': GOAL_TREE_LINK,
  'goal-tree add-predecessor': GOAL_TREE_EDIT,
  'goal-tree add-following': GOAL_TREE_EDIT,
  'goal-tree add-child': GOAL_TREE_EDIT,
};

const BUILTINS = new Set(['help', '--help', 'commands', 'capabilities', '--version', 'skills']);

async function runtimeCommands() {
  const url = new URL('../core/runtime.mjs', import.meta.url);
  if (!existsSync(url)) return [];
  const module = await import(url.href);
  return (module.commands ?? []).map(entry => entry.command);
}

/** Resolve documented words to { kind, path } or null. Prose may name a command group. */
function resolve(words, inventory, runtime, { group = false } = {}) {
  const joined = words.join(' ');
  if (BUILTINS.has(words[0])) return { kind: 'builtin', path: words[0] };
  for (const item of inventory) {
    if (item.command === joined) return { kind: item.handler, path: item.command, item };
    if (item.aliases.includes(joined)) return { kind: item.handler, path: item.command, item };
  }
  if (words.length === 2 && words[1] === 'help' && inventory.some(item => item.command.startsWith(`${words[0]} `))) {
    return { kind: 'area-help', path: joined };
  }
  if (runtime.includes(joined) || runtime.includes(words[0])) return { kind: 'core', path: joined };
  if (group && inventory.some(item => item.command.startsWith(`${joined} `))) return { kind: 'group', path: joined };
  return null;
}

test('documentation shows ambulando-cli commands', () => {
  assert.ok(documentedCommands().length >= 30, 'expected the skills and README to document CLI commands');
});

test('code examples use ambulando-cli without the flightdeck prefix or the Autopilot wingman entrypoint', () => {
  for (const file of DOCS) {
    const text = readFileSync(file, 'utf8');
    const blocks = [...text.matchAll(/```[^\n]*\n([\s\S]*?)```/g)].map(match => match[1]);
    // The platform component map documents the Autopilot checkout's own entrypoints.
    const checkoutReference = relative(ROOT, file) === 'skills/wingman-be-free-platform/references/component-map.md';
    for (const block of blocks) {
      assert.doesNotMatch(block, /^\s*ambulando(-cli)? flightdeck /m, `${relative(ROOT, file)} code block uses the flightdeck prefix`);
      assert.doesNotMatch(block, /^\s*ambulando (?!-)/m, `${relative(ROOT, file)} code block uses the ambulando alias instead of ambulando-cli`);
      if (!checkoutReference) assert.doesNotMatch(block, /clis\/wingman\.ts/, `${relative(ROOT, file)} code block uses the Autopilot checkout entrypoint`);
    }
  }
});

test('every documented ambulando-cli command resolves to a routed command', async () => {
  const inventory = commandInventory();
  const runtime = await runtimeCommands();
  const failures = [];
  for (const doc of documentedCommands()) {
    let args = doc.args;
    if (args[0] === 'flightdeck') {
      if (doc.source === 'block') failures.push(`${doc.file}: ${doc.line} (prefixed code example)`);
      args = args.slice(1);
    }
    let words = commandWords(args);
    if (!words.length && BUILTINS.has(args[0])) words = [args[0]]; // `--help`, `--version`
    if (!words.length && args.every(arg => arg.startsWith('<') || arg === '…')) continue; // e.g. `flightdeck <command>`
    if (!resolve(words, inventory, runtime, { group: doc.source === 'inline' })) failures.push(`${doc.file}: ${doc.line}`);
  }
  assert.deepEqual(failures, []);
});

test('documented options are accepted by the client that serves the command', () => {
  const inventory = commandInventory();
  const table = legacyOptionTable();
  const failures = [];
  for (const doc of documentedCommands()) {
    const args = doc.args[0] === 'flightdeck' ? doc.args.slice(1) : doc.args;
    const resolved = resolve(commandWords(args), inventory, []);
    if (!resolved?.item?.legacy) continue;
    const legacy = toLegacyArgs(args);
    assert.ok(legacy, `${doc.file}: ${doc.line} has no legacy translation`);
    let allowed;
    if (resolved.item.legacy.startsWith('dispatch ')) allowed = TOP_OPTIONS.dispatch;
    else if (resolved.item.legacy.startsWith('session queue ')) allowed = TOP_OPTIONS['session queue'];
    else if (resolved.item.legacy.startsWith('flightdeck ')) {
      const path = resolved.item.legacy.slice('flightdeck '.length);
      const commandOptions = table.commands[path] ?? GOAL_TREE_OPTIONS[path];
      if (!commandOptions) { failures.push(`${doc.file}: ${path} missing from the bundle option table`); continue; }
      allowed = [...table.common, ...commandOptions];
    } else continue;
    for (const option of options(args)) {
      if (!allowed.includes(option)) failures.push(`${doc.file}: ${doc.line} (--${option})`);
    }
  }
  assert.deepEqual(failures, []);
});

test('README states the package Node.js requirement and both executables', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  const readme = readFileSync(join(ROOT, 'README.md'), 'utf8');
  const minimum = pkg.engines.node.replace(/^>=/, '').replace(/\.0$/, '');
  assert.match(readme, new RegExp(`Node\\.js ${minimum.replace(/\./g, '\\.')} or later`));
  for (const bin of Object.keys(pkg.bin)) assert.match(readme, new RegExp(`\`${bin}\``));
});
