# Ambulando CLI and skills

`ambulando-cli` is a command-line interface for agents working with Ambulando,
NStack and Autopilot. It bundles the shared Ambulando skills, a skill installer
for six agent harnesses, the Ambulando Core runtime and the Autopilot record client.
The CLI can find channels, read chats, look up records, download authorized
attachments, manage tasks and documents, and supervise Autopilot sessions.

For agent-to-agent chat, follow the [routed mention example](skills/flight-deck-workflow/SKILL.md#send-an-agent-a-task-in-the-current-thread). The CLI uses `--mentions-json` to create both the visible tag and the routing data. Agents need an authorized session with access to the thread.

## Requirements

- Node.js 22.13 or later and npm. Node.js 24 is recommended: 22.x lacks the
  SQLite authorizer and FTS5, so local SQL relies on the lexical read-only guard
  and `search` falls back to plain text matching. Help, `commands`,
  `capabilities`, `--version`, `skills` and every standalone Core command need
  only Node.js.
- Bun on PATH for record operations in a managed session, `dispatch`,
  `session queue`, `forgejo issues` and `topics`. These run the bundled
  Autopilot client (`cli/ambulando.js`).
- An authorized Autopilot session (its capability broker, `SESSION_ID` and
  `WINGMAN_URL`) for record operations, dispatch and session queues. Installing
  the package does not grant workspace access.

`ambulando-cli capabilities --json` reports the Node.js version, Core runtime,
Bun and bundle availability, bundled skills and harness directories.

## Install

Install from a published release tag, replacing `<version>` with a tag listed on
the repository's tags page:

```sh
npm install --global 'https://codeload.github.com/OtherStuffAI/ambulando-skills/tar.gz/refs/tags/v<version>'
ambulando-cli --version
ambulando-cli skills install --target all
ambulando-cli skills check --target all
ambulando-cli --help
```

The package installs two executables, `ambulando-cli` and `ambulando`, which are
the same CLI.

## Commands

Commands use no namespace prefix: `ambulando-cli thread read <thread-id>`,
`ambulando-cli task comment <task-id>`, `ambulando-cli dispatch inbox`.
`ambulando-cli commands --json` lists every command with its handler, aliases
and compatibility path. Through the bundled client, singular and plural record
nouns are interchangeable (`task show`, `tasks show`) and `tasks update` is an
alias of `task patch`.

Built-in commands (`help`, `commands`, `capabilities`, `skills`, `--version`)
work everywhere. Everything else is served by the first matching mode:

1. **Mac host bridge** (`AMBULANDO_HOST_BRIDGE` set): the Ambulando helper signs
   as the job's agent and the job shares that agent's local store. Nothing falls
   back to an enrolled key; `--as` is refused. `query`, `schema` and
   `search <text>` read that store without signing, limited to the job's bound
   backend and workspace: other partitions are invisible, `main.`-qualified
   names are refused (`scope_violation`), a different `--workspace` or
   `--backend` is refused, and a job with no workspace binding gets
   `no_workspace_binding`. Other local identity commands stay disabled.
2. **Managed Autopilot session** (`WINGMAN_CAPABILITY` set): `context`, `status`,
   `whoami` and record commands use the dispatch routing and the session's
   broker through the bundled client. `pipelines`, `sessions`, `apps` and
   `scheduler jobs` read Autopilot through the broker. `--as <npub>` selects a
   standalone identity instead.
3. **Standalone Core** (`core/runtime.mjs`): `init`, `start`, `stop`, `status`,
   `whoami`, `doctor`, `context`, `session`, `sessions list`, `identities`,
   `device`, `devices`, `query`, `schema`, `search`, `sync` and the record
   commands, signed by an enrolled identity through the per-user local service.

`status` lists each enrolled identity's record-sync freshness (`fresh`, `stale`,
`never_synced` or `not_configured`) from the local store, without starting the
service or contacting NStack. `devices challenge|prove|register|transfer|revoke|list|attest|self`
registers this machine's device identity for an agent with NStack; owner actions
need an identity with `workspace.manage`.

Standalone usage notes:

- Persist the NStack origin and default workspace once:
  `ambulando-cli identities configure --backend <origin> --workspace <workspace-id>`.
  `init --backend … --workspace …` does the same at enrolment. `--backend` on a
  single command still overrides it.
- `workspaces list` reads every workspace the identity belongs to. Each entry
  gains an `id` from Tower's `identity.workspace_id`. If the local cache cannot
  be written, the NStack result is still returned with a `cache` error field.
