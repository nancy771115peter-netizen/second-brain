# Resource reuse inventory

## Chosen resources

| Resource | Role | Adaptation boundary | License |
| --- | --- | --- | --- |
| BlockSuite presets/blocks/store 0.19.5 | Native edgeless and page editors, content blocks, pen, shapes, connectors, selection, undo/redo, math | Stable knowledge/board mappings and disk adapter; no whole AFFiNE application copied | MPL-2.0 (presets/blocks/store, verified installed package metadata) |
| Yjs | Native document state and merging primitives | Persist encoded native state in the project snapshot | MIT |
| Ant Design and icons | Layout, menus, forms, modals, uploads, lists, validation presentation | Course-specific composition and token styling | MIT |
| React Router | Knowledge and board URLs, navigation | Course routes | MIT |
| FlexSearch | Browser-local search | Index knowledge titles and summaries | Apache-2.0 |
| Express | Loopback HTTP and static delivery | Local project API and origin guard | MIT |
| Zod | Runtime domain and candidate validation | Course schemas and review constraints | MIT |
| write-file-atomic | Queued atomic disk replacement with fsync | Single authoritative project snapshot | ISC |
| fflate | Complete ZIP archives and restore extraction | Manifest, hashes, references and compatibility checks | MIT |
| Git | User-triggered version backup | Snapshot/export automation, existing credentials | GPL-2.0 |

Exact installed versions are pinned in package-lock.json. Upstream dependency licenses remain applicable. The application integrates published packages rather than copying Nodum/AFFiNE monorepositories.

## Reference research

- Nodum: notes with immutable UUIDs, independent note content and links, note/canvas organization. Its Wiki Link entity is insufficient for six teaching relation types, so the course domain relation model is explicit.
- AFFiNE: document/whiteboard interaction, collapsible navigation and previews, block editing. BlockSuite native blocks supply the complex editing interactions.

## Compatibility evidence

- Icons pinned through an override to 2.1.75 because a newer version satisfying the original dependency range removed `CheckBoxCkeckSolidIcon`.
- Explicit `blocks/effects` registration is required before the presets' custom elements are used.
- Production bundles preserve class names: the upstream DI provider identifies constructors using their names.
- Native viewport center is an object; storage adapter normalizes it to an explicit two-number array.

## Necessary project code

Course/knowledge identities, six semantic relations, map references, candidate review and version checks, save acknowledgement, complete-backup consistency checks, and adapters connecting these to the reused editor and UI components.

## Why this combination

The standalone published BlockSuite preset was chosen after running the actual native editor and disk round trip. Importing whole AFFiNE would also inherit its application/server/browser-storage system, which does not match this small local course shell. Nodum remains a reference for note/link separation; its whole application was not copied. Jylos is a Java desktop route, and tldraw introduces a separate licensing choice; neither was needed once the native BlockSuite interaction passed the pilot.

Official source packages: [BlockSuite](https://github.com/toeverything/blocksuite), [Ant Design](https://github.com/ant-design/ant-design), [Yjs](https://github.com/yjs/yjs), [FlexSearch](https://github.com/nextapps-de/flexsearch), [write-file-atomic](https://github.com/npm/write-file-atomic), [fflate](https://github.com/101arrowz/fflate). Published package source and integrity are pinned by the lockfile. All BlockSuite presets/blocks/store licenses were verified as MPL-2.0 in installed metadata.

The disk adapter preserves native Yjs documents and collection root. The note-conversion adapter reuses upstream Job snapshots rather than reconstructing text/formatting. The conflict adapter compares course fields and reuses Yjs for native document merging; it does not replace the editor's CRDT or history implementation.
