// Executed in the extension's isolated world. Only read rendered chat turns.
export function extractDeepseek(expectedLocation, action) {
  const route = /^\/a\/chat\/s\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\/?$/.exec(location.pathname);
  if ((expectedLocation && location.href !== expectedLocation) ||
      location.origin !== "https://chat.deepseek.com" || !route) {
    return { error: "Open a saved DeepSeek conversation." };
  }
  if (action === "stop-sync") {
    globalThis.continuumSync?.stop();
    return { stopped: true };
  }
  if (action === "start-sync") {
    if (globalThis.continuumSync?.url === expectedLocation) return { started: true };
    globalThis.continuumSync?.stop();
    let timer, sent;
    let busy = false;
    let stopped = false;
    const stop = () => {
      stopped = true;
      observer.disconnect();
      clearTimeout(timer);
      if (globalThis.continuumSync?.stop === stop) delete globalThis.continuumSync;
    };
    const schedule = () => {
      if (location.href !== expectedLocation) return stop();
      clearTimeout(timer);
      timer = setTimeout(flush, 1000);
    };
    async function flush() {
      if (location.href !== expectedLocation) return stop();
      if (busy) return schedule();
      if (stopped) return;
      const { capture } = extractDeepseek(expectedLocation);
      if (!capture) return;
      const snapshot = JSON.stringify(capture);
      if (snapshot === sent) return;
      busy = true;
      try {
        const result = await chrome.runtime.sendMessage({ type: "continuum-sync", url: expectedLocation, capture });
        if (result?.ok) sent = snapshot;
        if (result?.stop) stop();
      } catch {
        // A later mutation can retry a transient failure.
      } finally {
        busy = false;
      }
    }
    const observer = new MutationObserver(schedule);
    observer.observe(document.documentElement, { childList: true, characterData: true, subtree: true,
      attributes: true, attributeFilter: ["aria-busy", "class", "hidden", "data-virtual-list-item-key"] });
    globalThis.continuumSync = { url: expectedLocation, stop };
    schedule();
    return { started: true };
  }
  const visible = node => node?.getClientRects().length &&
    node.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  const messages = [];
  const encoder = new TextEncoder();
  let totalBytes = 0;
  let omitted = 0;
  for (const turn of document.querySelectorAll(".ds-virtual-list-visible-items > [data-virtual-list-item-key]")) {
    if (!visible(turn)) continue;
    const answers = turn.querySelectorAll(".ds-message .ds-assistant-message-main-content");
    const prompts = turn.querySelectorAll(".ds-message .ds-collapsible-text");
    if (answers.length + prompts.length !== 1) continue;
    const node = answers[0] ?? prompts[0];
    if (!visible(node)) continue;
    const role = answers.length ? "assistant" : "user";
    const content = node.innerText.trim();
    if (!content) continue;
    const size = encoder.encode(content).length;
    if (size > 16 * 1024 || totalBytes + size > 140 * 1024 || messages.length >= 500) {
      omitted++;
      continue;
    }
    // Virtual list keys identify rendered rows. Their stability across revisions is unknown.
    messages.push({ source_id: null, role, content });
    totalBytes += size;
  }
  const composer = document.querySelector("._77cefa5");
  const tail = messages.at(-1);
  if (tail?.role === "assistant" && composer?.querySelector("textarea.ds-scroll-area") &&
      !composer.querySelector('[role="button"]._52c986b path[d^="M8.3125 0.980206"]')) {
    tail.response_state = "streaming";
  }
  if (!messages.length) return { error: "No supported rendered DeepSeek messages were found." };
  const title = document.title.replace(/\s+[-–—]\s+DeepSeek$/iu, "").trim();
  return { capture: { provider: "deepseek", source_id: route[1],
    title: title && !/^DeepSeek$/iu.test(title) ? [...title].slice(0, 60).join("") : undefined,
    partial: true, messages }, omitted };
}

// DeepSeek's painted composer is the rounded flex box around the live textarea.
export const deepseekComposer = {
  selector: "._77cefa5",
  editor: "textarea.ds-scroll-area",
};
