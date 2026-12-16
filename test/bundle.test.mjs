// The bundled Autopilot client: release-safe provenance and a complete command inventory.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { commandInventory, FLIGHTDECK_ALIASES } from '../core/router.mjs';
import { bundleLeaks, publicRepositoryUrl } from '../scripts/build-cli.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const bundle = readFileSync(join(ROOT, 'cli/ambulando.js'), 'utf8');
const provenance = JSON.parse(readFileSync(join(ROOT, 'cli/provenance.json'), 'utf8'));

/** Keys of an option table, whether top-level or inside a lazily initialised module. */
function tableKeys(name) {
  const match = new RegExp(`^( *)(?:var )?${name} = \\{`, 'm').exec(bundle);
  assert.ok(match, `bundle defines ${name}`);
  const block = bundle.slice(match.index, bundle.indexOf(`\n${match[1]}};`, match.index));
  return [...block.matchAll(/^\s*"?([a-z][a-z _-]*?)"?: "/gm)].map(([, key]) => key);
}

test('provenance pins a public commit, frozen lockfile and the shipped bundle digest', () => {
  assert.match(provenance.commit, /^[0-9a-f]{40}$/);
  assert.equal(provenance.repositoryUrl, publicRepositoryUrl(provenance.repositoryUrl));
  assert.match(provenance.repositoryUrl, /^https:\/\//);
  assert.match(provenance.reachableFrom, /^[\w.-]+\/[\w./-]+$/);
  assert.match(provenance.install, /--frozen-lockfile/);
  assert.match(provenance.lockSha256, /^[0-9a-f]{64}$/);
  assert.equal(createHash('sha256').update(bundle).digest('hex'), provenance.sha256);
});

test('the bundle carries no build-machine paths or private keys', () => {
  assert.deepEqual(bundleLeaks(bundle), []);
  assert.deepEqual(bundleLeaks('// /Users/someone/x').length, 1);
  assert.deepEqual(bundleLeaks(`nsec1${'q'.repeat(58)}`).length, 1);
  assert.throws(() => publicRepositoryUrl('git@github.com:o/r.git'));
  assert.equal(publicRepositoryUrl('https://user:pw@github.com/o/r.git?x#y'), 'https://github.com/o/r');
});

test('every bundled Flight Deck command and top-level group is in the router inventory', () => {
  const legacy = new Set(commandInventory().map(item => item.legacy).filter(Boolean));
  const bundled = [...tableKeys('commands'), ...tableKeys('freshAppCommandOptions')].filter(name => !name.endsWith(' help'));
  assert.ok(bundled.length > 60, `parsed ${bundled.length} bundled commands`);
  // Bundled synonyms (e.g. `task list` for `tasks list`) are reached through the router's alias table.
  assert.deepEqual(bundled.filter(name => !legacy.has(`flightdeck ${name}`) && !FLIGHTDECK_ALIASES[name]), []);
  const usage = bundle.slice(bundle.indexOf('Ambulando CLI (wingman compatible)'), bundle.indexOf('The retired board/sync'));
  for (const group of ['topics', 'dispatch', 'forgejo issues', 'session queue']) {
    assert.ok(usage.includes(`ambulando ${group}`), `bundle usage lists ${group}`);
    assert.ok([...legacy].some(path => path.startsWith(`${group} `)), `router inventories ${group}`);
  }
});
