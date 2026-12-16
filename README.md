# Continuum

**Pick up a browser conversation in your coding agent.**

Share a chat with Continuum Bridge, then ask your coding agent for the decisions or details it needs. When the work is done, the agent can leave a handoff in the same local context.

[Set up Continuum](docs/site/install.html) · [Download v0.1.0](https://github.com/ersyncd/continuum/releases/tag/v0.1.0) · [Browse the documentation](https://continuum-bridge.vercel.app/)

## Try it with one chat

1. **Install the bundle for your device.** The private prerelease requires GitHub repository access. Bundles are available for Windows x64, Linux x64, and macOS on Apple silicon or Intel. The [installer guide](docs/site/install.html) covers prebuilt, source, and agent-assisted setup.
2. **Connect both ends.** Load the Bridge folder printed by the installer in desktop Brave. The Bridge toolbar should show **Local bridge · Connected**. Then [connect your coding agent](docs/site/agents.html) through MCP.
3. **Share a test conversation.** In ChatGPT, Gemini, or DeepSeek, send a harmless message such as `The test project is called Paper Lantern.` Select **Start** above the chat composer.
4. **Ask in a fresh agent session.** The agent should find the test context and answer *Paper Lantern* from its evidence.

   > Use Continuum to list my enabled contexts. Find the chat I just shared and tell me the project name, with its source.

## Control what gets shared

- **Start** syncs supported messages rendered in the selected chat. Unloaded messages and hidden branches may be missing.
- **Stop** pauses future updates. Switch a saved context **Off** in Bridge to block future MCP reads of it.
- **Automatic summaries** are opt-in per chat. Enabling them lets the agent request a summary prompt in that conversation. Your agent may send retrieved excerpts to its model.

Context lives in a local SQLite database. The [getting-started guide](docs/site/getting-started.html) walks through retrieval and handoffs. The [data guide](docs/site/data.html) covers backups, restore, export, and deletion.

## Compatibility

Bridge setup targets **desktop Brave Stable**. The [agent guide](docs/site/agents.html) covers **Codex, Grok Build, and OpenCode**. For the distinction between installer checks and signed-in browser testing, see the [verification record](docs/PROJECT_STATE.md).

[Troubleshooting](docs/site/troubleshooting.html) · [MCP reference](docs/site/reference.html) · [Architecture](docs/ARCHITECTURE.md) · [Development and integration checks](docs/INTEGRATION_TEST.md)
