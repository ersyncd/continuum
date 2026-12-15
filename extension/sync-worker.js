import { conversationAt } from "./platforms.js";
import { summaryPrompt, isSummaryPrompt, summaryPair, submitSummary, clearUnsentSummary, collapseSummaries } from "./summary.js";
import { mountChatControls, matchedReply } from "./chat-controls.js";
import { mountBridgePanel } from "./bridge-overlay.js";

const panelGrants = new Map();
const panelUrl = chrome.runtime.getURL("bridge-panel.html");

chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (sender.id !== chrome.runtime.id) return false;
  if (message?.type === "continuum-panel-auth") {
    // Only the iframe created for this tab and navigation may load local data.
    const grant = panelGrants.get(message.key);
    if (!grant || sender.url?.split("#")[0] !== panelUrl || !(sender.frameId > 0) ||
        sender.tab?.id !== grant.tabId || sender.tab.url !== grant.url) {
      respond({ ok: false });
      return false;
    }
    panelGrants.delete(message.key);
    respond({ ok: true, ...grant });
    return false;
  }
  if (message?.type !== "continuum-open-panel" || sender.url !== chrome.runtime.getURL("bridge.html")) return false;
  void (async () => {
    if (!Number.isInteger(message.tabId) || !conversationAt(message.url, true)) {
      respond({ ok: false, error: "Open a supported chat to use the full panel." });
      return;
    }
    const key = crypto.randomUUID();
    let timeout;
    try {
      const tab = await chrome.tabs.get(message.tabId);
      if (!tab.active || tab.url !== message.url) {
        respond({ ok: false, error: "The active chat changed. Reopen Bridge and try again." });
        return;
      }
      panelGrants.set(key, { tabId: tab.id, url: tab.url });
      const injected = chrome.scripting.executeScript({
        target: { tabId: tab.id }, func: mountBridgePanel,
        args: [tab.url, panelUrl + "#" + key, chrome.runtime.getURL("").slice(0, -1)],
      });
      const [result] = await Promise.race([
        injected,
        new Promise(resolve => { timeout = setTimeout(() => resolve([]), 5000); }),
      ]);
      respond(result?.result ? { ok: true } : { ok: false, error: "The full panel did not load. Refresh this chat and try again." });
    } catch {
      respond({ ok: false, error: "Could not open the full panel. Check site access for Continuum Bridge." });
    } finally {
      clearTimeout(timeout);
      panelGrants.delete(key);
    }
  })();
  return true;
});

// Restored Brave tabs can finish loading without running the manifest entry.
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (change.status !== "complete" ||
      !conversationAt(tab.url, true)) return;
  void chrome.scripting.executeScript({ target: { tabId }, files: ["sync-entry.js"] }).catch(() => {});
});

