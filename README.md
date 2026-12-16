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
   back to an enrolled key; `--as` is refused.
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

Compatibility limits:

- `ambulando-cli flightdeck <command>` (and `ambulando flightdeck <command>` on
  older installs) always runs the bundled client unchanged. An Autopilot checkout
  still needs the prefix: `bun clis/wingman.ts flightdeck <command>`.
- The bundled client's own help text still shows `ambulando flightdeck …` usage.
  The same commands work without the prefix.
- In a managed session, `status --local` shows the Core service state.
- Standalone Core record commands use their own spellings: plural nouns
  (`tasks show`, `docs update`) and `--mentions` rather than `--mentions-json`.
  The skills document the managed-session spellings.
- Session messaging and metadata (`clis/sessions.ts send`, `queue-add`,
  `metadata-update`) are not packaged. Run them from an Autopilot checkout.
- Routine authoring and editing: `ambulando-cli routines` (`list`, `show`, `validate`,
  `preview`, `create`, `edit`, `propose`, `runs`, plus singular `routine` aliases)
  authors and round-trips canonical NStack App Data v5 (manifest v6) Routine
  definitions shared with the Mac and Android visual builders. Edits preserve
  unknown `config_json` fields and extra triggers, fail closed on unsupported
  step/trigger kinds or invalid dependency graphs, never bypass human approvals,
  and return native references (`@[Routine Name](mention:routine:<uuid>)`).
- Commands listed as planned in `commands --json` (`agents list`,
  `artefacts create`, `canvas read`, `triggers list`) exit 69 with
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
