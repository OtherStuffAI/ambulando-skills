import test from 'node:test';
import assert from 'node:assert/strict';
import { historyDiff } from '../core/history.mjs';
import { hexToNpub } from '../core/remote-nostr.mjs';

const workspace = '00000000-0000-4000-8000-000000000000';
const app = hexToNpub('10'.repeat(32));
const args = ['--workspace', workspace, '--app', app, '--namespace', 'ambulando',
  '--table', 'quick_data_values', '--record', workspace, '--from', '2'];
function revision(row_version, payload_json) {
  return { row_version, row: { id: workspace, payload_json, created_by_actor_id: workspace } };
}
function fixture() {
  const pages = [
    { storage_manifest_version: 12, manifest_version: 10 },
    { workspace_id: workspace, app_npub: app, manifest_version: 12,
      manifest: { app_slug: 'ambulando', tables: { quick_data_values: {} } } },
    { revisions: [revision('2', '{"x":9007199254740993}')], has_more: true, next_after_version: '2' },
    { revisions: [revision('5', '{"x":null}')], has_more: false, next_after_version: null }
  ];
  const calls = [];
  const run = (input = args) => historyDiff(input, {}, async () => ({
    request(...call) { calls.push(call); return pages.shift(); }
  }));
  return { run, calls, pages };
}
test('latest follows the cursor with a pinned storage profile and exact payload numbers', async () => {
  const { run, calls } = fixture();
  const result = await run();
  assert.equal(result.to, '5');
  assert.equal(JSON.stringify(result.changes), '[{"op":"replace","path":"/x","before":9007199254740993,"after":null}]');
  assert.deepEqual(calls[3], ['GET', `/api/v5/workspaces/${workspace}/apps/${app}/tables/quick_data_values/rows/${workspace}/history`,
    { manifestVersion: 12, query: { after_version: '2', limit: 100 } }]);
});
test('actor-qualified key validates owner and sends plain id', async () => {
  const { run, calls, pages } = fixture();
  pages[1].manifest.tables.quick_data_values.key_scope = 'actor';
  const result = await run([...args.slice(0,9), workspace + '/' + workspace, '--from','5','--to','2']);
  assert.equal(result.to, '2');
  assert.ok(calls[2][1].endsWith('/rows/' + workspace + '/history'));
});
test('reject malformed arguments, gaps, wrong scope, corrupt pages and payloads', async () => {
  for (const extra of [['--to','0'], ['--from','3'], ['--to','3'], ['file'], ['--other','x']])
    await assert.rejects(fixture().run([...args, ...extra]));
  for (const change of [
    p => p[1].manifest.app_slug = 'other',
    p => p[2].next_after_version = '1',
    p => p[3].revisions[0].row.id = 'other',
    p => p[3].revisions[0].row.payload_json = '{',
    p => p[3].revisions[0].row_version = '2',
    p => delete p[3].has_more,
  ]) {
    const { pages, run } = fixture();
    change(pages);
    await assert.rejects(run());
  }
});
