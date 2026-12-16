// Rebuild the distributable from an immutable, publicly reachable Autopilot commit.
//
//   node scripts/build-cli.mjs <autopilot-checkout> <commit> [--remote <remote>/<branch>]
//
// Release safety:
//   - Sources come from `git archive <commit>`, never from the working tree.
//   - The commit must be an ancestor of the public remote branch (default origin/main),
//     so anyone can rebuild it from the recorded repository and commit.
//   - Dependencies are installed from that commit's bun.lock with --frozen-lockfile and
//     without lifecycle scripts, in a throwaway directory (never the checkout's node_modules).
//   - The bundle is scanned for build-machine paths and private key material before it is written.
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
function run(command, args, options = {}) {
  const result = spawnSync(command, args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${args[0]} failed: ${result.stderr || result.stdout}`);
  return result.stdout;
}

/** A remote URL without credentials, query or fragment; refuses non-https remotes. */
export function publicRepositoryUrl(raw) {
  const url = new URL(raw.trim());
  if (url.protocol !== 'https:') throw new Error(`Provenance remote must be https: ${url.protocol}`);
  url.username = ''; url.password = ''; url.search = ''; url.hash = '';
  return url.href.replace(/\.git$/, '');
}

/** Problems that make a bundle unsafe to publish: build-machine paths and private keys. */
export function bundleLeaks(text) {
  const leaks = [];
  const checks = [
    ['build-machine path', /(?:\/Users\/|\/home\/|(?:\/private)?\/var\/folders\/|[A-Z]:\\\\Users\\\\)[A-Za-z0-9._-]+/],
    ['nsec private key', /\bnsec1[02-9ac-hj-np-z]{58}\b/],
    ['PEM private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ];
  for (const [name, pattern] of checks) {
    const match = text.match(pattern);
    if (match) leaks.push(`${name}: ${match[0].slice(0, 24)}…`);
  }
  return leaks;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const argv = process.argv.slice(2);
  let remoteRef = 'origin/main';
  const positionals = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--remote') { remoteRef = argv[++i]; continue; }
    positionals.push(argv[i]);
  }
  const [checkout, revision] = positionals;
  if (!checkout || !revision || positionals.length !== 2 || !remoteRef?.includes('/')) {
    throw new Error('Usage: node scripts/build-cli.mjs <autopilot-checkout> <commit> [--remote <remote>/<branch>]');
  }
  const repo = resolve(checkout);
  const commit = run('git', ['-C', repo, 'rev-parse', '--verify', `${revision}^{commit}`]).trim();
  const [remoteName] = remoteRef.split('/');
  const ancestor = spawnSync('git', ['-C', repo, 'merge-base', '--is-ancestor', commit, remoteRef]);
  if (ancestor.status !== 0) throw new Error(`${commit} is not reachable from ${remoteRef}; push it publicly before building a release.`);
  const repository = publicRepositoryUrl(run('git', ['-C', repo, 'remote', 'get-url', remoteName]));
  const directory = await mkdtemp(join(tmpdir(), 'ambulando-cli-build-'));
  const bundlePath = join(root, 'cli/ambulando.js');
  try {
    const archive = run('git', ['-C', repo, 'archive', commit], { encoding: 'buffer', maxBuffer: 256 * 1024 * 1024 });
    run('tar', ['-x', '-C', directory], { input: archive });
    run('bun', ['install', '--frozen-lockfile', '--ignore-scripts', '--no-progress'], { cwd: directory });
    const output = join(directory, 'dist/ambulando.js');
    run('bun', ['build', 'clis/ambulando.ts', '--target', 'bun', '--outfile', output], { cwd: directory });
    const originalBundle = await readFile(output, 'utf8');
    const modules = join(directory, 'node_modules');
    const packages = new Set();
    for (const line of originalBundle.split('\n')) {
      const match = line.match(/^\/\/ (?:.*?\/)?node_modules\/(.*)$/);
      if (!match) continue;
      let path = dirname(join(modules, match[1]));
      while (path.startsWith(modules) && path !== modules) {
        try {
          const info = JSON.parse(await readFile(join(path, 'package.json'), 'utf8'));
          if (info.name) { packages.add(path); break; }
          path = dirname(path);
        } catch (error) { if (error.code !== 'ENOENT') throw error; path = dirname(path); }
      }
    }
    const notices = [];
    for (const path of [...packages].sort()) {
      const metadata = JSON.parse(await readFile(join(path, 'package.json'), 'utf8'));
      let license;
      for (const name of ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'LICENSE-MIT', 'LICENCE']) {
        try { license = await readFile(join(path, name), 'utf8'); break; }
        catch (error) { if (error.code !== 'ENOENT') throw error; }
      }
      if (!license) throw new Error(`Missing bundled dependency license: ${metadata.name}`);
      notices.push(`${metadata.name}@${metadata.version}\n\n${license}`);
    }
    // Remove build-directory paths from bundler module comments.
    const bundle = originalBundle.split(directory).join('.').replace(/^\/\/ .*?\/node_modules\//gm, '// node_modules/');
    const leaks = bundleLeaks(bundle);
    if (leaks.length) throw new Error(`Refusing to write an unsafe bundle:\n${leaks.join('\n')}`);
    await writeFile(bundlePath, bundle, { mode: 0o755 });
    await writeFile(join(root, 'cli/THIRD_PARTY_NOTICES.txt'), notices.join('\n\n---\n\n'));
    const sha256 = createHash('sha256').update(bundle).digest('hex');
    const lockSha256 = createHash('sha256').update(await readFile(join(directory, 'bun.lock'))).digest('hex');
    await writeFile(join(root, 'cli/provenance.json'), JSON.stringify({
      repository: 'Autopilot', repositoryUrl: repository, commit, reachableFrom: remoteRef,
      entrypoint: 'clis/ambulando.ts', bunVersion: run('bun', ['--version']).trim(),
      install: 'bun install --frozen-lockfile --ignore-scripts', lockSha256, sha256,
    }, null, 2) + '\n');
    console.log(`Built Ambulando CLI from ${repository} ${commit}: ${sha256}`);
  } finally { await rm(directory, { recursive: true, force: true }); }
}
