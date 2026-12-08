#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { homedir } from 'node:os';
import { readFileSync } from 'node:fs';
import { manageSkills } from '../scripts/install-skills.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const home = homedir();
const config = process.env.XDG_CONFIG_HOME || join(home, '.config');
const targetDirs = {
  codex: process.env.CODEX_HOME
    ? join(process.env.CODEX_HOME, 'skills')
    : join(home, '.agents/skills'),
  claude: join(process.env.CLAUDE_CONFIG_DIR || join(home, '.claude'), 'skills'),
  opencode: join(config, 'opencode/skills'),
  goose: join(config, 'goose/skills'),
  pi: join(process.env.PI_CODING_AGENT_DIR || join(home, '.pi/agent'), 'skills'),
  antigravity: join(home, '.gemini/config/skills'),
};
const harnesses = Object.keys(targetDirs);
const targetNames = ['both', 'all', ...harnesses];
const directoryFlags = harnesses.map(name => `--${name}-dir`);
const skillsHelp = `ambulando skills install|check [--target ${targetNames.join('|')}] [--skill <name>] [--replace]
  Defaults to both (Claude and Codex). Use all for all six harnesses.
  Override a harness skill directory with ${directoryFlags.join(', ')}.
  Install refuses drift unless --replace; backups live outside skill loading.`;
try {
  if (args[0] === '--version' || args[0] === '-V') {
    console.log(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version);
  } else if (args[0] === 'skills' && (!args[1] || ['help', '--help', '-h'].includes(args[1]) || args.includes('--help'))) {
    console.log(skillsHelp);
  } else if (args[0] === 'skills') {
    const action = args[1];
    const values = new Map(), selected = [];
    for (let i = 2; i < args.length; i++) {
      const flag = args[i];
      if (flag === '--replace') { values.set(flag, true); continue; }
      if (!['--target', '--skill', ...directoryFlags].includes(flag)) throw new Error(`Unknown option ${flag}`);
      const value = args[++i];
      if (!value || value.startsWith('--')) throw new Error(`${flag} requires a value`);
      if (flag === '--skill') selected.push(value);
      else { if (values.has(flag)) throw new Error(`Duplicate option ${flag}`); values.set(flag, value); }
    }
    const target = values.get('--target') ?? 'both';
    if (!targetNames.includes(target)) throw new Error(`--target must be one of: ${targetNames.join(', ')}`);
    const names = target === 'all' ? harnesses : target === 'both' ? ['codex', 'claude'] : [target];
    const targets = names.map(name => resolve(values.get(`--${name}-dir`) ?? targetDirs[name]));
    const result = await manageSkills({ source: join(root, 'skills'),
      targets: [...new Set(targets)], action, replace: values.has('--replace'), selected });
    console.log(JSON.stringify(result, null, 2));
    process.exitCode = result.ok ? 0 : 1;
  } else {
    if (!args.length || ['--help', 'help'].includes(args[0])) {
      console.log(`Ambulando CLI + Skills\n\n${skillsHelp}\n\nOther commands (Bun required):\n`);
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
