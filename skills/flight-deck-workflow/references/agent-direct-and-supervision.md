# Agent Direct And Supervised Work

Use this reference for Agent Direct chat, task-backed implementation, session-to-session dispatch, and session lifecycle metadata.

## Agent Direct Intake

1. Resolve the dispatch workspace, channel, thread, trigger message, current agent identity, and originating task if present.
2. Fetch the complete current thread from Tower before deciding what to do:

```bash
ambulando-cli thread read <thread-id> \
  --workspace <workspace-id> --channel <channel-id> --json
```

3. Treat the fetched thread as authoritative context. Treat only newly eligible human messages as instructions for the current turn.
4. Skip only when the trigger author is genuinely this agent, its mapped bot identity, or its mapped workspace key. Record the skip reason when the runtime supports dispatch outcomes.
5. For substantial work, send one concise acknowledgement through the broker-aware chat tool or supported CLI into the originating thread and confirm success. Autopilot activity, session commentary and task comments do not substitute for that persisted chat reply.
6. The supervising manager posts same-thread updates when the implementation path is established, a blocker or scope changes, the main change is ready, and validation/activation finishes. Keep evidence on the task. Keep worker-directed coordination in agent sessions/task records and translate it into human-readable status for chat. Avoid noisy heartbeat updates.
7. Return the final in the same thread. If Agent Direct publishes the session's normal final verbatim, make that final the user-facing update and do not call a reply helper again.

## Turn Chat Into Task-Backed Work

Create or update a Flight Deck task before starting substantial code, docs, migrations, configuration, generated artifacts, or other durable implementation.

Use `ambulando-cli` only for operations listed by `ambulando-cli commands --json`. Create the task through the session broker:

```bash
ambulando-cli task create --workspace <workspace-id> --channel <channel-id> \
  --title "<outcome>" --description "<self-contained brief>" \
  --state in_progress --thread <originating-thread-id> --json
```

Read the created task back before continuing. If `task create` is unavailable or the broker denies it, report the exact error; where an existing local NIP-98 helper or the Flight Deck app identity is authorized, make the equivalent signed Tower request:

```text
POST /api/v4/flightdeck-pg/workspaces/<workspace-id>/channels/<channel-id>/tasks
Authorization: Nostr <NIP-98 event for the exact URL, method, and payload>
x-flightdeck-pg-app-npub: <Flight Deck app identity>
content-type: application/json
```

```json
{
  "title": "<outcome>",
  "description": "<self-contained brief>",
  "state": "in_progress",
  "thread_id": "<originating-thread-id>"
}
```

Do not publish signing keys or app identities in the task, handoff, logs, or portable skill. Prefer an existing local helper over assembling repeated signed requests by hand.

Make both the task and worker brief self-contained. Include:

- objective and user-visible outcome;
- repository, working directory, target surface, and forbidden surfaces;
- source thread/task/document mentions and required files;
- constraints, especially preservation of concurrent work and restart/deploy authority;
- acceptance criteria and exact validation expectations;
- required task comments, state transition, callback evidence, and final reporting destination;
- manager session ID, Autopilot checkout/URL or connection context where needed, and the verified communication command below.

Add an execution-contract task comment before or when work starts. Keep validation, blockers, changed files, commits, and handoff evidence on the task. Move it to `review` only after managerial review passes.

## Dispatch A Supervised Worker

Use `ambulando-cli dispatch create` as the ordinary session-to-session path; it needs `SESSION_ID` and the Autopilot connection described in `wingman-sessions`. Prefer a prompt file under verified Git-ignored `tmp/docs/handoffs/`, and ensure it is untracked, so the operational handoff remains reviewable without publishing private context.

```bash
ambulando-cli dispatch create \
  --agent codex \
  --directory <working-directory> \
  --name "<short worker name>" \
  --prompt-file <repo>/tmp/docs/handoffs/brief.md
```

Every brief includes this routing block with actual operational values in the ignored brief only. Reusable tracked docs retain placeholders; never embed tokens:

