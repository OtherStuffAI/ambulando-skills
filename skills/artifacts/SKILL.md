---
name: artifacts
description: Read and review explicit legacy Wingman Artifact WApp URLs/scenes, prepare approved latest-only migration sources, or publish output explicitly requested in the old WApp. New channel-owned output uses ambulando-artefacts.
---

# Artifacts

## Native Flight Deck handoff

In Flight Deck chats, task comments and document discussions, return channel-owned artefacts as `@[Artefact title](mention:file:<file-uuid>)`; ordinary Docs use `@[Document title](mention:doc:<doc-uuid>)`. Use the saved NStack File/Doc record ID, never a storage-object ID, version ID or local path. These references open in the current app and retain its workspace context. Verify the record belongs to the intended workspace/channel and report its saved revision and access mode.

A hosted Ambulando URL (including `artefactid`/`workspaceid` query URLs) is not the handoff format: it navigates away from the current client and can disrupt the app. Keep service URLs for API operations, provenance and explicitly requested external-browser sharing. Preserve legacy source URLs when reading or when the user explicitly requests legacy WApp output. A native reference grants no additional access; report a missing reference/navigation capability rather than substituting a hosted link.

Use this legacy workflow for explicit Artifact WApp sources, approved migration source inspection, or an explicit request to publish in the old app. New documents, whiteboards, HTML and System Flows use `ambulando-artefacts`; canvas layout uses `ambulando-canvas`. Reading an old URL does not require another old-app copy or authorize migration. Keep old originals/history accessible; no bulk migration, deletion or retirement is implied.

## Recognize and read

Treat an explicit Artifact WApp link or URL containing `/artifacts/<project>/<artifact>/<version>/` as a visual source surface. Read it before asking the user to restate what is shown.

For Excalidraw boards, inspect `excalidraw-scene.json` when available: extract text, shapes, arrows, positions, saved metadata, and embedded image payloads. Render or screenshot the board when visual layout or image content matters. For tldraw boards, inspect `.tldr`/`.tldraw` scene files or hosted HTML and use a visual render when needed.

Only when old-app output is explicitly requested, use this publication workflow and preserve earlier versions for comparison. Otherwise find and revise the channel-owned record with `ambulando-artefacts`. Treat saved scenes as reviewable source material so later changes can be described as text, element, image, and layout diffs.

## Approved migration source

Resolve the requested source version; for an approved latest-only import, verify the latest selected version. Read source files/scenes, embedded/local assets and access before migration. Preserve source URL/version provenance through the verified importer contract. Latest-only import is not full historical migration. Check for an existing destination first and continue its revisions. Keep editable source and original/history access; report unsupported formats/assets rather than flattening them. Import mechanics must come from verified implementation, not an invented API.

For legacy System Flow validate `flow.json` with `artifact-wapp/src/flow-schema.js`; read `src/flow-editor/editor.jsx`, `src/flow-editor/persistence.js`, `docs/flow-editor.md` and `docs/linked-whiteboards.md` for schema 1–3 linked scenes, nested diagrams and assets. `src/templates/system-flow/` is the managed runtime, catalogue kind `flow`; preserve editable typed nodes/arrows, owners, decisions and exception/retry paths. A static render is not an editable replacement.

## Publish explicitly requested legacy output

Publish under:

```text
~/code/wingmanbefree/artifact-wapp/artifacts/<project>/<artifact>/<version>/
```

Put an `index.html` in the version directory where possible. Supporting CSS, JavaScript, images, and scene data may live beside it. The managed app serves:

```text
/artifacts/<project>/<artifact>/<version>/
```

Resolve the full hosted base URL from the Autopilot app registry; do not assume a fixed localhost port. After publishing files, trigger one explicit `/api/scan` on the already-running Artifact WApp. Do not start an ad hoc server or restart the registered Artifact WApp unless the user explicitly approves that restart in the current conversation.

Create a new version for feedback rounds unless the user explicitly asks to overwrite. Report the full hosted URL, project, artifact, version, and sharing mode; sharing is normally private.
