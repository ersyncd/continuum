# Project state

## Documentation snippets and release data

The local production build and disposable Brave checks passed for wrapped, vertically scrollable plaintext and horizontally scrollable, highlighted shell snippets. The checks compared all installation snippets with the prerendered text, copied the full setup prompt, and verified hosted and offline layout at 320 CSS pixels. CSS keeps wrapping and command scrolling available when JavaScript is disabled. Highlighting covers the shell languages currently used by the docs. The shared deferred script is 2,120 bytes with Brotli.

The [roadmap](ROADMAP.md#documentation-data) inventories duplicated release, installer, compatibility, MCP, and navigation data. It specifies generated release metadata, versioned URLs and offline snapshots, and drift checks. Release selection and generation are pending. AGENTS.md now requires the drift audit when changing the corresponding sources.

## Documentation performance follow-up

On the public deployment of `a5df474`, two 12-sample runs from the development workstation reached Vercel's Singapore edge using headless Brave (Chromium 158). With the browser cache empty, Overview first contentful paint was 288/556 ms and 392/1,812 ms (p50/p95). With the cache primed, the second run recorded 164/200 ms and 600 transferred bytes versus 55,854 bytes cold. Install and Coding agents click-to-visible times in that run were 210/407 ms and 198/315 ms. MCP reference after hover preload was 52/67 ms, excluding the preload itself. These are workstation measurements, not visitor telemetry. Production HTML and all seven route-data files returned 304 on matching ETags, and fingerprinted assets passed the one-year immutable cache check. One earlier batch had a transient fetch error on Overview and the rerun passed.

In the local Brotli test with 150 ms simulated latency and 12 samples per build, the split router required 19 requests and was ready at 1,251/1,275 ms. The single bundle required six requests and was ready at 758/822 ms. Generated-code mapping attributed about 104 KB of the 116 KB uncompressed router to Svelte, SvelteKit and devalue. The deferred controls script was 1,613 bytes with Brotli, and custom minification saved only 377 bytes in an isolated trial. Keep the single bundle and shared controls so Clipboard activation stays immediate.

Inlining the existing 344-byte SVG mark reserves its 32 × 32 display size. The same local test measured five requests on first entry and one on a cached revisit, down from six and two. Cached revisit load-event time went from 336/342 ms to 192/199 ms. The first visit transferred 77 more encoded bytes, and warm navigation remained comparable. Browser checks and the production build passed locally.

## Documentation navigation performance

The hosted site serves prerendered HTML and uses a persistent SvelteKit layout for client navigation. The header, sidebar, and footer stay mounted while the article changes. Sidebar links and the Overview install action preload route data on hover or tap. The build shares one stylesheet and one router bundle, prioritizes CSS at startup, defers documentation controls, and assigns immutable caching to fingerprinted assets. A small inline script restores display preferences before paint. Offline HTML and hosted navigation without JavaScript remain usable.

Local comparison against the optimized static build with full-document navigation. Headless Brave (Chromium 158), 12 samples per build, Brotli, and 150 ms of simulated network latency. Times are p50 / p95 in milliseconds.

| Flow | Baseline | Optimized |
| --- | ---: | ---: |
| Overview first contentful paint, empty cache | 436 / 476 | 420 / 448 |
| Overview → Installation, click to visible article | 390.3 / 408.3 | 222.1 / 247.2 |
| Installation → Coding agents, click to visible article | 397.5 / 398.2 | 207.6 / 231.8 |
| Coding agents → MCP reference, after hover preload | — | 52.6 / 66.7 |

Warm navigation reduced p95 click-to-visible latency by 39% for Installation and 42% for Coding agents. The hover result excludes preload time and bytes. With an empty cache, Overview transferred 47,616 encoded bytes versus 7,425 for the static baseline. The client router was ready at 771 / 940 ms. Local HTTP and browser checks passed for the seven routes, route data, mobile navigation, Back and Forward, section anchors, persisted theme and shell, clipboard copying, direct access without JavaScript, and offline preferences. See [reproduction commands](INTEGRATION_TEST.md#navigation-performance).

## Production documentation audit

An anonymous production HTTP check after GitHub-triggered deployment of `b0b5236` verified the overview, assets, and two agent files. Six documentation articles still returned Vercel `NOT_FOUND` even though the local static build contained their `.html` files. The precise cause of the old hosted routing failure remains unconfirmed.

SvelteKit now prerenders articles as directory indexes. The anonymous production smoke test passed on Vercel after deployment of `c18bea7`. It verified seven pages, both agent files, four assets, and six permanent redirects from the previous `.html` article URLs. The offline bundle keeps its relative `.html` links. See [deployment verification](INTEGRATION_TEST.md#documentation-deployment). The [agent guide](site/agent-guide.md) covers the 14 production MCP tools and is indexed in [llms.txt](site/llms.txt). Both files are included in future installer bundles.

The GitHub repository is private. The prerelease page returned 404 without credentials, while authenticated GitHub access listed all four archives and checksums. The published Linux x64 archive and checksum passed the isolated package check using authorized download access and Cargo off PATH. Public installer distribution remains pending.

Rust formatting, strict Clippy, seven unit tests, the locked release build, and the isolated protocol and lifecycle suite passed in this audit. The Lite harness passed with real Brave and Codex App Server on synthetic ChatGPT, Gemini, and DeepSeek fixtures. No signed-in provider or model round trip was part of this audit.

## Continuum Lite 0.1.0 prerelease

The prebuilt installer can validate and restore a Continuum backup during first setup with `install --restore-from BACKUP`. Existing databases and SQLite sidecars are protected. Windows now exposes the same SQLite check, snapshot, export, restore, and confirmed deletion commands as Linux and macOS. Windows uses inherited permissions, and publication of new lifecycle files requires a local filesystem that supports hard links. The [migration walkthrough](site/data.html#move-to-another-computer) explains moving data from an older machine without copying a live database.

The [installation page](https://continuum-bridge.vercel.app/install/#download) links to public v0.1.0 archives and checksums in Vercel Blob. All four public archives and their checksums were downloaded without credentials and byte-compared to the private release. SHA-256 verification passed for each archive and the Windows ZIP passed its integrity check. Publish new versions under separate versioned paths.

The [private prerelease](https://github.com/ersyncd/continuum/releases/tag/v0.1.0) includes four prebuilt bundles and their checksums. The [release package matrix](https://github.com/ersyncd/continuum/actions/runs/49677192258) passed on native Linux x64, macOS Apple silicon, macOS Intel, and Windows x64 runners. Its source tree matches the release tag. Each package passed the installed launcher, MCP visibility with a context On and Off, fresh server startup, data preservation on reinstall and uninstall, and backup restore into a clean installation on that runner. The downloaded Linux archive also passed locally with Cargo off PATH. Direct Linux-to-Windows data transfer and signed-in toolbar tests on Windows and macOS remain unverified.

Vercel is the documentation host. GitHub Releases hosts the private downloadable installer bundles. See the production audit above for current routing and access results.

Rust checks, the SvelteKit build, and installer regression passed. Disposable Brave and Codex App Server passed the Lite suite using synthetic pages for ChatGPT, Gemini, and DeepSeek. The workstation's registered Brave host returned a healthy response and the current MCP session returned an empty enabled-context list. The authorized ChatGPT context was Off. Settings were preserved, so a new signed-in three-provider round trip and restart on this release remain pending. Earlier signed-in results are recorded below by version.

## Repository bootstrap and documentation build

The hosted documentation uses SvelteKit 3.5.3, Svelte 5.61.1, Vite 8.4.4, and Tailwind CSS 4.3.5. The same articles and shared assets remain available offline. The production build and a local link and asset check passed for all seven pages. The README starts with per-user setup and distinguishes desktop Brave registration from browser provider support. Pull requests to `main` run the native, fixture, and website checks. Package builds remain a separate manual workflow.

Locally, Rust formatting, strict Clippy, all seven unit tests, the locked release build, preview fixtures, protocol and storage checks, and the Linux prebuilt installer smoke test passed. The Lite harness passed against disposable Brave and Codex App Server on synthetic fixtures for ChatGPT, Gemini, and DeepSeek. The npm and RustSec advisory scans found no issues. Signed-in provider acceptance was outside this bootstrap run. Native macOS and Windows setup, public downloads, and browser store distribution remain pending.

## Bridge 0.2.31 full panel

The toolbar's **Full panel** action opens a centered dialog over the current supported conversation. It keeps the tab, URL, and chat content in place. The panel uses the existing local context controls and closes with **×**, Escape, or a click outside. Inbox draft preparation remains in the toolbar popup. The panel frame uses a short-lived grant scoped to its owning tab. This update adds no extension permissions.

Verified on the authorized signed-in ChatGPT conversation in the existing Brave Default window. The installed extension opened the panel from its real toolbar, centered it within one CSS pixel, showed Connected and the three existing local contexts, and kept the original URL and tab count. **×** closed the first panel. After refreshing the chat, the toolbar reopened the panel and Escape closed it. An earlier attempt encountered an unresponsive renderer. The new tab instance recovered, and the extension now coalesces inline layout changes and bounds the panel's startup wait. The unresponsive renderer's cause remains unconfirmed. The temporary diagnostics tab and localhost debugging were closed.

The Lite suite, preview fixtures, and isolated installer and data lifecycle checks passed. The Brave fixture also checks repeat activation, backdrop dismissal, direct-frame access without a grant, and inline placement during style mutations. Gemini and DeepSeek passed fixture coverage. This revision's signed-in full-panel check used ChatGPT.

## Bridge 0.2.30 visual alignment

The toolbar, popup, full panel, and inline chat controls now share the Continuum mark. The popup uses the documentation palette in both system themes. Chat controls keep the provider's composer surface and corner geometry, with a compact brand mark and labeled state badges.

Brave Default loaded the update in the existing window. The actual toolbar showed the new icon and reported Connected. The panel returned with the new mark after two refreshes of the authorized ChatGPT conversation. The extension manager tab was closed. Gemini and DeepSeek passed fixture checks for the brand mark, joined composer geometry, Start/Stop, and refresh. This visual check used the signed-in ChatGPT tab and did not run a live Gemini or DeepSeek session.

The production Lite fixture suite, preview tests, and Linux package smoke passed. A clean prebuilt install also passed in a disposable Brave profile, where the toolbar popup and full panel reached the same local database and the full panel reused its tab.

## Beginner setup and Bridge 0.2.29

The documentation defaults to Light and keeps the reader's Light/Dark and Bash/Zsh/Fish selections across pages and reloads, including the offline bundle. Shared commands appear once. Distinct command panels, copy feedback, styled native scrollbars, step links, and callouts clarify setup and verification. Overview retains its diagram and layout. Motion honors the reader's reduced-motion setting.

A clean Linux x86-64 install used the local prebuilt bundle with Cargo absent from PATH. The installer derived and registered the ID for the managed folder. Disposable Brave 158 loaded the installed Bridge, and its real toolbar popup reported Connected and the same database ID as `doctor`. Full panel opened a regular tab in the same browser window and reused it on the next action. The browser still owns the toolbar popup frame. The wider panel, compact toolbar design, and native host check add no extension permissions. Existing custom registrations are preserved on upgrade unless explicitly replaced.

The walkthrough exposed three beginner friction points: there is no public archive to download, Brave still needs one initial Load unpacked action, and Connected in Bridge only establishes native host health. The guide now identifies the expected result at each step and covers the agent connection separately. `--extension-id` remains available for custom extension folders. Source and existing-binary installs remain available.

The website build and disposable Brave checks passed on all seven pages at five widths in both hosted and offline modes. Checks included default Light with a dark system theme, reload and cross-page shell persistence, keyboard navigation, scrolling, copying, and reduced motion. All 18 path-example cases passed in Bash, Zsh, and Fish. Rust formatting, strict Clippy, all seven tests, locked Linux packaging, checksum and package smoke, preview fixtures, Native Messaging, installer and data lifecycle, and the Codex App Server Lite regression passed. The Bridge fixture includes rename cancellation and full-panel tab reuse. The signed-in Brave Default session was outside this run.

In isolated agent configurations, Codex listed Continuum as enabled, Grok Build completed the production handshake and discovered 14 tools, and OpenCode 2.4.1 reported Connected after its temporary test service finished starting. OpenCode initially reported pending or an empty list on cold checks, even with the correct configuration. No model turn was needed for these checks.

Pending acceptance includes native Windows and macOS installation and toolbar checks, a signed-in round trip with Bridge 0.2.29, and agent model-driven setup and approval tests. Gemini dispatch in a hidden tab remains deferred to the foreground. Public bundles and store installation are unavailable.

## Documentation design

The documentation overview now explains the product with a browser–local context–agent diagram and one primary install action. Articles use a tighter reading measure, and navigation collapses into separate document and section menus on small screens. [DESIGN.md](../DESIGN.md) records the reference patterns, design tokens, and review criteria. The offline site and SvelteKit build use the same styles.

The production build and disposable Brave checks passed for all seven hosted and offline pages at 360, 768, 900, 1280, and 1440 px. Checks covered page overflow, anchor targets, keyboard navigation, the accessibility tree, theme persistence, reduced motion, Fish examples, copying the complete setup prompt, and reading and navigating with scripts disabled. Selected text/surface pairs measured at least 5.71:1 in Light and 6.13:1 in Dark. Overview and Installation screenshots were reviewed. Browser coverage for this design revision was limited to Brave.

## Documentation and agent-assisted installation

The seven documentation pages remain available offline and are also prerendered by SvelteKit and Tailwind. They use the same authored articles, a shared lightweight interaction script, and the Continuum SVG mark. Bridge 0.2.28 includes PNG exports of that mark for browser chrome. The installer includes all icon assets.

The installation page offers a copyable setup prompt for a trusted local checkout or bundle. It covers platform detection, prebuilt archives and integrity checks, platform-specific setup, actual extension registration, and MCP verification. It preserves account and browser permission boundaries. The copy-paste format is inspired by the [Superpowers OpenCode setup](https://github.com/obra/superpowers#opencode). Platform compatibility and available release artifacts remain as documented below.

The production site built successfully. Disposable Brave checks loaded all seven prerendered and seven offline pages at 360 and 1280 pixels, confirmed the brand image and in-page links, and verified theme persistence, shell selection, and copying the full prompt. Preview fixtures and the extracted Linux bundle smoke passed. The installer prompt itself has not been executed by a live model. The active Brave profile and personal agent configuration were outside these tests.

## Cross-platform installation

The per-user installer and bundle workflow target Linux x86-64, macOS Apple silicon and Intel, and Windows x64. macOS uses the Brave user manifest directory in Application Support. Windows uses the Brave HKCU registry and starts the installed executable directly. Source builds and custom binary installation remain available. Windows does not expose the Unix-only database lifecycle CLI commands.

On Linux, the locked build, formatting, Clippy, all seven Rust tests, isolated installer and data lifecycle regression, and extracted-bundle smoke passed. The smoke test covered checksum verification, registration, framed host health, matching database IDs against the generated agent configuration, reinstall, and database retention on uninstall. Windows and macOS native builds, bundle smoke, and Brave toolbar connectivity are pending. The manual Actions workflow is configured to build and smoke-test each archive on its native runner. No Windows or macOS artifacts have been built or published in this workspace.

## Prebuilt Linux installation

`scripts/package_linux.py` builds a locked release and packages the native binary, Bridge, installer, and offline documentation. The local 3.1 MiB bundle and SHA-256 checksum are in `target/dist/`. The inspected x86-64 binary requires glibc 2.34 or newer. User setup requires Python 3.9 or newer, native Brave, and the selected agent CLI. Users install the included binary, load the managed Bridge folder in Brave, and link one agent using `./install.sh agent`. The managed folder's host registration is automatic.

On CachyOS, the extracted bundle passed checksum verification, installation without Cargo on PATH, framed Native Messaging health, and uninstall with database preservation. With isolated configurations, Codex listed Continuum as enabled, Grok Build discovered the production tools, and OpenCode reported connected. Packaged documentation links and the existing isolated installer and data lifecycle suite passed. The archive is local. Browser toolbar registration and model-driven calls were outside this packaging run.

## Installation documentation and client checks

The local documentation site at `docs/site/index.html` covers installation, first use, three agent setups, the MCP tool surface, data recovery, and troubleshooting. Fixed the installer omitting the DeepSeek adapter imported by the Bridge service worker. The locked release build and isolated installer, upgrade, uninstall, and data lifecycle suite passed. The installer regression now checks that each provider adapter is copied and the managed extension is removed on uninstall.

With temporary configuration and an isolated database, Codex CLI 0.174.0 registered and listed Continuum as enabled. Grok Build 1.0.106 completed the stdio MCP handshake and discovered 14 tools. OpenCode 2.4.1 registered the server, returned an empty list on the first check in a new Git repository, and listed Continuum as connected on three subsequent checks. Grok Build and OpenCode model-driven tool calls and signed-in browser round trips remain unverified. Existing user configurations and databases were not changed by these checks.

All seven documentation pages loaded directly from disk in disposable headless Brave at 360 px and 1280 px, with no horizontal page overflow. Local navigation, anchors, and command copy-control rendering passed.

## Live daily-use verification

Bridge 0.2.27 passed a live summary round trip on the three authorized conversations in a single Brave Default window. A new Codex App Server process with temporary configuration returned three enabled contexts from the same schema-10 database as Brave's registered host. Production MCP retrieved ChatGPT request 19 (2,104 bytes), DeepSeek request 20 (1,784 bytes), and Gemini request 21 (1,685 bytes), all with prompt and reply identifiers. DeepSeek completed while selected. ChatGPT completed after selecting and refreshing its existing tab. Gemini stayed queued and unclaimed during the background observation and completed after selecting and refreshing the existing tab, using the same request. The Gemini visibility gate in the Bridge intentionally defers hidden-tab dispatch. Do not count this as background delivery.

Restarted Brave Default and restored its existing session as one Wayland window. A fresh Codex App Server process retrieved all three results from the shared database, then queued and retrieved ChatGPT request 22 (2,133 bytes) in about 14 seconds without CDP, a page refresh, or manual prompt submission. The already-running MCP session still returns a storage error on list_projects. This run used actual Codex App Server tool calls and did not repeat interactive model or terminal approval testing.

## Gemini summary dispatch

Live upgrade passed on Brave Default. Backed up the smoke database, migrated it to schema 10, and confirmed integrity and all three earlier Gemini summaries. Reloaded Bridge 0.2.26 through one temporary Extensions tab in the existing Brave window, closed that tab, and refreshed the authorized Gemini chat. A new Codex App Server using temporary configuration saw synthetic stale request 16, closed it through production MCP, and retrieved fresh live Gemini request 18 with both provider message identifiers and a 1,685-byte result after 18.92 seconds. The request and retrieval used MCP without CDP. The already-running Codex MCP connection was checked separately and still reports a storage error because it is using its old binary. New MCP processes use the updated executable.

Bridge 0.2.27 removes the duplicate Current chat section and the static MCP badge from the toolbar popup. Start and Stop are available in the chat panel. The toolbar keeps the Native Messaging health indicator and its MCP verification instructions. Brave Default reported version 0.2.27 after reload. The current Codex MCP session still returned a storage error from list_projects.

Bridge 0.2.26 and schema 10 preserve closed summary requests, report queue, dispatch, observed prompt, and completion states, and release the per-chat queue on explicit close. Closing claimed requests is delayed 60 seconds unless the browser reported a definitive pre-click failure. Bridge retries once only on that explicit result, within a 15-second claim window. An uncertain dispatch is not replayed. The chat panel and production MCP support explicit close.

The Brave Gemini fixture used the updated Bridge with Native Messaging and Codex App Server. It verified a claimed request stays open on timeout, cross-conversation close is denied, closing preserves the original marker, late completion cannot reopen the request, and a fresh marker completes. A deliberately delayed send button required the safe retry and produced exactly one submission. The schema-9 upgrade preserved an existing claimed request and passed the database integrity check. Rust checks, preview fixtures, the Codex Lite suite, and isolated installation and data lifecycle checks passed. The earlier signed-in results used Bridge 0.2.25. The active Codex MCP process still uses the schema-9 binary, so the existing signed-in installation was not migrated during these checks.

Live foreground retest passed. With user authorization, archived the exact stale request 7 outside the active queue in the isolated smoke installation. Focused the existing signed-in Gemini tab in Brave Default and queued fresh production MCP request 14. Bridge captured the reply and the current Codex session retrieved it through production MCP after 10.64 seconds, with both provider message identifiers. Used the existing browser without CDP or restart.

Live follow-up without CDP: focused the existing authorized Gemini tab in the single Brave window, refreshed it, and polled production MCP every five seconds for 30 seconds. Request 7 remained claimed with no result, and a fresh request was rejected again. Production MCP could still read the completed foreground request 4 and its 1,693-byte summary. The current queued-in-background then visible workflow remains fixture-verified only. No pending request was replayed or removed.

Bridge 0.2.25 keeps a Gemini summary queued while the tab is hidden and polls when it becomes visible. The Gemini Brave fixture verified no background submission or staged draft, followed by submission and retrieval through Codex App Server when visible. The adapter and Lite integration suites passed.

The existing Brave Default installation loaded 0.2.25 and the selected Gemini tab was refreshed without CDP or a browser restart. SQLite and MCP still showed request 7 as claimed without a correlated reply. The visible composer was empty and no messages containing its marker were found in ordinary stored history. These observations establish the failure boundary after claim, but do not establish whether Gemini received the request. Production MCP declined a new request while 7 is open. No uncertain request was replayed. A fresh live round trip remains blocked by that open request.

## Background summary delivery

Bridge 0.2.24 polls and can submit authorized summary requests in open background tabs. Composer, consent, route, and streaming safeguards still apply. Brave can throttle or suspend background pages.

The Brave fixture reproduced the old visibility gate, then passed background submission and result retrieval through Codex App Server. On the authorized signed-in ChatGPT conversation, the existing Brave Default window loaded 0.2.24 through the Extensions page. The temporary Extensions tab was closed, the existing ChatGPT tab was refreshed, and another existing tab was selected. The live Bridge claimed pending MCP request 6 and completed it about 11 seconds later. The current Codex session retrieved the result through production MCP with both provider message IDs. No CDP, browser restart, duplicate provider tab, or second request was used.

A follow-up before changing any browser tabs queued one fresh production MCP request each for the authorized Gemini and DeepSeek conversations. ChatGPT was selected in the single Brave Default window. Both requests were claimed. DeepSeek request 8 completed after 3.964 seconds and returned a 1,788-character summary with prompt and reply identifiers through MCP. Gemini request 7 remained claimed with no correlated reply after the background observation and a further 28 seconds with Gemini selected. A claim alone does not establish submission. The test used no CDP, browser restart, or resend.

## Live provider compatibility check

Bridge 0.2.23 derives DeepSeek summary button ink from the composer and uses a neutral tinted background. In the three existing Brave Default tabs, the joined panel rendered after reload, showed Syncing with no inline error, and exposed the coding-agent permission switch. Each stored summary expanded and collapsed. Marker hiding was confirmed on ChatGPT and Gemini. The DeepSeek probe did not confirm marker hiding, and an intermediate reload timed out before the panel appeared. The DeepSeek retry rendered the panel and measured neutral RGB (249, 250, 251). A production MCP client read 5/2/3 current messages and 3/1/1 stored summaries for ChatGPT/Gemini/DeepSeek. These checks reused existing summaries. The adapter and Lite regression suites passed. Live access toggling, renaming, removal, inbox round trips, and edit/branch cases were not repeated across all three providers.

## DeepSeek automatic summaries

Bridge 0.2.22 enables automatic summaries for opted-in DeepSeek chats. On the selected live test chat in Brave Default, the installed Bridge claimed production MCP request 5, sent it through the DeepSeek composer, and stored the marked model reply. Production MCP reported completion and a stored summary. The actual chat rendered one collapsed summary and an empty composer. CDP observed the UI. The request traveled through MCP, SQLite, and Native Messaging. This check used a production MCP client directly. DeepSeek still provides partial rendered history and does not expose reliable native message IDs for ordinary turns.

## DeepSeek composer panel

Bridge 0.2.21 adds DeepSeek Start/Stop, partial sync of rendered messages, neutral composer text color, and provider provenance. Virtual-list keys are not used as message identifiers. Automatic summaries and response-finality detection are unavailable. The first live attempt reached an older registered host that rejected the provider. After updating the executable at the registered repo-local host path, Brave Default passed Start, refresh while syncing, and Stop. A SQLite read verified one user and one assistant message under the DeepSeek tab title. The same live refresh and geometry check passed for DeepSeek, Gemini, and ChatGPT. The adapter fixture and Lite suite passed.

## Toolbar popup

Bridge 0.2.19 gives the toolbar popup an inset rounded card and restores the joined inline composer panels. Brave Default CDP verified the extension page card radius (24 px), local bridge connection, and zero gap between the restored inline panel and composer on ChatGPT and Gemini. The Lite regression suite passed. The browser was restored to one window without CDP.

## Gemini adapter

Bridge 0.2.9 also reads a chat-specific Gemini browser tab title. The Brave fixture verified that the generic context name is replaced after the tab title becomes available. Reloaded 0.2.9 in Brave Default using a temporary tab in the existing window. Live context name persistence remains unverified.

Bridge 0.2.8 adds corner-aware padding to the Gemini panel and was reloaded in Brave Default.

Bridge 0.2.7 reads the active Gemini header title first and falls back to an exact-route sidebar title. A single-source context still using the generic Gemini name with no stored title adopts the first observed title on sync. The inline panel mounts above the painted composer and inherits its surface color and corner radius.

Storage already keys conversations by provider and source ID, so no migration was required. Native status and pause now use both fields. Existing native callers that omit the provider continue to target ChatGPT. MCP catalog, search, and conversation reads provide provider provenance without requiring a provider-specific MCP client. The adapter treats capture as partial and uses rendered text, with an unknown response state when completion cannot be verified from the page.

Bridge 0.2.7 was reloaded in Brave Default through its extension manager and Brave was restored without CDP. In the earlier integration run, live Brave Default loaded 0.2.5 and the extension service worker reached the native host. The initial browser restart retained stale extension behavior; an explicit unpacked-extension reload restored the Gemini landing panel. Two reloads of the real Gemini page showed the panel and disabled Start on the empty chat. The browser was then restored without CDP. The intercepted Gemini test exercised Start, Stop, and restart of capture after reload. It verified both roles, same-ID provider separation, shared context, and Gemini provenance through real Codex App Server.

The Brave fixture verified that the Gemini header title replaces the generic name after resume and appears in the SQLite context and the Codex App Server catalog. The fixture also verified that the panel joins the outer composer above it. The signed-in Gemini transcript and Gemini model-generated replies remain pending live validation. Gemini supports preparing a shared request as a draft and matching an adjacent marked reply. Bridge 0.2.10 also supports opted-in automatic summaries in Gemini.

## Summary workflow checkpoint

Bridge 0.2.18 previews a floating inline panel while retaining the provider composer's original corners. Brave Default measured an 18 CSS px panel radius and an 8 CSS px gap above the composer on both authorized live chats after refresh.

Bridge 0.2.17 removes browser-side manual question creation from Shared inbox. Brave Default confirmed the installed inbox remained available and the form was absent. With isolated data, the Brave Lite suite verified that a request from Codex App Server appears in the inbox, can be prepared as an unsent chat draft, and displays the matched fixture reply after Refresh. Codex read the persisted reply through the production MCP tool. The test used a simulated chatbot response.

Bridge 0.2.16 rounds the popup layout, names the request queue Shared inbox, and checks Native Messaging health when the popup opens. Brave Default reported Connected through the real installed Bridge page. The MCP badge is Not verified because browser health does not observe client sessions. The Lite regression suite passed.

Bridge 0.2.15 adds labeled status badges to the shared chat panel. Syncing is green, Paused amber, and other states have distinct colors. After reloading the extension and refreshing the authorized chats in Brave Default, both providers rendered the green Syncing badge. Pause and resume are exercised on disposable data by the Brave Lite suite.

Bridge 0.2.14 gives ChatGPT and Gemini the same keyboard-accessible “Allow coding agents” switch. Existing per-chat permissions are preserved. Brave Default verified the label, enabled state, and custom 34 × 20 CSS px control after a refresh on both authorized chats. Provider adapters and composer selectors live under `extension/providers/`, and the shared panel and consent handling live in `extension/chat-controls.js`.

Bridge 0.2.13 measures the Gemini composer clearance from the uppermost visible edge of the Bridge panel and provider input. The spacing updates when the panel resizes. After extension reload and page refresh in Brave Default, the authorized Gemini chat showed a collapsed, hit-testable summary button 44 CSS px above the Bridge panel. The Lite regression suite passed.

Bridge 0.2.12 reserves space below a collapsed final Gemini summary when its scroll area overlaps the composer. In Brave Default after reloading the authorized Gemini chat, the button was hit-testable on page load and at the bottom of the chat, and could be expanded and collapsed. Its bottom edge was 60 CSS px above the composer. The temporary Extensions tab was closed and one Brave window remained.


Bridge 0.2.11 compacts the entire verified Gemini summary turn when collapsed. The regression reproduced reserved height and spacing with hidden message bodies before the fix. In Brave Default on the authorized Gemini chat after reload, the turn measured 48 CSS px collapsed, 1,140 px expanded, and 48 px after closing again. The button measured 32 px and correlation markers stayed hidden when expanded. The full Brave Lite suite passed. The temporary Extensions tab was closed and Brave was restored with one window.


Live Brave Default, authorized Gemini conversation: production MCP request 4 was claimed by the installed Bridge and completed. A separate `conversation_summaries` call returned a 1,693-byte Gemini summary with both provider message IDs. SQLite contained zero copies of those turns in ordinary history. No CDP was used for submission or retrieval. The user verified on the live Gemini page that the summary panel opens and closes and the correlation marker stays hidden.


Bridge 0.2.10 was reloaded in Brave Default. One window remained and the temporary Extensions tab was closed. For the authorized synthetic ChatGPT chat, MCP request 3 was claimed and completed by the installed Bridge. A separate `conversation_summaries` call returned 2,087 UTF-8 bytes with both source message IDs; SQLite found zero copies of those turns in ordinary history. This request and retrieval used MCP and Native Messaging without browser automation.

Gemini formerly failed before submission because both MCP and Bridge restricted automatic summaries to ChatGPT. The two providers now use the same per-conversation consent and distinguish identical source IDs by provider. The Brave fixture with real Codex App Server verified rejection without consent, rejection of a wrong-provider claim, one submission, marked reply retrieval, summary collapse, and exclusion from ordinary conversation reads. The installed adapter successfully sent and correlated a reply in the authorized signed-in Gemini conversation.

Rust formatting, Clippy, tests, locked release build, and the Brave Lite, Lite storage, and reliability scripts passed. See [the acceptance checklist](INTEGRATION_TEST.md#current-live-acceptance-checklist) for test scope.


Bridge 0.2.4 and migration 009 implement typed summary requests and separate summary retrieval. Automatic submission requires an enabled linked context, active sync, and explicit per-chat consent. Existing drafts and streaming responses block submission. Claims are single-use and uncertain submissions are never retried automatically.

Live Brave Default and Codex App Server, authorized synthetic ChatGPT conversation: the live composer exposed a semantic submit button without the expected test ID. A composer-scoped fallback fixed dispatch. The first staged prompt was recovered by the test harness. A fresh second request was sent automatically by the installed Bridge, and Codex retrieved the completed 1,985-byte summary with provider prompt and reply IDs. SQLite showed zero copies of either control pair in ordinary message versions. After reload and hydration, the live page showed two collapsed summaries and two ordinary supported messages. Per-chat submission consent was restored to Off.

Rust formatting, Clippy, tests, and locked release build passed. Preview, Lite with Codex, reliability, and combined Brave/Native Messaging/MCP fixture checks passed. The Brave fixture verified expand and collapse, reload, no replay, and isolation. The live MCP check used Codex App Server; interactive model tool approval was outside this check.

The summary control now uses a compact provider-themed button with SVG icons and keeps its viewport position during the brief virtualized turn relayout. Live Brave Default reproduced a 1,138 px movement on expansion before the relayout fix. After deploying and reloading, two consecutive live expand/collapse checks measured 0 px displacement in both directions. The Brave fixture checks the same position invariant. Opening now reveals the prompt and reply from top to bottom over about 230 ms and honors reduced motion. Live Brave Default confirmed the animation ran with 0 px button displacement, and the Brave fixture verified the reveal keyframe.

Completed summary turns mask their exact request marker in the rendered text while retaining its DOM text for correlation and extraction. Live Brave Default confirmed both prompt markers were visually masked and remained readable through the DOM when expanded. The marker and its otherwise-empty line now consume no layout space. Collapse hides both turns before canceling their entry animation. Live Brave Default verified two hidden markers and 0 px displacement; the Brave fixture checks compact prompt layout and immediate hiding.

A document-level stylesheet now guards collapsed summary source IDs independently of their current DOM nodes. The Brave regression verifies that copies of the unmasked prompt and reply stay hidden even with the summary button detached. After the update, two live Brave Default toggle cycles preserved the opening animation, marker masking, and 0 px displacement.

Bridge now reconciles summary controls on conversation DOM mutations using the completed-request data already in the browser. The eight-second request poll remains independent. On live Brave Default, deliberately detaching a summary control restored it in 47 ms and 17 ms. The fixture separately tests replacement of the provider message and verifies that the replacement control starts collapsed.

On full reload, Bridge now checks saved summary IDs at document start before allowing conversation turns to paint. The brief gate ends when the browser installs the per-message rules, and fails open after 1.2 seconds if the worker or local host is unavailable. The live pre-paint frame probe saw no visible summary marker before both controls appeared collapsed. The full Brave Lite regression passed.

## Inline chat controls and context list

Bridge 0.2.3 adds a trash icon per Shared Context. The named confirmation dialog defaults focus to Cancel. Native Messaging requires explicit confirmation before deleting the local context and unlinking its chats. The isolated Brave test verified cancellation, confirmed removal, and preservation of an unrelated context in SQLite. The installed Default popup files point to the updated checkout. No live context was deleted.

Bridge now lists contexts with a per-row access switch and rename button. A supported ChatGPT composer receives an isolated inline control bar automatically on chatgpt.com when Brave allows Bridge site access. Start opts in for that conversation and includes supported visible history. Stop pauses its updates and leaves existing context available. Switch the context off in Bridge to revoke agent access.

The popup uses aligned SVG controls. The inline bar matches the painted composer surface and aligns to its horizontal edges. Only the outside corners remain rounded; the panel bottom and composer top are square at the join. The Brave fixture verifies matching color, aligned width, and all join and outer radii on an inset composer shell.

The inline panel now watches composer discovery attributes as well as DOM insertions. An isolated Brave regression reproduced a missing panel when the composer wrapper gained its identifying attribute after rendering, with no further child mutations. The same test passed after the observer fix, along with panel recovery after a document reload and persisted Stop/Start behavior without opening the Bridge popup. The installed Default-profile asset resolves to the changed checkout file. The signed-in ChatGPT page was not verified in this run.

Live Brave Default refresh acceptance **PASS**. CDP repeatedly reproduced the missing panel with a visible composer and established that the installed 0.2.2 worker responded and could mount the panel, but its bootstrap had not run. The startup retry and tab-completion fallback still failed with the installed symlinked `sync-entry.js`. Replacing only that link with an identical regular file at the existing unpacked extension path made the test pass three consecutive times on the same authorized signed-in tab (2,719 / 2,093 / 2,333 ms). Each reload replaced the document and automatically showed `Syncing` with an enabled Stop button before any diagnostic reinjection or toolbar action. The native host registration and database path were retained. The isolated Brave/Native Messaging/Codex App Server suite also passed. Live Stop was observed enabled but was not clicked during the refresh check.

The production manifest now installs the ChatGPT entry script directly. The isolated Brave fixture loaded the controls before any popup was opened, persisted Stop via Native Messaging, reloaded the document, and verified that the panel returned as Paused before resuming from the page.

The isolated Brave fixture verified trusted Start, Stop, and resume through Native Messaging and rejected an untrusted DOM click before capture. Codex App Server retrieved the stored context and verified ON/OFF enforcement. The signed-in provider and Default-profile reload were outside this fixture run.

## Conversation catalog

Production MCP exposes `list_conversations` for enabled contexts. Cards contain the observed browser title or a labeled fallback, up to three short excerpts from linked active notes and current user prompts, and identifiers for targeted retrieval. The catalog uses one read snapshot for access and descriptions. Migration 008 adds optional conversation titles and preserves earlier rows. Missing titles fall back to observed user text, and descriptions are deterministic excerpts.

Actual Brave with the installed test Bridge and actual Codex App Server passed the isolated catalog scenario using intercepted synthetic HTML. The check verified title propagation, linked-note and prompt excerpts, targeted retrieval, project isolation, and live ON/OFF enforcement with the same Codex client. Signed-in ChatGPT page titles and model-driven selection remain unverified in this run.

## Streamlined Bridge workflow

Bridge now centers on chat sync, context access, and the request inbox. It removes the one-time capture, prompt index, and generic Codex results from the popup. Native ingestion, structured handoffs, and MCP retrieval remain available. The linked-chat workflow keeps explicit initial consent and syncs supported rendered messages automatically.

Codex can send a request to the shared inbox. Bridge prepares it in the matching linked ChatGPT chat, and the user sends the draft. On subsequent sync, Bridge matches the rendered request to an adjacent assistant reply with the explicit request footer and stores the answer for MCP. Missing markers, ambiguous prompt matches, and oversized replies stay pending. The isolated Brave fixture and actual Codex App Server confirmed draft insertion without submission and reply delivery. A signed-in ChatGPT response has not been verified with the new flow.

## Brave Default live retest

The current Brave process had no debugging endpoint. After reopening the same Default profile with a private CDP pipe, the authorized signed-in ChatGPT page rendered four virtual turns. The checkout adapter found seven supported messages with source IDs and reported a partial capture with one omission. Chromium accepted the actual installed Bridge toolbar action and exposed its popup. This established live DOM and toolbar access. It did not establish a native response from that popup.

On subsequent launches ChatGPT served its “Just a moment” challenge instead of the conversation, with zero supported message nodes. CDP rejected the toolbar diagnostic on the challenge page. Preview, cancellation through the popup, confirmed capture, and the complete live Codex round trip remain blocked. Read-only SQLite totals stayed at one conversation, 16 messages and 16 versions. No save was attempted. The temporary browser and private debug session were closed. Brave Default was relaunched normally.

## Shared context continuity

The user authorized persistent Codex registration. The global `continuum` stdio MCP entry now points to the same local database as the registered Brave launcher. A fresh Codex App Server discovered the complete production tool set from that configuration without overrides, and the installed launcher passed framed health on schema 7. The isolated Brave and Codex synthetic round trip passed again. Live capture and handoff insertion in the signed-in Brave Default toolbar remain unverified.

The Brave Default development installation retains its unpacked extension directory and its registered native launcher resolves the current checkout release binary. Publish `sync-entry.js` as a regular file into that directory after source changes. The standard installer already writes regular files. Do not replace the directory with a symlink, which changed the extension ID in an isolated test. Reload Bridge after publishing browser changes and rebuild Rust before testing native changes.

A project ID is the stable context ID. Bridge can connect a ChatGPT conversation once, automatically name the context, and sync changes to supported rendered messages. Optional origin permission enables reopening updates for linked conversations. The local context access switch gates production MCP discovery, reads, and writes, Bridge context delivery, and automatic ingestion. Pausing chat updates leaves previously stored context available. Migration 007 keeps existing projects available but starts automatic updates disabled for prior conversation records. Backups and exports preserve both flags and question/answer history.

Implementation verification passed formatting, strict Clippy, seven Rust tests, and a locked release build. Native and MCP checks verified idempotent sync, one project per source, pause, revocation on a running MCP connection, re-enable, opposite-side answers, and isolation. Isolated lifecycle verification covered the schema 3 to 7 migration, integrity, backup, export, and installer reinstall and uninstall. The Brave fixture and real Codex App Server completed a shared-database regression using the production popup and MCP interface. It verified chat linking, independent pause and access toggles, automatic updates on reopening a linked route, and explicit questions and answers in both directions. It used intercepted synthetic content and a disposable browser grant. Signed-in provider acceptance of the new automatic flow and Brave Default toolbar testing remain pending. The user's existing installation and database were left in place.

A single warm-cache `scripts/measure_lite.py` run measured an 8,927,792-byte release. At 10,000 synthetic messages, active FTS p95 was 1.895 ms, fresh-host FTS p95 was 4.800 ms, package generation p95 was 2.057 ms, and host idle/peak RSS was 7,420/10,472 KiB. At 100,000 messages the same latency p95s were 14.214/18.117/14.756 ms. These samples exclude live browser capture, inference, and cold-cache I/O.

## Lite delivery and acceptance checkpoint

Bridge defaults to automatic project selection on save. The native host reuses the source conversation’s project or creates one from the first captured user prompt in the same transaction. Renaming preserves the project ID. The popup lists rendered user prompts for navigation separately from Codex results. Rust tests and strict Clippy, locked release build, adapter fixtures, Lite protocol checks, and isolated Brave/Codex App Server regression passed. The prompt list was exercised in isolated Brave and the jump was verified with a DOM fixture. The active Brave Default extension and its registered host were upgraded in place. The toolbar displayed the new prompt list with multiple rendered user prompts on the selected ChatGPT conversation. Installer doctor verified the same database and native launcher. No live capture was saved during this check.

The Bridge popup now prioritizes preview and explicit project save, using compact panels, light and dark palettes, visible keyboard focus, and collapsed secondary actions. The adapter fixture and isolated Brave/Native Messaging/Codex App Server Lite regression passed after the UI changes. The redesigned popup was installed into the active unpacked directory and visually verified in Brave Default. Removed a viewport-relative width cap that caused the action popup to start too narrow.

A one-off actual Brave Default test used the authorized ChatGPT conversation and a physical toolbar click. The address bar matched the selected conversation, rendered text was present, and the Bridge preview returned “No supported visible messages were found.” The toolbar popup lacked the current diagnostics and context-delivery controls. The managed Bridge copy beside the registered launcher differs from the checkout, including its ChatGPT adapter and popup HTML. The installed toolbar's exact path was not independently inspected. No capture was confirmed or sent to Codex during this run. The managed Bridge and native binary were subsequently upgraded in place using the existing installer and registered origin. Installer doctor confirmed the launcher response and SQLite, foreign key, and FTS5 integrity for the same database. The later Default-profile retest identified the active unpacked Bridge in a separate installation directory with an ID that differed from the host allowlist. After updating that copy and registering the active ID against the existing launcher, the live toolbar preview reported two rendered messages in the selected ChatGPT conversation. Live save and Codex retrieval remain pending.

The latest requested usability demo passed in actual Brave and Codex App Server using a local synthetic ChatGPT page and an isolated database. Codex received the exact synthetic message, an unrelated project returned no results, and the selected handoff reached the synthetic composer without submission. Repeated capture added zero versions. After one edit and one regenerated response, SQLite contained one conversation, three message identities, and four versions. A read-only check found an executable Native Messaging launcher and allowlist origin `mfaciljcodmmddkenobhlbcdjincobnk`. The running Default session had no CDP switch. Its actual toolbar ID and current live ChatGPT connectivity remain unverified.

Lite now assembles a deterministic UTF-8 JSON context package through production MCP and Native Messaging. It combines project state and scoped evidence in one read snapshot with one enforceable 1024–32768 byte budget. It discloses omitted candidates and critical omissions. In the isolated interactive example, a 1024-byte request produced 581 bytes and included the single synthetic requirement, with no state omissions.

- Migrations 004–006 introduce append-only decision and task relationships, scoped evidence references, explicit facts and preferences, observable streaming state, a database ID, and a separate FTS5 index for historical versions. The v3 fixture was restored and upgraded with legacy notes and both message versions intact. Backup, restore, export, confirmed deletion, and index integrity passed on disposable data.
- Decision approval, rejection, and supersession use the manual CLI boundary. Agents submit proposals, tasks and their progress, facts as observations, blockers, results and handoffs. User preferences and corrections to user-authored facts require the manual path. Evidence survives export and restore, and references to deleted source data report unavailability.
- Bridge can preview a bounded context package before inserting it, and reports host, protocol, schema, extension ID and logical database ID. DB identity is stable across backups and restores. Streaming is marked only from an observed Stop control for the latest rendered assistant turn. Otherwise state is unknown. Missing IDs remain ambiguous. Alternate branch topology is unknown.
- Real Codex CLI 0.174.0 prompted for production `context_package` with temporary MCP overrides. Cancel returned no result. Allow in a new session returned the unique synthetic requirement marker. Tests ran with an isolated database and workspace. Historical interactive handoff and restart evidence is recorded below.

| Remaining acceptance | Status | Evidence and next executable check |
|---|---|---|
| Current Brave Default toolbar and real host exchange | BLOCKED | Current process has no CDP pipe or port. The desktop accessibility registry did not expose Brave. The registered native manifest origin differs from the previously reported ID. Verify the active extension origin, health identity and confirmed persistence through the current toolbar. |
| Authorized live ChatGPT repeated captures, edits, regeneration, branch switches, long and streaming responses | BLOCKED | Earlier live captures and selected DOM observations are below. Human verification blocked a live follow-up and the current session cannot be inspected programmatically. Reopen only the authorized conversation when supported access is available. |
| Single live ChatGPT–Codex–ChatGPT flow and real browser restart | BLOCKED | Actual Brave, App Server and interactive CLI checks provide separate evidence. One signed-in provider run still needs same-database capture, package retrieval, execution feedback, returned content in the composer, and persistence through browser restart. |
| Attributable browser overhead and real long preview latency | NOT TESTED | Native metrics cover process and database workloads. No live extension resource sample was collected. |

### Latest regression and measurements

Formatting, strict Clippy, seven Rust tests, the locked release build, browser adapter fixtures, Phase 1 native/MCP concurrency and application tests, Lite Native Messaging and MCP tests, and isolated lifecycle and installation tests passed. The Lite browser harness used actual Brave on intercepted synthetic content. It verified preview cancellation, explicit save, zero-version repeated capture, revisions, context package preview, Native Messaging health, and composer draft protection. Actual Codex App Server completed the existing synthetic task through MCP, recorded a handoff linked to the task outcome, and a fresh App Server process retrieved the resulting state from the same database. Bridge inserted the selected handoff without submitting the form. The fixture uses a disposable host grant. Interactive CLI tests used separate synthetic data.

Same warm-cache Linux methodology as the earlier benchmark. Figures are one sequential run, with p50/p95 in milliseconds. Package samples use a budget of 8192 bytes and the synthetic conversation corpus without structured notes. Repeated capture re-ingests the same last 100-message batch 30 times.

| Messages | Active FTS p50/p95 | Fresh-host FTS p50/p95 | Package p50/p95 | Largest package bytes | Repeated capture p50/p95 | Ingest batch p50/p95 |
|---:|---:|---:|---:|---:|---:|---:|
| 1,000 | 0.541/0.924 | 3.587/4.722 | 1.018/1.771 | 7,985 | 0.469/0.726 | 16.432/27.576 |
| 10,000 | 1.720/4.384 | 5.035/8.828 | 2.130/6.200 | 7,985 | 0.555/0.863 | 13.778/26.503 |
| 100,000 | 11.762/36.724 | 17.361/44.579 | 12.434/38.575 | 8,059 | 0.551/1.077 | 13.522/27.039 |

The locked release was 8,685,112 bytes (+254,288 vs the previous Lite checkpoint). Warm startup was 3.334/3.535 ms, MCP idle/peak RSS was 8,472/9,168 KiB, and the Lite host was 7,168/10,108 KiB at 10,000 messages. Phase 1-style native pipe read and insert p50/p95 were 0.092/0.227 and 6.001/7.235 ms respectively. At 10,000 messages the DB and current FTS shadow tables occupied 5,251,072 and 2,621,440 bytes. Across the three datasets no test package exceeded the total budget. The numbers exclude model inference, browser overhead, and cold OS-cache I/O. Run-to-run variation limits claims of improvement.

Unattended execution remains in effect. Resume with the first supported live check in [Integration acceptance](INTEGRATION_TEST.md). Preserve the authorized conversation boundary, Default profile, and production extension permissions.

## MVP execution checkpoint

- Live Brave Default capture initially failed because the selected ChatGPT page exposed virtual turns and body markers in place of the legacy role attribute. The adapter now recognizes that layout. In the authorized browser test, preview and cancel worked, leaving zero conversations. A subsequent confirmed capture stored one project-scoped conversation with eight identified messages in the isolated database. Source provenance was checked against the selected URL. A second save attempt left the counts unchanged; the confirmation status of that attempt was not independently observed.
- Implemented bounded MCP conversation reads, project discovery and explicit repository associations, structured notes, and the browser search and handoff delivery UI. The production round trip passed with headless Brave and Codex App Server on a locally intercepted synthetic ChatGPT page. It verified cancellation, explicit project selection, re-capture, provenance, handoff retrieval and composer insertion, no form submission, and draft protection. The test extension copy uses a host grant for the synthetic origin because CDP opens the extension document directly. Updated Rust formatting, Clippy, unit checks, locked build, Phase 1 browser/App Server proof, and isolated installation/lifecycle tests passed. The production MCP paths have standalone client coverage, and Codex App Server retrieved a synthetic search result.
- A real model-driven Codex CLI session used temporary MCP overrides and synthetic content. Choosing Cancel stopped a search before returning results. Choosing Allow returned the fixture source ID. A second approved call wrote an agent handoff, which two freshly started Native Messaging hosts retrieved. After restarting Codex CLI, a fresh interactive session retrieved the same handoff by ID. The installed CLI offered Allow and Cancel for these tools.
- The final sequential benchmark measured an 8,430,824-byte release, 7.563 ms warm startup p95, and MCP idle/peak RSS of 8,396/8,968 KiB. Active-host FTS5 p95 at 1,000, 10,000 and 100,000 messages was 0.796, 5.370 and 43.080 ms. Fresh-process p95 with the OS file cache warm was 4.391, 6.371 and 49.869 ms. Phase 3 active p95 was 3.50–3.71 ms at 10,000 and 30.07–43.89 ms at 100,000. The release grew by 325,848 bytes since Phase 3. Browser overhead and cold file-cache performance remain unmeasured.
- The latest regression run passed Rust formatting, strict Clippy, all Rust tests, the locked release build, fixture adapter tests, Native Messaging and MCP validation, real Brave and Codex App Server on intercepted fixture content, and isolated Linux install and data lifecycle verification. A mixed legacy/virtual DOM bug was reproduced before the fix and covered by both the adapter test and the real Brave fixture. MCP now rejects NUL search queries as invalid parameters and pages current conversation messages by last observed position, with internal IDs breaking ties.
- Codex App Server verified discovery of the repository-local debugging, verification, and Continuum integration skills. AGENTS.md records the continuous execution and evidence rules.
- The dedicated test Brave window was closed at the user's request. The running Default session could not accept an additional CDP connection. After an authorized restart, Brave Default accepted the private pipe under Wayland and displayed the selected conversation. CDP observed zero supported messages during hydration and later extracted ten messages with ten IDs from five virtual turns. A subsequent check returned nine identified messages and one omission under the capture limits. The adapter reports partial coverage. The popup now retries empty extraction for about two seconds and rejects page changes between attempts. This live CDP run measured extraction only. The Default profile manifest pointed to an isolated repo database and its launcher returned projects for the allowed origin. That origin differs from the earlier reported extension ID. The installed toolbar origin was not re-verified during this run. Cancel and confirmed persistence evidence from the previous live popup run remains separate.
- Remaining backlog: verify repeated capture, edits, regeneration, incomplete or virtualized turns, composer insertion and browser restart on the authorized conversation. Installation, rollback, migrations, export, deletion, backup, restore, and the synthetic browser/agent round trip passed in isolated harnesses.

## Final acceptance checkpoint

| Check | Status | Evidence |
|---|---|---|
| Native, storage, installation, and lifecycle | PASS | Locked build, Rust checks, standalone wire tests, isolated upgrade, backup and restore, export, and confirmed deletion. |
| Production application fixture | PASS | Real Brave and Codex App Server used one database against an intercepted synthetic page. Preview cancellation, explicit selection, isolation, provenance, structure, repeat capture, edit, distinct regeneration, handoff insertion, and draft protection passed. SQLite had one conversation, three identities, and four versions after the revision test. The isolated extension grants the fixture origin. |
| Interactive Codex production MCP | PASS | Codex read four structured synthetic notes and implemented a small standard-library task. Two tests passed independently and SQLite contained exactly one agent handoff. Prior interactive runs verified Allow, Cancel, and handoff retrieval after a Codex restart. |
| Historical live Brave Default | PASS | The installed popup previously previewed, canceled with zero rows, and confirmed capture of eight identified messages with source provenance. |
| Current Brave Default toolbar and confirmed repeat | BLOCKED | The stale managed extension was upgraded in place. Installer diagnostics verified the expected extension ID, matching launcher and database, and a direct framed response. The earlier reported ID differs from the registered origin. No new genuine toolbar gesture was verified. Brave did not publish an AT-SPI application even with Chromium accessibility enabled at launch. Database counts remained at one conversation, eight identities, and eight versions. |
| Live edits, streaming, branches, and full round trip | BLOCKED | After Brave restarted, CDP found zero message nodes on the selected URL and the user showed Cloudflare's human verification page. The private debugging session was closed. |
| Browser extension overhead | NOT TESTED | No attributable live sample was collected. Native performance numbers are above. |

A follow-up CDP probe on the installed Brave found the unchanged Bridge in a disposable headless profile using `Extensions.getExtensions`. `Extensions.triggerAction` rejected a page target and accepted the corresponding browser tab target without an unsafe debugging flag. The popup did not appear as an inspectable target. This corrects the earlier assumption about the flag and does not establish toolbar preview, cancellation, or Native Messaging over the popup. Live ChatGPT is independently blocked by the human-verification screen.

The next private CDP launch reached the authorized ChatGPT page after hydration. It extracted four identified messages from three virtual turns and reported two omissions. `Extensions.getExtensions` did not report the registered Continuum Bridge ID as enabled. The installer doctor confirmed the host origin and direct response again. A second run temporarily loaded the managed Bridge over CDP and verified the expected ID was enabled. Brave restored three tabs with the same authorized URL. The scoped probe stopped before choosing a tab, so live Preview and Cancel remain unverified. The fixture application suite passed again.

## Phase 3 verification history

- The Linux installer supports an XDG-scoped upgrade, stable Brave host registration, diagnostics, and uninstall with database retention. The generated Codex snippet uses the same absolute SQLite path. Verification used disposable XDG paths and launched the installed host twice over stdio, and read its records through fresh MCP subprocesses using the generated config before and after an upgrade. User-profile registration and interactive restart remain pending.
- Backup and restore use SQLite Online Backup and publish separate validated files. The isolated harness verified committed WAL data with an uncommitted writer active, rejection of unsupported schemas, corrupt files, inconsistent FTS rows, existing destinations, and pre-existing sidecars. It also verified private JSON Lines export and confirmed project-scoped deletion of projects, conversations, and historical revisions.
- Lite MCP advertises read-only search and instructs clients to treat captured excerpts as untrusted. Rust formatting, strict Clippy, both Rust framing tests, locked release build, reliability harness, Lite fixtures and wire checks, and real Codex App Server queries passed. The Phase 1 standalone protocol and crash recovery passed. With sandbox escalation for the disposable headless Brave process, `python3 scripts/validate.py --brave --codex` also passed both data directions using real Brave and Codex App Server with synthetic fixtures and no ChatGPT page. The sandboxed attempt was blocked by Crashpad socket permissions.
- Browser fixture tests cover cancellation, project selection, duplicate IDs, an unsupported route or absent message nodes, and oversized rendered text. No selector change was made without live observations. Phase 2 capture and branch limitations still apply.

Manual acceptance progress: the initial popup reported that the host was missing. The manifest and direct launcher checked out, and the expected isolated profile had no browser preferences at the time of inspection. In a fresh graphical Brave profile launched with explicit XDG paths, the installed extension successfully listed projects over Native Messaging and created the synthetic project `Continuum Acceptance A` through the extension UI. The original popup error was not reproduced in the fresh profile. The browser was then launched again without its temporary debug port. No ChatGPT capture or interactive Codex model turn was performed during this check.

| Pending acceptance | Needed evidence |
|---|---|
| Live Brave and ChatGPT compatibility | User-selected non-sensitive conversation and explicit authorization. Compare preview with rendered text and record limitations without exposing content. |
| Daily-use restart and overhead | Repeat search after restarting the actual browser and Codex. Browser overhead and repeated capture on live pages remain unmeasured. |

In the authorized Brave Default profile check, the installed bridge opened on the selected ChatGPT conversation, with Native Messaging registration directed to the isolated acceptance database. Clicking Preview returned “No supported visible messages were found.” The selected conversation was visible in the browser. This attempt saved no capture. The later adapter fix and successful capture are recorded above. The live repeat, edit, regeneration, and browser restart cases remain pending.

Resume with the [manual acceptance procedure](INTEGRATION_TEST.md). Then use sanitized fixtures to preserve actual DOM observations. The Phase 4 recommendation is Linux release hardening and a small upgrade/restore compatibility matrix once manual acceptance passes.

### Phase 3 performance regression

Two sequential runs reused `measure.py` and `measure_lite.py`, with the same synthetic data, filesystem, and warm OS-cache conditions as Phase 2. Fresh-process timings include startup. Run-to-run variation limits conclusions about improvements.

| Metric | Phase 2 | Phase 3 run 1 | Phase 3 run 2 |
|---|---:|---:|---:|
| Release bytes | 8,027,800 | 8,104,976 | 8,104,976 |
| Startup p50 / p95 ms | 7.90 / 8.31 | 3.44 / 3.66 | 3.41 / 3.52 |
| MCP idle / peak RSS KiB | 8,136 / 8,712 | 8,132 / 8,700 | 8,064 / 8,632 |
| FTS5 1,000, active host p50 / p95 ms | 0.88 / 1.79 | 0.55 / 1.19 | 0.51 / 0.86 |
| FTS5 1,000, fresh process p50 / p95 ms | 5.28 / 7.16 | 3.09 / 3.60 | 2.98 / 4.43 |
| FTS5 10,000, active host p50 / p95 ms | 2.28 / 5.85 | 1.58 / 3.50 | 1.58 / 3.71 |
| FTS5 10,000, fresh process p50 / p95 ms | 6.30 / 11.22 | 5.10 / 8.29 | 4.94 / 8.13 |
| FTS5 100,000, active host p50 / p95 ms | 9.47 / 30.44 | 11.78 / 30.07 | 11.68 / 43.89 |
| FTS5 100,000, fresh process p50 / p95 ms | 16.97 / 33.59 | 16.93 / 32.38 | 17.67 / 49.60 |

The release grew by 77,176 bytes. The synthetic FTS5 p95 remained below 50 ms in both runs. Browser extension overhead, live repeated capture, and fully cold cache remain unmeasured.

## Phase 2 complete for the fixture-backed scope

Lite adds stable project IDs, explicit project selection, ChatGPT source IDs, message versions, and project-scoped FTS5. The Brave extension previews rendered messages in memory and confirms persistence through the Native Messaging host. Lite MCP serves read-only `search_context`. See [Architecture](ARCHITECTURE.md), the [identity ADR](adr/0003-lite-identity-and-retrieval.md), and [README commands](../README.md).

| Verification | Evidence |
|---|---|
| Rust tooling | Formatting, strict Clippy, two Rust wire-framing unit tests, and locked release build passed. |
| Browser fixture | `tests/preview.mjs` exercised the adapter against sanitized HTML with DOM and browser API doubles. Cancelling emitted no ingest request. Confirming with a selected project emitted one request. |
| Lite subprocess protocols | `python3 scripts/validate_lite.py --codex` used the emitted fixture payload with the Rust native host. Verified additive migration, project identity and isolation, source conflicts, identical retries, revisions, reordered and partial captures, ambiguous identities, Unicode and Indonesian text, literal search and BM25, invalid inputs and size limits, rollback, concurrent ingestion and retrieval, and index updates/deletion/integrity. The standalone MCP client verified initialization, discovery, and retrieval from SQLite. |
| Real Codex | The Lite harness retrieved scoped synthetic data through real Codex App Server with ephemeral command-line configuration, no model turn, and no persistent configuration. `python3 scripts/validate.py --codex` also passed the Phase 1 wire and SQLite concurrency/recovery tests and both synthetic data directions with real Codex and a standalone native client. |

No live Brave or ChatGPT capture was performed in Phase 2. The Phase 1 real-browser proof below used a synthetic page. Live provider compatibility needs explicit authorization and user-selected content. Codex UI tool approvals, browser overhead, cold OS page-cache timings, and real-world relevance remain unverified. Context capture is partial, alternate branch relations are unknown, original timestamps are absent from the adapter, and overlapping ID-less previews can produce additional ambiguous rows. A database path remains a local capability. Physical erasure, backup/restore, and installation automation are still pending.

Next milestone: validate the existing adapter on authorized content and harden partial-coverage feedback and failure recovery. Then verify backup/restore, deletion behavior, and per-user packaging before expanding provider or MCP scope.

### Phase 2 measurements

Run `python3 scripts/measure_lite.py` and `python3 scripts/measure.py` after a locked release build. Both use isolated databases under `.phase1/` on the repository's btrfs/NVMe filesystem. Lite uses 10 equally populated projects and 100 mixed Indonesian/English synthetic messages per conversation with stable IDs, no historical versions, and one rare term per conversation. Each search requests 10 hits and rotates through common single-term, common two-term, rare-term, and no-match queries. Warm numbers are 200 framed round trips on one host. Fresh-process numbers are 40 full invocations with the OS file cache warm. Ingest totals sum timed 100-message transactions and include framing and serialization. Database size is measured after a WAL checkpoint. FTS bytes are the sum of FTS shadow table pages from `dbstat`. RSS is sampled from Linux `/proc` after one idle second before ingestion, and peak RSS covers the ingest/search workload.

| Messages | DB / FTS bytes | Total ingest ms | Ingest batch p50 / p95 ms | Warm search p50 / p95 ms | Fresh process p50 / p95 ms | Idle / peak RSS KiB |
|---:|---:|---:|---:|---:|---:|---:|
| 1,000 | 614,400 / 294,912 | 227.6 | 22.648 / 29.877 | 0.882 / 1.792 | 5.282 / 7.160 | 6,828 / 8,080 |
| 10,000 | 5,132,288 / 2,621,440 | 2,533.5 | 24.997 / 32.762 | 2.278 / 5.847 | 6.299 / 11.219 | 6,880 / 9,552 |
| 100,000 | 52,023,296 / 26,607,616 | 27,150.9 | 27.745 / 39.882 | 9.472 / 30.443 | 16.968 / 33.589 | 6,840 / 9,640 |

The same Phase 1 harness measured **8,027,800 bytes** (+695,968 bytes), startup **7.901 / 8.314 ms**, native write **7.528 / 8.434 ms**, native read **0.262 / 0.418 ms**, native peak **6,728 KiB**, and synthetic MCP idle/peak **8,136 / 8,712 KiB**. Compare with the historical figures below. The startup sample includes SQLite open and settings checks. These are single-run measurements and do not establish run-to-run variance. Phase 1 key/value queries and Lite ranked retrieval are separate workloads.

## Phase 1 baseline

The native foundation builds and the synthetic round trip passed with real Brave and Codex. The results below describe the Phase 1 baseline.

- Repository started with an unborn `main` and no project files. The Phase 1 package, extension, validation tools, and handoff docs are in the working tree.
- Rust/Cargo 1.99.1 on CachyOS Linux x86_64. Build prerequisites include a C compiler. The locked SDK is rmcp 3.13.0 with rusqlite 0.44.0 and bundled SQLite 3.55.0.
- Brave Browser 158.1.100.59, native Pacman package `brave-bin 1:1.100.59-1`. Entry point `/usr/bin/brave` wraps `/opt/brave-bin/brave`. Codex CLI 0.174.0 is available at `/usr/bin/codex`.
- On the test machine, XDG config and data locations resolved to `~/.config` and `~/.local/share`. Both and the repository were user-owned mode 0755, while `/tmp` was mode 1777. Test application data was redirected to private directories inside the repository's ignored `.phase1/`. The proof binary takes an explicit DB path and does not create a default permanent application data directory.

### Phase 1 verification

| Check | Result |
|---|---|
| `cargo fmt --all -- --check` | Passed. |
| `cargo clippy --all-targets --all-features -- -D warnings` | Passed. |
| `cargo test --all-features` | Two Rust unit tests passed. They exercise oversized frames and complete malformed messages at the size limit without running a browser. |
| `cargo build --release --locked` | Passed. |
| `python3 scripts/validate.py --brave --codex` · protocol-level portion | Passed with standalone clients against real executable subprocesses. Native tests checked framing, invalid/truncated/oversized requests, output separation, and EOF. MCP tests checked the 2025-11-25 handshake, tool discovery, put/get, output separation, and EOF. |
| Same harness · storage portion | Passed with separate processes and isolated files. Concurrent bootstrap, schema version and FTS5, WAL and 5,000 ms busy timeout, read during uncommitted write, blocked writers, post-termination visibility, rollback after SIGKILL, and integrity check passed. The lock holder uses Python's SQLite 3.54.1; Continuum processes use bundled SQLite 3.55.0. |
| Same harness · application integration | Passed with real headless Brave and real Codex App Server. The extension wrote a record through Native Messaging and Codex read it through MCP. Codex wrote another record through MCP and the extension read it through Native Messaging. Codex used an ephemeral thread with no model turn. Brave registration and all test data stayed inside the repository. |
| JavaScript syntax and Python compile checks | Passed for the extension, DevTools test driver, and both Python scripts. |

The active Rust toolchain lacked optional format and lint components. Matching Rust 1.99.1 rustfmt and Clippy archives from Rust's distribution channel were checksum-verified and extracted into ignored `.phase1/tools/`. Their executable directories were prepended to `PATH` for checks, with the active sysroot's libraries on `LD_LIBRARY_PATH`. No system packages or global configurations were changed.

### Phase 1 measurements

One run of `python3 scripts/measure.py` on AMD Ryzen 5 7535HS, CachyOS Linux x86_64, btrfs on NVMe, and the locked release executable.

| Metric | Measured |
|---|---:|
| Release file size | 7,331,832 bytes |
| Startup, DB open, SQLite info, and process exit, 30 warm launches | 3.701 ms p50 · 7.860 ms p95 |
| Native write request round trip, 500 inserts | 6.849 ms p50 · 8.530 ms p95 |
| Native read request round trip, 500 reads | 0.258 ms p50 · 0.299 ms p95 |
| Native peak RSS over read/write workload | 6,672 KiB |
| MCP RSS after initialization and one idle second | 7,684 KiB |
| MCP peak RSS after 100 reads | 8,216 KiB |

The round trips include pipe framing, serialization, and SQLite work from a persistent native host using a small synthetic fixture. They do not measure browser overhead or production FTS retrieval. RSS values come from Linux `/proc` and include shared pages. Cold-cache startup, sustained idle CPU, slow disks, and production context workloads were outside this sample.

### Phase 1 limitations

There are no known Phase 1 acceptance blockers on the tested versions. The test schema contains only synthetic key/value data. Project isolation, real conversation capture, retrieval quality, UI-based Codex tool approvals, Windows, and other Brave packaging formats remain unverified. Persistent installation and licensing were deferred. The real application smoke test uses Codex's experimental App Server surface and may require updates if its protocol changes.
