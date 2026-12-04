# Implementation progress

## Multi-course implementation — active, 2026-12-04

The user accepted the entire multi-course plan on 2026-12-04 and subsequently set the active goal to continue until the full plan is complete. `ACCEPTED_PLAN.md` now holds the accepted general-version plan; the pilot plan is preserved as `PILOT_ACCEPTED_PLAN.md`. Pages plan `page_e114e2a184c0819188530072be6fa2d9` was read at sequence 13, with no comments, and its status changed from draft to open. No requirements interview is needed.

Current code is an **unreleased v0.2.0 implementation**, not a completed acceptance claim. The worktree contains substantial uncommitted implementation. The default user's `data/` has not been migrated or used for destructive/recovery tests. Old pilot evidence below remains historical.

Implemented paths:

- SQLite `better-sqlite3` 13.2.0, WAL + synchronous FULL; stable per-document snapshots, revisions, generations, history, epoch guards and atomic transactions. Legacy JSON and ZIP migration run through validated isolated paths.
- Multi-course empty startup, courses/folders/members, shared knowledge, independent native course notes, archive/trash/restore, scoped incremental text indexing, mature virtual list/pagination, map/detail UI.
- Bounded native editor pool, streamed 500 MB attachments and SHA-256, yazl 3.3.1/yauzl 3.4.0 ZIP64, consistent SQLite snapshots, complete/course/git exports, preflight, per-field and per-document choices, precise replacement instead of CRDT merge, repeat-package guard and stale-session rejection.
- Source-bound ChatGPT batches and manual candidate review. Dedicated attachment-free Git export with stable per-entity/native files; reconstruction script and missing-attachment report, plus attachment-only refill path.

Actual evidence so far:

- Latest type check and production build passed. Latest automated test run: **56 tests across 12 files**, including SQLite-full rollback, legacy JSON/ZIP, origin guards, exact native replacement, course isolation, stale writers, source-bound candidates, local Git push/clone/rebuild and attachment refill. Later changes require final reruns.
- `verification/stage0-native.json`: browser test with 24,180 registered docs; opening one fetched one body; shared identity, independent course note, math, image, brush, undo/redo and release verified. Stage0 test pool releases all idle docs; production now retains up to four for bounded reuse.
- `verification/stage0-scale.json`: 500,000,000-byte real HTTP roundtrip; 500 MB + 1 byte rejected; 4,500,002,825-byte ZIP64 written/extracted, all nine independent high-entropy asset hashes checked; peak process RSS ~656 MiB.
- `verification/general-scale.json`: 60 courses, 12,000 knowledge docs, 24,000 memberships, 12,000 nonempty course-note docs, 180 maps, 24,180 native docs and 26 distinct 500 MB assets (13,000,000,000 bytes). Full archive 13,732,861,259 bytes restored into an independent directory; entity structures, all native hashes and asset hashes matched. Server 30-sample p95: bootstrap 88 ms, search 331 ms, commit 204 ms, course metadata selection 7 ms, one-doc read 0.43 ms. These are **server measurements**, not browser end-to-end p95. The recorded verification-only pass reused the already completed full archive/recovery; initial full preflight/restore took roughly 446 s.
- `verification/large-course.json`: actual 5,006,317,481-byte single-course package imported; exactly one course, 400 nodes/members, 200 course notes, three maps, 5,000,000,000 attachment bytes; hashes checked.
- `verification/github-v2-recovery.json`: real GitHub commit `0e0d9b1c4542ba5d64785ca8b52dab0e87392ad5` on existing private `nancy771115peter-netizen/ai-projects` branch `codex/second-brain-backup`. 48 version files fetched through the connected GitHub API, contents compared, rebuilt and restored independently; two courses, one shared knowledge, two notes, one map/four native docs match. Two 500 MB attachments correctly reported missing. This commit contains **test version data**, not the final v0.2 source release.
- Browser 4321: actual creation of two courses, shared “向量空间”, different course notes, map/card, 500 MB materials upload and 500 MB native attachment block insertion. Stock native slash-menu file picker was intercepted by automation (`showOpenFilePicker` AbortError); the integration's actual “插入正文附件” upload and native block path succeeded.
- Browser 4323: fresh origin from actual GitHub recovery rendered the recovered course note and persistent missing-two-attachments warning.
- `start.ps1` / `stop.ps1` passed isolated 4330 blank-directory lifecycle. Start now detects stale UI builds and rejects an old pilot service on the same port.

