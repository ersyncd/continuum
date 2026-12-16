<p align="center"><img src="extension/continuum.svg" width="72" height="72" alt=""></p>
<h1 align="center">Continuum</h1>
<p align="center"><strong>Different agents. One continuous context.</strong></p>

Continuum lets coding agents find the relevant context in the browser chats you choose to share. Bridge syncs rendered chat messages into a local SQLite database. Your coding agent reads that same database through MCP, where it can find evidence, request a summary, and leave a handoff.

| | Start here |
| --- | --- |
| Set up Continuum | [Install](docs/site/install.html) · [Connect a coding agent](docs/site/agents.html) |
| Share your first chat | [Getting started](docs/site/getting-started.html) · [Troubleshooting](docs/site/troubleshooting.html) |
| Manage local data | [Backup, restore, export, and deletion](docs/site/data.html) |
| Develop Continuum | [Architecture](docs/ARCHITECTURE.md) · [Integration tests](docs/INTEGRATION_TEST.md) · [Project status](docs/PROJECT_STATE.md) |

## Install

**Start with the [0.1.0 prerelease bundles](https://github.com/ersyncd/continuum/releases/tag/v0.1.0).** Sign in to GitHub with repository access. Choose Windows x64, macOS (Apple silicon or Intel), or Linux x64. The bundle includes the native executable, Bridge, the offline guide at `docs/site/index.html`, and an installer that runs with Python 3.9 or later. See [installation by platform](docs/site/install.html) or the [agent-assisted setup prompt](docs/site/install.html#agent-installer).

Moving to another OS? [Create a backup and restore it during your first install](docs/site/data.html#move-to-another-computer). Browser sign-in and agent setup belong to the new computer.

**Build from source** with Rust, Cargo, a C toolchain for bundled SQLite, and Python 3.9+ for setup.

```sh
cargo build --release --locked
python3 scripts/install.py install
python3 scripts/install.py doctor
```

On Windows, use `py -3` in place of `python3`. The installer prints the managed folder for Bridge and the path used by both Bridge and the MCP server.

1. In desktop Brave Stable, open `brave://extensions`, enable **Developer mode**, and choose **Load unpacked**. Select the exact folder printed by the installer. It computes the extension ID and registers the host for you.
2. Open Bridge from the browser toolbar and look for **Local bridge · Connected**.
3. Follow the [agent setup guide](docs/site/agents.html) for Codex, Grok Build, or OpenCode. Open a fresh agent session and run `list_projects` through MCP to check the second connection.

The installer registers Native Messaging for desktop Brave Stable. See [current verification results](docs/PROJECT_STATE.md) for installer and browser coverage by platform. Chrome and Edge need browser-specific host registration and testing. Firefox and Safari are outside current support.

## Use it

1. Open a saved ChatGPT, Gemini, or DeepSeek chat and select **Start** above its composer. Only the chat you enable syncs. The first sync includes supported messages already rendered on the page. Unloaded messages and hidden branches may be missing.
2. Ask your coding agent to list the enabled contexts and read the relevant evidence or a bounded `context_package`. Bridge’s **Shared contexts** controls what agents can access. **Stop** pauses new updates. Switch a context **Off** to revoke future MCP access to its saved data.
3. Enable automatic summaries in **Chat settings** if you want an agent to request one through MCP. Keep the conversation open with an empty composer. Gemini also needs its tab in the foreground. You can close a stalled request from the panel or with `close_summary` and explicitly request a new one. See the [tool reference](docs/site/reference.html) for evidence, summaries, and handoffs.

The native host and MCP server run on demand. The runtime stores context locally and uses no Continuum cloud service, local model, or Node.js. Enabling automatic summaries authorizes sending a fixed summary prompt to that chat provider. Your MCP client may send retrieved snippets to its model. Enable only the contexts you intend to share, and treat retrieved content as reference data.

## Upgrade and manage data

Rerun the installer from the updated trusted bundle or checkout. Reload Bridge under `brave://extensions`, refresh open provider tabs, and restart the coding agent to pick up the new MCP process. Use **Check native host** and the installer’s `doctor` command to compare their database IDs. An uninstall preserves the local database by default.

The [data guide](docs/site/data.html) covers checking SQLite integrity, creating an online backup, restoring to a new file, exporting JSON Lines, and confirmed deletion. For troubleshooting and installation variants, see the [installation guide](docs/site/install.html).

## Development

The documentation site uses SvelteKit and Tailwind. The same content is available offline at [docs/site/index.html](docs/site/index.html). Use Node.js 22.17+ on the 22.x line or Node.js 24+ for website development.

```sh
cd website
npm ci
npm run dev
npm run build
```

The static output is in `website/build/`. Restart the development server after changing the shared CSS, JavaScript, or logo so the asset copies refresh.

From the repository root:

```sh
cargo fmt --all -- --check
cargo clippy --locked --all-targets --all-features -- -D warnings
cargo test --locked --all-features
cargo build --release --locked
node tests/preview.mjs
python3 scripts/validate.py
python3 scripts/validate_reliability.py
```

The [integration guide](docs/INTEGRATION_TEST.md) covers disposable Brave profiles and Codex verification. For comparable measurements, run `python3 scripts/measure.py` and `python3 scripts/measure_lite.py`.

### Branching and releases

Keep `main` ready to build. Branch from `main` with a short name such as `fix/bridge-reload`, open a pull request, wait for checks, then squash merge and delete the branch. The [Checks workflow](.github/workflows/checks.yml) validates the native build, fixture regressions, and the documentation site. Package artifacts are built with a separate manual workflow. Publishing downloads and deploying the site are separate release actions.

Import the `website` directory as a single SvelteKit project in Vercel. Set the Root Directory to `website` and enable **Include source files outside of the Root Directory in the Build Step** so the build can read the shared documentation and Bridge assets. Leave the build command on the SvelteKit default. [website/vercel.json](website/vercel.json) points Vercel to the static output in `build/`. Keep installer downloads on GitHub Releases.
