import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { manageSkills } from './install-skills.mjs';

test('both harnesses receive exact nested skill trees; check detects drift; replacements retain backups', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ambulando-skills-test-'));
  try {
    const source = join(root, 'source'), targets = [join(root, 'codex'), join(root, 'claude')];
    await mkdir(join(source, 'working/references'), { recursive: true });
    await writeFile(join(source, 'working/SKILL.md'), 'canonical');
    await writeFile(join(source, 'working/references/detail.md'), 'detail');
    const options = { source, targets, backupRoot: join(root, 'backups') };
    assert.equal((await manageSkills({ ...options, action: 'install' })).installed.length, 2);
    assert.equal((await manageSkills({ ...options, action: 'check' })).ok, true);
    await writeFile(join(targets[1], 'working/SKILL.md'), 'local edits');
    assert.equal((await manageSkills({ ...options, action: 'check' })).ok, false);
    await assert.rejects(manageSkills({ ...options, action: 'install' }), /Installed skills differ/);
    assert.equal(await readFile(join(targets[1], 'working/SKILL.md'), 'utf8'), 'local edits');
    const replaced = await manageSkills({ ...options, action: 'install', replace: true });
    assert.equal(await readFile(join(replaced.backups[0], 'SKILL.md'), 'utf8'), 'local edits');
    assert.equal((await manageSkills({ ...options, action: 'check' })).ok, true);
    assert.deepEqual(await readdir(targets[1]), ['working']);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('unknown skill preflight leaves target untouched', async () => {
  const root = await mkdtemp(join(tmpdir(), 'ambulando-skills-test-'));
  try {
    const source = join(root, 'source'), target = join(root, 'target');
    await mkdir(join(source, "known"), { recursive: true }); await writeFile(join(source, "known/SKILL.md"), "known"); await mkdir(target);
    await assert.rejects(manageSkills({ source, targets: [target], action: 'install', selected: ['unknown'] }), /Unknown skill/);
    assert.deepEqual(await readdir(target), []);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('both-target installation preserves a Claude alias to a managed Codex skill', async () => {
  const { symlink, lstat } = await import('node:fs/promises');
  const root = await mkdtemp(join(tmpdir(), 'ambulando-skills-test-'));
  try {
    const source = join(root, 'source'), codex = join(root, 'codex'), claude = join(root, 'claude');
    await mkdir(join(source, 'shared'), { recursive: true });
    await writeFile(join(source, 'shared/SKILL.md'), 'new guidance');
    await mkdir(join(codex, 'shared'), { recursive: true }); await mkdir(claude);
    await writeFile(join(codex, 'shared/SKILL.md'), 'old guidance');
    await symlink(join(codex, 'shared'), join(claude, 'shared'));
    const options = { source, targets: [codex, claude], backupRoot: join(root, 'backups') };
    assert.equal((await manageSkills({ ...options, action: 'check' })).ok, false);
    await manageSkills({ ...options, action: 'install', replace: true });
    assert.equal((await lstat(join(claude, 'shared'))).isSymbolicLink(), true);
    assert.equal((await manageSkills({ ...options, action: 'check' })).ok, true);
  } finally { await rm(root, { recursive: true, force: true }); }
});

test('CLI installs and checks the bundle for every named target and preserves both', async t => {
  const { execFileSync, spawnSync } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  const cli = fileURLToPath(new URL('../bin/ambulando.mjs', import.meta.url));
  const bundled = (await readdir(new URL('../skills/', import.meta.url))).sort();
  assert.equal(bundled.length, 8);
  const root = await mkdtemp(join(tmpdir(), 'ambulando-cli-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const run = (home, args, env = {}) => {
    const result = spawnSync(process.execPath, [cli, 'skills', ...args], {
      encoding: 'utf8', env: { HOME: home, ...env },
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    return JSON.parse(result.stdout);
  };
  const harnesses = {
    codex: '.agents/skills',
    claude: '.claude/skills',
    opencode: '.config/opencode/skills',
    goose: '.config/goose/skills',
    pi: '.pi/agent/skills',
    antigravity: '.gemini/config/skills',
  };
  const help = execFileSync(process.execPath, [cli, 'skills', '--help'], { encoding: 'utf8', env: {} });
  for (const [name, relative] of Object.entries(harnesses)) {
    assert.match(help, new RegExp(name));
    const home = join(root, name);
    const paths = bundled.map(skill => join(home, relative, skill));
    assert.deepEqual(run(home, ['install', '--target', name]).installed, paths);
    const override = join(home, 'override');
    assert.deepEqual(run(home, ['install', '--target', name, `--${name}-dir`, override, '--skill', bundled[0]]).installed,
      [join(override, bundled[0])]);
  }

  const home = join(root, 'all');
  const paths = Object.values(harnesses).flatMap(relative => bundled.map(skill => join(home, relative, skill)));
  const unrelated = join(home, harnesses.goose, 'personal-skill');
  await mkdir(unrelated, { recursive: true });
  await writeFile(join(unrelated, 'SKILL.md'), 'private');
  assert.deepEqual(run(home, ['install', '--target', 'all']).installed, paths);
  assert.deepEqual(run(home, ['check', '--target', 'all']).skills,
    paths.map(path => ({ name: path.split('/').at(-1), path, exact: true })));
  assert.deepEqual(run(home, ['install', '--target', 'all']), { ok: true, installed: [], backups: [] });
  assert.equal(await readFile(join(unrelated, 'SKILL.md'), 'utf8'), 'private');

  for (const [directory, args] of [['default', []], ['both', ['--target', 'both']]]) {
    const bothHome = join(root, directory);
    const paths = [harnesses.codex, harnesses.claude].flatMap(relative =>
      bundled.map(skill => join(bothHome, relative, skill)));
    assert.deepEqual(run(bothHome, ['install', ...args]).installed, paths);
  }

  const configuredHome = join(root, 'configured-home');
  const config = join(root, 'xdg');
  const env = {
    CODEX_HOME: join(root, 'custom-codex'),
    CLAUDE_CONFIG_DIR: join(root, 'custom-claude'),
    XDG_CONFIG_HOME: config,
    PI_CODING_AGENT_DIR: join(root, 'custom-pi'),
  };
  assert.deepEqual(run(configuredHome, ['install', '--target', 'all', '--skill', bundled[0]], env).installed, [
    join(env.CODEX_HOME, 'skills', bundled[0]),
    join(env.CLAUDE_CONFIG_DIR, 'skills', bundled[0]),
    join(config, 'opencode/skills', bundled[0]),
    join(config, 'goose/skills', bundled[0]),
    join(env.PI_CODING_AGENT_DIR, 'skills', bundled[0]),
    join(configuredHome, harnesses.antigravity, bundled[0]),
  ]);

  const drift = paths.find(path => path.startsWith(join(home, harnesses.goose)));
  const driftFile = join(drift, 'SKILL.md');
  await writeFile(driftFile, 'local edits');
  const rejected = spawnSync(process.execPath, [cli, 'skills', 'check', '--target', 'all'], {
    encoding: 'utf8', env: { HOME: home },
  });
  assert.equal(rejected.status, 1);
  assert.deepEqual(JSON.parse(rejected.stdout).skills.filter(skill => !skill.exact).map(skill => skill.path), [drift]);
  const repaired = run(home, ['install', '--target', 'all', '--replace']);
  assert.deepEqual(repaired.installed, [drift]);
  assert.equal(repaired.backups.length, 1);
  assert.equal(await readFile(join(repaired.backups[0], 'SKILL.md'), 'utf8'), 'local edits');
  assert.equal(await readFile(join(unrelated, 'SKILL.md'), 'utf8'), 'private');
  assert.equal(run(home, ['check', '--target', 'all']).ok, true);
});
