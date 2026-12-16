<p align="center">
  <img src="extension/continuum.svg" width="72" height="72" alt="Continuum logo">
</p>

<h1 align="center">Continuum</h1>
<p align="center"><strong>Different agents. One continuous context.</strong></p>
<p align="center">Share a browser conversation once. Let your coding agent look up the decisions it needs and leave a handoff for the next session.</p>

<p align="center">
  <a href="https://github.com/ersyncd/continuum/releases/tag/v0.1.0"><img src="https://img.shields.io/badge/Download-v0.1.0_prerelease-4338a8" alt="Download v0.1.0 prerelease"></a>
  <a href="https://continuum-bridge.vercel.app/"><img src="https://img.shields.io/badge/Read-documentation-27354d" alt="Read the documentation"></a>
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#how-the-bridge-works">How it works</a> ·
  <a href="#daily-use">Daily use</a> ·
  <a href="#compatibility">Compatibility</a>
</p>

## Quick start

You’ll need desktop Brave Stable, Python 3.9 or newer, and a coding agent. The prebuilt bundles require access to the GitHub repository. They include the native binary and browser extension, so you can set up without Rust or Cargo.

### 1. Install Continuum

Download the archive for your computer from [Releases](https://github.com/ersyncd/continuum/releases/tag/v0.1.0). Extract it, open a terminal **inside the extracted folder**, and run the matching command.

| Computer | Archive | Command |
| --- | --- | --- |
| Linux x64 · Bash, Zsh, or Fish | `linux-x86_64.tar.gz` | `./install.sh` |
| macOS · Apple silicon or Intel | `macos-arm64.tar.gz` or `macos-x86_64.tar.gz` | `./install.sh` |
| Windows x64 · PowerShell | `windows-x86_64.zip` | `.\install.ps1` |

The installer prints the exact Bridge folder to load. Keep that path handy. [Installation guide, checksum verification, and Windows fallback](docs/site/install.html).

### 2. Connect Brave and your coding agent

1. In Brave, open `brave://extensions`, enable **Developer mode**, choose **Load unpacked**, and select the folder printed by the installer. The installer registers the managed folder automatically.
2. Open **Continuum Bridge** from Brave’s Extensions menu. **Connected** confirms the extension can reach the local Continuum host.
3. If setup already linked your agent, open a new agent session. Otherwise, use the [setup guide for Codex, Grok Build, or OpenCode](docs/site/agents.html). Ask the agent to run Continuum’s `list_projects` tool. A successful empty result means MCP is working and there are no enabled contexts yet.

### 3. Share one conversation and verify the result

1. Open a saved ChatGPT, Gemini, or DeepSeek chat you can use for testing. Send a harmless message such as “For the Orbit demo, the welcome screen must say Hello, Orbit.”
2. Click **Start** in the Continuum bar above the message box. If the chat predates the extension install, refresh the tab first. Look for **Syncing**, then check that the chat is **On** under **Shared contexts**.
3. Ask your coding agent:

   > Use Continuum to find the chat I just shared. Search it for “welcome screen,” quote the requirement, and give me the conversation title and source message reference.

The test passes when the agent quotes **Hello, Orbit** and identifies the saved source. To check access control, switch the context **Off** and ask the agent to run a fresh lookup. That context should disappear from the tool’s results.

<p align="center">
  <img src="docs/media/bridge-chat-controls.png" width="620" alt="Continuum bar above the chat composer, with Syncing, Stop, and Chat settings">
</p>
<p align="center">
  <img src="docs/media/bridge-shared-contexts.png" width="350" alt="Continuum Bridge toolbar popup showing Connected and the Orbit demo context set to On">
</p>

*Actual Bridge controls captured in disposable Brave, using a local synthetic chat fixture.*

## How the bridge works

```mermaid
flowchart LR
    Chat["Selected browser chat"] <-->|"Rendered messages and approved summary requests"| Bridge["Continuum Bridge"]
    Bridge <-->|"Native Messaging"| Host["Continuum host"]
    Host <--> DB[("Local SQLite")]
    DB <-->|"Project-scoped reads and writes"| MCP["Continuum MCP server"]
    MCP <-->|"stdio"| Agent["Coding agent"]
```

When you start sharing a chat, Bridge creates a context using the chat title when available. The context is a local collection for the conversation, any separately requested chatbot summaries, and notes or handoffs saved by coding agents. You can rename it from the popup.

- **Capture is incremental.** While syncing, Bridge saves supported user messages and chatbot replies the page has rendered. New turns are added, unchanged turns are deduplicated, and changes retain versions when the message identity is reliable. Unloaded messages and hidden branches may be absent.
- **Discovery comes before reading.** The agent can first request title and description cards for enabled conversations, then search or read a bounded excerpt from the one it needs. It can also request a single size-bounded package with project notes, tasks, decisions, and relevant excerpts. Available provider and message identifiers travel with the evidence.
- **The database is local.** Bridge and MCP use the same SQLite database. Your coding agent may send excerpts it retrieves to its own model. Automatic chatbot summary submission has a separate per-chat permission.

## Daily use

| If you want to… | Do this | What happens |
| --- | --- | --- |
| 🔎 Recover a decision | Ask the agent to search the named context and cite the source. | Continuum returns relevant excerpts, so the agent can check the decision in its original conversation. |
| 📝 Ask the chatbot for a fresh summary | Enable **Allow coding agents** in **Chat settings**. Keep that chat open, syncing, and its message box empty. Select the tab for Gemini. Ask the agent to request a summary and check for the completed result. | Bridge submits a fixed summary request. The reply is stored separately from ordinary messages and appears in a collapsible summary in the chat. |
| ❓ Ask about a specific gap | Ask the agent to record the question in **Shared inbox**. | This records an open question locally. ChatGPT’s draft workflow lets you review and send it. |
| ↩️ Carry work into the next session | Ask the agent to save what changed, which tests ran, and what is still open as a handoff. | The handoff stays in the selected context and is available to the next agent. |

**Stop** pauses new capture and keeps existing data. **Off** blocks future MCP access to the saved context while keeping it on disk. It cannot recall data the agent has already retrieved. **Remove** is the separate confirmed deletion action.

<details>
<summary><strong>Example agent prompts</strong></summary>

- “Find the Orbit context. What did we decide about the welcome screen? Cite the original message. Flag anything that’s still uncertain.”
- “Get a context package for Orbit within 4,096 bytes. Focus on the welcome screen and tell me what was omitted.”
- “Save a handoff to Orbit with the files changed, tests actually run, and one next step. Read it back to verify that it was saved.”

</details>

## Compatibility

| Component | Available today |
| --- | --- |
| Installer bundles | Linux x64 (glibc 2.35+), macOS Apple silicon and Intel, Windows x64 |
| Desktop browser | Brave Stable via an unpacked extension |
| Browser chats | ChatGPT, Gemini, DeepSeek |
| Coding agent setup | Codex, Grok Build, OpenCode via MCP stdio |

The prerelease packages passed native installer checks on all four targets. Signed-in browser and agent tests have narrower coverage. See the [verification record](docs/PROJECT_STATE.md) for the tested versions, setups, and remaining checks.

## Support and development

- [Troubleshoot a missing connection](docs/site/troubleshooting.html)
- [Back up, restore, or move your database](docs/site/data.html)
- [Read the architecture](docs/ARCHITECTURE.md) and [integration test guide](docs/INTEGRATION_TEST.md)

<details>
<summary><strong>Build and install from source</strong></summary>

Install Rust, Cargo, a C toolchain for bundled SQLite, and Python 3.9 or later. From the repository root:

```sh
cargo build --release --locked
python3 scripts/install.py install
python3 scripts/install.py doctor
```

On Windows, use `py -3` in place of `python3`. Then load Bridge as described in [Quick start](#quick-start).

</details>
