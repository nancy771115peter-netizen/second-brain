# Implementation progress

The full accepted plan is in ACCEPTED_PLAN.md. Implementation authorized on 2026-12-03. Goal: complete all stages, with maximal mature-resource reuse.

## Current stage

Stages 0-5 are implemented and verified for the accepted single-chapter local pilot. Current checks and limitations are in ACCEPTANCE.md and DEPENDENCIES.md. The default production workspace is running on 4317 with five clean examples. Final release snapshots and Git commits are being recorded.

## Resources identified

- Official BlockSuite quick-start offers prebuilt editor web components and framework starter examples: https://blocksuite.io/guide/quick-start
- Published presets/blocks version 0.19.5 uses MPL-2.0; store must be aligned to 0.19.5 (the independently latest store is newer).
- An empty existing Git repository is reused; working branch codex/second-brain.

## Verification so far

- `npm run check` passes.
- `npm test`: 9 tests pass, including actual BlockSuite collection and seven native document snapshots restored from a disk backup into an independent directory, semantic constraints, suggestion isolation/idempotence/staleness, API origin guards and competing revision rejection.
- `npm run build` passes. Presets 0.19.5 requires explicit `blocks/effects` registration and icons override 2.1.75; a newer compatible-range icon release removed a referenced export.
- BlockSuite math block displays ker T in native browser accessibility tree.
- Development HMR plus another live preview can produce expected optimistic revision conflicts. Production UI checks now use isolated `test-results/browser-data` on port 4318, separate from user data on 4317.

## Earlier checklist (superseded by later evidence)

Full UI workflows and independent-origin recovery, failure handling, complete readable export, Git backup/restore script, startup/stop docs, licensing/resource inventory, dependency risk assessment and completion audit.

## Implementation verification update (2026-12-03 evening)

- Type checking and 14 tests pass; production build passes. Added immutable attachment protection, complete manifest coverage checks and revision-conflict error codes.
- Git script exercised with a real local bare remote: commit → push → clone → restore; original native documents and board identity match.
- Production browser uses isolated `test-results/browser-data` on port 4318. Earlier Edge test data survived process/browser restart into fresh Chrome session; authoritative state came from disk.
- Browser evidence: native page text edit/undo/redo/reload; shared knowledge in chapter/topic boards; semantic comparison/error-association creation; duplicate rejection followed immediately by a valid save; source URL + page-note saved; recycle/restore preserved both board references.
- Browser evidence: native note creation and text, conversion preserving position, pen stroke, temporary connector and separate ordinary note. Formal relation count remains independently controlled.
- Browser evidence: analysis material displays stable IDs/body/baseline and can be copied; imported four candidates, rejected one, deferred one, accepted one after confirmation, disabled stale acceptance; reimport preserved four entries and accepted/rejected status.
- New upstream Job snapshot integration now preserves all converted-note blocks rather than a truncated summary; requires renewed browser check after build.
- `start.ps1` and `stop.ps1` passed an isolated directory/port 4319 lifecycle, including correct directory identity check and shutdown acknowledgement. Scripts allow `-DataDirectory`, `-Port`, `-NoBrowser` (start).
- Chrome extension file upload automation lacks file-URL permission. No browser permission settings changed; local attachment API tests pass, native-picker workflow still to verify.
- Direct local Git HTTPS to GitHub failed earlier; connected GitHub API is available. Actual remote backup/retrieval still to complete. No remote change made yet.

Remaining acceptance: native snapshot note conversion recheck; actual attachment UI and backup restore UI where tooling permits; save outage/retry/conflict browser flow; external-network-independent asset/runtime evidence; GitHub backup retrieved into clean disk directory and fresh browser origin; dependency advisory disposition; notices and final requirement audit.

## Remote recovery and failure-flow evidence

