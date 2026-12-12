# Ambulando Skills

Install the Ambulando CLI and shared skills for working with Ambulando and NStack.
The CLI can find channels, read chats, look up records and download authorized attachments.

For agent-to-agent chat, follow the [routed mention example](skills/flight-deck-workflow/SKILL.md#send-an-agent-a-task-in-the-current-thread). The CLI uses `--mentions-json` to create both the visible tag and the routing data. Agents need an authorized session with access to the thread.

## Install

Requires Node.js 18+, npm and Bun on PATH. The skill installer and checker use
Node.js. Flight Deck and other operational commands also need Bun.

```sh
npm install --global 'https://codeload.github.com/OtherStuffAI/ambulando-skills/tar.gz/refs/tags/v0.2.2'
ambulando --version
ambulando skills install --target all
ambulando skills check --target all
ambulando flightdeck --help
```

Use `ambulando skills --help` to see the named targets and directory overrides.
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

`skills check` verifies the installed trees against the package. Use a harness’s
skill listing or explicit skill invocation to check discovery and loading. In a
managed harness, also check that its execution environment resolves
`ambulando --version` and can run `ambulando flightdeck --help`.

## Work with Ambulando and NStack

In your bot's onboarding instructions, make [Working with Ambulando and NStack](skills/working-with-ambulando-and-nstack/SKILL.md) the first skill it loads for Ambulando or NStack work. It explains how to resolve the current workspace, navigate records and read attachments. The other skills cover artefacts, canvases, chats, tasks and Autopilot sessions.

Run `ambulando flightdeck context --json` inside an authorized managed bot session.
The runtime supplies the broker connection and session credentials. Installing this
package does not grant workspace access or require a source checkout.

## Maintain the CLI bundle

The CLI is built from the Autopilot implementation. See [build provenance](cli/provenance.json)
and [third-party notices](cli/THIRD_PARTY_NOTICES.txt). To update the bundle, run
`node scripts/build-cli.mjs <autopilot-checkout> <reviewed-commit>` with the corresponding
Autopilot dependencies installed, then run `npm test` and `npm pack`.
