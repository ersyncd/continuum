# Architecture

Continuum is a single Rust package. Brave invokes the executable as a Native Messaging host and Codex launches it as an MCP stdio child. Both open an explicitly selected file on the local filesystem through the same storage module. The executable opens no network listener.

```mermaid
flowchart LR
  Brave[Continuum Bridge] <-->|Native Messaging| Host[continuum native host]
  Host <--> DB[(SQLite WAL)]
  DB <--> MCP[continuum MCP stdio]
  MCP <-->|MCP| Codex
```

- `store.rs` opens bundled SQLite with WAL, foreign keys, and a five-second busy timeout. Migrations are additive and applied inside an immediate transaction that rechecks the current schema version under the writer lock.
- `context.rs`, `library.rs`, and `retrieval.rs` define payloads, perform transactional persistence, and execute literal project-scoped FTS5 queries. See [identity and retrieval ADR](adr/0003-lite-identity-and-retrieval.md).
- `native.rs` serves native-endian 32-bit length-prefixed JSON. Lite allows frames up to 1 MiB and validates captures up to 500 messages of at most 16 KiB each. It handles `create_project`, `list_projects` (cursor), `ingest`, `search`, and `delete_conversation`. Complete invalid requests get error responses. Truncated and oversized frames terminate with diagnostics on stderr.
- `mcp.rs` exposes project discovery, scoped search and conversation reads, bounded context packages, structured project state, and agent feedback with the official rmcp SDK in Lite mode. SQLite work runs off the async runtime worker. The original synthetic `mcp-proof` and `native-host` remain available. The proof native host retains its 64 KiB frame limit and browser launch via `CONTINUUM_PHASE1_DB`.
- Provider adapters and composer selectors are organized under `extension/providers/`. The inline panel and per-chat summary consent use the shared `extension/chat-controls.js` module.
- The toolbar can mount the full Bridge panel in the active supported chat through an extension-origin iframe. The background worker grants that frame one-time access bound to the tab and chat URL. Direct embeds stay empty. The frame reuses the toolbar's context controls and keeps their contents outside the page's DOM. [Web-accessible extension resources](https://developer.chrome.com/docs/extensions/reference/manifest/web-accessible-resources).
- `extension/providers/chatgpt/adapter.js` reads supported rendered role-marked nodes for manual preview or after an explicit source link. The popup holds manual previews in memory and persists them upon confirmation. A bundled content script loads on chatgpt.com when Brave allows site access. The worker checks source status with the native host before it starts DOM capture on reopened conversations. The adapter marks each capture partial because offscreen, unloaded, unsupported, and alternate-branch content cannot be accounted for reliably.

`delivery.rs` stores project notes with author category and local timestamps. The local CLI can add reviewed decision statuses. Agent feedback cannot set those statuses. Repository resolution returns all matching explicitly associated directory roots, including nested matches, for callers to review. The popup inserts a selected excerpt or note only into a supported empty composer, using a separate user action.

`package.rs` assembles active project notes and ranked excerpts from a single WAL read snapshot. Explicit project selection overrides working directory discovery. It prioritizes active requirements, constraints, decisions and work before optional evidence. It compares normalized text within bounded candidates and preserves independent task and decision identities. The total budget is measured against the actual UTF-8 JSON package, including project and omission metadata. A caller must inspect omission flags before treating it as a comprehensive view of project state.

Migrations 004–006 preserve existing note and message data, add scoped lifecycle and evidence fields, record observable response state and a safe database identifier, and backfill a separate historical FTS index. Lifecycle transitions append records referencing an existing project-scoped task, proposal, or decision. The CLI is the local approval boundary. MCP exposes agent-authored notes and task updates. Deleted source evidence remains identifiable as unavailable to consumers. Current and historical search use separate BM25 corpora, with no additional ranking weights.

Project scope is enforced in SQL. Migration 007 preserves existing project IDs and project availability and leaves automatic sync off for existing conversation records. Native and MCP readers check the context access flag inside the read snapshot. Automatic ingestion checks both context access and the per-conversation sync flag in the same write transaction. Revocation applies to new operations and cannot retract results already returned or a read snapshot already in progress. A process with filesystem access can read the database directly. Use a private directory and treat captured content and returned snippets as untrusted data. Conversation deletion removes its versions and live index entries. Secure physical erasure from WAL, backups, and filesystem snapshots remains outside the Lite guarantee.

The per-user installer registers a stable host name and allowlists the exact Chromium unpacked extension ID derived from the managed folder. It preserves an existing owned custom origin unless setup explicitly selects the managed folder or another ID. Linux and macOS use a launcher that sets `CONTINUUM_DB`. Windows registers the Native Messaging manifest through the Brave HKCU registry key and points the manifest directly at the executable. The executable locates `context.sqlite` relative to its managed installation marker. All three use the same path for the host and the generated agent configuration, with test and daily-use data kept separate. See [setup](site/install.html), [Chromium ID derivation](https://github.com/chromium/chromium/blob/main/components/crx_file/id_util.cc), [Native Messaging](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging), and [Bitwarden's Brave registration paths](https://github.com/bitwarden/clients/blob/main/apps/desktop/src/main/native-messaging.main.ts).

`lifecycle.rs` uses a read transaction and SQLite Online Backup for active WAL databases. Restore and backup validate in a private staging directory and publish a fresh destination without replacing an existing file. Integrity checking covers the SQLite catalog, foreign keys, FTS5's internal check, and alignment between current revisions and FTS rows. Project deletion is transactional and cascades to repository associations and structured notes. Historical revision deletion keeps the active index intact. Lifecycle commands are local CLI operations.

References: [SQLite Online Backup](https://sqlite.org/backup.html) and [XDG Base Directory Specification](https://specifications.freedesktop.org/basedir/latest/).

Bridge can save to a conversation’s existing project or create a project from its first captured user prompt. Database lookup, creation, and ingestion share one write transaction. Rename changes the label while preserving the project ID. The prompt index is local to the active page and uses the capture adapter’s supported rendered turn structure.

Context questions and their single explicit opposite-side answer are stored in SQLite with actor category and local timestamps. Agent requests stay in Continuum until explicitly read or inserted by the user. No direct platform-to-platform connection is required.


## Browser provider boundary

Bridge chooses an adapter from the active top-frame origin and conversation route. ChatGPT and Gemini share the local project ID, with each conversation keyed by `(provider, source_id)`. Adapters handle DOM structure and identity and produce the same Lite capture schema. The MCP catalog and evidence include provenance; agents use the same tools for both providers. Provider-specific actions remain capability-gated. Only the ChatGPT adapter supports authorized automated summaries.
