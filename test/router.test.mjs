import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, readFile, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  main, toLegacyArgs, toCoreArgs, flattenLegacyText, commandInventory, FLIGHTDECK_ALIASES, parseSkillsArgs, nodeSupported, loadRuntime, ROOT,
  hostBridgeIo,
} from '../core/router.mjs';

function harness(overrides = {}) {
  const out = [], err = [], legacy = [], runtimeCalls = [];
  const io = {
    stdout: text => out.push(text), stderr: text => err.push(text), prog: 'ambulando',
    env: {}, home: '/nonexistent-home', bunVersion: () => '1.0.0',
    loadRuntime: async () => null,
    spawnLegacy: (_root, args) => { legacy.push(args); return 0; },
    ...overrides,
  };
  if (overrides.runtime) io.loadRuntime = async () => ({ run: async args => { runtimeCalls.push(args); return overrides.runtime(args); } });
  return { io, out, err, legacy, runtimeCalls };
}

const MANAGED = { WINGMAN_CAPABILITY: 'cap', SESSION_ID: 's1', WINGMAN_URL: 'http://127.0.0.1:9' };
const BRIDGE = { AMBULANDO_HOST_BRIDGE: 'v1', WINGMAN_CAPABILITY: 'cap', SESSION_ID: 's1', WINGMAN_URL: 'http://127.0.0.1:9' };

function routed(overrides = {}) {
  const h = harness(overrides);
  h.host = []; h.autopilot = [];
  h.io.runHost = async args => { h.host.push(args); return 0; };
  h.io.runAutopilot = async args => { h.autopilot.push(args); return { ok: true, command: args.join(' ') }; };
  return h;
}

test('bundled spellings: plural/singular nouns and mentions flag aliases', () => {
  assert.deepEqual(toLegacyArgs(['tasks', 'list', '--channel', 'c', '--json']), ['flightdeck', 'tasks', 'list', '--channel', 'c', '--json']);
  assert.deepEqual(toLegacyArgs(['context', '--json']), ['flightdeck', 'context', '--json']);
  assert.deepEqual(toLegacyArgs(['thread', 'read', 't1', '--limit', '50']), ['flightdeck', 'thread', 'read', 't1', '--limit', '50']);
  assert.deepEqual(toLegacyArgs(['context-tree', 'list', '--scope', 's']), ['flightdeck', 'context-tree', 'list', '--scope', 's']);
  assert.deepEqual(toLegacyArgs(['flightdeck', 'tasks', 'list']), ['flightdeck', 'tasks', 'list']);
  assert.deepEqual(toLegacyArgs(['tasks', '--help']), ['flightdeck', '--help']);
  assert.deepEqual(toLegacyArgs(['context-tree', '-h']), ['flightdeck', 'context-tree', 'help']);
  assert.deepEqual(toLegacyArgs(['tasks', 'list', '--help']), ['flightdeck', 'tasks', 'list', '--help']);
  assert.deepEqual(toLegacyArgs(['tasks', 'comment', 'x', '--body', 'hi']), ['flightdeck', 'task', 'comment', 'x', '--body', 'hi']);
  assert.deepEqual(toLegacyArgs(['tasks', 'update', 'x', '--json-file', 'p.json']), ['flightdeck', 'task', 'patch', 'x', '--json-file', 'p.json']);
  assert.deepEqual(toLegacyArgs(['files', 'download', 'f', '--out', 'o']), ['flightdeck', 'file', 'download', 'f', '--out', 'o']);
  assert.deepEqual(toLegacyArgs(['task', 'list']), ['flightdeck', 'tasks', 'list']);
  assert.deepEqual(toLegacyArgs(['member', 'list']), ['flightdeck', 'members', 'list']);
  assert.deepEqual(toLegacyArgs(['goals', 'show']), ['flightdeck', 'goal', 'show']);
  assert.deepEqual(toLegacyArgs(['chat', 'send', '--body', 'b']), ['flightdeck', 'chat', 'create', '--body', 'b']);
  assert.deepEqual(toLegacyArgs(['chat', 'reply', '--mentions', '[]']), ['flightdeck', 'chat', 'reply', '--mentions-json', '[]']);
  assert.deepEqual(toLegacyArgs(['task', 'comment', 'x', '--mentions=[]']), ['flightdeck', 'task', 'comment', 'x', '--mentions-json=[]']);
  assert.equal(FLIGHTDECK_ALIASES['tasks list'], undefined);
  assert.equal(FLIGHTDECK_ALIASES['task comments'], undefined);
  for (const args of [['whoami'], ['query', 'SELECT 1'], ['sessions', 'list'], ['init'], ['nonsense']]) assert.equal(toLegacyArgs(args), null);
  assert.deepEqual(toLegacyArgs(['dispatch', 'create', '--prompt', 'p']), ['dispatch', 'create', '--prompt', 'p']);
  assert.deepEqual(toLegacyArgs(['sessions', 'queue', 'list']), ['session', 'queue', 'list']);
});

