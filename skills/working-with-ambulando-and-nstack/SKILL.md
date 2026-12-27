---
name: working-with-ambulando-and-nstack
description: Use Quick Data for interactive HTML Files with persistent notes, choices, checklists or participant feedback. Start Ambulando/NStack work by resolving the current operating context, discovering supported CLI operations, reading chats and attachments, and choosing the relevant record workflow. Load before acting on NStack-delivered requests.
---

# Working with Ambulando and NStack

## Quick Data for interactive Files

For interactive channel Files, offer instant edits with automatic persistence. Choose shared state or participant responses before designing controls. Load `ambulando-artefacts` and read its references/quick-data.md for the Android bridge, mobile autosave example and independent agent readback.

Load this skill as Step 1 before acting on an Ambulando/NStack request. Read the full workflow; a skill catalogue entry alone does not load its instructions.

## Resolve context and discover operations

Run `ambulando-cli --help`, then `ambulando-cli context --json`. `ambulando-cli commands --json` lists every supported command and its handler; `ambulando-cli capabilities --json` reports whether the Core runtime and the Bun-backed Flight Deck bundle are available. The `ambulando` executable is the same CLI. Older installs and Autopilot checkouts expose the same operations only under the `flightdeck` prefix (`ambulando flightdeck <command>`, `bun clis/ambulando.ts flightdeck <command>`); use that prefix when `commands --json` is missing. Check your installation with `ambulando-cli skills check --target <harness>`.

In a Mac host job use `ambulando-cli context --json` and read `context.workspace_id`, `channel_id` and `thread_id` when present. Check the `host-bridge` handler in `ambulando-cli commands --json`. The optional `flightdeck` prefix uses the same helper on current builds. If an older prefixed command asks for a Tower URL, check unprefixed context first. Keep the helper identity, report unsupported operations and never retry uncertain writes or supply broker credentials. Use `ambulando-cli attachment download <storage-object-id> --message <message-id> --workspace <workspace-id> --out <new-path> --json` for message images.

Identity and routing follow a fixed precedence: a Mac host bridge job (`AMBULANDO_HOST_BRIDGE`), then a managed Autopilot session (`WINGMAN_CAPABILITY`), then a standalone identity enrolled under `AMBULANDO_HOME` (default `~/.ambulando`). In a managed session `context`, `status` and `whoami` always answer from the dispatch and broker, and record commands run the Bun-backed bundled client; pass `--as <npub>` only when the brief names a standalone identity. In a host bridge job, `query`, `schema` and `search <text>` read only the job's bound workspace. Standalone `status` reports each identity's sync freshness; treat `stale` or `never_synced` local reads as possibly outdated and re-read from NStack before acting on them.

Read the returned workspace, scope, channel, thread and task routing. A bound managed session uses its existing broker capability; authorization and record access remain with NStack. Missing context is a concrete setup error: report the missing field rather than inventing IDs, using old localhost helpers, or requesting private keys.

Inside the current workspace, use `ambulando-cli scopes list`, then `ambulando-cli channels list --scope <scope-id>`; use `--workspace <workspace-id>` when explicit routing is needed. A denied global `workspaces list` does not imply channel access is denied. Use `threads list`, `thread read`, `tasks list`, `docs list` and `files list` with the appropriate channel. Inspect completeness/cursors and read every source page before claiming a full discussion or absence.

A native chat reference containing `channel-id#message-id` identifies a message, not a thread. Use `ambulando-cli message show <message-id>` to resolve its canonical channel/thread before reading the full thread. Keep source IDs distinct from destination IDs.

## Read attachments and pictures

Read the authoritative source discussion and its attachment metadata. Download a message attachment with:

```sh
ambulando-cli attachment download <storage-object-id> --message <source-message-id> --workspace <workspace-id> --out <new-local-path> --json
```

The CLI verifies attachment membership and uses authenticated storage; it refuses to overwrite a file. Inspect the saved image with your harness’s image reader; a filename or storage URL alone is not vision input. For channel Files use `ambulando-cli file download <file-id> --out <new-local-path>`. Downloading private bytes does not publish them. Keep private scratch outputs in approved ignored storage and clean disposable copies after use.

## Act through the owning workflow

- Chat/task work, comments, Routines authoring/editing, supervised implementation and same-thread reporting: load `flight-deck-workflow` and its relevant references (`references/routines-authoring.md` for Routines).
- Channel Docs, whiteboards, HTML or System Flows: load `ambulando-artefacts` before saving. Preserve record identity, editing base, revision and access; read back the accepted save.
- Explicit canvas layout or native naplet references: load `ambulando-canvas`.
- Scope component/reference discovery or edits: load `context-exploration`.
- Active Autopilot queue or manager/worker communication: load `wingman-sessions`; consume only your exact incorporated revisions and retain unfinished obligations.
- Platform implementation: load `wingman-be-free-platform`; independent NStack integrations follow their repository's `building-with-nstack` guidance.

