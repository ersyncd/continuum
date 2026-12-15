# Roadmap

| Phase | Scope and acceptance |
|---|---|
| 0 · Research | Review reference implementations and vendor documentation. Get approval for the initial runtime, IPC, storage, and browser choice. |
| 1 · Native foundation | Build and test SQLite cross-process writes and rollback, Native Messaging framing, and MCP discovery and tool calls. Demonstrate both data directions with Brave and Codex or document integration blockers. Record reproducible performance measurements. |
| 2 · Lite vertical slice | Deliver stable project IDs, versioned source messages, explicit capture preview, and scoped FTS5 via MCP. Verify repeat capture, isolation, provenance, confirmation, and the three synthetic benchmark sizes. |
| 3 · Real-world integration and reliability | Validate the adapter on authorized and selected Brave/ChatGPT content. Harden backup/restore and deletion, expand DOM fixtures, and test per-user packaging and Codex UI approvals. Verify browser and agent restarts report the same scoped context. |
| 4 · Release hardening | Exercise upgrade and restore compatibility, improve troubleshooting from live test evidence, and verify repeatable packaging and native Brave setup on Linux, macOS, and Windows. |

## Lite completion

Verify the bounded Context Package Engine, structured lifecycle and provenance, production MCP continuity, and the connected Brave–Codex workflow. Keep live provider evidence separate from fixture-backed application tests.

## Post-MVP

- Optional 9Router Hybrid intelligence with explicit transmission approval, capability detection, and deterministic fallback.
- Optional remote embeddings and hybrid retrieval.
- Gemini signed-in transcript acceptance and automatic-summary capability evaluation.
- Grok and Claude browser adapters and integration with Grok Build, OpenCode, and Claude Code.
- Agent lifecycle hooks, additional Linux packaging, and broader release distribution.
- Cloud synchronization only if separately requested.
