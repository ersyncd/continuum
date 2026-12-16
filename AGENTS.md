# Continuum engineering instructions

Communicate with the user in Indonesian. Write code, identifiers, and project documentation in English.

Before significant changes, inspect Git status and read [PROJECT_STATE](docs/PROJECT_STATE.md), [ARCHITECTURE](docs/ARCHITECTURE.md), and the relevant [roadmap](docs/ROADMAP.md) and [ADRs](docs/adr/). Record material decisions and tested results in the corresponding document.

Keep Continuum local-first and provider-agnostic. Preserve explicit capture, project scope, provenance, and user control over external transmission. Treat browser, stored, and tool input as untrusted. Keep protocol output on stdout and diagnostics on stderr.

Use isolated synthetic fixtures for verification. Preserve unrelated changes and obtain approval before installing system packages, registering a host outside the repository, modifying persistent agent configuration, committing, or publishing. License selection is deferred.

Use the checks in [README](README.md). Report actual results and limitations.

Work continuously through the prioritized implementation backlog in PROJECT_STATE.md. Diagnose failures with evidence, implement the smallest coherent fix, add regression coverage when needed, rerun verification, and continue to the next actionable task without milestone approvals. Reuse authorization already granted within scope. Record external blockers and continue independent work. Stop when the MVP is verified, all remaining work is blocked, or a significant security-sensitive or irreversible decision requires the user. After context compaction or session restart, resume from the checkpoint in PROJECT_STATE.md. Keep it concise and distinguish verified outcomes from pending checks.

## Debugging and verification

Use the project-scoped [Continuum integration skill](.agents/skills/continuum-integration/SKILL.md) for harness commands and acceptance boundaries. Prefer CDP, DOM and accessibility queries, browser console and service-worker events, and Playwright when it adds orchestration. Use Native Messaging and MCP clients, PTY automation, SQLite queries, Cargo, and static analysis for other boundaries. Keep the live Brave test visible and use a private CDP pipe where possible. Use screenshots only to verify appearance or when structured inspection is insufficient. Prefer structured controls over desktop mouse or keyboard input. Run authorized CDP diagnostics directly.

Reproduce failures, collect evidence, isolate the failing component and cause, add a focused regression, apply the smallest fix, and retest. Retry an unsuccessful approach only when new evidence changes the diagnosis. Run available tools directly and continue independent work when an external dependency blocks one check. Distinguish fixture, protocol, actual application, and live end-to-end results before marking a requirement complete.

## Unattended execution

For a browser fix, activate the updated unpacked extension and test the exact reported workflow in the authorized real provider tab before reporting it fixed. Symlinked assets and a passing fixture do not prove that the running browser has loaded the update. For inline controls, verify a real page refresh without opening the toolbar popup. Perform these checks proactively once access is authorized.

Reuse one existing Brave Default window when it can reach the authorized test conversation. Avoid duplicate windows and tabs. Open Extensions as a temporary tab in the same window, verify the window ID when using CDP, and close the tab immediately after reload. Prefer structured inspection and preserve unrelated tabs, drafts, and browsing data. Use a test profile only when a verified limitation prevents testing in Default.

Run development commands through the agent's execution tools. Do not open additional desktop terminal windows.

Restore and reuse the existing authorized tab for CDP checks. Do not pass its URL as a launch argument when restoring the session. Open a duplicate tab only for a test that requires multiple tabs. For refresh regressions, run repeated real reloads and verify the panel after each. Continue diagnosis and retesting after a failure while a supported route remains available.

When the user enables unattended mode, run authorized checks and browser interactions autonomously. Prefer structured browser interfaces and supported genuine toolbar actions. Preserve permission and account boundaries. Record exact external blockers and continue independent work without posting questions or waiting for user interaction.

In Bridge interfaces, distinguish operational states with visible labels and a color or other visual mark. Keep the label readable without relying on color alone.

Use [DESIGN.md](DESIGN.md) and the [Continuum anti-slop skill](skills/continuum-anti-slop/SKILL.md) for documentation and user interface changes.

## Source, releases, and deployment

- Use GitHub as the source of truth for tracked code, documentation, build scripts, dependencies, and deployment configuration. Review, verify, and publish source changes through Git. Keep release tags, release notes, build provenance, and canonical versioned installer artifacts with the corresponding GitHub release.
- Use Vercel to build and serve the website. Production follows the configured GitHub production branch. Use preview deployments for review. Keep Vercel-specific operations such as domains, redirects configured in the dashboard, deployment promotion, and rollback in Vercel. Reconcile any lasting behavior change with the tracked configuration or record where it is managed.
- Use Vercel Blob for anonymous installer downloads when the canonical GitHub release requires authentication. Publish only approved release assets from that release, use immutable versioned paths, and verify the public files against the canonical checksums. Verify download links anonymously before updating the public install page. Keep package version and support claims tied to verified release artifacts.
- Decide by what is changing. A website or download-picker edit goes through GitHub and deploys through Vercel. A native, extension, or installer change goes through GitHub and needs a new release before public download links advance. A hosting-only change belongs in Vercel. When a change spans both systems, verify the release, public download, and deployed website independently.
- Keep repository visibility, public artifact access, production deployment, and release publication as separate authorization decisions. Use the existing approval rules. Keep credentials, local databases, browser profiles, and captured context out of both services.

## Documentation drift

When changing releases, packaging, installation, CLI or MCP contracts, provider support, or docs navigation, run the [documentation drift audit](docs/ROADMAP.md#documentation-drift-audit) as part of review. Search user-facing prose, commands, agent instructions, and tests for the old value and any new duplicate. Trace each changing value to an authoritative source and derive it where practical. Record unresolved duplication in the [inventory](docs/ROADMAP.md#documentation-data) with its source and a verification step. Preserve intentional historical snapshots and distinguish current source capabilities from released and verified capabilities.

## README design

Design the README for a first-time user. Lead with the product mark, a one-sentence benefit, visible install and documentation links, and a lightweight demo with alt text. Combine meaningful icons, factual badges, lists, diagrams, compatibility tables, and expandable details where they help readers scan, compare, or act. Put setup steps in execution order and include a visible success check. Verify asset paths, links, and support claims. Show actual product UI when demonstrating a workflow. Label synthetic fixtures and distinguish their results from signed-in provider tests. Keep detailed reference material in the documentation.