Latest continuation evidence (2026-12-04, 21:15 Asia/Shanghai):

- Browser performance bottleneck was unnecessary whole-library/reference-option rebuilding on every render. Memoized stable navigation/list data and build reference options only while that dialog is open; fixed detail click/URL consistency. `verification/browser-v2.json` retains raw same-loopback records and measurements. Final 30-sample course p95 69 ms; 30 alternating detail p95 127 ms; 31 typical 200-card map p95 236 ms; global search p95 561 ms (65 result samples, including debounce and later reindex refreshes); 30 actual single-key native saves p95 140 ms after debounce. New-document navigation 707 ms, assets may use browser cache; no user cache was cleared. Pressure map rendered all 1000 cards without page errors: 3.223 s first open, 5.179 s first normalization save, separately reported.
- Memory records use Chromium `measureUserAgentSpecificMemory` plus pre-GC JS heap and simultaneous service RSS. Conservative sampled sum ordinary/pressure ~1.14 GB, archive ~0.44 GB; this is a page-memory estimate, not full OS renderer/GPU RSS. Explicit verification-only endpoint/5s samples are disabled for normal launches.
- Latest full archive **13,747,556,962 bytes** completed from the production UI. During archive, actual 200-card map remained usable; returning to backup page and full page reload retained the job/download. Export phases and cancellation now cover preparation/hash/write, and cancelled temporary directories are removed.
- `verification/final-large-restore.json`: the newly generated archive restored to a new independent directory in 283.8 s; **60 courses, 12000 knowledge, 24000 members, 180 maps, all 24180 native hashes, 86 history versions, 150 audit events and all 13,000,000,000 attachment bytes/hashes** checked. Restore process peak RSS ~735 MB. Fresh origin 4324 is being verified; not yet claimed.
- Native save outage UI: stopped 4322, edited at revision85, saw unsaved warning and retained text; restarted same directory, retry saved revision86. Two real browser windows independently edited the same body at baseline86; second got conflict, compared and confirmed merge, revision88 retained `a` and `b` in both windows.
- New UI 4321: free native note converted using upstream Job snapshots, **3287-character** paragraph and explicit tail retained beyond 3000-character summary, stable new knowledge563933a7-be5...; original map location retained. Archived course shared summary updated through active other course; delete/restore retained two map cards, converted knowledge and original independent note.
- New AI UI: analysis included shared body and correct linear-algebra course note. Reject, defer, accept, stale-disabled adopt, wrong-project rejection and duplicate import (3 candidates remain) verified. Later `append_note` adopted into only linear-algebra note; higher-algebra note remained `高等代数课的抽象例子，独立保存。`.
- Added consistency validation after import choices, including native map refs/connectors, folder/course/doc ownership; mixed choice failure rolls back and the same preview can be corrected. New identity guards; relation deletion removes unopened-map native connectors atomically. History PK now includes hash to retain divergent branch versions. Found/fixed busy-query full-restore bug with SQL `INSERT SELECT` rather than writing while iterating the same DB. Schema1 entry point becomes a version marker after successful migration (also for new v2 directories); exact old JSON retained in history.
- Search now paginates unique knowledge and identifies note course; relation picker searches all knowledge instead of truncating before search, relationships can be edited. Footer always shows confirmed save status. Course-deletion route guard just fixed to avoid selecting a deleted course from an old map URL; needs final UI rerun.
- Latest `npm run check`, **51 tests/11 files**, and build passed before last small route/guard edits; type check passed afterward. Tests include mixed map choice rollback/retry, preparation cancellation/retry, unique search paging, member collision, native connector deletion, divergent history, disk-full full recovery. Final reruns still needed.
- README, RESOURCES and DEPENDENCIES rewritten for v2; accepted-plan stale authorization prose corrected. Fresh audit still 17 high from one Zod advisory propagated through the editor; no incompatible forced upgrade. Notices need final regeneration.