- GitHub private backup branch `codex/second-brain-backup`, commit `20f4aa9a0274183d8a02f5aafdc3f72757f9fe5b` in `nancy771115peter-netizen/ai-projects`. Only the new `second-brain-backups/<projectId>/` subtree added; default branch unchanged.
- Actual uploaded ZIP fetched back through GitHub contents API with base64 (binary blob tool could not decode binary). Retrieved archive SHA-256 matches upload: `0dd7b88b17774b77266d931fad0848bf0c09157c15609d826356163f7c3d4a4f`.
- `scripts/verify-backup.ts` restored fetched bytes into previously nonexistent `test-results/github-recovery`, checked all native bytes, IDs, nodes, boards/refs/edges/viewports, six relations, attachment bytes, four candidates/statuses, audit and disk reload. Report at `test-results/github-recovery-evidence.json`.
- Fresh browser origin 4319 rendered restored seven-node chapter, semantic relations, attachment link, source note and native KaTeX formula. It did not use the original browser origin/cache.
- New upstream Job conversion tested on another ordinary note; found native `EdgelessOnly` property hiding cloned body. Adapter now sets `DocAndEdgeless` and `hidden:false`; actual detail route rendered copied body after fix. Earlier isolated test node with old hidden property remains test-only.
- Browser outage test: stopped 4318, edited body, observed unsaved warning and preserved text; restarted same directory, clicked retry, durable saved revision 56; no reload needed for recovery.
- Browser conflict test: external API created another map at revision 57, current browser body edit rejected with conflict warning; merge/retry retained external map and local body, saved revision 58. Browser reload confirmed both outage and conflict text remained.
- Stop script now waits for actual service termination instead of only shutdown acknowledgement, preventing an immediate restart from reusing an exiting process.

## Final workflow checks

- In-app browser file chooser succeeded without changing extension permissions. Actual UI selected and uploaded `attachment-proof.txt`, generated a complete ZIP download, selected that ZIP, confirmed restore, and saw knowledge plus the new attachment after reload. Downloaded attachment SHA-256 equals original (`6d0ddc5b101e1e3e3189221e4968b80ba833aebea3da2f5365ced9cc9938ffc6`).
- UI removing kernel's chapter reference preserved the kernel knowledge and its topic reference; preview changed chapter action to “加入此图” and retained topic “移除引用”.
- Native title edit synchronized course navigation and cards while knowledge URL remained `/knowledge/kernel`.
- Long note paste created three native paragraphs with >3000 characters; conversion then full detail route `ad733f1d-b7d8-4046-8b25-21f3d87f4ab1` displayed the explicit tail after the summary limit. Original ordinary notes remained separate.
- Production CSP now denies external scripts/connections/frames and loads assets from self/data/blob; browser page loaded with no console errors and metadata editing saved under that policy. This is a controlled external-origin isolation test; OS network adapters were not modified.
- Conflict review now shows local vs disk name, summary, body and board changes. Unit cases check field/reference delta merge. Browser test changed title and body locally while the disk independently changed summary and body: dialog displayed all differences and “双方均改动”; confirmed merge retained local title, both native body edits and remote-only summary, saved revision 62.
- `npm run check`, `npm test` (16 tests), and production build pass after these changes. Final source review, dependency disposition, default-workspace startup and final audit still underway.

## Final delivery verification

- Type check includes src/server/tests/scripts; 26 tests pass and production build passes.
- Added explicit incompatible-version, archive-traversal and missing-native-body restore tests. Existing current project remains unchanged on rejection.
- Final default workspace opened on 4317 with production CSP, five clean knowledge examples, readable fitted viewport, native kernel formula and confirmed saved state. No browser console errors.
- Local initial ZIP revision 12 restored successfully into a new directory; all native bytes, metadata, boards, relations and root identity match. Tracked report: verification/initial-workspace.json.
- Full acceptance evidence now lives in ACCEPTANCE.md, verification/, RESOURCES.md, and DEPENDENCIES.md. Historical notes above preserve the implementation trail and are not outstanding tasks.

- Final archive guard uses shared backup/restore byte and entry limits; oversized data cannot produce a misleading successful ZIP. UI and Git script surface the directory-copy instruction. Type check, 27 tests and production build pass. Runtime loader moved to production dependencies without changing its version; notices now cover 341 installed production packages.