test('Core spellings: singular forms, chat create and --mentions-json normalise to the standalone names', () => {
  assert.deepEqual(toCoreArgs(['task', 'show', 't1']), ['tasks', 'show', 't1']);
  assert.deepEqual(toCoreArgs(['task', 'comment', 't1', '--mentions-json', '[]']), ['tasks', 'comment', 't1', '--mentions', '[]']);
  assert.deepEqual(toCoreArgs(['doc', 'get', 'd']), ['docs', 'show', 'd', '--body']);
  assert.deepEqual(toCoreArgs(['file', 'upload', '--path', 'a']), ['files', 'upload', '--path', 'a']);
  assert.deepEqual(toCoreArgs(['chat', 'create', '--body', 'b']), ['chat', 'send', '--body', 'b']);
  assert.deepEqual(toCoreArgs(['workspace', 'me']), ['me']);
  assert.deepEqual(toCoreArgs(['flightdeck', 'task', 'show', 'x']), ['tasks', 'show', 'x']);
  assert.deepEqual(toCoreArgs(['tasks', 'list']), ['tasks', 'list']);
  assert.deepEqual(toCoreArgs(['thread', 'read', '--thread', 't']), ['thread', 'read', '--thread', 't']);
  assert.deepEqual(toCoreArgs(['whoami']), ['whoami']);
});

