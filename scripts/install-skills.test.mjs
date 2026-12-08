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