```text
Manager session: <manager-session-id>
Autopilot checkout and connection: <checkout>; <URL/connection context if needed>
Worker session: use calling SESSION_ID; manager retains returned worker/dispatch IDs.
Task/report destination: <workspace/task>; <originating channel/thread>; <ignored evidence path>
Read installed flight-deck-workflow (including readable task updates) and wingman-sessions.
Ask manager (current broker scope): bun <autopilot-checkout>/clis/sessions.ts send <manager-session-id> "<worker session/task; decision; recommendation; blocking status>" --bot-crypto --json
Prefer queue-add only if specifically authorized for this destination:
bun <autopilot-checkout>/clis/sessions.ts queue-add <manager-session-id> "<question and routing context>" --bot-crypto --json
Verify live command/connection behavior; no key or owner impersonation fallback.
Check YOUR queue before work, at milestones/decisions, validation and handoff:
ambulando-cli session queue list
Immediately consume each exact incorporated revision; track unfinished actions on task/plan:
ambulando-cli session queue consume <item-id> --revision <read-revision> --reason "<what was incorporated>"
Continue independent work while awaiting answers; pause dependent actions.
Return completion through normal supervised callback; do not queue a duplicate final.
```

Queue-add requires destination authority and is not an immediate interrupt. Send may queue while busy; inspect its response. Follow `wingman-sessions` for scope, revision-conflict, uncertain-delivery safeguards and verified acknowledge compatibility when consume is unavailable. Report the route gap explicitly. These are brief instructions only, not runtime-injected policy.

The manager retains worker session/dispatch IDs, checks its own queue and worker progress during active supervision, consumes incorporated questions, and answers the exact worker using the supported authorized send command. Workers and manager check their own queues regularly during active work. Do not imply background polling after the turn stops.

Callbacks default to the calling session through `SESSION_ID`. Use unmonitored dispatch only when the user explicitly wants it; `--callback false` removes the durable supervisor callback.

Capture the returned dispatch and worker session IDs. Give the worker explicit lifecycle metadata at the start, or require it to set its own. Session metadata is not part of `ambulando-cli`; run it from the Autopilot checkout:

```bash
bun clis/sessions.ts metadata-update <worker-session-id> \
  --goal "<concrete completion condition>" --next-action reflect
```

Use `reflect` while work, review, reporting, or handoff remains. Set `stop` only when the goal is genuinely complete and all required evidence and handoff have been delivered:

```bash
bun clis/sessions.ts metadata-update <worker-session-id> --next-action stop
```

## Review And Close The Dispatch

Callbacks are stored in a durable callback inbox, separately from the ordinary prompt queue. Inspect live unresolved callbacks during supervision and when Autopilot sends an inbox wake:

```bash
ambulando-cli dispatch inbox
```

A running session can review, report and acknowledge/close a handled callback before its wake turn; it need not wait for another turn. Close only callbacks actually reviewed. A callback arriving later stays unresolved. Read the `wingman-sessions` skill for the separate ordinary queue consume-on-incorporation workflow.

The callback is a durable notification, not automatic acceptance. Inspect the worker callback and the claimed evidence. For implementation, inspect the live worktree, diff, tests/build results, commit, and push state. Re-dispatch a focused pickup when required.

If no terminal callback arrives, inspect explicitly; do not assume running, failed, or complete:

```bash
ambulando-cli dispatch status <dispatch-id>
```

After reviewing the callback and updating the authoritative task/thread, acknowledge and then close the dispatch:

```bash
ambulando-cli dispatch acknowledge <dispatch-id>
ambulando-cli dispatch close <dispatch-id>
```

Use `dispatch retry <dispatch-id>` only when a terminal callback exists but delivery needs retrying. A missing terminal callback still requires `dispatch status` and direct inspection of the worker session.

## Managed Runtime Boundary

For registered WApp restart authority and post-restart verification, follow [Runtime Safety in SKILL.md](../SKILL.md#runtime-safety). WApp restarts needed for authorized work require no separate confirmation; platform-service restarts retain their explicit approval boundary.
