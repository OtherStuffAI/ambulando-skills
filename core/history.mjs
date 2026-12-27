import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { brokerCall, brokerContext, MODES } from './managed.mjs';
import { RemoteHttp, requireId } from './remote-http.mjs';
import { npubToHex } from './remote-nostr.mjs';
import { compare, parseSnapshot } from './diff.mjs';

function version(value) {
  if (typeof value !== 'string' || !/^[1-9]\d{0,18}$/.test(value) || BigInt(value) > 9223372036854775807n)
    throw Error('Expected a positive row version');
  return value;
}

async function transport({ workspace, app }, { mode, env, root, fetch }) {
  if (mode === MODES.managed) {
    const ctx = brokerContext(env, [], fetch);
    const result = spawnSync('bun', [join(root, 'cli/ambulando.js'), 'flightdeck', 'context', '--json'],
      { env, encoding: 'utf8', timeout: 30000 });
    if (result.status !== 0) throw Error('Managed Flight Deck context unavailable');
    const binding = JSON.parse(result.stdout).workspace;
    if (binding?.workspaceId !== workspace) throw Error('Managed workspace mismatch');
    const http = new RemoteHttp({ backend: binding.backendBaseUrl, fetchImpl: fetch });
    http.authorization = async (url, method) => {
      const signed = await brokerCall(ctx, 'POST', '/api/mcp/capabilities/nip98', { url, method });
      if (!signed.token?.startsWith('Nostr ')) throw Error('Missing broker authorization');
      return signed.token;
    };
    return http;
  }
  let identity;
  if (mode === MODES.host) {
    const host = await import('./host.mjs');
    identity = host.remoteContext(await host.openHostSession(env));
    if (identity.workspace !== workspace || (identity.appNpub && identity.appNpub !== app))
      throw Error('Host workspace or app mismatch');
  } else {
    identity = await (await import('./runtime.mjs')).historyIdentity(env);
  }
  return new RemoteHttp({ ...identity, pubkeyHex: npubToHex(identity.npub), fetchImpl: fetch });
}

export async function historyDiff(args, options, connect = transport) {
  const flags = Object.create(null);
  for (let i = 0; i < args.length; i += 2) {
    const key = args[i], value = args[i + 1];
    if (!/^--(workspace|app|namespace|table|record|from|to)$/.test(key) ||
        !value || value.startsWith('-') || key.slice(2) in flags) throw Error('Invalid diff arguments. See diff --help');
    flags[key.slice(2)] = value;
  }
  const { workspace, app, namespace, table, record, from, to = 'latest' } = flags;
  if (!workspace || !app || !namespace || !table || !record || !from) throw Error('Missing diff arguments. See diff --help');
  requireId(workspace, 'workspace');
  npubToHex(app);
  version(from);
  if (to !== 'latest') version(to);
  const parts = record.split('/');
  const id = parts.pop(), owner = parts[0];
  if (parts.length) requireId(owner, 'actor');
  if (parts.length > 1 || !/^[a-z][a-z0-9_]{0,31}$/.test(namespace) ||
      !/^[a-z][a-z0-9_]{0,62}$/.test(table) || !/^[A-Za-z0-9._:-]{1,128}$/.test(id) || ['.', '..'].includes(id))
    throw Error('Invalid namespace, table or record');
  const http = await connect(flags, options);
  const base = `/api/v5/workspaces/${workspace}/apps/${app}`;
  const discovery = await http.request('GET', base + '/manifest');
  const manifestVersion = discovery.storage_manifest_version;
  if (!Number.isSafeInteger(manifestVersion) || manifestVersion < 1) throw Error('Invalid manifest version');
  const profile = discovery.manifest_version === manifestVersion ? discovery
    : await http.request('GET', base + '/manifest', { manifestVersion });
  if (profile.manifest_version !== manifestVersion) throw Error('Manifest version mismatch');
  if (profile.workspace_id !== workspace || profile.app_npub !== app || profile.manifest?.app_slug !== namespace)
    throw Error('Manifest workspace, app or namespace mismatch');
  const schema = profile.manifest.tables?.[table];
  if (!schema || (owner && schema.key_scope !== 'actor')) throw Error('Invalid table or actor scope');
  let cursor = '0', before, after, target;
  for (;;) {
    const page = await http.request('GET', base + '/tables/' + table + '/rows/' + encodeURIComponent(id) + '/history',
      { manifestVersion, query: { after_version: cursor, limit: 100 } });
    if (!Array.isArray(page.revisions) || typeof page.has_more !== 'boolean') throw Error('Invalid history page');
    for (const { row_version: v, row } of page.revisions) {
      if (BigInt(version(v)) <= BigInt(cursor) || row?.id !== id ||
          (owner && row.created_by_actor_id !== owner.toLowerCase())) throw Error('History record or version mismatch');
      cursor = v;
      if (v === from) before = row;
      if (v === to || to === 'latest') { after = row; target = v; }
    }
    if (!page.has_more) break;
    if (!page.revisions.length || page.next_after_version !== cursor) throw Error('Invalid history cursor');
    if (before && after && to !== 'latest') break;
  }
  if (!before || !after) throw Error('Unavailable retained revision: ' + (!before ? from : to));
  function snapshot(row) {
    if (!['quick_data_values', 'quick_data_responses'].includes(table)) return row;
    if (typeof row.payload_json !== 'string') throw Error('Missing Quick Data payload_json');
    try { return parseSnapshot(row.payload_json); } catch { throw Error('Invalid Quick Data payload_json'); }
  }
  return { ...compare(snapshot(before), snapshot(after)), from, to: target };
}
