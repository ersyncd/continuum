import { bindBridgeControls } from "./contexts.js";
import { conversationAt } from "./platforms.js";
import { insertChatDraft, mountChatControls, requestPrompt } from "./chat-controls.js";

const nativeRequest = payload => chrome.runtime.sendNativeMessage("local.continuum.phase1", payload);

function chatActions(tab, allowDraft) {
  const route = conversationAt(tab?.url);
  async function run(func, ...args) {
    const current = await chrome.tabs.get(tab.id);
    if (!current.active || current.url !== tab.url) throw new Error("Open Bridge again from the linked chat.");
    const [result] = await chrome.scripting.executeScript({
      target: { tabId: tab.id }, func, args: [tab.url, route.composer, ...args],
    });
    return result?.result;
  }
  async function refreshSource(request) {
    if (!route) return;
    const { source } = await request({ op: "source_status", provider: route.provider, source_id: route.sourceId });
    if (source) void run(mountChatControls, source).catch(() => {});
    return source;
  }
  return {
    refreshSource,
    name: route?.name,
    prepareDraft: allowDraft && route && route.provider !== "deepseek" ? async entry => {
      const result = await run(insertChatDraft, requestPrompt(entry));
      if (!result?.inserted) throw new Error(result?.error ?? "Could not prepare a draft.");
    } : undefined,
  };
}

async function bindPopup() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const button = document.querySelector("#open-panel");
  const error = document.querySelector("#panel-error");
  button.hidden = false;
  button.addEventListener("click", async () => {
    button.disabled = true;
    error.textContent = "";
    try {
      const result = await chrome.runtime.sendMessage({
        type: "continuum-open-panel", tabId: tab?.id, url: tab?.url,
      });
      if (!result?.ok) throw new Error(result?.error ?? "Could not open the full panel.");
      if (chrome.extension.getViews({ type: "popup" }).includes(window)) window.close();
    } catch (failure) {
      error.textContent = failure.message;
    } finally {
      button.disabled = false;
    }
  });
  bindBridgeControls(document, chrome.runtime.id, nativeRequest, chatActions(tab, true));
}

async function bindPanel() {
  if (window.top === window || !location.hash) return;
  const grant = await chrome.runtime.sendMessage({
    type: "continuum-panel-auth", key: location.hash.slice(1),
  });
  if (!grant?.ok) return;
  const response = await fetch(chrome.runtime.getURL("bridge.html"));
  if (!response.ok) return;
  const template = new DOMParser().parseFromString(await response.text(), "text/html");
  document.body.append(template.querySelector(".popup-shell"), template.querySelector("#remove-context"));
  document.documentElement.dataset.view = "panel";
  const parentOrigin = new URL(grant.url).origin;
  const close = document.querySelector("#close-panel");
  const dismiss = () => window.parent.postMessage("continuum-close-panel", parentOrigin);
  close.hidden = false;
  close.addEventListener("click", dismiss);
  document.addEventListener("keydown", event => {
    if (event.key !== "Escape" || document.querySelector("#remove-context").open) return;
    event.preventDefault();
    dismiss();
  });
  bindBridgeControls(document, chrome.runtime.id, nativeRequest, chatActions({ id: grant.tabId, url: grant.url }, false));
  close.focus();
  window.parent.postMessage("continuum-panel-ready", parentOrigin);
}

if (location.pathname === "/bridge-panel.html") void bindPanel().catch(() => {});
else void bindPopup();
