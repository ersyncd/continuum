// Executed on demand in the isolated world. Keep all dependencies inside the function.
export function extractChatGpt(expectedLocation, action) {
  if (expectedLocation && location.href !== expectedLocation) {
    return { error: "The selected ChatGPT page changed. Open the bridge again." };
  }
  const route = /^\/c\/([A-Za-z0-9_-]{1,128})\/?$/.exec(location.pathname);
  if (location.origin !== "https://chatgpt.com" || !route) {
    return { error: "Open a supported ChatGPT conversation at chatgpt.com/c/…." };
  }
  if (action === "stop-sync") {
    globalThis.continuumSync?.stop();
    return { stopped: true };
  }
  if (action === "start-sync") {
    if (globalThis.continuumSync?.url === expectedLocation) return { started: true };
    globalThis.continuumSync?.stop();
    let timer;
    let sent;
    let busy = false;
    let dirty = false;
    let stopped = false;
    const stop = () => {
      stopped = true;
      observer.disconnect();
      clearTimeout(timer);
      if (globalThis.continuumSync?.stop === stop) delete globalThis.continuumSync;
    };
    const flush = async () => {
      if (location.href !== expectedLocation) return stop();
      if (busy || stopped) return;
      dirty = false;
      const { capture } = extractChatGpt(expectedLocation);
      // Avoid saving intermediate streamed chunks as independent observations.
      if (!capture || capture.messages.some(({ response_state }) => response_state === "streaming")) return;
      const snapshot = JSON.stringify(capture);
      if (snapshot === sent) return;
      busy = true;
      try {
        const result = await chrome.runtime.sendMessage({ type: "continuum-sync", url: expectedLocation, capture });
        if (result?.ok) sent = snapshot;
        if (result?.stop) stop();
      } catch {
        // A later mutation can retry a transient worker or host failure.
      } finally {
        busy = false;
        if (dirty && !stopped) schedule();
      }
    };
    const schedule = () => {
      if (location.href !== expectedLocation) return stop();
      dirty = true;
      clearTimeout(timer);
      timer = setTimeout(flush, 1000);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(document.documentElement, { childList: true, characterData: true, subtree: true,
      attributes: true, attributeFilter: ["data-testid", "data-message-id",
        "data-chatgpt-selection-message-id", "data-chatgpt-search-message-ids"] });
    globalThis.continuumSync = { url: expectedLocation, stop };
    schedule();
    return { started: true };
  }
  const selector = "main [data-message-author-role]";
  const visible = (node) => node.getClientRects().length &&
    node.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  const validId = (value) => /^[A-Za-z0-9_-]{1,128}$/.test(value ?? "");
  const bodies = "main [data-virtualized-turn] [data-user-message-bubble], " +
    "main [data-virtualized-turn] [data-response-body]";
  const roleAttr = "data-message-author-role";
  const supported = (node) => ["user", "assistant"].includes(node?.getAttribute(roleAttr));
  const supportedAncestor = 'main [data-message-author-role="user"], main [data-message-author-role="assistant"]';
  const candidates = [...document.querySelectorAll(`${selector}, ${bodies}`)].filter(visible).map((node) => {
    if (node.parentElement.closest(supportedAncestor)) return { node };
    if (supported(node)) return {
      node,
      role: node.getAttribute(roleAttr),
      id: node.closest("[data-message-id]")?.getAttribute("data-message-id"),
    };
    if (!node.matches(bodies)) return { node };
    const role = node.hasAttribute("data-user-message-bubble") ? "user" : "assistant";
    const turn = node.closest("[data-virtualized-turn]");
    if (!turn?.querySelector(`[data-conversation-role="${role}"]`)) return { node };
    const searchIds = node.closest("[data-chatgpt-search-message-ids]")
      ?.getAttribute("data-chatgpt-search-message-ids").trim().split(/\s+/) ?? [];
    if (role === "user") return { node, role, id: searchIds.length === 1 ? searchIds[0] : null };
    const selectionAttr = "data-chatgpt-selection-message-id";
    const selectionIds = new Set([...node.querySelectorAll(`[${selectionAttr}]`)]
      .map((entry) => entry.getAttribute(selectionAttr)));
    const [id] = selectionIds;
    return { node, role, id: selectionIds.size === 1 && searchIds.includes(id) ? id : null };
  });
  const messages = [];
  // Only label the last turn when the page exposes a visible Stop control.
  // Its absence cannot establish that a response finished successfully.
  const latest = candidates.findLast(({ role }) => role);
  const streaming = latest?.role === "assistant" &&
    [...document.querySelectorAll('main button[data-testid="stop-button"]')].some(visible)
    ? latest.node : null;
  let budget = 0;
  let omitted = 0;
  const seen = new Set();
  const utf8 = new TextEncoder();
  for (const { node, role, id } of candidates) {
    if (role !== "user" && role !== "assistant") continue;
    const marker = node.querySelector?.("[data-continuum-summary-marker]")?.dataset.continuumSummaryMarker;
    // Verified summary turns are filtered by source ID in the sync worker.
    const content = [node.innerText.trim(), marker].filter(Boolean).join("\n");
    const bytes = utf8.encode(content).length;
    if (!bytes) continue;
    // Leave room for identifiers and JSON escaping inside the native frame.
    if (bytes > 16 * 1024 || budget + bytes > 140 * 1024 || messages.length >= 500) {
      omitted++;
      continue;
    }
    const source_id = validId(id) ? id : null;
    if (source_id && seen.has(source_id)) {
      return { error: "This page repeats a message ID. The capture cannot be resolved safely." };
    }
    if (source_id) seen.add(source_id);
    messages.push({ source_id, role, content,
      ...(node === streaming && { response_state: "streaming" }) });
    budget += bytes;
  }
  if (!messages.length) {
    return {
      retryable: true,
      error: "No supported visible messages were found. The page may be loading or use an unsupported layout.",
    };
  }
  const title = document.title?.replace(/[\s\u0000-\u001f\u007f-\u009f]+/gu, " ").trim();
  const pageTitle = title && !/^(ChatGPT|New chat|Just a moment\.{0,3})$/iu.test(title)
    ? [...title].slice(0, 60).join("")
    : undefined;
  return { capture: { provider: "chatgpt", source_id: route[1], title: pageTitle, partial: true, messages }, omitted };
}

export const chatgptComposer = {
  selector: "main [data-chatgpt-composer]",
  editor: '[contenteditable="true"]',
};
