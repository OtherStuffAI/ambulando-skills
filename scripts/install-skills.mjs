import { readdir, readFile, lstat, realpath, mkdir, cp, rename, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { createHash, randomUUID } from 'node:crypto';

async function digestTree(root) {
  const rows = [];
  async function visit(path, relative = '') {
    for (const name of (await readdir(path)).sort()) {
      if (name === '.DS_Store' || name === '__pycache__') continue;
      const file = join(path, name), rel = join(relative, name), stat = await lstat(file);
      if (stat.isSymbolicLink()) throw new Error(`Symlink in skill tree: ${file}`);
      if (stat.isDirectory()) { rows.push(`dir:${rel}`); await visit(file, rel); }
      else rows.push(`${rel}:${stat.mode & 0o777}:${createHash('sha256').update(await readFile(file)).digest('hex')}`);
    }
  }
  await visit(root);
  return createHash('sha256').update(rows.join('\n')).digest('hex');
}

export async function manageSkills({ source, targets, action, replace = false, backupRoot, selected = [] }) {
  if (!['install', 'check'].includes(action)) throw new Error('Use skills install or skills check.');
  const names = [];
  for (const entry of await readdir(source, { withFileTypes: true })) {
    if (entry.isDirectory() && await readFile(join(source, entry.name, 'SKILL.md')).then(() => true, error => { if (error.code === 'ENOENT') return false; throw error; })) names.push(entry.name);
  }
  names.sort();
  for (const name of selected) if (!names.includes(name)) throw new Error(`Unknown skill: ${name}`);
  if (!names.length) throw new Error(`No skills found under ${source}`);
  const plan = [];
  for (const target of targets) for (const name of names.filter(name => !selected.length || selected.includes(name))) {
    const from = join(source, name), to = join(target, name);
    if (resolve(from) === resolve(to)) throw new Error('Skill source and destination must differ.');
    let existing = null;
    try { existing = await lstat(to); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (existing && !existing.isDirectory() && !existing.isSymbolicLink()) throw new Error(`Skill destination must be a directory: ${to}`);
    const exact = existing && await digestTree(from) === await digestTree(to);

    plan.push({ name, from, to, existing, exact });
  }
  if (action === 'check') return { ok: plan.every(item => item.exact), skills: plan.map(({ name, to, exact }) => ({ name, path: to, exact: Boolean(exact) })) };
  for (const item of plan.filter(item => item.existing?.isSymbolicLink() && !item.exact)) {
    const target = await realpath(item.to);
    let managed;
    for (const candidate of plan) {
      if (candidate.existing && !candidate.existing.isSymbolicLink() && await realpath(candidate.to) === target) { managed = candidate; break; }
    }
    if (!managed || await digestTree(managed.from) !== await digestTree(item.from)) {
      throw new Error(`Divergent symlink skill: ${item.to}; reconcile its shared source before installing.`);
    }
    item.sharedTarget = managed;
  }
  const conflicts = plan.filter(item => item.existing && !item.exact && !item.sharedTarget);
  if (conflicts.length && !replace) throw new Error(`Installed skills differ: ${conflicts.map(item => item.to).join(', ')}. Review drift; --replace backs up changed copies outside skill loading.`);
  const backups = [];
  // Preflight every skill before writing any destination. Stage/rename one tree at a time.
  for (const item of plan.filter(item => !item.exact && !item.sharedTarget)) {
    const stage = `${item.to}.ambulando-stage-${randomUUID()}`;
    await mkdir(resolve(item.to, '..'), { recursive: true });
    await cp(item.from, stage, { recursive: true, filter: path => !['.DS_Store', '__pycache__'].includes(path.split('/').at(-1)) });
    let backup;
    try {
      if (item.existing) {
        backup = join(backupRoot ?? join(homedir(), '.local/state/ambulando/skill-backups'), randomUUID(), item.name);
        await mkdir(resolve(backup, '..'), { recursive: true });
        await cp(item.to, backup, { recursive: true });
        await rm(item.to, { recursive: true });
        backups.push(backup);
      }
      try { await rename(stage, item.to); }
      catch (error) { if (backup) await cp(backup, item.to, { recursive: true }); throw error; }
    } finally { await rm(stage, { recursive: true, force: true }); }
  }
  for (const item of plan.filter(item => item.sharedTarget)) {
    if (await digestTree(item.from) !== await digestTree(item.to)) throw new Error(`Shared skill readback failed: ${item.to}`);
  }
  return { ok: true, installed: plan.filter(item => !item.exact).map(item => item.to), backups };
}
