# 0003 · Lite identity, revisions, and lexical retrieval

Status: Accepted for Phase 2.

Projects have random 128-bit IDs. Names may repeat, and descriptions are optional. Provider and source conversation ID determine conversation identity. SQLite enforces one project per source conversation, and ingest into a different project is rejected. Scoped deletion allows a later explicit import. There is no automatic project matching or move operation.

Provider message IDs are scoped to a conversation. A changed identified message appends a version and preserves previous versions. The last confirmed observation supplies the current version and order. Missing original timestamps remain unknown unless previously supplied for that same message identity. Capture time records a local observation. Partial captures never infer deletions. Regenerations with distinct IDs remain distinct, and branch relationships are unverified.

For missing provider message IDs, an identity derived from a SHA-256 hash of the ordered message snapshot plus position makes identical capture retries idempotent. Changed, reordered, or overlapping snapshots may create additional rows for ID-less messages. Search exposes that uncertainty. Identical text in separate messages or sources is preserved.

FTS5 indexes current text. Triggers refresh the index on revision and delete index entries when a conversation is removed. Historical versions stay in SQLite until deletion. Search uses literal terms combined with AND, an explicit project predicate in both the FTS expression and the SQL join, BM25 with zero project-column weight, and row ID as a deterministic tie-breaker. BM25 corpus statistics include all indexed projects. Results include excerpts and provenance, and limits are capped at 25.

References: [SQLite FTS5 query, tokenizer, and ranking documentation](https://sqlite.org/fts5.html), [Chrome activeTab permission](https://developer.chrome.com/docs/extensions/develop/concepts/activeTab), and [Chrome scripting API](https://developer.chrome.com/docs/extensions/reference/api/scripting).
