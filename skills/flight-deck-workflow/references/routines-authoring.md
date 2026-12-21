# Authoring and Editing Routines

Use the bundled `ambulando-cli routines` commands when a user asks an agent to create, validate, preview, inspect, or edit a Routine. Both the CLI and the Mac/Android visual builders read and write the same canonical NStack App Data v5 (manifest v6) Routine definition.

## Core rules

- **Never generate a chat prompt template** (no `routine_validate`/`routine_propose` instructions or raw device UUIDs in human-facing replies). Author and validate the Routine through the CLI, then return its native reference: `@[Routine Name](mention:routine:<routine-uuid>)`.
- **Keep execution separate.** Human and agent editions need no review or setting. Existing pending `proposed` editions, including Security Review, can be used directly without resaving. A draft still needs promotion. New scheduled Routines start paused. The CLI never writes decisions, execution assignments or schedule enablement. The device in the definition identifies the intended target. Execution still requires permissions, an enrolled device, an explicit valid assignment and verified edition integrity. Respect revocation, pause and deletion. Never enable a dormant schedule or reassign on edit.
- **Preserve unknown configuration on edit.** Always use `ambulando-cli routines edit <routine-id>` (or pass the verified `base` from `routines show <routine-id>`). Editing preserves unknown keys inside `step.config_json` and `trigger.config_json`, extra triggers (`api`, `nstack_event`, `routine`), and untouched steps while incrementing `version_no` and recomputing canonical digests.
- **Fail closed on unsupported types and invalid graphs.** Only supported step kinds (`agent` for authoring; existing `function` and v6 action steps preserved on round-trip) and supported trigger kinds (`manual`, `schedule`, `nstack_event`, `api`, `routine`) are accepted. Cycles, missing dependencies, and broken `<step_key>.result` bindings are rejected.

## Commands

Validate and preview locally (no network required):

```sh
ambulando-cli routines validate --file <draft.json> --channel <channel-id> --json
ambulando-cli routines preview --file <draft.json> --channel <channel-id> \
  --sample-replies-json '{"reviewer":"3 PRs merged"}' --json
```

`validate` also accepts the complete edition `payload` printed by `routines show`. It keeps that payload's `routine_id` and `version_id` and reports the same `definition_sha256` as the Mac and Android builders. Use this to check parity. `create` refuses such a payload rather than duplicating the Routine; change an existing Routine with `edit`.

Create a single-agent daily Routine directly:

```sh
ambulando-cli routines create \
  --channel <channel-id> \
  --name 'Daily repo review' \
  --summary 'Review repository changes every morning at 06:00.' \
  --device <enrolled-device-id> \
  --agent <agent-npub> \
  --prompt 'Review activity across repositories since yesterday and summarise changes.' \
  --time 06:00 --timezone UTC --json
```

Create a multi-step sequential, parallel fan-out, or multi-upstream join Routine from a JSON draft (pass `--draft` to omit `routine_editions`, or omit `--draft` to save an immutable edition immediately):

```sh
ambulando-cli routines create --channel <channel-id> --file <draft.json> --json
```

Inspect, edit, promote a draft, or inspect run history:

```sh
ambulando-cli routines list --channel <channel-id> --json
ambulando-cli routines show <routine-id> --json
ambulando-cli routines edit <routine-id> --file <patch.json> --json
ambulando-cli routines propose <routine-id> --json
ambulando-cli routines runs <routine-id> [--limit 20] --json
```

`runs` returns `runs` (App Data `routine_runs` with their `step_results`) and `ledger` (the channel's execution history for this Routine). Each ledger entry's `outcome` holds the run `state`, `error`, `error_code` and `failed_step`, plus each step's `state`, `result` and `error`. Failed runs often have no `step_results` rows, so report errors from `ledger`. If `ledger.available` is `false`, report its `error.code`; do not describe the history as empty. The CLI only reads the ledger. It never admits, claims or assigns runs.

## Step data during Routine execution

Agents executing a Routine step save and read durable occurrence-scoped structured JSON (up to 512 KiB per step, independent of the 64 KiB run summary) through the Ambulando CLI (never an NStack CLI):

```sh
ambulando-cli routines step-data set --json-file <path> --json
ambulando-cli routines step-data get --step <upstream-step-key> --json
```

Inside a Mac host-bridge Routine job, the CLI auto-resolves the active workspace, channel, Routine, occurrence, step and attempt from trusted host context, enforces optimistic revision checks and verifies `data_sha256` on both writes and reads. Upstream read checks are enforced server-side by NStack.

## Multi-agent sequential, parallel, and join format

Each step specifies its own `agent` npub (`config_json.agent`), explicit `depends_on`, and `inputs` mapping variables to `<upstream_step_key>.result` (displayed in the UI as **Agent → Final reply**) or `input.<key>`.

- **Sequential**: step 2 lists `depends_on: ["step_1"]` and `inputs: { review: "step_1.result" }`.
- **Parallel fan-out**: multiple steps list the same upstream step in `depends_on` and consume `<upstream>.result` with their own prompts and `agent` npubs.
- **Join**: a downstream step lists multiple upstream keys in `depends_on` (e.g. `["briefer", "risk_check"]`) and binds each reply in `inputs` (`{ briefing: "briefer.result", risks: "risk_check.result" }`).

## Handoff format

After creating or editing a Routine, confirm the returned `routine_id`, `version_no`, and `state`, and hand it back using its native reference:

```text
@[Daily repo review](mention:routine:<routine-uuid>)
```

Report the saved version (`v<N>`) as draft or proposed. Only report assignment, schedule enablement or runs when independently verified.