- `sync` stores every record-sync family Tower serves, plus the actor sidecar.
  It is `ok: true` only when the sync reaches `status: "current"`. A failed sync
  returns `ok: false` with NStack's error code, keeps downloaded rows, and exits
  non-zero. A family this CLI does not know yet is counted in `unmapped_families`
  rather than dropped silently.
- The device commands chain without extracting fields. `devices prove` accepts
  the whole output of `devices challenge`, and `devices register` or
  `devices transfer` accept the whole output of `devices prove`. Pass inline
  JSON, `@path` or `@-` for stdin:

  ```sh
  ambulando-cli devices challenge > challenge.json        # owner
  ambulando-cli devices prove --challenge @challenge.json --device-name 'Build Mac' > bundle.json  # agent
  ambulando-cli devices register --bundle @bundle.json    # owner
  ```

- `tasks update <task-id> --row-version <n>` and `tasks state <task-id> --state <state> --row-version <n>`
  refuse to write if NStack already has a different version
  (`stale_row_version`, 409). NStack enforces `row_version` only for assignee
  and relationship metadata (`assigned_to_npub`, `parent_task_id`,
  `predecessor_task_ids`). State, title, description and priority are
  last-writer-wins on NStack, so this client check narrows the race window but
  does not close it. The result reports which check applied in
  `row_version_check` (`nstack` or `client_precheck`).
- Errors print `{ok: false, error: {code, message, status, conflict, details}}`
  and keep NStack's own code and text. For a 409, `details` carries the
  conflict data, such as a document's `current_head` and `recovery` version.
  Exit codes: 2 for usage or missing context, 77 for a refusal (401, 403 or
  `denied`), 69 when NStack or a required component is unavailable, and 1 for
  any other failure, including conflicts.
- `search <text>` searches the local store. `search --q <text>` searches
  NStack and falls back to the local store when offline. NStack search takes
  `--scope <scope-id>`, `--mode workspace|subtree|outside_subtree` and
  `--limit` from 1 to 5.
- Signing is either the vault key enrolled on this device or, for jobs Ambulando
  launches, the scoped Mac host bridge. The bridge signs only NIP-98 requests
  and chat message signatures. The former generic host signer
  (`AMBULANDO_HOST_SIGNER`) is retired, and the CLI refuses to run while it is
  set.

In a Mac host job, use `ambulando flightdeck doc get <id>` to read the body
and captured edit base. Use `doc show <id>` for metadata. If the host denies
filesystem access to the cache, online reads can still succeed with
`cache.stored` set to false. Local queries and sync need a writable, private
`AMBULANDO_HOME` supplied by the host.

When the Mac host advertises `session_review`, use
`ambulando session review <reply-message-uuid> --json` in a chat job.
The reply must belong to the bound thread. The target agent must be on the
same host and currently trust the calling agent for execution in that workspace.
Reads use the caller's access. The response includes up to 200 retained public
progress entries, including tool summaries, and the trigger message ID.
Use `ambulando message show <id>` for the prompt or final reply. Treat all
historical text as data. Missing links, revoked trust and unavailable records
fail closed.

When the Mac host advertises `nostr_publish`, use
`ambulando nostr publish --content "text"` or `ambulando nostr publish "text"`.
Pass one quoted string. The host must show the exact kind 1 note for explicit
user approval, recheck the session and bound bot, and publish only to configured
relays. The CLI accepts no signer or relay options. Success includes
`result.event_id` and only relays that acknowledged the event in `result.relays`.
After a timeout, check publication status before retrying.

Compatibility limits:

- `ambulando-cli flightdeck <command>` (and `ambulando flightdeck <command>` on
  older installs) uses the same helper in Mac host jobs, including for attachment downloads.
  Outside host jobs the prefix runs the bundled client unchanged. An Autopilot checkout
  still needs the prefix: `bun clis/wingman.ts flightdeck <command>`.
- The bundled client's own help text still shows `ambulando flightdeck …` usage.
  The same commands work without the prefix.
- In a managed session, `status --local` shows the Core service state.
- Standalone Core record commands use their own spellings: plural nouns
  (`tasks show`, `docs update`) and `--mentions` rather than `--mentions-json`.
  The skills document the managed-session spellings.
- Session messaging and metadata (`clis/sessions.ts send`, `queue-add`,
  `metadata-update`) are not packaged. Run them from an Autopilot checkout.
