// Executed in the extension's isolated world. Only read rendered chat turns.
export function extractGemini(expectedLocation, action) {
  const route = /^\/app\/([a-f0-9]{16})\/?$/.exec(location.pathname);
  if ((expectedLocation && location.href !== expectedLocation) ||
      location.origin !== "https://gemini.google.com" || !route) {
    return { error: "Open a saved Gemini conversation at gemini.google.com/app/…." };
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
      const { capture } = extractGemini(expectedLocation);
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
      attributes: true, attributeFilter: ["aria-busy", "aria-label", "class", "data-mat-icon-name", "hidden", "href", "id", "data-test-id"] });
    globalThis.continuumSync = { url: expectedLocation, stop };
    schedule();
    return { started: true };
  }
  const visible = (node) => node?.getClientRects().length &&
    node.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  const histories = [...document.querySelectorAll("infinite-scroller.chat-history")].filter(visible);
  if (histories.length !== 1) return { error: "Gemini's rendered conversation is not available yet." };
  const history = histories[0];
  const stopControls = 'button[aria-label="Stop response" i], gem-icon-button.send-button mat-icon[data-mat-icon-name="stop_circle"]';
  if ([...document.querySelectorAll(stopControls)].some(visible) ||
      history.matches('[aria-busy="true"]') ||
      [...history.querySelectorAll('[aria-busy="true"]')].some(visible)) {
    return { error: "Gemini is still updating. Wait before starting sync." };
  }
  const messages = [];
  const seen = new Set();
  const encoder = new TextEncoder();
  let totalBytes = 0;
  let omitted = 0;
  for (const turn of history.querySelectorAll(":scope > .conversation-container")) {
    const query = turn.querySelector("user-query .query-text");
    const lines = [...(query?.querySelectorAll("p.query-text-line") ?? [])].filter(visible);
    const prompt = lines.map(line => line.innerText).join("\n").trim();
    const answer = turn.querySelector("model-response message-content .markdown-main-panel");
    const reply = visible(answer) ? answer.innerText.trim() : "";
    const turnId = /^[a-f0-9]{16}$/.test(turn.id) ? turn.id : null;
    const corroborated = turnId && answer?.closest("message-content")?.id === `message-content-id-r_${turnId}`;
    for (const [role, content, stableId] of [["user", prompt, turnId], ["assistant", reply, corroborated ? turnId : null]]) {
      if (!content) continue;
      const size = encoder.encode(content).length;
      if (size > 16 * 1024 || totalBytes + size > 140 * 1024 || messages.length >= 500) {
        omitted++;
        continue;
      }
      const source_id = stableId ? `${role}-${stableId}` : null;
      if (source_id && seen.has(source_id)) return { error: "Gemini repeated a turn ID." };
      if (source_id) seen.add(source_id);
      messages.push({ source_id, role, content });
      totalBytes += size;
    }
  }
  if (!messages.length) return { error: "No supported rendered Gemini messages were found." };
  // Gemini's tab title can be generic. Match the chat link by its exact route.
  const titles = new Set();
  for (const label of document.querySelectorAll('[data-test-id="conversation-title"], .conversation-title')) {
    const href = label.closest("a[href]")?.href;
    if (!href || !URL.canParse(href)) continue;
    const url = new URL(href);
    if (url.origin !== location.origin || url.pathname.replace(/\/$/, "") !== `/app/${route[1]}`) continue;
    const text = label.textContent.replace(/\s+/gu, " ").trim();
    if (text) titles.add(text);
  }
  const headerTitles = new Set([...document.querySelectorAll(
    'header .conversation-title, mat-toolbar .conversation-title, span[data-test-id="conversation-title"], ' +
    '[role="banner"] .conversation-title, [role="banner"] [data-test-id="conversation-title"]'
  )].filter(node => visible(node) && !node.closest("a[href], nav, aside, infinite-scroller"))
    .map(node => node.textContent.replace(/\s+/gu, " ").trim()).filter(Boolean));
  // Gemini can expose the saved chat name only in the browser tab.
  const tabTitle = /^(.+?)\s+[-–—]\s+(?:Google )?Gemini$/iu.exec(document.title.trim())?.[1]
    .replace(/\s+/gu, " ").trim();
  const title = headerTitles.size === 1 ? [...headerTitles][0]
    : titles.size === 1 ? [...titles][0] : tabTitle;
  return { capture: { provider: "gemini", source_id: route[1],
    title: title && [...title].slice(0, 60).join(""), partial: true, messages }, omitted };
}

export const geminiComposer = {
  selector: "rich-textarea",
  editor: '.ql-editor[role="textbox"][contenteditable="true"]',
};
