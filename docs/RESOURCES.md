# Resource reuse inventory — v0.2.0

| Resource | Role | Necessary integration | License |
| --- | --- | --- | --- |
| BlockSuite presets/blocks/store 0.19.5 | Native page/edgeless editors, formula, pen, image, attachment, shapes, connectors, undo/redo, Job block snapshots | Per-document bounded collections; stable knowledge/card mapping; shared body and independent course notes; native file upload bridge | MPL-2.0 |
| Yjs 13.6.33 | Native snapshots and concurrent edit merge | Store exact binary per doc; preserve discarded generations; distinguish merge from explicit replacement | MIT |
| React 19.3.1, Ant Design 6.7.2, icons, React Router 7.18.7 | Navigation, tree, forms, dialogs, uploads and routes | Course lifecycle, explicit scopes and affected-course review | MIT |
| @rc-component/virtual-list 1.6.1 | Mature virtual list | Paginated course/all-knowledge results | MIT |
| better-sqlite3 13.2.0 / SQLite 3.54.1 | Transactions, WAL/FULL, incremental FTS5 trigram search, online backup API | Entity rules, per-doc identity/revision/generation, durable acknowledgements, import history | MIT / public domain |
| yazl 3.3.1 / yauzl 3.4.0 | Streaming ZIP64 writing and lazy extraction | Hash manifest, consistent snapshot and dependency closure; staged validation and exact replacement | MIT |
| Node.js streams and crypto | Bounded file transfer and SHA-256 | Immutable files, 500 MB boundary, abort cleanup | Node license |
| Express 5.3.0, Zod 3.25.76 | Loopback API and validation | Host/Origin guard, course schemas, source/batch-bound AI review | MIT |
| write-file-atomic 8.0.0 | Legacy migration marker and rollback compatibility | Atomic schema guard after successful SQLite migration | ISC |
| fflate 0.8.3 | Validated old pilot ZIP compatibility only | Old size limits remain confined to the legacy path | MIT |
| Git | Manual stable-file version backup | Dedicated no-assets export, per-entity/native/history files and reconstruction | GPL-2.0 |

Versions/integrity are pinned in package-lock.json. License texts and notices are generated from installed production dependencies. FlexSearch and the pilot JSON/ZIP code remain for compatibility tests, not the new whole-library runtime.

## Loading and storage boundary

The published editor's collection sync loads its entire registered collection. The integration therefore creates at most four document collections in a bounded pool rather than registering 24180 bodies in one root. Opening a body reads that body; idle collections are evicted and disposed. Knowledge, map and course-note IDs remain stable in the external SQLite registry. A collection root is not merged between projects or treated as authoritative knowledge storage.

Three dirty document kinds and domain commands share one submission coordinator and one SQLite transaction. Edits made during an in-flight write remain dirty until another acknowledgement. Native generations and workspace epochs reject stale writers and cleanup after replacement. Ordinary concurrent edits reuse Yjs merge; explicit import chooses exact bytes and preserves the previous version.

## Native capabilities and focused adapters

Presets and effects are registered without modifying third-party source. Class names are preserved in production because the upstream DI provider identifies constructors by name. Course notes use the same editor as shared knowledge. Note conversion uses upstream Job snapshots, retaining all content blocks rather than reconstructing a truncated text summary. Native attachment upload supplies a UUID to avoid upstream whole-file client hashing; bytes use the same streamed immutable disk path.

Semantic relation edits and removal update mapped native connectors in the same transaction, including unopened maps. Card removal reuses the native surface connector lookup, retains shared knowledge, and removes only affected map mappings. Map cards synchronize shared names/summaries lazily when open. Course package dependency scanning handles native images/attachments and rejects unresolved strong document embeddings. Combined field/document choices are validated before committing, including folder ownership, document ownership and native card/connector mappings.

## Export/recovery boundary

The SQLite backup API fixes the committed snapshot before document serialization and blob reads. Full/course/git exports share that path; Git never builds the complete attachment archive. yazl/yauzl and Node streams keep attachment and archive memory bounded, including actual ZIP64 files over 4 GiB. Failed/cancelled exports remove isolated temporary directories. Attachments published before a failed import transaction can remain unreferenced, but no half-imported course becomes authoritative.

Full replacement retains prior document bytes and audit state. History keys include content hash so independent branches at the same historic generation/revision do not silently discard each other. The schema-1 entry point becomes an incompatible marker after migration; rollback uses the preserved old JSON plus matching assets/program.

## Evidence and research

Stage0, scale, course exchange, actual GitHub recovery and browser reports are in docs/verification and indexed in PROGRESS.md. These reports separate server timing, browser end-to-end timing, pressure maps and page-memory estimates.

Official source packages: [BlockSuite](https://github.com/toeverything/blocksuite), [Yjs](https://github.com/yjs/yjs), [Ant Design](https://github.com/ant-design/ant-design), [better-sqlite3](https://github.com/WiseLibs/better-sqlite3), [SQLite backup](https://www.sqlite.org/backup.html), [yazl](https://github.com/thejoshwolfe/yazl), [yauzl](https://github.com/thejoshwolfe/yauzl).

Nodum remains a reference for immutable note identity and note/link separation; AFFiNE informs document/whiteboard interaction. Neither whole application was copied. The custom application owns course knowledge, semantic relations, review rules and adapters; the editor, CRDT, database and archive engines are reused mature resources.
