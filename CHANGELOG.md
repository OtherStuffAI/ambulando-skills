# Changelog

## 0.3.6

- Verify Ambulando v11 and v12 storage for Agents and Routines. Discover the reviewed Quick Data reader before querying saved values.

## 0.3.5

- Compare offline JSON snapshots or retained NStack row versions with `ambulando diff`. Quick Data comparisons decode the saved payload.

## 0.3.4

- Add native HTML artefact creation and use scoped Mac content creation for chat and Routine jobs.

## 0.3.3

- Route Mac job document edits through the scoped `doc_update` operation. Older hosts must be updated before editing.

## 0.3.2

- Match v9 `default` proposals to bare Codex and Claude Code offers while preserving the value for Mac review.

## 0.3.1 (local)

- Keep machine discovery on verified storage v7–v9 and Routine reads on the v6 reader. Remote proposals, revisions and their event history require v9. The former direct draft flags are removed. See the managed Agents migration guide in README.md.

## 0.3.0 (unreleased)

- Preserve Mac bridge job IDs such as `notif:<binding UUID>:<notification UUID>` unchanged for correlation. Accept nonblank Unicode strings up to 256 UTF-8 bytes without controls or line separators. Resource UUID and workspace checks remain in force.

- Document the `ambulando-cli` command structure without the `flightdeck` prefix, its routing order and compatibility limits, and the Node.js 22.13+ and Bun requirements.
- Migrate packaged skill workflows to `ambulando-cli` commands with unchanged operation semantics. Task creation now uses `ambulando-cli task create` before falling back to a signed Tower request.
- Keep `bun clis/sessions.ts` messaging and metadata commands as Autopilot checkout commands, because they are not packaged.
- Add `ambulando-cli routines` (`list`, `show`, `validate`, `preview`, `create`, `edit`, `propose`, `runs`) for canonical v6 Routine authoring, multi-agent sequential/parallel/join DAG validation and resolved-input preview, unknown-field-preserving edit round-trips, native `@[Name](mention:routine:<uuid>)` links, and review-free editions for humans and agents with execution assignment kept separate across managed broker, Mac host bridge, and standalone modes.
- `routines runs` also reads the channel execution ledger (read-only), returning run and per-step results and errors, and reports an unavailable or tampered ledger instead of empty history. `routines validate`/`preview` keep the identity and digest of a pasted edition payload; `routines create` refuses one rather than duplicating the Routine.
- Add bundled Routine authoring guidance (`skills/flight-deck-workflow/references/routines-authoring.md`) and native `mention:routine:<uuid>` handoff instructions.
- Add documentation tests that resolve every documented `ambulando-cli` command against the router.
- Add Ambulando Core: per-agent encrypted identities, a persistent device identity, a per-user local service, per-session routing, incremental record sync into a per-identity SQLite store, read-only `query`/`schema`/`search`, and standalone NStack record commands.
- Route by mode precedence: Mac host bridge, managed Autopilot session, standalone identity. Host-bridge jobs share the agent's local store.
- Add `devices challenge|prove|register|transfer|revoke|list|attest|self` for agent-device registration with NStack.
- Report per-identity sync freshness in `status`; a checkpoint registered before any successful sync now reads as `never_synced`, not fresh.
- Fix interoperability with a real Tower: `workspaces list` reads the workspace id from `identity.workspace_id` and never loses a successful read to a cache-write failure. `sync` stores the actor sidecar (keyed by `actor_id`) and all 23 record-sync families Tower serves, reports unknown families as `unmapped_families`, and returns `ok: false` with a non-zero exit when it does not reach `current`.
- Keep Tower's error text and 409 conflict detail (`message`, `conflict`, `details`) and map exit codes consistently (2 usage, 77 refusal, 69 unavailable).
- `devices prove` and `devices register|transfer` accept the full output of `devices challenge` and `devices prove`, and `@-` for stdin.
- `tasks update` and `tasks state` refuse a stale `--row-version` before writing and report whether NStack or only the client checked it. NStack does not version-check state, title, description or priority.
- `search --q` follows Tower's search contract (`q`, `--scope`, `--mode`, `--limit` 1-5). It previously sent `limit=50`, which Tower rejects. `devices prove` names a missing `--device-name`.
- `search --q` searches NStack. Local `search` returns `{ok, source, results}`.
- Add `identities configure --backend --workspace --label`.
- Serve `query`, `schema` and local `search` inside Mac host bridge jobs from the helper-authenticated agent's store, limited to the job's bound backend and workspace. Other workspaces, backends and identities, `main.` schema escapes and writes are refused; no signing is involved.
- Retire the generic host signer (`AMBULANDO_HOST_SIGNER`, `init --host`). The CLI now fails closed while that variable is set. Ambulando-launched jobs use only the scoped host bridge.
- Suppress the `node:sqlite` ExperimentalWarning on Node 22/24.
- Make the packaged skills and test fixtures operator-neutral: handoff guidance addresses the requesting person, Routine examples use role-named steps, examples use UTC schedules, platform skills locate checkouts through `AUTOPILOT_REPO`, `TOWER_REPO` and `FLIGHTDECK_REPO` instead of machine-specific paths, test fixtures use visibly synthetic npubs and UUIDs, and a generic public-source test rejects non-synthetic identities, non-example hosts and addresses, home paths, location time zones and dated preferences. Release audits can add an external private denylist through `AMBULANDO_PRIVACY_DENYLIST`.
- Rebuild the bundled client from Autopilot 734423a, adding `topics` and cross-workspace Flight Deck transport. The build now uses the commit's frozen lockfile, requires the commit to be on the public remote and refuses bundles with build-machine paths or keys.

## 0.2.2

- Document routed agent mentions using the bundled CLI in place of a machine-specific helper example.

## 0.2.1

- Document installation from the GitHub tag archive so npm installs the package into the global prefix.

## 0.2.0

- Add OpenCode, Goose, Pi and Google Antigravity skill targets alongside Claude and Codex.
- Add `--target all` and retain `--target both` as the default Claude and Codex selection.
- Use the current shared Codex user skill directory by default and retain explicit Codex directory overrides.
- Add installer help and a package version command that run without Bun.

## 0.1.0

- Publish one Ambulando package containing the CLI and operating skills for Claude and Codex.
- Include scoped channel discovery, native chat reference resolution and authenticated attachment downloads.
