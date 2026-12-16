<p align="center">
  <img src="extension/continuum.svg" width="80" height="80" alt="">
</p>

<h1 align="center">Continuum</h1>
<p align="center"><strong>Different agents. One continuous context.</strong></p>
<p align="center">Give your coding agent the context from browser chats you choose to share.</p>

<p align="center">
  <a href="https://github.com/ersyncd/continuum/releases/tag/v0.1.0"><img alt="Download v0.1.0 prerelease" src="https://img.shields.io/badge/Download-v0.1.0_prerelease-214eb6"></a>
  <a href="https://continuum-bridge.vercel.app/"><img alt="Read the documentation" src="https://img.shields.io/badge/Docs-Continuum-34445e"></a>
  <a href="docs/ARCHITECTURE.md"><img alt="Local storage with SQLite" src="https://img.shields.io/badge/Local_storage-SQLite-34445e"></a>
</p>

![Illustrated workflow showing a decision shared from a browser chat, retrieved by a coding agent, and followed by a saved handoff.](docs/media/continuum-demo.gif)

*Illustrated workflow with synthetic data.* [Try it yourself](#-quick-start).

## ⚡ Quick start

> Prerelease downloads require GitHub repository access. You'll also need desktop Brave Stable and Python 3.9 or later.

1. **Install.** [Download the bundle](https://github.com/ersyncd/continuum/releases/tag/v0.1.0) for your computer and follow the [installation guide](docs/site/install.html). The installer prints the Bridge folder to load.
2. **Connect.** In Brave, open `brave://extensions`, enable **Developer mode**, and load the printed folder with **Load unpacked**. Open Bridge and look for **Local bridge · Connected**. Then [connect your coding agent](docs/site/agents.html) and open a fresh agent session.
3. **Share a test chat.** Send a harmless detail such as “The test project is called Paper Lantern” in a supported chatbot. Select **Start** above the composer and try this prompt in your coding agent:

   > Use Continuum to find the chat I just shared. What is the test project called? Cite the message you used.

If the agent returns **Paper Lantern** with its source, the browser-to-agent connection is working. The [getting-started guide](docs/site/getting-started.html) walks through saving a handoff for the next session.

<details>
<summary>Build and install from source</summary>

You need Rust, Cargo, a C toolchain for bundled SQLite, and Python 3.9 or later.

```sh
cargo build --release --locked
python3 scripts/install.py install
python3 scripts/install.py doctor
```

On Windows, use `py -3` in place of `python3`. Continue with **Connect** above.

</details>

## 🔗 How context moves

```mermaid
flowchart LR
    Chat["Browser chat"] <-->|"Bridge"| Store[("Local SQLite")]
    Store <-->|"MCP"| Agent["Coding agent"]
```

- **📌 Find a decision.** Retrieve relevant excerpts from the shared chat with source references.
- **📝 Request a summary.** Enable automatic summaries for that conversation if you want the agent to request one from the chatbot.
- **↩️ Leave a handoff.** Save what changed, what passed, and what's still open so another session can pick up the work.

**Stop** pauses new updates. **Off** blocks future MCP reads of the saved context. Bridge syncs supported messages rendered on the page. Your coding agent may send retrieved excerpts to its model.

## 🧩 Compatibility

| Component | Current coverage |
| --- | --- |
| Installer bundles | Windows x64 · macOS Apple silicon and Intel · Linux x64 |
| Browser extension | Desktop Brave Stable |
| Chat sites | ChatGPT · Gemini · DeepSeek |
| Coding agent setup guides | Codex · Grok Build · OpenCode |

[Verification by platform](docs/PROJECT_STATE.md) · [Troubleshooting](docs/site/troubleshooting.html) · [Backup and restore](docs/site/data.html) · [Architecture](docs/ARCHITECTURE.md)
