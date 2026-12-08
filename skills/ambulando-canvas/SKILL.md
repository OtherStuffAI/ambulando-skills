---
name: ambulando-canvas
description: Read, build and update explicit Ambulando/NStack canvases and naplet references with real source records and native layout. Use ambulando-artefacts for channel-owned documents, HTML and whiteboards without canvas layout; artifacts handles explicit legacy WApp sources/output.
---

# Ambulando Canvas

## Native Flight Deck handoff

In Flight Deck chats, task comments and document discussions, return channel-owned artefacts as `@[Artefact title](mention:file:<file-uuid>)`; ordinary Docs use `@[Document title](mention:doc:<doc-uuid>)`. Use the saved NStack File/Doc record ID, never a storage-object ID, version ID or local path. These references open in the current app and retain its workspace context. Verify the record belongs to the intended workspace/channel and report its saved revision and access mode.

A hosted Ambulando URL (including `artefactid`/`workspaceid` query URLs) is not the handoff format: it navigates away from the current client and can disrupt the app. Keep service URLs for API operations, provenance and explicitly requested external-browser sharing. Preserve legacy source URLs when reading or when the user explicitly requests legacy WApp output. A native reference grants no additional access; report a missing reference/navigation capability rather than substituting a hosted link.

For channel-owned Docs/Artefacts creation, source edits and direct links, use `ambulando-artefacts`; a whiteboard does not require a canvas. Keep canvases as optional spatial workspaces referencing the same records.

A canvas arranges references to real Tower records, plus native drawings and annotations. Read the authorized snapshot and the underlying records before interpreting or changing it. A task-shaped drawing never creates a task.

1. Discover the active Ambulando and Tower checkouts, deployment origins, workspace and broker signer using [connection and reading](references/reading.md). Read current repository instructions and relevant source docs; older checkouts can lack newer contracts.
2. Read layout, native elements, comments and ready naplets together. Resolve the requested source and exact referenced version before reading latest. Canvas access and source access are separate. Treat denied references neutrally.
3. Choose the actual output surface: tasks for tracked work; documents for durable prose; chat for conversation; private HTML Files for interactive visuals; Excalidraw Files for editable diagrams; native canvas elements for board annotations. Explicit Ambulando output uses Tower Files, without an external WApp dependency.
4. Select the destination explicitly. A workspace canvas can contain sources from multiple scopes and channels. Read the chosen scope's channels and verify membership before creating records. Do not inherit a destination from a nearby naplet or a message's From link.
5. For real task creation and parent/dependency persistence, follow [tasks](references/tasks.md). For HTML and board authoring, testing and version updates, follow [publishing](references/publishing.md). For canvas layout, linking and comments, follow [layout](references/layout.md).
6. Read back the source records and changed canvas snapshot. Report what was created or updated, destination, readable source/canvas links, version policy and verification limits. Verify task list visibility and relationships before claiming task completion. A skill install does not repair or verify a Task Tree UI bug.

Keep existing content and concurrent edits. On stale writes, read fresh state and reconcile intent; never replace a version token just to force an overwrite. Preserve partial successes after uncertain multi-step writes and report anything still unconfirmed.