test('inventory is accurate per mode: no unimplemented command is advertised as available', () => {
  const commands = commandInventory();
  const names = commands.map(item => item.command);
  assert.equal(new Set(names).size, names.length);
  const by = name => commands.find(item => item.command === name);
  for (const required of ['context', 'status', 'chat reply', 'thread read', 'message show', 'attachment download', 'task patch',
    'goal show', 'doc get', 'file get', 'file publish', 'context-tree confirmed-delete', 'workroom production-merge-check',
    'dispatch retry', 'session queue reconcile', 'forgejo issues comment', 'query', 'whoami', 'identities', 'device', 'devices',
    'topics find', 'topics status', 'topics clear',
    'session', 'sessions list', 'pipelines list', 'apps list', 'scheduler jobs', 'skills update', 'commands', 'capabilities']) {
    assert.ok(names.includes(required), required);
  }
  assert.equal(by('artefacts create').handlers['host-bridge'], 'host');
  for (const planned of ['agents list', 'canvas read', 'triggers list']) {
    assert.equal(by(planned).available, false, planned);
    assert.deepEqual(Object.values(by(planned).handlers), [null, null, null]);
  }
  for (const routineCmd of ['routines list', 'routines show', 'routines validate', 'routines preview', 'routines create', 'routines edit', 'routines propose', 'routines runs']) {
    assert.equal(by(routineCmd).available, true, routineCmd);
    assert.deepEqual(by(routineCmd).handlers, { 'host-bridge': 'host', managed: 'broker', standalone: 'core-remote' }, routineCmd);
    assert.ok(by(routineCmd).aliases.includes(routineCmd.replace('routines ', 'routine ')), routineCmd);
  }
  assert.deepEqual(by('status').handlers, { 'host-bridge': 'host', managed: 'bundled', standalone: 'core' });
  assert.deepEqual(by('context').handlers, { 'host-bridge': 'host', managed: 'bundled', standalone: 'core' });
  assert.deepEqual(by('whoami').handlers, { 'host-bridge': 'host', managed: 'broker', standalone: 'core' });
  assert.deepEqual(by('pipelines list').handlers, { 'host-bridge': null, managed: 'broker', standalone: null });
  assert.deepEqual(by('topics find').handlers, { 'host-bridge': null, managed: 'bundled', standalone: null });
  assert.deepEqual(by('devices').handlers.standalone, 'core');
  assert.equal(by('devices list'), undefined, 'devices list is a devices action, not a planned command');
  assert.deepEqual(by('task show').handlers, { 'host-bridge': 'host', managed: 'bundled', standalone: 'core-remote' });
  assert.equal(by('task show').coreName, 'tasks show');
  assert.deepEqual(by('workroom show').handlers, { 'host-bridge': null, managed: 'bundled', standalone: null });
  for (const read of ['query', 'schema', 'search']) {
    assert.deepEqual(by(read).handlers, { 'host-bridge': 'host-local', managed: null, standalone: 'core' }, read);
  }
  assert.ok(by('task patch').aliases.includes('tasks update'));
  for (const item of commands.filter(item => item.legacy?.startsWith('flightdeck ') && FLIGHTDECK_ALIASES[item.command] === undefined)) {
    assert.deepEqual(toLegacyArgs(item.command.split(' ')), item.legacy.split(' '), item.command);
    for (const alias of item.aliases) assert.deepEqual(toLegacyArgs(alias.split(' ')), item.legacy.split(' '));
  }
  // Runtime-provided commands are reflected when available.
  const dynamic = commandInventory({ runtimeCommands: [{ command: 'newcmd', summary: 'x' }] });
  assert.equal(dynamic.find(item => item.command === 'newcmd').handlers.standalone, 'core');
});

test('managed session: context and status use the broker even with a standalone identity enrolled', async () => {
  const h = routed({ env: MANAGED, runtime: () => { throw new Error('runtime must not answer'); } });
  assert.equal(await main(['context', '--json'], h.io), 0);
  assert.equal(await main(['status', '--json'], h.io), 0);
  assert.equal(await main(['context', 'show', '--json'], h.io), 0);
  assert.deepEqual(h.legacy, [['flightdeck', 'context', '--json'], ['flightdeck', 'status', '--json'], ['flightdeck', 'context', '--json']]);
  assert.deepEqual(h.runtimeCalls, []);
  assert.equal(await main(['context', 'set', '--thread', 't'], h.io), 1);
  assert.equal(JSON.parse(h.err.at(-1)).code, 'managed_session');
});

test('managed session: singular/plural and mentions aliases reach the bundled client', async () => {
  const h = routed({ env: MANAGED, runtime: () => { throw new Error('runtime must not answer'); } });
  assert.equal(await main(['tasks', 'show', 'x', '--json'], h.io), 0);
  assert.equal(await main(['task', 'comment', 'x', '--body', 'b', '--mentions', '[]'], h.io), 0);
  assert.deepEqual(h.legacy, [['flightdeck', 'task', 'show', 'x', '--json'],
    ['flightdeck', 'task', 'comment', 'x', '--body', 'b', '--mentions-json', '[]']]);
});

test('managed session: whoami and Autopilot reads go through the broker; local stores need --as', async () => {
  const h = routed({ env: MANAGED, runtime: () => { throw new Error('runtime must not answer'); } });
  assert.equal(await main(['whoami', '--json'], h.io), 0);
  assert.equal(await main(['pipelines', 'list'], h.io), 0);
  assert.equal(await main(['sessions', 'list'], h.io), 0);
  assert.deepEqual(h.autopilot, [['whoami', '--json'], ['pipelines', 'list'], ['sessions', 'list']]);
  assert.equal(await main(['query', 'SELECT 1'], h.io), 1);
  assert.equal(JSON.parse(h.err.at(-1)).code, 'managed_session');
  assert.equal(await main(['thread', 'show', '--thread', 't'], h.io), 1);
  assert.equal(JSON.parse(h.err.at(-1)).code, 'managed_session');
  assert.deepEqual(h.legacy, []);
});

