// Public-source guard: tracked files (and so the npm package) must contain only synthetic
// identities, example hosts and placeholder paths. The rules are generic shapes; no real
// name, identifier, address or host appears here.
//
// Private terms that no generic rule can recognise are listed one per line in a file kept
// outside Git. Point AMBULANDO_PRIVACY_DENYLIST at it to include them in the scan.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bech32 } from '@scure/base';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
// Vendored, reproducible client bundle and its notices; scanned separately at build time.
const VENDORED = /^cli\//;

function trackedTextFiles() {
  return execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' })
    .split('\0').filter(Boolean)
    .map(file => ({ file, buf: readFileSync(join(ROOT, file)) }))
    .filter(({ buf }) => !buf.includes(0))
    .map(({ file, buf }) => ({ file, text: buf.toString('utf8') }));
}
const sourceFiles = () => trackedTextFiles().filter(({ file }) => !VENDORED.test(file) && file !== 'package-lock.json');

/** Collect `file: preview` for every match that `allowed` rejects. */
function violations(files, pattern, allowed = () => false) {
  const out = [];
  for (const { file, text } of files) {
    for (const match of text.matchAll(pattern)) {
      if (!allowed(match, text, file)) out.push(`${file}: ${match[0].slice(0, 10)}…`);
    }
  }
  return out;
}

// A synthetic key is 32 copies of one byte; the all-'q' string is a shape-only placeholder.
const isSyntheticKey = npub => {
  if (/^npub1q{58}$/.test(npub)) return true;
  try {
    const bytes = bech32.fromWords(bech32.decode(npub).words);
    return bytes.length === 32 && bytes.every(b => b === bytes[0]);
  } catch {
    return false;
  }
};
const lineOf = (text, index) => text.slice(text.lastIndexOf('\n', index) + 1, text.indexOf('\n', index));

test('npubs are synthetic, apart from the declared default app namespace', () => {
  const NPUB = /\bnpub1[02-9ac-hj-np-z]{58}\b/g;
  const allowed = ([npub], text, file) => isSyntheticKey(npub)
    || (file === 'core/routines.mjs' && /^const DEFAULT_APP_NPUB = '/.test(lineOf(text, text.indexOf(npub))));
  assert.deepEqual(violations(sourceFiles(), NPUB, allowed), []);
});

test('UUIDs are visibly synthetic', () => {
  // A synthetic UUID's first group uses at most two distinct hex digits (e.g. 10000000-, abababab-).
  const UUID = /\b([0-9a-f]{8})-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
  assert.deepEqual(violations(sourceFiles(), UUID, ([, head]) => new Set(head.toLowerCase()).size <= 2), []);
});

test('email addresses and URL hosts are examples or public documentation', () => {
  const exampleHost = host => /(^|\.)(example|test|invalid|localhost|fips)$/i.test(host)
    || /(^|\.)example\.(com|org|net)$/i.test(host) || !host.includes('.') || host === '127.0.0.1';
  const PUBLIC_DOCS = new Set(['github.com', 'codeload.github.com', 'code.claude.com', 'developers.openai.com',
    'antigravity.google', 'opencode.ai']);
  const EMAIL = /[A-Za-z0-9._%+-]+@([A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})\b/g;
  const HOST = /\bhttps?:\/\/(?:[^/@\s'"`]+@)?([A-Za-z0-9.-]+)/g;
  assert.deepEqual([
    ...violations(sourceFiles(), EMAIL, ([, host]) => exampleHost(host) || host === 'github.com'),
    ...violations(sourceFiles(), HOST, ([, host]) => exampleHost(host) || PUBLIC_DOCS.has(host.toLowerCase())),
  ], []);
});

test('no personal home paths, location time zones, private addresses or dated personal preferences', () => {
  const PLACEHOLDER_HOMES = new Set(['someone', 'user', 'you', 'me', 'example', 'runner', '<user>', '<name>']);
  const HOME = /\/(?:Users|home)\/([A-Za-z0-9._<>-]+)/g;
  const ZONE = /\b(?:Africa|America|Antarctica|Asia|Atlantic|Australia|Europe|Indian|Pacific)\/[A-Z][A-Za-z_]+/g;
  const PRIVATE_IP = /\b(?:10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(?:1[6-9]|2\d|3[01])\.\d+\.\d+|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+)\b/g;
  const DATED_PREFERENCE = /\bpreference[,;:]?\s*\(?20\d\d-\d\d-\d\d/gi;
  assert.deepEqual([
    ...violations(sourceFiles(), HOME, ([, name]) => PLACEHOLDER_HOMES.has(name.toLowerCase())),
    ...violations(sourceFiles(), ZONE),
    ...violations(trackedTextFiles(), PRIVATE_IP),
    ...violations(trackedTextFiles(), DATED_PREFERENCE),
  ], []);
});

test('generic rules recognise what they guard', () => {
  const synthetic = bech32.encode('npub', bech32.toWords(new Uint8Array(32).fill(0x5a)));
  const random = bech32.encode('npub', bech32.toWords(Uint8Array.from({ length: 32 }, (_, i) => (i * 37 + 11) % 256)));
  assert.ok(isSyntheticKey(synthetic));
  assert.ok(!isSyntheticKey(random));
  assert.ok(/\bpreference[,;:]?\s*\(?20\d\d-\d\d-\d\d/i.test(['a', 'preference,', '2001-02-03'].join(' ')));
});

test('optional private denylist terms are absent from every tracked file', t => {
  const path = process.env.AMBULANDO_PRIVACY_DENYLIST;
  if (!path) return t.skip('AMBULANDO_PRIVACY_DENYLIST not set');
  const terms = readFileSync(path, 'utf8').split('\n').map(s => s.trim()).filter(s => s && !s.startsWith('#'));
  assert.ok(terms.length > 0, 'denylist is empty');
  const failures = [];
  for (const { file, text } of trackedTextFiles()) {
    const lower = text.toLowerCase();
    terms.forEach((term, index) => {
      const word = /^[A-Za-z]+$/.test(term);
      const hit = word ? new RegExp(`\\b${term}\\b`, 'i').test(text) : lower.includes(term.toLowerCase());
      if (hit) failures.push(`${file}: denylist entry #${index + 1}`);
    });
  }
  assert.deepEqual(failures, []);
});