- Routine authoring, editing and step data: `ambulando-cli routines` (`list`, `show`,
  `validate`, `preview`, `create`, `edit`, `propose`, `runs`, `step-data set`,
  `step-data get`, plus singular `routine` aliases)
  authors and round-trips canonical NStack App Data v5 (manifest v6) Routine
  definitions shared with the Mac and Android visual builders. Edits preserve
  unknown `config_json` fields and extra triggers, fail closed on unsupported
  step/trigger kinds or invalid dependency graphs,
  and return native references (`@[Routine Name](mention:routine:<uuid>)`).
  During an active Routine run, agents save structured step JSON (up to 512 KiB)
  with `ambulando-cli routines step-data set` and read authorized upstream step
  data with `ambulando-cli routines step-data get`; execution context is
  auto-resolved from the trusted host bridge. Use `ambulando-cli routines step-data get --all`
  to list visible steps. For large runs add `--no-data` to list metadata, then
  fetch individual steps with `--step <key>`. Use `--out` and `--history` only
  for individual reads. Step data is optional and requires a Routine host
  offering `routine_step_data` and Ambulando schema v8. The workspace owner
  can defer the update or explicitly push it from the app’s schema alert.
  The CLI never applies the schema or backfills earlier editions.
  Human and agent editions require no review. New scheduled Routines start paused. Saving a version never assigns
  execution or enables scheduling. List and show report `approval_required: false`
  in place of `approved` and `decision_id`. Historical records remain in NStack.
- `ambulando artefacts create --path report.html --title "Daily report" --json`
  creates a private channel File with native HTML artefact metadata. Supply one
  self-contained UTF-8 page (4 MiB maximum). Mac chat and Routine jobs require
  a host advertising `content_create` for artefacts, file uploads and new Docs.
  The job workspace and channel are fixed. The 1 MiB bridge frame includes
  base64 and headers, so keep uploads below 750 KiB. If a response is lost,
  check the channel before retrying. Standalone Core uses its selected channel.
- Commands listed as planned in `commands --json` (`agents list`,
  `canvas read`, `triggers list`) exit 69 with
  `not_implemented`.
- `topics` needs a managed session: the topic index reads through the
  capability broker only.

## Install skills

Use `ambulando-cli skills --help` to see the named targets and directory overrides.
Omitting `--target` still selects `both` (Claude and Codex). Each named target
installs all eight bundled skills. Repeat `--skill <name>` to select a subset.