test('managed session: denial is reported with its code and never falls back', async () => {
  const h = routed({ env: MANAGED, runtime: () => 0 });
  h.io.runAutopilot = async () => { throw Object.assign(new Error('forbidden'), { code: 'denied', status: 403 }); };
  assert.equal(await main(['apps', 'list'], h.io), 77);
  assert.deepEqual(JSON.parse(h.err[0]), { ok: false, code: 'denied', error: 'forbidden', status: 403 });
  assert.deepEqual([h.legacy, h.runtimeCalls], [[], []]);
});

test('managed session: --as selects the standalone identity; missing fields are reported', async () => {
  const h = routed({ env: MANAGED, runtime: () => 0 });
  assert.equal(await main(['context', '--as', 'npub1x', '--json'], h.io), 0);
  assert.deepEqual(h.runtimeCalls, [['context', '--as', 'npub1x', '--json']]);
  assert.deepEqual(h.legacy, []);
  const missing = routed({ env: { WINGMAN_CAPABILITY: 'cap' }, runtime: () => 0 });
  assert.equal(await main(['tasks', 'list'], missing.io), 2);
  assert.deepEqual(JSON.parse(missing.err[0]).missing, ['SESSION_ID', 'WINGMAN_URL']);
  assert.equal(await main(['doctor', '--json'], missing.io), 0);
  assert.deepEqual(missing.runtimeCalls, [['doctor', '--json']]);
});

test('Mac host bridge takes precedence over the managed broker and fails closed', async () => {
  const h = routed({ env: BRIDGE, runtime: () => { throw new Error('runtime must not answer'); } });
  assert.equal(await main(['context', '--json'], h.io), 0);
  assert.equal(await main(['whoami'], h.io), 0);
  assert.equal(await main(['task', 'comment', 't', '--body', 'b', '--mentions-json', '[]'], h.io), 0);
  assert.deepEqual(h.host, [['host', 'context', '--json'], ['host', 'status'], ['tasks', 'comment', 't', '--body', 'b', '--mentions', '[]']]);
  assert.equal(await main(['pipelines', 'list'], h.io), 69);
  assert.equal(JSON.parse(h.err.at(-1)).code, 'requires_managed_session');
  assert.equal(await main(['query', 'SELECT 1'], h.io), 0, 'local reads go to the host bridge, not the runtime');
  assert.deepEqual(h.host.at(-1), ['query', 'SELECT 1']);
  assert.equal(await main(['query', '--as', 'npub1x', 'SELECT 1'], h.io), 69);
  assert.equal(JSON.parse(h.err.at(-1)).code, 'host_bridge_only');
  assert.equal(await main(['identities', 'list'], h.io), 69);
  assert.equal(JSON.parse(h.err.at(-1)).code, 'host_bridge_only');
  assert.equal(await main(['context', '--as', 'npub1x'], h.io), 69);
  assert.equal(JSON.parse(h.err.at(-1)).code, 'host_bridge_only');
  assert.equal(h.host.length, 4);
  assert.deepEqual([h.legacy, h.autopilot], [[], []]);
});

