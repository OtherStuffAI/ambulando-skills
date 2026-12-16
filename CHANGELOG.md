# Changelog

## 0.3.0 (unreleased)

- Document the `ambulando-cli` command structure without the `flightdeck` prefix, its routing order and compatibility limits, and the Node.js 22.13+ and Bun requirements.
- Migrate packaged skill workflows to `ambulando-cli` commands with unchanged operation semantics. Task creation now uses `ambulando-cli task create` before falling back to a signed Tower request.
- Keep `bun clis/sessions.ts` messaging and metadata commands as Autopilot checkout commands, because they are not packaged.
- Add `ambulando-cli routines` (`list`, `show`, `validate`, `preview`, `create`, `edit`, `propose`, `runs`) for canonical v6 Routine authoring, multi-agent sequential/parallel/join DAG validation and resolved-input preview, unknown-field-preserving edit round-trips, native `@[Name](mention:routine:<uuid>)` links, and non-bypassed human approval semantics across managed broker, Mac host bridge, and standalone modes.
- `routines runs` also reads the channel execution ledger (read-only), returning run and per-step results and errors, and reports an unavailable or tampered ledger instead of empty history. `routines validate`/`preview` keep the identity and digest of a pasted edition payload; `routines create` refuses one rather than duplicating the Routine.
- Add bundled Routine authoring guidance (`skills/flight-deck-workflow/references/routines-authoring.md`) and native `mention:routine:<uuid>` handoff instructions.
- Add documentation tests that resolve every documented `ambulando-cli` command against the router.
- Add Ambulando Core: per-agent encrypted identities, a persistent device identity, a per-user local service, per-session routing, incremental record sync into a per-identity SQLite store, read-only `query`/`schema`/`search`, and standalone NStack record commands.
- Route by mode precedence: Mac host bridge, managed Autopilot session, standalone identity. Host-bridge jobs share the agent's local store.
- Add `devices challenge|prove|register|transfer|revoke|list|attest|self` for agent-device registration with NStack.
- Report per-identity sync freshness in `status`; a checkpoint registered before any successful sync now reads as `never_synced`, not fresh.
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
