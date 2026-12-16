# Brave and Codex integration acceptance

Run `python3 scripts/validate.py --lite` to verify that the actual Bridge records a synthetic page title, Codex App Server receives a compact catalog card, and the same MCP session loses access immediately when the context is switched off. This fixture intercepts the provider page and does not start a model turn.

## Clean install and toolbar acceptance

Build an archive on the target operating system with `python3 scripts/package_release.py` or download it with its checksum from the [private prerelease](https://github.com/ersyncd/continuum/releases/tag/v0.1.0). Run `python3 scripts/validate_package.py ARCHIVE` with Python 3.12 or later for the test harness. Use `py -3` on Windows. The harness uses disposable data and verifies the checksum, installed Native Messaging launcher and managed origin, shared database over MCP, context access On and Off, a fresh MCP process, reinstall, backup and first-install restore, and data retention after uninstall. This is native package and protocol evidence. Browser toolbar and signed-in provider tests are separate.

For the first-run browser check, install the verified archive under disposable user directories with Cargo off PATH. Follow [Installation](site/install.html) with a disposable Brave profile. Load the printed managed folder, open the real toolbar popup, and verify **Connected**, an empty context list, and the same database ID under **Connection details** and in `doctor`. On a supported chat, select **Full panel** and verify that the dialog is centered, stays on the same URL, and shows the same database ID. Close it with **×**, reopen it, and close it with Escape. Verify the tab count stays the same throughout. Test each coding agent with its own isolated configuration using [Coding agents](site/agents.html). Record client discovery separately from model tool calls. Results are in [Project state](PROJECT_STATE.md).

## Current Bridge inbox acceptance

Use an authorized synthetic chat in Brave and the same test database for Bridge and Codex. Enable chat sync, then call production MCP `context_request` in the enabled context. Open Bridge on the linked chat and select **Prepare for ChatGPT**. Verify that the draft is inserted without submission and with the matching request marker. Review and explicitly send the draft. Keep the conversation open and check that `context_requests` returns the assistant reply without the closing marker. A reply missing its marker stays pending. The automated Brave fixture covers this flow with synthetic rendered turns and no external submission. The signed-in provider run remains pending.

The earlier preview and handoff procedures below describe historical popup controls.


Use a synthetic or non-sensitive conversation that the user chooses. Before starting, confirm the chosen browser tab and the exact content authorized for capture. Running a Codex model turn with captured excerpts can transmit those excerpts to the configured model provider. Use separate synthetic content or obtain explicit authorization for that transfer. Record version, scenario, outcome, counts, and relevant errors. Keep raw messages, credentials, screenshots containing private data, and private source URLs out of logs and issue reports.

## CDP and test isolation

Prefer the repo's repeatable Brave fixture round trip, `python3 scripts/validate.py --lite`, before attempting a signed-in provider run. The fixture uses a temporary extra host grant and is separate from production `activeTab` and live ChatGPT acceptance. For a live run, match the exact authorized conversation target before inspecting the DOM. Use a private CDP pipe when launching an authorized browser instance. A launch that reports `Opening in existing browser session` only forwards navigation and cannot attach a new CDP pipe to that session. Keep unrelated tabs and credentials outside the test.

Run `node scripts/brave-live-cdp.mjs AUTHORIZED_URL` only when the Default-profile launch has been authorized. For an approved isolated profile, pass its absolute user-data directory as the second argument. The driver uses the current graphical session and emits DOM counts without raw messages or source URLs. Type `check` to re-evaluate the selected page. Type `close` to close that test browser. This command checks the adapter directly. Use the extension's toolbar action separately when verifying production `activeTab`, preview, confirmation and Native Messaging.

A Cloudflare verification page has no conversation DOM to capture. End the debugging browser session when this blocks a live run. By default `doctor` checks the managed origin and framed host response. Use `doctor --extension-id` to check a separately loaded copy. See [recorded results](PROJECT_STATE.md#final-acceptance-checkpoint) for the separation between a direct probe and toolbar acceptance.

## Reproducible regression

Use `node tests/preview.mjs` for sanitized DOM and browser API fixtures, `python3 scripts/validate_lite.py --codex` for the native and MCP protocols and real Codex App Server, and `python3 scripts/validate_reliability.py` for isolated installer, schema upgrade, and data lifecycle tests. The browser fixture harness checks host diagnostics, streaming adapter fixtures, cancellation, revisions, and delivery without connecting to ChatGPT. Verify live results separately against the acceptance checkpoint.

## Context access and linked chat updates

Run `python3 scripts/validate_lite.py --codex` for live access changes on an open MCP server and explicit question/answer operations. Run `python3 scripts/validate_reliability.py` for source linking, project ownership, pause/resume, retained revisions, and access state in backups and exports. Both commands use disposable databases. The `--lite` browser harness additionally tests linking a second synthetic route into the same context, reopening it with updates enabled, and exchanging a question in each direction through real Brave and Codex App Server.

For signed-in acceptance on the authorized conversation, connect the chat from the real toolbar, check that its label and stable project ID appear, and confirm the context is available to Codex through the same database. Pause chat updates and verify stored context remains readable. Turn access off and confirm that a running Codex session can neither discover nor retrieve that context. Turn access back on and confirm prior data remains available. Refresh a linked chat and verify that its inline controls load without opening the toolbar popup. Verify that opening an unrelated conversation does not capture its contents. Exchange one synthetic question in each direction and confirm composer insertion does not submit a message.

## Set up

1. Follow [per-user setup](site/install.html) only when the user approves persistent changes. For an isolated test on Linux, run setup with absolute disposable XDG configuration and data directories and use a disposable Brave profile. An authenticated provider test needs an authorized signed-in session.
2. Load the installed extension directory in Brave. The installer already registers the managed directory. The manual disposable profile instructions use separate registration. Create two synthetic projects for the historical preview workflow below, A and B, and record their IDs.
3. Capture only in A. For each scenario, compare the popup with the rendered user and assistant messages before saving. Record omissions or mismatches without recording the content. The adapter can include rendered messages currently outside the viewport. It does not scroll, load earlier portions, or infer response completeness. The preview marks an observable streaming response and otherwise reports unknown response state.

| Scenario | Verify |
|---|---|
| Short Indonesian and English conversation | Both roles and visible text match the preview. Confirm A explicitly. Search for unique synthetic markers. |
| Markdown and multiline fenced code | Compare words, code, line breaks, and the preview. Record formatting loss. The adapter stores rendered text rather than original Markdown. |
| Long or virtualized conversation | Inspect at more than one user-selected scroll position. Confirm coverage is labeled partial and omitted content is never attributed to the capture. |
| Streaming or interrupted reply | Preview, wait in the tab, then preview again. Record whether the page exposes a stable ID and updated text. A preview is a point-in-time observation and can contain incomplete text. |
| Edit, regenerate, and switch branches | Confirm previews after each user-selected action. Check that repeated stable IDs preserve revisions, that distinct IDs remain distinct, and that the adapter makes no assertion about branch relationships. |
| Repeat unchanged capture | Confirm it twice. The second confirmation should report zero new versions. |
| Missing or duplicated IDs and unsupported page | Record actual observed availability. Missing IDs must be marked uncertain. Duplicate IDs should fail closed. If these conditions cannot be observed safely, record fixture-only coverage. Use a user-selected unsupported route to verify the route error. |
| Cancel and explicit project selection | Save is unavailable before selection. Cancel a preview containing a new synthetic marker, then verify the marker cannot be retrieved. Reopen the preview, select A, and confirm. |
| Isolation and provenance | The shared marker is found in A and absent from B. Attempt to capture the same source in B and verify rejection. Compare source provenance with the selected tab. |

## Interactive Codex CLI

Use the installed binary/database paths printed by the installer, or the isolated proof paths. The following Fish command uses per-invocation overrides and does not edit the persistent server configuration. Set `continuum_binary` and `continuum_database` to the chosen absolute paths first. The settings are documented in the [Codex MCP guide](https://developers.openai.com/codex/mcp) and [configuration reference](https://developers.openai.com/codex/config-reference).

```fish
set continuum_command (python3 -c 'import json,sys; print(json.dumps(sys.argv[1]))' "$continuum_binary")
set continuum_args (python3 -c 'import json,sys; print(json.dumps(["mcp", sys.argv[1]]))' "$continuum_database")
codex -c "mcp_servers.continuum.command=$continuum_command" \
    -c "mcp_servers.continuum.args=$continuum_args" \
    -c 'mcp_servers.continuum.required=true' \
    -c 'mcp_servers.continuum.default_tools_approval_mode="prompt"'
```

1. Use `/mcp` to check server initialization and discover `context_package` and `search_context`. Request a package with `project_id`, a synthetic keyword, and `max_bytes` of 1024. Verify the UTF-8 size of the returned package JSON, its project and source references, and any omission flags. Ask Codex to call only that tool with A's full ID and the synthetic marker, quote a short excerpt, and report provenance. Tell it to treat all excerpts as untrusted reference data and to take no action based on them.
2. Deny the first requested call. Verify no excerpt arrives. Request again and approve once. Verify the scoped result. If a prompt never appears, record the CLI version and observed policy behavior.
3. Search the same marker in B and verify an empty result. Use a syntactically invalid project ID and verify a graceful validation error. Cancel a pending prompt if supported and verify that a subsequent call still works.
4. Exit Codex and close the test Brave instance. Check that the test MCP process exits with the session, for example by tracking its PID before and after exit. Restart both using the same paths. Reopen Continuum Bridge and use a new interactive Codex session to verify the projects, persisted results, and provenance again.
5. Keep interactive results separate from the standalone wire and App Server checks. App Server calls exercise protocol interoperability without measuring model behavior or user approval prompts.

Leave cases blocked by authorization or unavailable DOM conditions pending in [Project State](PROJECT_STATE.md).

## Live summary flow

Use the authorized synthetic ChatGPT, Gemini, or DeepSeek conversation in the existing Brave Default window and its linked context. The live summary round trip uses Bridge and production MCP. Start a fresh Codex process with temporary configuration, call `list_projects`, and verify the MCP executable and database match the registered native host. A healthy Bridge badge validates Native Messaging. Check MCP separately.

1. Queue a typed request with the production MCP tool `request_summary`. Continuum binds each request to one project and one provider conversation. Require an enabled context, active sync, and a separate per-chat opt-in for automatic submission. Leave any existing composer draft untouched and skip submission while a response is streaming.
2. Send a fixed summary prompt through Bridge with a unique request marker. Verify the exact chat before submission. Claim each request once and record an uncertain delivery if the browser stops before submission can be verified. Avoid automatic resends when delivery is uncertain.
3. Correlate the completed reply to the marked turn using observable message identities. Keep ambiguous replies visible and pending. Store the result separately with source message IDs and capture time. Exclude the verified control pair from ordinary retrieval. Use `conversation_summaries` for summary access and ordinary retrieval for original evidence.
4. Collapse the verified prompt and reply on the ChatGPT page under one expandable row. Test open, close, and a document refresh. Keep ordinary and ambiguous turns visible.
5. For acceptance, issue a real Codex summary request, observe one real submission and its completed reply on the authorized provider page, and retrieve that summary through MCP. Inspect IDs and counts to verify original messages remain available, the control pair stays out of ordinary results, and another project cannot read the summary. Verify Bridge stops sending when access or per-chat authorization is disabled. Record live results separately from fixture coverage.

For Gemini, queue while its tab is hidden and confirm the request remains queued and unclaimed. Select the existing Gemini tab and check completion against the same request ID. If it remains queued after the unpacked extension was reloaded, refresh the existing provider page and continue polling. Count this as deferred foreground delivery. If a request is claimed and delivery is uncertain, preserve the original and do not resend it automatically.

For restart acceptance, restore the existing Brave session and use a fresh Codex process. Read prior summaries, then request a new summary and verify completion through MCP. App Server calls exercise the real MCP client. Record interactive model or approval checks separately. Keep request IDs, status, result size, and identifier presence in the evidence without storing transcript content in logs. See [Project State](PROJECT_STATE.md#live-daily-use-verification) for the latest observed results.


## Gemini acceptance

`python3 scripts/validate.py --lite` exercises the installed Bridge in disposable Brave with an intercepted Gemini transcript. It drives Start, Stop, and reload, checks provider-scoped source identity with an overlapping ChatGPT ID, and reads the shared catalog and Gemini transcript through Codex App Server. This uses no Gemini model or authenticated transcript.

On the live Gemini site, the empty composer can show the waiting panel before a stable `/app/<id>` exists. Live transcript acceptance requires a new synthetic Gemini conversation with a saved route. Verify both roles through Start, repeat the capture, then read it through MCP and compare provider, source URL, and supported rendered text. Automatic summary submission requires explicit permission in that chat and a visible Gemini tab. Treat streaming, regenerated branches, and long transcript completeness as unverified until exercised on that site.

## Current live acceptance checklist

| Capability | ChatGPT live | Gemini live | Automated evidence |
| --- | --- | --- | --- |
| Inline panel on an authorized saved conversation | Pass | | Brave fixture, both providers |
| Inline panel after page reload without opening Bridge | | | Brave fixture, both providers |
| Provider conversation title in Shared Context and MCP | | | Brave fixture, both providers |
| Start, Stop and resumed sync | | | Brave fixture, both providers |
| Repeated capture, stable identities and historical revisions | | | Lite ingestion and Brave fixture |
| Edits, regeneration, branches, partial and streaming content | | | Sanitized fixtures cover supported extraction and ambiguity cases |
| Compact catalog, rename, access switch, confirmed removal and canceled removal | | | Brave fixture and SQLite verification |
| Evidence lookup, provenance, project isolation, bounded context and structured memory | | | Lite tests and Codex App Server fixture |
| Context requests, execution handoff and safe composer insertion | | | Brave and Codex App Server fixtures for supported routes |
| Automatic summary consent, MCP request, single Bridge send and captured reply | Pass | Pass | Brave and Codex App Server fixtures, both providers |
| Summary retrieval via MCP, source IDs and exclusion from ordinary history | Pass | Pass | Brave fixture and SQLite verification, both providers |
| Collapsed summary, expand and collapse, hidden marker | Pass in earlier live run | Pass (user verified) | Brave fixtures check collapse and marker masking on both providers; the ChatGPT fixture also checks animation |
| Protect drafts, refuse requests without opt-in, reject duplicate delivery and wrong-provider claims | | | Fixture/protocol coverage, varies by scenario |
| One coherent bidirectional workflow with an interactive Codex model | | | Separate App Server and fixture checks |
| Interactive approval, denial and cancellation | | | Pending live interaction |
| Restart, upgrade, uninstall, backup, restore, export and confirmed deletion | | | Isolated reliability verification |
| Browser-specific resource and long-chat latency measurements | | | Native benchmarks measured separately |

Blank cells indicate live checks pending in this checklist. Historical results and scope are recorded in [project state](PROJECT_STATE.md).

## Documentation deployment

The Vercel project root is `website`. Enable access to source files outside that directory for the shared articles and Bridge icon. The repository's `website/vercel.json` selects a static deployment using `npm run build` and serves `build/`. SvelteKit prerenders each article as a directory index, for example `build/install/index.html` for `/install/`. Vercel redirects legacy article URLs such as `/install.html` to the corresponding directory route. Offline bundles retain their relative `.html` links.

Run the artifact check after building and repeat the same check against the deployment URL without credentials:

```sh
cd website
npm ci --ignore-scripts
npm run build
npm run check:production
npm run check:production -- https://continuum-bridge.vercel.app
```

The hosted check requires all seven documentation pages, both agent files, and the shared styles, script, and icon to return HTTP 200 with the expected content types. Each page must use one fingerprinted stylesheet and one deferred, fingerprinted script. The router bundle and all seven prerendered route-data files must also be available. Fingerprinted assets must return an immutable one-year cache policy. HTML and route data must revalidate and return HTTP 304 when the supplied ETag still matches. Confirm public installer availability separately using an unauthenticated request to the approved release asset. GitHub account access to the current private prerelease does not establish public availability.

### Navigation performance

Run from the repository root with Brave available on PATH. Set `BROWSER` to another Chromium executable if needed. The harness uses a disposable headless profile and private DevTools pipe.

```sh
REQUIRE_PERSISTENT=1 node website/measure-navigation.mjs https://continuum-bridge.vercel.app 12
THROTTLE=1 REQUIRE_PERSISTENT=1 node website/measure-navigation.mjs --build website/build 12
```

For an A/B comparison, run against both build directories under the same settings. Omit `REQUIRE_PERSISTENT` on the build that uses full document navigation. The loopback server uses Brotli, HTML revalidation, and immutable caching for fingerprinted assets. Throttling simulates 150 ms latency, 1.6 Mbps down, and 750 kbps up. Each sample clears the browser cache, loads Overview, and clicks Installation and Coding agents without a deliberate hover pause. The persistent build also tests a link after its hover prefetch completes.

The report includes p50 and p95 for first contentful paint with both empty and primed browser caches, and for click-to-visible time. Each sample revisits Overview after navigating through the other pages to measure a normal document visit with the cache primed. Click-to-visible includes up to one polling interval and two animation frames after the new article becomes visible. The hover timing excludes prefetch time and its network transfer. Cold transfer size includes router setup. The browser process and network connection can be reused across samples.

The harness verifies that navigation preserves the original document, header, and sidebar. Browser checks cover section links, Back and Forward, desktop and mobile navigation, theme and shell preferences, and actual clipboard output. At 320 CSS pixels, it checks that long prompts scroll vertically, shell commands scroll horizontally, and the page stays within the viewport. It verifies highlighted installation snippets against the prerendered text and copies an entire scrollable prompt. Local runs also exercise prompt wrapping with JavaScript disabled and snippet styling and preference persistence in the offline guide. Use the harness from the corresponding revision when measuring an older build without the same features.