Current unfinished gates:

1. Finish new UI course exchange/preflight/field-doc choice/cancel and stale-window replacement proof; domain/large-course tests already pass but UI flow must be current. Add focused AI note-baseline test if needed.
2. Verify fresh origin4324 from latest full recovery. Finish remaining course/folder/member/native relation workflows and deleted-course navigation rerun. Pressure timings and page-memory estimation limits must stay explicit.
3. Finish combined-import/dependency and coordinator audit; final source review. Validate new note conversion retry/provisional-owner path for reasonable failures; no custom editor core should be introduced.
4. Rewrite HANDOFF/ACCEPTANCE, finish dependency/notices, update plan status only after full acceptance. No final v0.2 source commit or source release backup yet; remote0e0d9... is test version data only.
5. Default user's `data/` still untouched. After all gates, safely backup/migrate default workspace, verify production startup, record final source/knowledge backups separately. Goal and Pages remain active/open until complete.

Latest additions after 21:15:

- 56 tests / 12 files, type check and build passed. Import schema now validates document generations/size/identities, rechecks staged native/SQLite/history hashes and SQLite integrity. Changed staging after review is rejected without partial import.
- Found/fixed memoization regression: commit responses mutated entity-map containers in place. `committedState` now publishes changed containers immutably; actual source UI rename immediately updated the knowledge list without reload. Added direct regression test.
- UI course import is now fully exercised in isolated4325: initial new course, cancel atrevision1, compare three differences, retain local name/summary + incoming body, revision2; old window rejected and draft saved, selected new body survives reload. Root title is aligned only when name field is explicitly chosen; discarded body is never merged. Repeat full checkpoint restore is intentionally allowed; course dedup tracking resets on full replacement.
- `verification/browser-flows-v2.json` asserts durable results of UI conversion, course/AI flows, mixed import and draft, fresh recovery. Source and target UI workspaces remain isolated.
- Added real PNG to sharedbody and course note, a500MB attachment referenced only by course note, and copied verified native brush into scale map. Source production UI loaded image pixels and note attachment with no errors. Latest5,506,706,537-byte course archive restored independently:400nodes/members,200notes,3maps,603native hashes,5,500,000,070 attachment bytes,2images,1nativeattachment,1brush; peakRSS226MB,64seconds. `verification/native-large-course.json`.
- Mixed native full archive13,747,553,209 bytes is currently being restored by session30648 into test-results/final-large-recovery-1796391576027; do not rerun blindly. Export metadata test-results/native-scale-archives.json.
- All candidate acceptance kinds now check note and membership baseline, resources/relation deletion advance knowledge revision, relation targets must be inside export batch. Analysis exports source resources/native asset manifests and UI supports up to100 chosen course knowledge. New scope UI final rerun is pending; backend baseline tests pass.
- Notices regenerated for347production packages. README/RESOURCES/DEPENDENCIES/ACCEPTANCE/HANDOFF updated; default data untouched and no final source release yet. Need save a source checkpoint before continued final gates.

Useful isolated state (revalidate live handles before using):

- `test-results/v2-browser`, service 4321; project `db435e62-13b3-48c6-a72d-3c3020798256`, node `e21e4f19-1ea2-49ad-9b26-ed295dd34881`, map `243e7fc4-64f7-402f-81c0-619fd4679fbe`.
- `test-results/general-scale-1796361311313/source`, `/recovered` (4322) and `/course-import-1796362316802`. Source archive/recovery equality was checked before subsequent intentional browser edits/normalization in recovered.
- `test-results/github-v2-retrieved`, `github-v2-retrieved.zip`, `github-v2-recovery` (4323), `github-v2-staging` local Git repo.
- Stage0 native lab 4320; benchmark bytes at `test-results/scale-primitives-1796359798521/boundary-500MB.bin`.
- IAB browser id 2, last observed tabs 2 (4321), 3 (4322), 4 (4323). CUA session variables may reset; use documented binding entry points. No browser storage was cleared.

Previous goal turn classification: **progress** (implemented authoritative code and acquired restoration/performance evidence that changes the next action). No external blocker is established; continue work.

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
