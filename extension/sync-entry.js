(() => {
  if (globalThis.continuumSyncEntryInstalled) return;
  globalThis.continuumSyncEntryInstalled = true;

  const gemini = location.origin === "https://gemini.google.com";
  const deepseek = location.origin === "https://chat.deepseek.com";
  const isConversation = () => (deepseek ? /^\/a\/chat\/s\/[a-f0-9-]{36}\/?$/
    : gemini ? /^\/app(?:\/[a-f0-9]{16})?\/?$/ : /^\/c\/[A-Za-z0-9_-]{1,128}\/?$/)
    .test(location.pathname);
  const composerSelector = deepseek ? "textarea.ds-scroll-area"
    : gemini ? 'rich-textarea .ql-editor[role="textbox"][contenteditable="true"]'
    : 'main [data-chatgpt-composer] [contenteditable="true"]';

  // The worker or native launcher may not be ready when a restored tab starts.
  let pendingUrl;
  let reconcileTimer;
  async function notifyContinuum() {
    const url = location.href;
    if (!isConversation() || pendingUrl === url) return;
    pendingUrl = url;
    try {
      for (const delay of [0, 350, 1000, 2500, 5000]) {
        if (delay) await new Promise(resolve => setTimeout(resolve, delay));
        if (location.href !== url || pendingUrl !== url) return;
        try {
          const result = await chrome.runtime.sendMessage({ type: "continuum-start", url });
          if (result?.ok) return;
        } catch {
          if (!chrome.runtime.id) return;
        }
      }
    } finally {
      if (pendingUrl === url) pendingUrl = undefined;
    }
  }
  function reconcileControls() {
    if (reconcileTimer || pendingUrl === location.href ||
        !isConversation()) return;
    if (document.querySelector("[data-continuum-chat-controls]") ||
        !document.querySelector(composerSelector)) return;
    reconcileTimer = setTimeout(() => {
      reconcileTimer = undefined;
      if (!document.querySelector("[data-continuum-chat-controls]")) void notifyContinuum();
    }, 500);
  }
  function pollSummary() {
    // Poll open background tabs as well. Brave can throttle their timers.
    if (isConversation() && !(gemini && /^\/app\/?$/.test(location.pathname))) {
      chrome.runtime.sendMessage({ type: "continuum-summary-poll", url: location.href }).catch(() => {});
    }
  }
  setInterval(pollSummary, 8000);
  void notifyContinuum();
  // Providers can replace their composer after document_idle and after an SPA transition.
  new MutationObserver(reconcileControls).observe(document.documentElement, {
    childList: true, subtree: true, attributes: true,
    attributeFilter: ["data-chatgpt-composer", "contenteditable"],
  });
  window.navigation?.addEventListener("navigatesuccess", () => void notifyContinuum());
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      void notifyContinuum();
      pollSummary();
    }
  });
})();
