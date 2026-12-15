---
name: continuum-integration
description: Diagnose and verify Continuum's Rust, SQLite, Brave Native Messaging, and Codex MCP workflows using fixture and authorized live tests.
---

Read the repository checkpoint and reproduce the issue at the narrowest failing boundary. Add a regression that fails before the fix. Use a disposable SQLite database and assert stored project identity, provenance, revisions, and affected row counts.

- Run `node tests/preview.mjs` for adapter and popup fixtures. Use `python3 scripts/validate.py --lite` for real Brave, the production popup and Native Messaging, SQLite, and Codex App Server on a locally intercepted fixture. The fixture extension has an extra host grant.
- Run `python3 scripts/validate_lite.py --codex` for Lite protocol and App Server checks and `python3 scripts/validate_reliability.py` for installer and data lifecycle checks. Use Cargo checks from README for Rust changes.
- For live acceptance, follow [Integration tests](../../../docs/INTEGRATION_TEST.md#live-summary-flow) and record evidence in [Project State](../../../docs/PROJECT_STATE.md). Reuse the authorized Brave Default tab. Exercise the summary round trip through production MCP and Bridge without CDP. Use structured browser inspection only when needed for diagnosis. Match the exact authorized route and record identifiers, status changes, sizes, and counts without transcript content.
- Bridge's **Local bridge** badge checks Native Messaging only. Check MCP separately in a fresh Codex session with `list_projects`. If an older session returns a storage error after upgrade, verify the executable and shared database path before changing code or configuration.
- A hidden Gemini tab defers submission before claiming the request. Select the existing tab and track the same request with `conversation_summaries`. After an extension reload, refresh the provider page if the request remains queued. Never replay a claimed request with uncertain delivery.
- A detached PTY with per-invocation MCP configuration can verify interactive Codex approvals and restart against synthetic data. Verify feedback independently through a new Native Messaging host. Keep this evidence separate from App Server and standalone wire tests.
- Review changed paths for project isolation, limits, provenance, customer-data retention, and stdout protocol purity. Record only observed outcomes and continue with the highest-priority actionable backlog item.
