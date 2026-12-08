// Rebuild the distributable from an immutable Autopilot commit, never dirty files.
import { mkdtemp, rm, symlink, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [checkout, revision] = process.argv.slice(2);
if (!checkout || !revision || process.argv.length !== 4) throw new Error('Usage: node scripts/build-cli.mjs <autopilot-checkout> <commit>');
function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} failed: ${result.stderr}`);
  return result.stdout;
}
const repo = resolve(checkout);
const commit = run('git', ['-C', repo, 'rev-parse', `${revision}^{commit}`]).trim();
const directory = await mkdtemp(join(tmpdir(), 'ambulando-cli-build-'));
try {
  const archive = run('git', ['-C', repo, 'archive', commit], { encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 });
  run('tar', ['-x', '-C', directory], { input: archive });
  await symlink(join(repo, 'node_modules'), join(directory, 'node_modules'));
  run('bun', ['build', 'clis/ambulando.ts', '--target', 'bun', '--outfile', join(root, 'cli/ambulando.js')], { cwd: directory });
  const bundlePath = join(root, 'cli/ambulando.js');
  const originalBundle = await readFile(bundlePath, 'utf8');
  const packages = new Set();
  for (const line of originalBundle.split('\n')) {
    const match = line.match(/^\/\/ .*?\/node_modules\/(.*)$/);
    if (!match) continue;
    let path = dirname(join(repo, 'node_modules', match[1]));
    while (path.startsWith(join(repo, 'node_modules'))) {
      try { const info = JSON.parse(await readFile(join(path, 'package.json'), 'utf8')); if (info.name) { packages.add(path); break; } path = dirname(path); }
      catch (error) { if (error.code !== 'ENOENT') throw error; path = dirname(path); }
    }
  }
  const notices = [];
  for (const path of [...packages].sort()) {
    const metadata = JSON.parse(await readFile(join(path, 'package.json'), 'utf8'));
    let license;
    for (const name of ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'LICENSE-MIT']) {
      try { license = await readFile(join(path, name), 'utf8'); break; }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    if (!license) throw new Error(`Missing bundled dependency license: ${metadata.name}`);
    notices.push(`${metadata.name}@${metadata.version}\n\n${license}`);
  }
  await writeFile(join(root, 'cli/THIRD_PARTY_NOTICES.txt'), notices.join('\n\n---\n\n'));
  // Remove build-machine paths from bundler module comments.
  const bundle = originalBundle.replace(/^\/\/ .*?\/node_modules\//gm, '// node_modules/');
  await writeFile(bundlePath, bundle);
  const sha256 = createHash('sha256').update(bundle).digest('hex');
  const lockSha256 = createHash('sha256').update(await readFile(join(directory, 'bun.lock'))).digest('hex');
  await writeFile(join(root, 'cli/provenance.json'), JSON.stringify({ repository: 'Autopilot', commit,
    entrypoint: 'clis/ambulando.ts', bunVersion: run('bun', ['--version']).trim(), lockSha256, sha256 }, null, 2) + '\n');
  console.log(`Built Ambulando CLI from ${commit}: ${sha256}`);
} finally { await rm(directory, { recursive: true, force: true }); }
