<p align="center"><img src="extension/continuum.svg" width="72" height="72" alt=""></p>
<h1 align="center">Continuum</h1>
<p align="center"><strong>Different agents. One continuous context.</strong></p>
<p align="center">
  <a href="https://continuum-bridge.vercel.app/">Documentation website</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="https://github.com/ersyncd/continuum/releases/tag/v0.1.0">Download</a>
</p>

Give coding agents access to the browser chats you choose to share. Continuum keeps context in a local SQLite database so agents can find evidence, request a summary, and leave a handoff.

## Quick start

> **Before you start** · You'll need desktop Brave Stable, Python 3.9+, and GitHub access to download the private prerelease.

| Step | What to do | What to look for |
| --- | --- | --- |
| **1. Install Continuum** | [Download the prebuilt bundle](https://github.com/ersyncd/continuum/releases/tag/v0.1.0) for Windows x64, macOS Apple silicon or Intel, or Linux x64. Extract it and follow the [install guide](docs/site/install.html). | The installer prints the Bridge folder to load. |
| **2. Connect the browser** | Open `brave://extensions`, enable **Developer mode**, then choose **Load unpacked** and select that folder. The installer handles the extension ID and native host registration. | The Bridge toolbar panel shows **Local bridge · Connected**. |
| **3. Connect your coding agent** | Follow the [MCP setup guide](docs/site/agents.html) for Codex, Grok Build, or OpenCode. Start a fresh agent session and run `list_projects`. | The tool returns a list. It can be empty until you share a chat. |
| **4. Share your first chat** | In an existing ChatGPT, Gemini, or DeepSeek conversation, choose **Start** above the composer. Ask your agent to list the shared contexts and find one detail from that chat. | The agent can find the chat and return evidence from it. |

[Get help with setup](docs/site/troubleshooting.html) · [Let an agent guide the installation](docs/site/install.html#agent-installer) · [Check verified platform coverage](docs/PROJECT_STATE.md)

<details>
<summary>Build and install from source</summary>

Use Rust, Cargo, a C toolchain for bundled SQLite, and Python 3.9+.

```sh
cargo build --release --locked
python3 scripts/install.py install
python3 scripts/install.py doctor
```

On Windows, use `py -3` in place of `python3`. Continue with step 2 above.

</details>

## How it works

```mermaid
flowchart LR
    A["Browser chat"] <-->|"Bridge"| B[("Local context")]
    B <-->|"MCP"| C["Coding agent"]
```

Bridge syncs supported messages rendered on the page. Unloaded messages and hidden branches may be missing. The native host and MCP server run on demand. Continuum uses no cloud service, local model, or Node.js at runtime.

| When you want to | Use |
| --- | --- |
| Pause new updates | **Stop** above the chat composer |
| Revoke future MCP access to saved context | **Off** in Bridge → **Shared contexts** |
| Give an agent bounded context | Ask it for a `context_package` |
| Let an agent request a fresh summary | Enable automatic summaries in **Chat settings** |

<details>
<summary>Summary behavior and data sharing</summary>

Enabling automatic summaries authorizes Continuum to send a fixed summary prompt to the selected chat provider. Keep the conversation open with an empty composer. For Gemini, keep the tab in the foreground. If a request stalls, close it from Bridge or use `close_summary` before requesting another.

Your MCP client may send retrieved snippets to its model. Enable only the contexts you intend to share and treat retrieved content as reference data. See the [tool reference](docs/site/reference.html) for evidence, summaries, and handoffs.

</details>

## Upgrade or move your data

- **Upgrade.** Rerun the installer from the updated trusted bundle or checkout. Reload Bridge in `brave://extensions`, refresh open provider tabs, and restart the coding agent.
- **Check both connections.** Compare the database IDs shown by **Check native host** in Bridge and the installer's `doctor` command.
- **Move to another computer.** [Back up and restore during first install](docs/site/data.html#move-to-another-computer). Set up browser sign-in and the coding agent on the new computer.
- **Uninstall or manage data.** Uninstall preserves the database by default. The [data guide](docs/site/data.html) covers integrity checks, online backups, JSON Lines export, and confirmed deletion.

## Development

[Architecture](docs/ARCHITECTURE.md) · [Integration tests](docs/INTEGRATION_TEST.md) · [Project status](docs/PROJECT_STATE.md)

<details>
<summary>Run the checks</summary>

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

Use `python3 scripts/measure.py` and `python3 scripts/measure_lite.py` for comparable measurements. The [integration guide](docs/INTEGRATION_TEST.md) documents disposable Brave profiles and Codex verification.

</details>

<details>
<summary>Build and deploy the documentation</summary>

The SvelteKit and Tailwind site requires Node.js 22.17+ on the 22.x line or Node.js 24+.

```sh
cd website
npm ci
npm run dev
npm run build
```

Static output is in `website/build/`. Restart the dev server after changing shared CSS, JavaScript, or the logo. The same content is available in the [offline guide](docs/site/index.html).

In Vercel, import `website` as a single SvelteKit project. Enable **Include source files outside of the Root Directory in the Build Step** for the shared documentation and assets. [website/vercel.json](website/vercel.json) sets the output directory.

</details>

Branch from `main`, open a pull request, wait for [CI checks](.github/workflows/checks.yml), then squash merge and delete the branch. Package builds run separately. Installer bundles are published through GitHub Releases.
