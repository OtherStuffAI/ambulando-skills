# Quick Data for interactive channel Files

Start with [Field journal](quick-data.html). Publish as a self-contained HTML File through the normal private File workflow. Keep the same channel, File ID and stable key across revisions. A copied File starts a different data scope. Confirm support in the actual viewer. Android 241 (98354f6d, QuickDataStore, QuickDataBridge and quick-data.js) injects window.ambulando.data. A browser preview alone cannot prove persistence.

## Choose the audience first

- Shared group state uses await db.get(key) returning data or undefined and await db.set(key, value) replacing the whole value. Anyone with applicable write permission can change it. Use small independent keys. Read before writing for version tracking. Avoid concurrent readers changing the bridge version during an edit. This is optimistic concurrency, with no atomic merge guarantee.
- Participant feedback uses const replies = db.collection("votes") then await replies.list(), await replies.add({choice}), await replies.update(id, {choice}) or await replies.delete(id). Rows expose id, version, createdBy, mine and data. List before mutations, edit only mine. Separate responses can be visible to others. Never promise anonymity or privacy. Multiple adds create separate rows. Reconcile ambiguous adds by a stable submission ID in data before retrying. Surface duplicates.
- Use names matching `[a-zA-Z0-9_.:-]{1,128}` and JSON objects under 32768 UTF-8 bytes. Keep secrets out. If a list query fails, show the error. Never treat it as empty.

## Make it feel immediate

At 360px use one clear headline, generous spacing, readable contrast, a restrained accent and 48px targets. Show the selected state, count or preview synchronously, including aria-pressed for toggles. Keep focus and scrolling stable. Use standalone button type=button outside forms. Android can intercept links and clicks inside forms. Keep overlays off controls and test actual taps with the host guard.

Render before reading. Track edits per field. Restore only untouched fields and reconcile conflicting drafts. Queue taps immediately, debounce typing about 350ms and serialize snapshots, coalescing newer edits. Never require Save, reload or a blocking spinner. Show quiet pending feedback. Only confirm the latest matching readback. On timeout, conflict or failure retain edits and re-read before retrying. Show changed remote content for an explicit decision. A missing bridge means persistence is unavailable. Closing can discard queued or in-flight work. Unload handlers cannot guarantee a flush. Test immediate close separately from reopen after confirmation.

## Independent agent readback

From Autopilot in an authorized managed session use capabilityNip98Fetch from ./src/mcp/capability-client.ts. Verify the trusted NStack origin, workspace, canonical data app npub, channel and saved File ID first. Discover and verify v11 or v12 before reading. Only v12 enables retained history for these tables. The live service required the complete index including item_key. A denied or incomplete query proves nothing about saved state.

```js
async function readShared(fetchSigned, origin, workspace, app, channel, file, key) {
  const pins = {
  '11': 'ccc7be8e9782ec933a4e047f4276626a487ac36366bdb63eec60b44a1e974597',
  '12': '5ff384cad77cb3b36f48e786c79576457493bc6c93c8e97f73e742b4abac41eb',
  };
  const base = origin + "/api/v5/workspaces/" + workspace + "/apps/" + app;
  async function capabilities(headers) {
    const res = await fetchSigned(base + "/capabilities", {method:"GET", headers});
    if (!res.ok) throw Error("Capabilities failed " + res.status);
    return res.json();
  }
  const storage = await capabilities({});
  const version = String(storage.storage_manifest_version);
  if (!Object.hasOwn(pins, version) || storage.storage_manifest_sha256 !== pins[version])
    throw Error("Unreviewed storage");
  const headers = {"x-nstack-app-data-manifest-version":version};
  const caps = await capabilities(headers);
  if (caps.contract !== "app-data-v5" || caps.app_slug !== "ambulando" || caps.ready !== true ||
      String(caps.storage_manifest_version) !== version || caps.storage_manifest_sha256 !== pins[version] ||
      String(caps.manifest_version) !== version || caps.manifest_sha256 !== pins[version] ||
      caps.read_profile?.verified !== true || String(caps.read_profile.version) !== version ||
      caps.read_profile.selection !== "x-nstack-app-data-manifest-version" ||
      !caps.tables.some(t => t.name === "quick_data_values" && t.binding?.verified === true && t.binding.state === "active"))
    throw Error("Unverified Quick Data profile");
  const filters = {container_id: channel, artefact_id: file, item_key: key};
  const where = Object.entries(filters).map(([column, value]) => ({column, op:"eq", value}));
  const url = base + "/tables/quick_data_values/query";
  const response = await fetchSigned(url, {
    method:"POST",
    headers:{"Content-Type":"application/json", ...headers},
    body:JSON.stringify({where, order:[{column:"id", direction:"asc"}], limit:100})
  });
  if (!response.ok) throw Error("Query failed " + response.status);
  const {rows, has_more} = await response.json();
  if (has_more !== false || !Array.isArray(rows) || rows.length > 1) throw Error("Unexpected result");
  if (!rows.length) return undefined;
  const [row] = rows;
  if (!Object.entries(filters).every(([k,v]) => row[k] === v)) throw Error("Wrong scope");
  return {id:row.id, version:row.row_version, data:JSON.parse(row.payload_json)};
}
```

Compare expected fields privately and report only necessary evidence. File revision and row version are independent. For participant records verify the binding for and query quick_data_responses with collection_name instead of item_key and follow after while has_more, checking scope and created_by_actor_id.

## Compare saved snapshots

Save two authorized readbacks of the same scope and key privately as OLD.json and NEW.json. Compare the same layer in each (for example, just the decoded data). Run `ambulando diff OLD.json NEW.json` offline or append `--json` for changes with JSON Pointer paths and before/after values. The empty path means the root. Missing sides are omitted, while explicit nulls remain. Objects compare in sorted key order and arrays by position. Align participant rows by stable ID first if order is irrelevant. Protect output like the originals.

A current read and row version cannot reconstruct overwritten values. Two snapshots show net changes only. They cannot establish intermediate edits, authors or timing. Retain authorized snapshots or a separate audit log when history matters. Preserve original numeric tokens during capture because earlier rounding cannot be undone.

## Compare retained Quick Data revisions

Use the verified workspace, data app npub and row UUID from the scoped query. Keep the returned row.id alongside row_version. The item key, File ID and File revision identify different things.

```sh
ambulando-cli diff --workspace "$WORKSPACE" --app "$APP" --namespace ambulando --table quick_data_values --record "$ROW_ID" --from 2 --to latest --json
```

Use quick_data_responses for participant rows. The namespace must match the manifest app_slug. For actor-scoped tables NStack resolves the caller's own ID scope. Supply the row ID or ACTOR_UUID/ID to verify the owner too. Use positive row versions. Omitting --to selects the last retained version across pages. Quick Data compares decoded payload_json only. Other tables compare whole rows. Protect the output as private data.

Managed reads require the bound workspace and broker. Standalone uses the enrolled identity and backend. Host jobs require bridge authorization. Access denial, disabled history, missing versions and invalid payloads fail explicitly. Enabling history cannot recover prior edits. For two existing snapshots use `ambulando diff OLD.json NEW.json [--json]` offline.
