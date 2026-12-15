# ADR 0001 · Local native foundation

Status: Accepted in Phase 0

Use a single Rust package and an on-demand executable. Native Messaging connects the first browser, Brave on Linux. MCP stdio connects the first coding agent, Codex. The processes share a local SQLite database through one storage module. This avoids maintaining a network listener, separate service, or application runtime outside the binary and browser. A native host manifest is required for each supported browser distribution.

Revisit if measured contention or a demonstrated need for a central trust or coordination boundary makes direct access insufficient. Evaluate Windows packaging after the Linux path is reliable.