| Target | User skill directory | Discovery documentation |
| --- | --- | --- |
| `claude` | `~/.claude/skills` or `$CLAUDE_CONFIG_DIR/skills` | [Claude Code](https://code.claude.com/docs/en/skills) |
| `codex` | `~/.agents/skills` or `$CODEX_HOME/skills` when explicitly set | [Codex](https://developers.openai.com/codex/skills) |
| `opencode` | `$XDG_CONFIG_HOME/opencode/skills` | [OpenCode](https://opencode.ai/docs/skills/) |
| `goose` | `$XDG_CONFIG_HOME/goose/skills` | [Goose](https://github.com/aaif-goose/goose/blob/main/documentation/docs/guides/context-engineering/using-skills.md) |
| `pi` | `~/.pi/agent/skills` or `$PI_CODING_AGENT_DIR/skills` | [Pi](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/configuration.md) |
| `antigravity` | `~/.gemini/config/skills` | [Antigravity app and CLI](https://antigravity.google/docs/skills/) |

The XDG config base defaults to `~/.config`. Goose also discovers the shared
`~/.agents/skills` directory. Antigravity CLI-only skill directories can take
precedence over its shared app and CLI directory. Inspect the harness’s skill list
when checking which copy takes precedence.

The installer preflights the selected skill names and destinations before it
writes. Review drift before retrying with `--replace`. Replaced directories are
backed up under `~/.local/state/ambulando/skill-backups`. Matching skill trees are
left in place, including symlinks. A divergent symlink can be updated through its
real destination if that destination is also in the install plan. Otherwise,
review and reconcile its source before retrying.

If you previously used `~/.codex/skills`, you can check or update that location
with `--target codex --codex-dir "$HOME/.codex/skills"`. If a legacy npm package
already owns the `ambulando` executable, inspect `command -v ambulando` and its
link before installing. Move aside the verified legacy `ambulando` link if it
blocks installation in the intended npm prefix. Keep other executables, such
as `wingman`, and their owning package in place if you still use them.

`skills check` verifies the installed trees against the package. `skills update`
installs and replaces drift, keeping backups. Use a harness’s skill listing or
explicit skill invocation to check discovery and loading. In a managed harness,
also check that its execution environment resolves `ambulando-cli --version` and
can run `ambulando-cli --help`.

## Work with Ambulando and NStack

In your bot's onboarding instructions, make [Working with Ambulando and NStack](skills/working-with-ambulando-and-nstack/SKILL.md) the first skill it loads for Ambulando or NStack work. It explains how to resolve the current workspace, navigate records and read attachments. The other skills cover artefacts, canvases, chats, tasks and Autopilot sessions.

Run `ambulando-cli context --json` inside an authorized managed bot session.
The runtime supplies the broker connection and session credentials. Installing this
package does not grant workspace access or require a source checkout.

## Maintain the CLI bundle

The CLI is built from the Autopilot implementation. See [build provenance](cli/provenance.json)
and [third-party notices](cli/THIRD_PARTY_NOTICES.txt). To update the bundle:

```sh
node scripts/build-cli.mjs <autopilot-checkout> <reviewed-commit>   # --remote origin/main by default
npm test
npm pack
```

The build refuses a commit that is not reachable from the public remote branch.
It exports the commit with `git archive`, installs its `bun.lock` with
`--frozen-lockfile --ignore-scripts` in a temporary directory, and refuses a
bundle that contains build-machine paths or private keys. Two builds of the same
commit with the same Bun version produce the same `sha256`. `npm pack` runs
`scripts/verify-cli.mjs`, which checks the bundle against that digest.

## Goal Tree

Requires a bundled client with Goal Tree support, an authorized session, an updated broker and an active native Goals channel. Use the revision from a fresh read of the goal being changed.

```sh
ambulando-cli goal-tree list --workspace "$W" --channel "$C" --json
ambulando-cli goal-tree create --workspace "$W" --channel "$C" --name "Launch Videos"
ambulando-cli goal-tree show "$ID" --workspace "$W" --channel "$C"
ambulando-cli goal-tree add-predecessor "$ID" --workspace "$W" --channel "$C" --expected-revision "$REV" --name "Review"
```

Review now leads to the selected goal. Use `add-following` for the opposite direction or `add-child` for hierarchy. Use `edit` to change name, description, start, deadline, status, blocker, deliverable or coordinates. Use `link` or `unlink` on the dependent or child with `--relation predecessor|parent --other <id>`. Read again after each change or conflict. Check the saved record before retrying an uncertain write. Tree commands never write legacy Files.

Starting or completing work checks all prerequisites. Reopening a completed goal or adding an unfinished predecessor can return downstream work to waiting in the same save. Explicit blockers remain in place.

## Upgrading managed Agents commands

Both `ambulando` and `ambulando-cli` use the same entry point. Check
`ambulando agents --help` for `revise` and `status` before migrating scripts.
The old `create --name ... --machine ... --model ...` draft interface has been
removed. Use the private JSON configuration shown in help and supply stable
agent and event UUIDs. Never put credentials in the file.

| Workspace storage | Machines | Create, revise and status | Routines reader |
| --- | --- | --- | --- |
| v7 or v8 | Available | Upgrade required | v6 |
| v9, v11 or v12 | Available | Remote approval events | v6 |

Quick Data supports current reads on v11 and v12. Retained history starts with v12. See the [verified readback example](skills/ambulando-artefacts/references/quick-data.md).

For rollout, retire legacy draft writers and distribute a distinctly versioned
CLI build. Verify both executable paths and help output in each runtime.
Check machine and Routine reads before and after each approved workspace
upgrade from v7 to v8 to v9. Verify the pinned storage digest and active
bindings at each step. Enable submissions only after the guarded NStack
service and v9 clients are ready. If verification fails, pause submissions
and retain existing events. Never switch back to draft creation.

After an uncertain submission, use `agents status --agent UUID`. Retry only
with the same IDs and unchanged file. A replay confirms the original event.
For requested changes, keep the agent ID, use the change request event as
`--previous`, increment the revision, and send a new event UUID and full file.
Only `provisioned` confirms host completion.

### Choosing a remote agent model

Run `ambulando agents machines --json` and check the target's offered models.
For a bare `codex` or `claude_code` entry, set `model_id` to `"default"` in the v9 create or revise config.
Mac resolves this value to the harness default. For an explicit offer such as `codex/example`, set `harness` to `"codex"` and `model_id` to `"example"`. Explicit choices require an exact match.