Keep the user’s authorized destination and execution scope. Return channel artefacts as `@[Title](mention:file:<verified-file-id>)`, ordinary Docs as `@[Title](mention:doc:<verified-doc-id>)`, and Routines as `@[Routine Name](mention:routine:<verified-routine-id>)`, with saved revision/version and access state. For Routines report draft or proposed state and only verified execution status. Service URLs are for API/provenance or explicitly requested browser sharing.

## Errors and credential boundaries

Report the exact failing operation and returned code/status. Distinguish unsupported commands, missing context, inaccessible source records, concurrency conflicts and broker policy denial. Use current help and supported routes to recover; a single failed operation does not establish general incapacity. An uncertain write requires readback before retry. A conflicting editing revision requires reconciliation, not a refreshed token on the same stale draft.

Use authorized credentials only through operations the installed broker actually exposes. Credential resolution depends on reference, owner and workspace; `secret_not_found` alone does not establish export permission or a cache/restart problem. Preserve raw-return-disabled policy. This package does not implement non-exporting credential HTTP requests or safe namespace diagnostics; report that capability gap rather than returning a secret or pretending signing performs a service request. Never widen access to make a request succeed.

Installing the package or skills does not activate server changes. Report source, installed CLI/skills and live harness verification separately; follow the existing platform restart authority.

## NStack v5 deployment example

For NStack v5 use Autopilot's `capabilityNip98Fetch` from `~/code/wm/autopilot/src/mcp/capability-client.ts` in Rick's managed session. Pass the exact absolute URL (including query), HTTP method and a single JSON.stringify body string with application/json. The broker authorizes Rick's NIP-98 signature over the URL, method and SHA-256 of those body bytes. Omit the body for GET. Verify the workspace UUID and canonical app npub under `/api/v5/workspaces/{workspace}/apps/{app}/`. Check response status and read back state before retrying uncertain writes.

For an authorized direct upgrade of a registered compatibility app (use the managed release workflow where required), run with Bun from ~/code/wm/autopilot. Supply the trusted NStack origin, workspace UUID, canonical data app npub, reviewed manifest object, its expected NStack checksum and an existing execution channel and subject UUID. Confirm workspace.manage and check GET manifests for pending stages first. Use the NStack manifest digest, distinct from the HTTP body hash.

```js
import { capabilityNip98Fetch } from "./src/mcp/capability-client.ts";
export async function activate(origin, workspace, app, manifest, checksum, channel, subject) {
  const base = new URL(`/api/v5/workspaces/${workspace}/apps/${app}/`, origin);
  async function request(method, path, data) {
    const init = { method, redirect: "error" };
    if (data !== undefined) {
      init.headers = { "Content-Type": "application/json" };
      init.body = JSON.stringify(data);
    }
    const response = await capabilityNip98Fetch(new URL(path, base).href, init);
    const result = await response.json();
    if (!response.ok) throw Error(`${method} ${path} ${response.status} ${result.code}`);
    return result;
  }
  const before = await request("GET", "manifest");
  const previous = before.storage_manifest_version;
  if (manifest.version !== previous + 1) throw Error("Review current version");
  const staged = await request("PUT", "manifest", { expected_manifest_version: previous, manifest });
  if (staged.manifest_version !== manifest.version || staged.checksum !== checksum)
    throw Error("Review staged manifest");
  const approval = await request("POST", "manifest/approve", {
    manifest_version: manifest.version, manifest_sha256: checksum
  });
  if (approval.approved !== true) throw Error("Approval unconfirmed");
  const live = await request("GET", "manifest");
  if (live.storage_manifest_version !== manifest.version || live.storage_manifest_sha256 !== checksum)
    throw Error("Activation mismatch");
  const { head } = await request("POST", "execution", {
    intent: { action: "inspect", channel_id: channel, subject_id: subject }
  });
  return { live, head };
}
```

Compare head with the expected assignment. A null head means no current assignment. This inspect example requires an execution-enabled app and access to that subject. An inspection failure after approval does not undo activation. Read back before retrying and preserve any additional proofs required for other execution actions.

## Compare retained Quick Data revisions

Use the verified workspace, data app npub and row UUID from the scoped query. Keep the returned row.id alongside row_version. The item key, File ID and File revision identify different things.

```sh
ambulando-cli diff --workspace "$WORKSPACE" --app "$APP" --namespace ambulando --table quick_data_values --record "$ROW_ID" --from 2 --to latest --json
```

Use quick_data_responses for participant rows. The namespace must match the manifest app_slug. For actor-scoped tables NStack resolves the caller's own ID scope. Supply the row ID or ACTOR_UUID/ID to verify the owner too. Use positive row versions. Omitting --to selects the last retained version across pages. Quick Data compares decoded payload_json only. Other tables compare whole rows. Protect the output as private data.

Managed reads require the bound workspace and broker. Standalone uses the enrolled identity and backend. Host jobs require bridge authorization. Access denial, disabled history, missing versions and invalid payloads fail explicitly. Enabling history cannot recover prior edits. For two existing snapshots use `ambulando diff OLD.json NEW.json [--json]` offline.