// Accept captures only from our isolated top-frame script on the matching conversation.
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  if (!["continuum-sync", "continuum-start", "continuum-chat-toggle", "continuum-summary-access", "continuum-summary-poll", "continuum-summary-close", "continuum-summary-preflight"].includes(message?.type)) return false;
  const capture = message.capture;
  const route = conversationAt(message.url ?? sender.url, true);
  if (sender.id !== chrome.runtime.id || !sender.tab?.id || sender.frameId !== 0 ||
      sender.origin !== route?.origin || !sender.documentId ||
      !route || (!route.sourceId && message.type !== "continuum-start") || (message.type === "continuum-sync" &&
        (capture?.provider !== route.provider || capture.source_id !== route.sourceId))) {
    respond({ ok: false, stop: true });
    return false;
  }
  void (async () => {
    try {
      const expectedUrl = message.url ?? sender.url;
      // sender.url can describe the initial document on client-side navigation.
      const tab = await chrome.tabs.get(sender.tab.id);
      if (tab.url !== expectedUrl) return respond({ ok: false, stop: true, error: "The chat changed." });
      const run = async (func, ...args) => {
        const [result] = await chrome.scripting.executeScript({
          target: { tabId: sender.tab.id, documentIds: [sender.documentId] },
          func,
          args: [expectedUrl, ...args],
        });
        return result?.result;
      };
      if (!route.sourceId) {
        await run(mountChatControls, route.composer, null);
        return respond({ ok: true });
      }
      if (!route.summaries && message.type.startsWith("continuum-summary-")) return respond({ ok: false });
      const summaryRequest = (op, fields = {}) => chrome.runtime.sendNativeMessage(
        "local.continuum.phase1", { op, provider: route.provider, source_id: route.sourceId, ...fields },
      );
      if (message.type === "continuum-summary-preflight") {
        const state = await summaryRequest("summary_state");
        if (!state?.ok) return respond({ ok: false });
        await run(collapseSummaries, state.entries.filter(entry => entry.summary !== null));
        return respond({ ok: true });
      }
      const status = await chrome.runtime.sendNativeMessage("local.continuum.phase1", {
        op: "source_status", provider: route.provider, source_id: route.sourceId,
      }).catch(() => null);
      if (!status?.ok) {
        if (message.type === "continuum-start") await run(mountChatControls, route.composer, null, true);
        return respond({ ok: false, error: status?.error ?? "Continuum host unavailable." });
      }
      if (message.type === "continuum-summary-access") {
        if (!status.source || typeof message.enabled !== "boolean") return respond({ ok: false });
        return respond(await summaryRequest("summary_access", { enabled: message.enabled }));
      }
      if (message.type === "continuum-summary-close") {
        if (!status.source?.enabled || !Number.isSafeInteger(message.id)) return respond({ ok: false });
        return respond(await summaryRequest("summary_close", { id: message.id }));
      }
      const deepseek = route.provider === "deepseek";
      if (message.type === "continuum-summary-poll") {
        if (!status.source?.enabled) return respond({ ok: true });
        const state = await summaryRequest("summary_state");
        if (!state?.ok) return respond({ ok: false });
        await run(collapseSummaries, state.entries.filter(entry => entry.summary !== null));
        let entry = state.entries.find(entry => entry.closed_at_ms == null && entry.summary === null);
        if (status.source.sync_enabled && state.enabled && entry?.claimed_at_ms === null &&
            await run(submitSummary, null)) {
          const { capture: visible } = await run(route.extract);
          if (visible?.messages.some(message => deepseek || message.source_id) &&
              !visible.messages.some(message => message.response_state === "streaming")) {
            const claimed = await summaryRequest("summary_claim", { id: entry.id });
            if (claimed?.ok) {
              entry = claimed.entry;
              const prompt = summaryPrompt(entry.marker);
              const deadline = entry.claimed_at_ms + 15000;
              let clicked = await run(submitSummary, prompt, false, deadline);
              if (clicked === false) {
                // This invocation returned before clicking. Reuse only our exact draft, or an empty editor.
                clicked = await run(submitSummary, prompt, true, deadline);
              }
              if (clicked === false) await run(clearUnsentSummary, prompt).catch(() => {});
              if (typeof clicked === "boolean") {
                const result = await summaryRequest("summary_progress", {
                  id: entry.id, progress: clicked ? "clicked" : "failed",
                });
                if (result?.ok) entry = result.entry;
              }
            }
          }
        }
        await run((url, request) => {
          const controls = globalThis.continuumChatControls;
          if (controls?.url === url && location.href === url) controls.setRequest(request);
        }, entry ? { id: entry.id, status: entry.status, claimed_at_ms: entry.claimed_at_ms } : null);
        return respond({ ok: true, enabled: state.enabled });
      }
      if (message.type === "continuum-chat-toggle") {
        if (typeof message.sync_enabled !== "boolean") return respond({ ok: false });
        let result;
        if (status.source) {
          result = await chrome.runtime.sendNativeMessage("local.continuum.phase1", {
            op: "source_pause", provider: route.provider, source_id: route.sourceId, sync_enabled: message.sync_enabled,
          });
        } else if (message.sync_enabled) {
          const initial = await run(route.extract);
          if (!initial?.capture) return respond({ ok: false, error: initial?.error });
          if (initial.capture.messages.some(({ response_state }) => response_state === "streaming")) {
            return respond({ ok: false, error: "Wait for the response to finish, then start." });
          }
          result = await chrome.runtime.sendNativeMessage("local.continuum.phase1", {
            op: "source_link", capture: { ...initial.capture, project_id: "" },
          });
        }
        if (!result?.ok) return respond({ ok: false, error: result?.error });
        // Persistence already succeeded even if the tab navigated before reinjection.
        respond({ ok: true, source: result.source });
        await run(route.extract, message.sync_enabled ? "start-sync" : "stop-sync").catch(() => {});
        return;
      }
      if (message.type === "continuum-start") {
        const state = route.summaries && status.source ? await summaryRequest("summary_state") : null;
        await run(mountChatControls, route.composer, status.source, false, Boolean(state?.enabled));
        if (status.source?.enabled && status.source?.sync_enabled) {
          await run(route.extract, "start-sync");
        }
        return respond({ ok: true, enabled: Boolean(state?.enabled) });
      }
      if (!status.source?.enabled || !status.source?.sync_enabled) {
        return respond({ ok: false, stop: true });
      }
      if (route.summaries) {
        const state = await summaryRequest("summary_state");
        if (!state?.ok) return respond({ ok: false });
        const completed = state.entries.filter(entry => entry.summary !== null);
        for (const entry of state.entries) {
          if (entry.claimed_at_ms === null || entry.summary !== null) continue;
          const pair = summaryPair(capture.messages, entry, deepseek);
          if (entry.closed_at_ms != null) {
            if (pair) {
              capture.messages = capture.messages.filter(message =>
                (!message.source_id || (message.source_id !== pair.prompt && message.source_id !== pair.reply)) &&
                !isSummaryPrompt(message, entry) &&
                !(message.role === "assistant" && message.content.endsWith("\n" + entry.marker)));
            } else {
              capture.messages = capture.messages.filter(message => !isSummaryPrompt(message, entry));
            }
          } else if (pair) {
            const result = await summaryRequest("summary_complete", { id: entry.id, ...pair });
            if (!result?.ok) return respond({ ok: false });
            completed.push(result.entry);
          } else {
            const index = capture.messages.findIndex(message => isSummaryPrompt(message, entry));
            if (index >= 0) await summaryRequest("summary_progress", { id: entry.id, progress: "observed" });
            // A marked tail can still be waiting for its reply. Keep the page visible.
            if (index >= 0 && deepseek) capture.messages.splice(index, capture.messages[index + 1]?.role === "assistant" ? 2 : 1);
            else if (index >= 0 && index === capture.messages.length - 1) capture.messages.splice(index, 1);
          }
        }
        const ids = new Set(completed.flatMap(entry => [entry.prompt_source_id, entry.reply_source_id]));
        capture.messages = deepseek ? capture.messages.filter((message, index, messages) =>
          !completed.some(entry => isSummaryPrompt(message, entry) ||
            (message.role === "assistant" && messages[index - 1] && isSummaryPrompt(messages[index - 1], entry) &&
              message.content.endsWith("\n" + entry.marker)))) :
          capture.messages.filter(message => !ids.has(message.source_id));
        await run(collapseSummaries, completed);
        if (!capture.messages.length) return respond({ ok: true });
      }
      const result = await chrome.runtime.sendNativeMessage("local.continuum.phase1", {
        op: "source_sync", capture: { ...capture, project_id: "" },
      });
      if (!result?.ok) return respond({ ok: false });
      const project_id = status.source.project_id;
      // Avoid querying requests on ordinary captures.
      if (capture.messages.some(({ role, content }) =>
        role === "user" && /^Continuum request [0-9]+\s/.test(content))) {
        const pending = await chrome.runtime.sendNativeMessage("local.continuum.phase1", {
          op: "context_requests", project_id,
        });
        if (!pending?.ok) return respond({ ok: false });
        for (const entry of pending.requests) {
          if (entry.requested_by !== "agent" || entry.answer !== null) continue;
          const answer = matchedReply(capture.messages, entry);
          if (answer) await chrome.runtime.sendNativeMessage("local.continuum.phase1", {
            op: "context_answer", project_id, request_id: entry.id, answer,
          });
        }
      }
      respond({ ok: true });
    } catch {
      respond({ ok: false, error: "Could not reach Continuum. Check the native host in Bridge." });
    }
  })();
  return true;
});

chrome.runtime.onInstalled.addListener(() => {
  void chrome.scripting.getRegisteredContentScripts({ ids: ["continuum-linked-chats"] })
    .then((scripts) => scripts.length && chrome.scripting.unregisterContentScripts({
      ids: ["continuum-linked-chats"],
    })).catch(() => {});
});