test('standalone: Core spelling goes to the runtime; declines never fall back to the bundled client', async () => {
  const ran = routed({ runtime: () => 0 });
  assert.equal(await main(['task', 'show', 'x', '--mentions-json', '[]'], ran.io), 0);
  assert.deepEqual(ran.runtimeCalls, [['tasks', 'show', 'x', '--mentions', '[]']]);

  for (const root of ['routine', 'routines']) {
    for (const action of ['get', 'set']) {
      const missing = routed({ runtime: () => null });
      assert.equal(await main([root, 'step-data', action, '--json'], missing.io), 69);
      assert.equal(JSON.parse(missing.err[0]).code, 'no_identity');
    }
  }
  const declined = routed({ runtime: () => null });
  assert.equal(await main(['tasks', 'list', '--json'], declined.io), 69);
  assert.equal(JSON.parse(declined.err[0]).code, 'no_identity');
  assert.equal(await main(['workroom', 'show', 'w'], declined.io), 69);
  assert.equal(JSON.parse(declined.err[1]).code, 'standalone_unsupported');
  assert.equal(await main(['pipelines', 'list'], declined.io), 69);
  assert.equal(JSON.parse(declined.err[2]).code, 'requires_managed_session');
  assert.equal(await main(['dispatch', 'list'], declined.io), 69);
  assert.equal(await main(['agents', 'list'], declined.io), 69);
  assert.equal(JSON.parse(declined.err[4]).code, 'not_implemented');
  assert.deepEqual(declined.legacy, []);

  const operator = routed({ runtime: () => null, env: { WINGMAN_NSEC: 'operator' } });
  assert.equal(await main(['workroom', 'show', 'w'], operator.io), 0);
  assert.deepEqual(operator.legacy, [['flightdeck', 'workroom', 'show', 'w']]);
});

test('standalone: whoami, sessions list and status --local stay local; broker variables are hidden from the runtime', async () => {
  const seen = [];
  const h = harness({ env: { WINGMAN_BROKER_URL: 'http://b' } });
  h.io.loadRuntime = async () => ({ run: async (args, { env }) => { seen.push([args, env.WINGMAN_BROKER_URL]); return 0; } });
  assert.equal(await main(['whoami'], h.io), 0);
  assert.equal(await main(['sessions', 'list'], h.io), 0);
  assert.equal(await main(['status', '--local'], h.io), 0);
  assert.deepEqual(seen, [[['whoami'], undefined], [['sessions', 'list'], undefined], [['status'], undefined]]);
});

test('explicit flightdeck prefix bypasses the runtime for unchanged bundled behaviour', async () => {
  const h = harness({ runtime: () => 0 });
  assert.equal(await main(['flightdeck', 'context', '--json'], h.io), 0);
  assert.deepEqual(h.runtimeCalls, []);
  assert.deepEqual(h.legacy, [['flightdeck', 'context', '--json']]);
});

test('bundled help and errors are flattened to public names', () => {
  const text = 'Usage:\n  ambulando flightdeck context --json\n  bun clis/ambulando.ts flightdeck tasks list\n  ambulando flightdeck <command> [options]\nUnknown command: x. Use ambulando --help.';
  assert.equal(flattenLegacyText(text, 'ambulando-cli'),
    'Usage:\n  ambulando-cli context --json\n  ambulando-cli tasks list\n  ambulando-cli <command> [options]\nUnknown command: x. Use ambulando-cli --help.');
  assert.equal(flattenLegacyText('ambulando dispatch list', 'x'), 'ambulando dispatch list');
});

test('runtime errors and invalid results surface as JSON errors; unknown commands are rejected', async () => {
  const bad = harness({ runtime: () => 'ok' });
  assert.equal(await main(['status'], bad.io), 1);
  assert.match(JSON.parse(bad.err[0]).error, /integer exit code or null/);
  const thrown = harness({ runtime: () => { throw new Error('boom'); } });
  assert.equal(await main(['status'], thrown.io), 1);
  assert.equal(JSON.parse(thrown.err[0]).error, 'boom');
  const absent = harness();
  assert.equal(await main(['whoami', '--json'], absent.io), 1);
  assert.equal(JSON.parse(absent.err[0]).code, 'core_unavailable');
  const unknown = harness({ runtime: () => null });
  assert.equal(await main(['frobnicate'], unknown.io), 2);
  assert.equal(JSON.parse(unknown.err[0]).code, 'unknown_command');
  assert.deepEqual([thrown.legacy, unknown.legacy], [[], []]);
});

