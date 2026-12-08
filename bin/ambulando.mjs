#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { existsSync } from 'node:fs';
import { manageSkills } from '../scripts/install-skills.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
try {
  if (args[0] === 'skills') {
    const action = args[1];
    const values = new Map(), selected = [];
    for (let i = 2; i < args.length; i++) {
      const flag = args[i];
      if (flag === '--replace') { values.set(flag, true); continue; }
      if (!['--target', '--codex-dir', '--claude-dir', '--skill'].includes(flag)) throw new Error(`Unknown option ${flag}`);
      const value = args[++i];
      if (!value || value.startsWith('--')) throw new Error(`${flag} requires a value`);
      if (flag === '--skill') selected.push(value);
      else { if (values.has(flag)) throw new Error(`Duplicate option ${flag}`); values.set(flag, value); }
    }
    const target = values.get('--target') ?? 'both';
    if (!['both', 'codex', 'claude'].includes(target)) throw new Error('--target must be both, codex or claude');
    const targets = [];
    if (target !== 'claude') targets.push(resolve(values.get('--codex-dir') ?? join(process.env.CODEX_HOME ?? join(homedir(), '.codex'), 'skills')));
    if (target !== 'codex') targets.push(resolve(values.get('--claude-dir') ?? join(homedir(), '.claude/skills')));
    const result = await manageSkills({ source: existsSync(join(root, 'skills')) ? join(root, 'skills') : root,
      targets: [...new Set(targets)], action, replace: values.has('--replace'), selected });
    console.log(JSON.stringify(result, null, 2));
    process.exitCode = result.ok ? 0 : 1;
  } else {
    if (!args.length || ['--help', 'help'].includes(args[0])) {
      console.log('Ambulando CLI + Skills\n\nambulando skills install|check [--target both|codex|claude] [--skill <name>] [--replace]\n  Optional --codex-dir/--claude-dir override installation roots.\n  Install refuses drift unless --replace; backups live outside skill loading.\nOther commands (Bun required):\n');
    }
    const result = spawnSync('bun', [join(root, 'cli/ambulando.js'), ...args], { stdio: 'inherit' });
    if (result.error?.code === 'ENOENT') throw new Error('Bun is required for Ambulando operations. Install Bun, then retry; no service restart is needed.');
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
  }
} catch (error) {
  console.error(JSON.stringify({ ok: false, error: error.message }));
  process.exitCode = 1;
}
