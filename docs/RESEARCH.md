# Research

## Phase 0 references

| Project and inspected commit | Findings and implications |
|---|---|
| [ArcRift](https://github.com/Eshaan-Nair/ArcRift/tree/5424ea14dd9a848dcbcfb49586f348324999af88) · MIT root | Manifest and source show DOM selectors, multiple host permissions, loopback HTTP, Node SQLite with a vector extension, and MCP stdio. README documents Ollama. Keep the idea of distinct capture and delivery boundaries with a smaller permission and runtime surface. |
| [Memorix](https://github.com/AVIDS2/memorix/tree/4367a012581bd6ded001270bb20f1cf23d8b5bf1) · Apache-2.0 | Source shows Node, retrieval entry points, MCP test scripts, and separate Codex hooks. README describes SQLite, Orama, FTS5, and optional semantic indexing. Durable records and rebuildable retrieval indexes are suitable patterns for Continuum. |
| [session-archive](https://github.com/CyberArchitecta/session-archive/tree/d8a2614ffe2ed5e19a91b03598e1d6a804749664) · MIT | README describes export imports. Source shows `node:sqlite`, read-only MCP over Streamable HTTP, and bounded extractive handoffs. Use bounded output with source lookup as a pattern. |

No reference application was run or benchmarked, and no source was reused. License selection for Continuum is deferred.

## Phase 1 evidence

- The native Pacman `brave-bin` package owns `/usr/bin/brave`, a wrapper for `/opt/brave-bin/brave`. The wrapper checks configuration under `XDG_CONFIG_HOME`. Stable Brave uses its own product directory. The real integration succeeded with an isolated `BraveSoftware/Brave-Browser/NativeMessagingHosts` under the harness's config and user-data directory. The system-level lookup path and sandboxed distributions were outside this validation. [Brave source](https://github.com/brave/brave-core/blob/master/app/brave_main_delegate.cc), [Native Messaging protocol](https://developer.chrome.com/docs/extensions/develop/concepts/native-messaging)
- Bundled SQLite reported 3.55.0, created the FTS5 probe and passed WAL checks. That version is after the documented WAL-reset fix. WAL allows simultaneous readers with a single serialized writer on the local filesystem. [SQLite WAL](https://sqlite.org/wal.html), [FTS5](https://sqlite.org/fts5.html), [rusqlite](https://github.com/rusqlite/rusqlite)
- The standalone stdio probe negotiated MCP 2025-11-25 with rmcp 3.13.0. The installed Codex CLI advertises per-process `-c` overrides. Its generated App Server schema exposed `mcpServerStatus/list` and `mcpServer/tool/call`, which the real test used. No model turn or lifecycle hook was needed. [MCP transport](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports), [Official Rust SDK](https://rust.sdk.modelcontextprotocol.io/), [Codex MCP configuration](https://developers.openai.com/codex/mcp)
- The inspected 9Router source has chat completions and embeddings routes. Deployment/model capabilities and structured outputs remain unverified. [Chat route](https://github.com/decolua/9router/blob/17427458f52a7b5271416c09ddf4ea30308cf5ae/src/app/api/v1/chat/completions/route.js), [Embeddings route](https://github.com/decolua/9router/blob/17427458f52a7b5271416c09ddf4ea30308cf5ae/src/app/api/v1/embeddings/route.js)

## Development workflow tooling

Codex CLI 0.174.0 returned all three Continuum repository skills through the App Server `skills/list` method with `forceReload`. The official skill installer installed Superpowers `systematic-debugging` and `verification-before-completion` into `.agents/skills` from revision `522986dabe61efd8bee711a6ffe30df679cf6195` after reviewing their instructions and helper script. Their upstream MIT notice applies only to these files. The project-authored `continuum-integration` skill covers Rust regression tests, execution and code review, CDP, and the existing integration harnesses. No Codex restart was needed for App Server discovery. A running session can read the files directly or restart if its skill selector still shows cached results.

The OpenAI catalog offers Playwright skills. Chrome DevTools MCP provides general Chromium control through an optional development server. The existing browser harness exercises the production extension and Native Messaging with targeted CDP calls and already provides the functionality required for these tests. Keeping it avoids an additional browser runner or a persistently configured MCP server. See [Codex skills](https://developers.openai.com/codex/skills), [OpenAI skills catalog](https://github.com/openai/skills), [Superpowers](https://github.com/obra/superpowers/tree/522986dabe61efd8bee711a6ffe30df679cf6195), and [Chrome DevTools MCP](https://github.com/ChromeDevTools/chrome-devtools-mcp).
