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

## Documentation data

| Data that can drift | Places that repeat it today | Proposed source |
|---|---|---|
| Released version, channel, and access | README badges and download link, installation callout, agent guide, `llms.txt` | Published tag and release metadata. Keep package and Bridge component versions distinct. |
| Bundle and checksum names, archive root, OS and CPU targets | Installation commands and checksum example, README platform list, packaging workflow | Verified package manifest emitted by [the packager](../scripts/package_release.py) and checked against uploaded assets. |
| Setup command, wrapper names, OS paths, host/extension and database defaults | README, Installation, Coding agents, Data and recovery, Troubleshooting, agent guide | [Installer](../scripts/install.py) and release wrappers. Show defaults in docs and use local `doctor` output for actual paths and registrations. |
| Minimum Python and glibc versions, supported browser, platform and agent coverage | README, Installation, Coding agents, agent guide, package workflow | Versioned support metadata tied to installer requirements, build targets, and native smoke results. Keep declared support, verified combinations, and signed-in provider results distinguishable. |
| Provider URLs and capabilities, agent invocation, known fallbacks | README, Getting started, Troubleshooting, Coding agents, agent guide | [Bridge manifest](../extension/manifest.json), provider adapters, installer agent registrations, and verified client/provider behavior. Keep upstream workarounds dated or version-qualified. |
| MCP tool names, parameters, bounds, and setup prompts | MCP reference, agent guide, Getting started, Coding agents, README | Production `tools/list` and validation in [MCP](../src/mcp.rs), [packages](../src/package.rs), and [retrieval](../src/retrieval.rs). Generate a reference snapshot and validate the hand-written workflow examples. |
| Schema compatibility and component versions | Data and recovery, README, agent guide, project-state summaries | Versioned migration tests, [store schema](../src/store.rs), Cargo metadata, and the Bridge manifest. Preserve recorded versions in historical test evidence. |
| Documentation origin, routes, titles, navigation, and legacy aliases | Offline article menus, [Svelte route catalog](../website/src/lib/pages.js), production checker, Vercel redirects, `llms.txt`, README | Shared route catalog and a configured production origin. Generate navigation, agent index, redirects, and test expectations from it. |

### Release selection and generation

1. Generate a small catalog from published, verified packages. Each entry includes the release tag, channel, access policy, asset and checksum names, targets, and links to the versioned instructions and reference data. Advance the default only when the required package checks pass. Prefer the latest supported stable release. If only a prerelease is available, label it explicitly. GitHub's [latest release endpoint](https://docs.github.com/en/rest/releases/releases#get-the-latest-release) excludes prereleases and drafts.
2. Give each version a shareable documentation URL and remember a reader's explicit selection locally. An explicit URL takes priority. Keep the chosen version through navigation and the existing shell preference. Offer only cataloged historical versions, explain missing packages for a selected target, and retain a prebuilt fallback if the release feed is unavailable.
3. Render download names and checksums from manifest fields. Use versioned snippet templates only where shell commands, paths, or flags actually differ. Validate supported target and shell combinations, and keep archived offline instructions pinned to their own bundle. Keep repository access credentials in release CI. Publish only approved metadata.
4. Use the same release snapshot in the website, the downloadable docs, the agent guide, and generated README release fields. Check asset existence, copied command text, data parity, old version links, and offline use in CI. A release with unchanged instructions should update the catalog and regenerate output without hand edits across pages.

### Documentation drift audit

Start with the feature diff and search every reader-facing copy of the changed value. These searches are a discovery pass.

```sh
git diff --name-only
git diff --cached --name-only
rg -n 'v?[0-9]+\.[0-9]+\.[0-9]+|\.tar\.gz|\.sha256|\.zip|vercel\.app|releases/' README.md docs/site website/src website/check-production.mjs website/vercel.json .github
rg -n 'install\.(sh|ps1)|--[a-z][-a-z]+|context\.sqlite|XDG_|LOCALAPPDATA|Library/Application Support|tools/list|max_bytes|list_projects|prerelease|verified' README.md docs/site website/src scripts src extension/manifest.json .github
```

Search exact identifiers and old values from the diff with `rg -n -F -- "$value"`, then compare each user-facing match with the source above. Treat pinned fixtures, ADRs, and dated measurements as historical. Add a source-to-output CI comparison as each inventory item is automated, and fail if generated docs drift. Keep workflow advice and explanations authored.

## Post-MVP

- Optional 9Router Hybrid intelligence with explicit transmission approval, capability detection, and deterministic fallback.
- Optional remote embeddings and hybrid retrieval.
- Gemini signed-in transcript acceptance and automatic-summary capability evaluation.
- Grok and Claude browser adapters and integration with Grok Build, OpenCode, and Claude Code.
- Agent lifecycle hooks, additional Linux packaging, and broader release distribution.
- Cloud synchronization only if separately requested.