test('commands, capabilities and help emit parseable JSON without touching bundled client or runtime run()', async () => {
  const h = harness({ runtime: () => { throw new Error('must not run'); }, env: MANAGED });
  assert.equal(await main(['commands', '--json'], h.io), 0);
  const listed = JSON.parse(h.out[0]);
  assert.equal(listed.mode, 'managed');
  assert.ok(listed.commands.length > 100);
  assert.equal(await main(['capabilities', '--json'], h.io), 0);
  const caps = JSON.parse(h.out[1]);
  assert.equal(caps.name, 'ambulando-cli');
  assert.deepEqual(caps.bins.sort(), ['ambulando', 'ambulando-cli']);
  assert.equal(caps.core.runtime, true);
  assert.equal(caps.mode.current, 'managed');
  assert.ok(caps.planned.includes('triggers list'));
  assert.ok(caps.skills.bundled.includes('working-with-ambulando-and-nstack'));
  assert.equal(await main(['help', '--json'], h.io), 0);
  assert.equal(JSON.parse(h.out[2]).compatibilityPrefix, 'flightdeck');
  assert.equal(await main([], h.io), 0);
  assert.doesNotMatch(h.out[3], /ambulando flightdeck (?!<command>)/);
  assert.match(h.out[3], /Current mode: managed/);
  assert.deepEqual(h.legacy, []);
});

