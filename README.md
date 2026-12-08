# Ambulando Skills

Install the Ambulando CLI and shared skills for working with Ambulando and NStack.
The CLI can find channels, read chats, look up records and download authorized attachments.

## Install

Requires Node.js 18+, npm and Bun on PATH.

```sh
npm install --global 'git+https://github.com/OtherStuffAI/ambulando-skills.git#v0.1.0'
ambulando skills install --target both
ambulando skills check --target both
ambulando flightdeck --help
```

Use `--target claude` or `--target codex` to install for one harness. The installer
reports differing installed copies before making changes. Review differences before
using `--replace`, which keeps backups outside the active skill directories.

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