test('skills update installs with replacement and keeps backups; check reports exactness', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ambulando-router-test-'));
  try {
    const pkg = join(root, 'pkg'), home = join(root, 'home'), target = join(root, 'target');
    await mkdir(join(pkg, 'skills/demo'), { recursive: true });
    await writeFile(join(pkg, 'package.json'), JSON.stringify({ name: 'ambulando-cli', version: '9.9.9', bin: {} }));
    await writeFile(join(pkg, 'skills/demo/SKILL.md'), 'canonical');
    await mkdir(join(target, 'demo'), { recursive: true });
    await writeFile(join(target, 'demo/SKILL.md'), 'local edits');
    const h = harness({ root: pkg, home, env: {} });
    assert.equal(await main(['skills', 'install', '--target', 'claude', '--claude-dir', target], h.io), 1);
    assert.match(JSON.parse(h.err[0]).error, /Installed skills differ/);
    assert.equal(await main(['skills', 'update', '--target', 'claude', '--claude-dir', target], h.io), 0);
    const result = JSON.parse(h.out[0]);
    assert.equal(await readFile(join(target, 'demo/SKILL.md'), 'utf8'), 'canonical');
    assert.equal(await readFile(join(result.backups[0], 'SKILL.md'), 'utf8'), 'local edits');
    assert.ok(result.backups[0].startsWith(join(home, '.local/state/ambulando/skill-backups/')));
    assert.equal(await main(['skills', 'check', '--target', 'claude', '--claude-dir', target], h.io), 0);
    assert.equal(JSON.parse(h.out[1]).ok, true);
    assert.deepEqual(await readdir(target), ['demo']);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('skills argument parsing preserves targets, overrides and validation', () => {
  const env = { XDG_CONFIG_HOME: '/x' };
  assert.deepEqual(parseSkillsArgs(['check'], env, '/h').targets, ['/h/.agents/skills', '/h/.claude/skills']);
  assert.equal(parseSkillsArgs(['install', '--target', 'all'], env, '/h').targets.length, 6);
  assert.deepEqual(parseSkillsArgs(['install', '--target', 'goose'], env, '/h').targets, ['/x/goose/skills']);
  assert.equal(parseSkillsArgs(['install'], env, '/h').replace, false);
  assert.equal(parseSkillsArgs(['update'], env, '/h').replace, true);
  assert.throws(() => parseSkillsArgs(['install', '--target', 'vim']), /--target must be one of/);
  assert.throws(() => parseSkillsArgs(['install', '--bogus']), /Unknown option/);
  assert.throws(() => parseSkillsArgs(['remove']), /skills install, skills check or skills update/);
});

test('node version gate and runtime loader contract', async () => {
  assert.equal(nodeSupported('22.13.0'), true);
  assert.equal(nodeSupported('22.12.9'), false);
  assert.equal(nodeSupported('18.20.0'), false);
  assert.equal(nodeSupported('24.0.0'), true);
  const old = harness({ nodeSupported: () => false });
  assert.equal(await main(['skills', 'check'], old.io), 1);
  assert.equal(JSON.parse(old.err[0]).code, 'unsupported_node');
  assert.equal(await main(['--version'], old.io), 0);

  const dir = await mkdtemp(join(tmpdir(), 'ambulando-runtime-test-'));
  try {
    assert.equal(await loadRuntime(new URL(`file://${dir}/runtime.mjs`)), null);
    await writeFile(join(dir, 'runtime.mjs'), 'export const nothing = 1;');
    await assert.rejects(loadRuntime(new URL(`file://${dir}/runtime.mjs`)), /must export run\(args\)/);
    await writeFile(join(dir, 'good.mjs'), 'export async function run(args) { return args.length; }');
    assert.equal(await (await loadRuntime(new URL(`file://${dir}/good.mjs`))).run(['a', 'b']), 2);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test('routines routing: offline validate works anywhere; managed uses broker; host & standalone normalize singular alias', async () => {
  const fixture = JSON.parse(readFileSync(join(ROOT, 'test/fixtures/routine-v6-canonical.json'), 'utf8'));
  const validDraft = JSON.stringify({
    name: 'Router test routine',
    summary: 'Daily test',
    device: fixture.assigned_device_id,
    steps: [{
      step_key: 'step_1',
      title: 'Step 1',
      kind: 'agent',
      agent: fixture.agents.reviewer,
      prompt: 'Check status.',
      depends_on: [],
      inputs: {},
    }],
  });
  const offline = routed({ runtime: () => { throw new Error('runtime must not run for offline validate'); } });
  assert.equal(await main(['routine', 'validate', '--channel', fixture.channel_id, '--draft-json', validDraft], offline.io), 0);
  assert.equal(JSON.parse(offline.out[0]).valid, true);

  const managedCalls = [];
  const managed = routed({
    env: MANAGED,
    runRoutines: async args => { managedCalls.push(args); return { ok: true, command: 'routines list', routines: [] }; },
    runtime: () => { throw new Error('runtime must not run in managed mode'); },
  });
  assert.equal(await main(['routines', 'list', '--channel', fixture.channel_id], managed.io), 0);
  assert.deepEqual(managedCalls, [['routines', 'list', '--channel', fixture.channel_id]]);
  assert.deepEqual(managed.legacy, []);

  const bridged = routed({ env: BRIDGE, runtime: () => { throw new Error('runtime must not run on host bridge'); } });
  assert.equal(await main(['routine', 'edit', '11111111-1111-4111-8111-111111111111', '--name', 'Updated'], bridged.io), 0);
  assert.deepEqual(bridged.host, [['routines', 'edit', '11111111-1111-4111-8111-111111111111', '--name', 'Updated']]);

  const standalone = routed({ runtime: () => 0 });
  assert.equal(await main(['routine', 'show', '11111111-1111-4111-8111-111111111111'], standalone.io), 0);
  assert.deepEqual(standalone.runtimeCalls, [['routines', 'show', '11111111-1111-4111-8111-111111111111']]);
});

test('installed bin prints the package version and JSON discovery through a real process', () => {
  const bin = fileURLToPath(new URL('../bin/ambulando.mjs', import.meta.url));
  const version = spawnSync(process.execPath, [bin, '--version'], { encoding: 'utf8' });
  assert.equal(version.status, 0);
  assert.equal(version.stdout.trim(), JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version);
  const commands = spawnSync(process.execPath, [bin, 'commands', '--json'], { encoding: 'utf8' });
  assert.equal(commands.status, 0, commands.stderr);
  assert.equal(JSON.parse(commands.stdout).ok, true);
});

test('joins: topics reach the bundled client only when managed; devices actions reach the runtime', async () => {
  const managed = routed({ env: MANAGED, runtime: () => { throw new Error('runtime must not answer'); } });
  assert.equal(await main(['topics', 'find', '--terms', 'x', '--json'], managed.io), 0);
  assert.deepEqual(managed.legacy, [['topics', 'find', '--terms', 'x', '--json']]);

  const standalone = routed({ env: { WINGMAN_NSEC: 'operator' }, runtime: () => 0 });
  assert.equal(await main(['topics', 'status'], standalone.io), 69);
  assert.equal(JSON.parse(standalone.err.at(-1)).code, 'requires_managed_session');
  assert.deepEqual(standalone.legacy, [], 'an operator key cannot serve the broker-only topic index');
  assert.equal(await main(['devices', 'list', '--json'], standalone.io), 0);
  assert.deepEqual(standalone.runtimeCalls, [['devices', 'list', '--json']]);

  const bridge = routed({ env: BRIDGE });
  assert.equal(await main(['topics', 'find'], bridge.io), 69);
  assert.equal(JSON.parse(bridge.err.at(-1)).code, 'requires_managed_session');
});

test('joins: host-bridge jobs open the agent store under AMBULANDO_HOME', async () => {
  const home = await mkdtemp(join(tmpdir(), 'amb-router-host-'));
  try {
    const npub = 'npub15kj6tfd95kj6tfd95kj6tfd95kj6tfd95kj6tfd95kj6tfd95kjs9mhh8g';
    const io = await hostBridgeIo({ env: { AMBULANDO_HOME: home } });
    const store = await io.openStore({ npub });
    assert.ok(store.paths.dbPath.startsWith(join(home, 'identities', npub)));
    store.close();
    const custom = { openStore: async () => 'mine' };
    assert.equal(await (await hostBridgeIo({ env: {}, ...custom })).openStore({ npub }), 'mine', 'caller io wins');
  } finally { await rm(home, { recursive: true, force: true }); }
});

test('joins: Core `session start|show|end` is not mistaken for the bundled `session queue` group', async () => {
  const standalone = routed({ runtime: () => 0 });
  for (const action of ['start', 'show', 'end']) assert.equal(await main(['session', action, '--channel', 'c'], standalone.io), 0);
  assert.deepEqual(standalone.runtimeCalls.map(args => args.slice(0, 2)), [['session', 'start'], ['session', 'show'], ['session', 'end']]);
  assert.deepEqual(standalone.legacy, []);
  assert.equal(toLegacyArgs(['session', 'start']), null);
  assert.deepEqual(toLegacyArgs(['session', 'queue', 'list']), ['session', 'queue', 'list']);

  const managed = routed({ env: MANAGED, runtime: () => { throw new Error('runtime must not answer'); } });
  assert.equal(await main(['session', 'start'], managed.io), 1);
  assert.equal(JSON.parse(managed.err.at(-1)).code, 'managed_session');
  assert.equal(await main(['session', 'queue', 'list'], managed.io), 0);
  assert.deepEqual(managed.legacy, [['session', 'queue', 'list']]);
});

test('flightdeck stays on the Mac bridge even with broker variables', async () => {
  const h = routed({ env: BRIDGE });
  for (const args of [['--help'], ['task', 'comment', 'id', '--help'], ['context', '--json', '--bot-crypto'], ['thread', 'read', 'id'], ['task', 'show', 'id']]) {
    assert.equal(await main(['flightdeck', ...args], h.io), 0);
  }
  assert.deepEqual(h.host, [['host', 'context', '--json', '--bot-crypto'], ['thread', 'read', 'id'], ['tasks', 'show', 'id']]);
  for (const args of [['context', '--key=x'], ['context', '--as=x'], ['context', '--as'], ['identities', 'list'], ['flightdeck', 'context']]) {
    assert.notEqual(await main(['flightdeck', ...args], h.io), 0);
  }
  assert.deepEqual(h.legacy, []);
});

test('Goal Tree preserves explicit routing, revisions and direction alongside bound goal show', () => {
  for (const action of ['list', 'show', 'create', 'edit', 'link', 'unlink', 'add-child', 'add-predecessor', 'add-following']) {
    const args = ['goal-tree', action, '--workspace', 'w', '--channel', 'c'];
    assert.deepEqual(toLegacyArgs(args), ['flightdeck', ...args]);
  }
  assert.deepEqual(toLegacyArgs(['goal', 'show']), ['flightdeck', 'goal', 'show']);
});
