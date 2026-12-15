// Executed in the top frame only after the user reviews the selected context.
export function insertChatDraft(expectedLocation, composer, text) {
  const gemini = location.origin === "https://gemini.google.com" && /^\/app\/[a-f0-9]{16}\/?$/.test(location.pathname);
  const chatgpt = location.origin === "https://chatgpt.com" && /^\/c\/[A-Za-z0-9_-]{1,128}\/?$/.test(location.pathname);
  if (location.href !== expectedLocation || (!gemini && !chatgpt)) {
    return { error: "The selected conversation changed. Open the Bridge again." };
  }
  const editors = [...document.querySelectorAll(`${composer.selector} ${composer.editor}`)]
    .filter((node) => node.getClientRects().length &&
      node.checkVisibility({ visibilityProperty: true, opacityProperty: true }));
  if (editors.length !== 1) return { error: "A single supported composer was not found." };
  const [editor] = editors;
  if (editor.innerText.trim() || editor.querySelector("img, video, [contenteditable=false]")) {
    return { error: "The composer already contains a draft. Use an empty composer." };
  }
  editor.focus();
  const selection = window.getSelection();
  if (!selection || document.activeElement !== editor) {
    return { error: "Could not focus the composer." };
  }
  selection.collapse(editor, 0);
  return document.execCommand("insertText", false, text) && editor.innerText.trim()
    ? { inserted: true }
    : { error: "The composer did not accept the selected context." };
}

// Correlate only the exact draft and its adjacent reply in the same synced chat.
// The model echoes an explicit completion marker as the final line.
export function requestPrompt({ id, question }) {
  return `Continuum request ${id}\n\n${question}\n\nAnswer concisely (at most 800 characters). End with this exact line:\nContinuum reply ${id}`;
}

export function matchedReply(messages, request) {
  // Editable paragraphs and rendered message blocks can encode line breaks differently.
  const normalize = (text) => text.trim().replace(/\s+/g, " ");
  const prompt = normalize(requestPrompt(request));
  const matches = messages.flatMap((message, index) =>
    message.role === "user" && normalize(message.content) === prompt ? [index] : []);
  if (matches.length !== 1) return null;
  const reply = messages[matches[0] + 1];
  if (reply?.role !== "assistant" || reply.response_state === "streaming") return null;
  const footer = `\nContinuum reply ${request.id}`;
  if (!reply.content.endsWith(footer)) return null;
  const answer = reply.content.slice(0, -footer.length).trim();
  return answer && new TextEncoder().encode(answer).length <= 4096 ? answer : null;
}

// Runs in the extension's isolated top-frame world.
export function mountChatControls(expectedLocation, composer, source, disconnected = false, summaryEnabled) {
  const gemini = location.origin === "https://gemini.google.com" && /^\/app(?:\/[a-f0-9]{16})?\/?$/.test(location.pathname);
  const chatgpt = location.origin === "https://chatgpt.com" && /^\/c\/[A-Za-z0-9_-]{1,128}\/?$/.test(location.pathname);
  const deepseek = location.origin === "https://chat.deepseek.com" &&
    /^\/a\/chat\/s\/[a-f0-9-]{36}\/?$/.test(location.pathname);
  if (location.href !== expectedLocation || (!gemini && !chatgpt && !deepseek)) return;
  const awaitingConversation = gemini && /^\/app\/?$/.test(location.pathname);
  const { selector: composerSelector, editor: editorSelector } = composer;

  const existing = globalThis.continuumChatControls;
  if (existing?.url === expectedLocation) {
    existing.update(source, disconnected);
    if (summaryEnabled !== undefined) existing.setSummary(summaryEnabled);
    existing.place();
    return;
  }
  existing?.remove();

  const host = document.createElement("div");
  host.dataset.continuumChatControls = "";
  if (gemini) host.dataset.continuumGemini = "";
  const root = host.attachShadow({ mode: "open" });
  root.innerHTML = `
    <style>
      :host { display:block; position:relative; z-index:1; pointer-events:auto; font:inherit; color:inherit;
        margin-left:var(--continuum-inset-left, 0px); margin-right:var(--continuum-inset-right, 0px); }
      section { background:var(--continuum-surface, var(--composer-surface, Canvas));
        color:var(--continuum-ink, inherit); font:12px/1.4 system-ui, sans-serif; text-align:start;
        border-radius:var(--continuum-top-left, 20px) var(--continuum-top-right, 20px) 0 0;
        padding:8px 12px; box-shadow:inset 0 -1px color-mix(in srgb, currentColor 12%, transparent); }
      :host([data-continuum-gemini]) { width:var(--continuum-gemini-width, auto); margin-inline:auto; }
      :host([data-continuum-gemini]) section {
        padding-block-start:12px;
        padding-left:max(16px, calc(var(--continuum-top-left, 20px) / 2 + 4px));
        padding-right:max(16px, calc(var(--continuum-top-right, 20px) / 2 + 4px));
      }
      header { display:flex; gap:8px; align-items:center; }
      .chat-identity { display:flex; align-items:center; flex-wrap:wrap; gap:4px 7px; min-width:0; }
      .chat-brand { display:inline-flex; align-items:center; gap:6px; font-weight:700; }
      small { opacity:.75; }
      .chat-status { display:inline-flex; align-items:center; gap:5px; padding:2px 7px;
        border-radius:999px; opacity:1; font-size:10px; font-weight:650; line-height:1.4;
        color:#303743; background:#e4e8ee; }
      .chat-status::before { content:""; width:5px; height:5px; flex:none;
        border-radius:50%; background:currentColor; }
      .chat-status[data-state="syncing"] { color:#075238; background:#c9f0de; }
      .chat-status[data-state="paused"] { color:#714300; background:#ffe6ad; }
      .chat-status[data-state="access-off"] { color:#503083; background:#eaddff; }
      .chat-status[data-state="unavailable"] { color:#8a2030; background:#ffdce1; }
      .chat-status[data-state="unsaved"] { color:#174d84; background:#d9eaff; }
      button { display:inline-flex; align-items:center; gap:5px; flex:none; margin-inline-start:auto;
        border:0; min-height:26px; padding:4px 10px; border-radius:999px; color:#fff;
        background:#08724d; font:inherit; font-weight:650; cursor:pointer; }
      .chat-brand svg { display:block; width:16px; height:16px; flex:none; }
      button svg { display:block; width:13px; height:13px; fill:none; stroke:currentColor; stroke-width:1.8;
        stroke-linecap:round; stroke-linejoin:round; }
      [hidden], .agent-access[hidden] { display:none; }
      button[data-active="true"] { background:#ad2439; }
      button:hover:not(:disabled) { box-shadow:inset 0 0 0 1px #ffffff80; }
      button:focus-visible, summary:focus-visible { outline:2px solid Highlight; outline-offset:2px; }
      button:disabled { opacity:.55; cursor:default; }
      details { margin-block-start:4px; }
      summary { display:flex; align-items:center; gap:6px; width:fit-content; padding-block:2px;
        list-style:none; cursor:pointer; font-size:11px; }
      summary::-webkit-details-marker { display:none; }
      summary::before { content:""; width:5px; height:5px; margin-inline:2px;
        border-block-start:1.5px solid currentColor; border-inline-end:1.5px solid currentColor; transform:rotate(45deg); }
      details[open] > summary::before { transform:rotate(135deg); }
      summary:hover { text-decoration:underline; text-underline-offset:2px; }
      .agent-access { display:flex; gap:10px; align-items:center; justify-content:space-between;
        padding:8px 0 4px; cursor:pointer; }
      .agent-access strong, .agent-access small { display:block; }
      .agent-access small { margin-top:2px; }
      .agent-switch { appearance:none; position:relative; flex:none; width:34px; height:20px;
        margin:0; border:1px solid color-mix(in srgb, currentColor 45%, transparent);
        border-radius:999px; background:#50545c; cursor:pointer; }
      .agent-switch::before { content:""; display:block; position:absolute; inset-block-start:2px;
        inset-inline-start:2px; width:14px; height:14px; border-radius:50%; background:#fff; }
      .agent-switch:checked { background:#214eb6; }
      .agent-switch:checked::before { inset-inline-start:16px; }
      .agent-switch:focus-visible { outline:2px solid Highlight; outline-offset:2px; }
      .agent-switch:disabled { opacity:.55; cursor:default; }
      @media (forced-colors: active) {
        .agent-switch::before { background:ButtonText; }
      }
      p { margin:4px 0 0; }
      .request-status { margin:8px 0 0; display:flex; align-items:center; gap:8px; }
      .request-status[hidden], .request-status button[hidden] { display:none; }
      .request-status small { display:inline-flex; align-items:center; gap:5px; opacity:1; }
      .request-status small::before { content:""; width:5px; height:5px; flex:none; border-radius:50%; }
      .request-status [data-tone="warning"]::before { background:#c47a23; }
      .request-status [data-tone="progress"]::before { background:#2a9e76; }
      .request-status button { background:transparent; color:inherit; border:1px solid currentColor; border-radius:8px; }
      p:empty { display:none; }
      @media (prefers-reduced-motion: no-preference) {
        button { transition:box-shadow 140ms ease, transform 140ms ease; }
        button:active:not(:disabled) { transform:translateY(1px); }
        summary::before { transition:transform 140ms ease; }
        .agent-switch { transition:background-color 140ms ease; }
      }
    </style>
    <section aria-label="Continuum chat controls">
      <header><div class="chat-identity"><strong class="chat-brand">
        <svg viewBox="0 0 64 64" aria-hidden="true">
          <rect width="64" height="64" rx="16" fill="#3f49ad"/>
          <g fill="none" stroke-linecap="round" stroke-linejoin="round" stroke-width="4.5">
            <path stroke="#fff" d="M14 23h8c8 0 10 18 20 18h8"/>
            <path stroke="#c7cdff" d="M14 41h8c3 0 5-2 7-5m6-8c2-3 4-5 7-5h8"/>
          </g>
        </svg>Continuum</strong><small class="chat-status" role="status"></small></div><button type="button">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path data-start d="M8 5.5 19 12 8 18.5z"/>
          <rect data-stop x="6" y="6" width="12" height="12" rx="2" hidden/></svg><span></span>
      </button></header>
      <details><summary>Chat settings</summary><p></p>
        <label class="agent-access"><span><strong id="agent-access-label">Allow coding agents</strong>
          <small id="agent-access-description">Lets agents request summaries and sends those requests automatically in this chat.</small>
        </span><input class="agent-switch" type="checkbox" role="switch"
          aria-labelledby="agent-access-label" aria-describedby="agent-access-description"></label>
        <div class="request-status" hidden><small role="status"></small>
          <button type="button">Close request</button></div>
      </details>
      <p role="alert"></p>
    </section>`;
  const button = root.querySelector("button");
  const status = root.querySelector('[role="status"]');
  const hint = root.querySelector("details p");
  const error = root.querySelector('[role="alert"]');
  const requestRow = root.querySelector(".request-status");
  const closeRequest = requestRow.querySelector("button");
  let openRequest;
  const setRequest = (request) => {
    openRequest = request;
    const labels = {
      queued: "Summary queued", dispatching: "Sending summary request",
      awaiting_confirmation: "Checking delivery", awaiting_reply: "Waiting for summary",
      delivery_uncertain: "Delivery uncertain", dispatch_failed: "Summary could not be sent",
    };
    requestRow.hidden = !labels[request?.status];
    const label = requestRow.querySelector("small");
    label.textContent = labels[request?.status] ?? "";
    const warning = ["delivery_uncertain", "dispatch_failed"].includes(request?.status);
    label.dataset.tone = warning ? "warning" : "progress";
    closeRequest.hidden = !(warning || request?.status === "queued" ||
      (request?.claimed_at_ms != null && Date.now() - request.claimed_at_ms >= 60000));
  };
  closeRequest.addEventListener("click", async (event) => {
    if (!event.isTrusted || !openRequest || location.href !== expectedLocation) return;
    const id = openRequest.id;
    if (!window.confirm("Close this request? A prompt already sent cannot be recalled.")) return;
    closeRequest.disabled = true;
    try {
      const result = await chrome.runtime.sendMessage({ type: "continuum-summary-close", url: expectedLocation, id });
      if (!result?.ok) throw new Error(result?.error ?? "Could not close the request.");
      if (openRequest?.id === id) setRequest(null);
    } catch (failure) {
      error.textContent = failure.message;
    } finally {
      closeRequest.disabled = false;
    }
  });
  const summaryAccess = root.querySelector('input[type="checkbox"]');
  const setSummary = (enabled) => { summaryAccess.checked = enabled; };
  summaryAccess.addEventListener("change", async (event) => {
    if (!event.isTrusted || location.href !== expectedLocation) return;
    const enabled = summaryAccess.checked;
    summaryAccess.disabled = true;
    try {
      const result = await chrome.runtime.sendMessage({
        type: "continuum-summary-access", url: expectedLocation, enabled,
      });
      if (!result?.ok) throw new Error(result?.error ?? "Could not change summary access.");
      chrome.runtime.sendMessage({ type: "continuum-summary-poll", url: expectedLocation }).catch(() => {});
    } catch (failure) {
      setSummary(!enabled);
      error.textContent = failure.message;
    } finally {
      summaryAccess.disabled = !current;
    }
  });
  setSummary(Boolean(summaryEnabled));
  let current;
  let busy = false;
  function update(next, offline = disconnected) {
    current = next;
    summaryAccess.disabled = !current;
    disconnected = offline;
    const active = Boolean(current?.enabled && current?.sync_enabled);
    button.dataset.active = String(active);
    button.querySelector("span").textContent = active ? "Stop" : "Start";
    button.querySelector("[data-start]").toggleAttribute("hidden", active);
    button.querySelector("[data-stop]").toggleAttribute("hidden", !active);
    button.disabled = awaitingConversation || busy || disconnected || current?.enabled === false;
    const [state, label] = awaitingConversation ? ["unsaved", "Open a saved chat"] :
      disconnected ? ["unavailable", "Host unavailable"] : active ? ["syncing", "Syncing"] :
      current?.enabled === false ? ["access-off", "Agent access off"] :
      current ? ["paused", "Paused"] : ["unshared", "Not shared"];
    status.dataset.state = state;
    status.textContent = label;
    hint.textContent = awaitingConversation ? "Gemini assigns a stable ID after the chat is saved." : current?.enabled === false ? "Turn agent access on in the Bridge." :
      deepseek ? "DeepSeek sync saves rendered messages only." :
      active ? "Stop pauses this chat. Saved context stays available to agents." :
      "Start saves supported visible messages from this chat and syncs updates.";
  }
  button.addEventListener("click", async (event) => {
    if (!event.isTrusted || busy || disconnected || location.href !== expectedLocation) return;
    const syncEnabled = !(current?.enabled && current?.sync_enabled);
    busy = true;
    error.textContent = "";
    update(current);
    try {
      const result = await chrome.runtime.sendMessage({ type: "continuum-chat-toggle",
        url: expectedLocation, sync_enabled: syncEnabled });
      if (!result?.ok) throw new Error(result?.error ?? "Could not reach Continuum.");
      update(result.source);
    } catch (failure) {
      error.textContent = /extension context invalidated/i.test(failure.message)
        ? "Refresh this tab to reconnect to the updated Bridge." : failure.message;
    } finally {
      busy = false;
      update(current);
    }
  });

  const joined = new CSSStyleSheet();
  joined.replaceSync(`[data-continuum-composer-surface] {
    border-top-left-radius: 0 !important;
    border-top-right-radius: 0 !important;
  }`);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, joined];
  let surfaceNode;
  function joinSurface(next) {
    if (surfaceNode === next) return;
    surfaceNode?.removeAttribute("data-continuum-composer-surface");
    surfaceNode = next;
    surfaceNode?.setAttribute("data-continuum-composer-surface", "");
  }
  function place() {
    if (location.href !== expectedLocation) return remove();
    const composers = [...document.querySelectorAll(composerSelector)]
      .filter((node) => node.querySelector(editorSelector) && node.getClientRects().length);
    if (composers.length === 1) {
      const [composer] = composers;
      const editor = composer.querySelector(editorSelector);
      let shell = composer;
      for (let node = editor.parentElement; node && composer.contains(node); node = node.parentElement) {
        const candidate = getComputedStyle(node);
        if (candidate.backgroundColor !== "rgba(0, 0, 0, 0)" &&
            (candidate.borderBottomLeftRadius !== "0px" || candidate.borderBottomRightRadius !== "0px")) {
          shell = node;
        }
      }
      if (gemini) {
        for (let node = composer.parentElement; node && !node.matches("main, body"); node = node.parentElement) {
          const style = getComputedStyle(node);
          if (style.backgroundColor !== "rgba(0, 0, 0, 0)" &&
              (parseFloat(style.borderBottomLeftRadius) || parseFloat(style.borderBottomRightRadius))) {
            shell = node;
            break;
          }
        }
      }
      const anchor = gemini && shell.contains(composer) ? shell : composer;
      const surface = getComputedStyle(shell);
      joinSurface(shell);
      if (host.nextElementSibling !== anchor) anchor.before(host);
      const section = root.querySelector("section");
      const setStyle = (node, property, value) => {
        if (node.style.getPropertyValue(property) !== value) node.style.setProperty(property, value);
      };
      setStyle(section, "--continuum-surface", surface.backgroundColor === "rgba(0, 0, 0, 0)" ? "" : surface.backgroundColor);
      setStyle(section, "--continuum-ink", deepseek ? getComputedStyle(editor).color : surface.color);
      setStyle(section, "--continuum-top-left", surface.borderBottomLeftRadius);
      setStyle(section, "--continuum-top-right", surface.borderBottomRightRadius);

      // The painted input can be inset within the outer composer wrapper.
      const outer = anchor.getBoundingClientRect();
      const inner = shell.getBoundingClientRect();
      if (gemini) setStyle(host, "--continuum-gemini-width", `${inner.width}px`);
      setStyle(host, "--continuum-inset-left", `${Math.max(0, inner.left - outer.left)}px`);
      setStyle(host, "--continuum-inset-right", `${Math.max(0, outer.right - inner.right)}px`);
    } else {
      joinSurface(undefined);
      host.remove();
    }
  }
  // Composer geometry writes can cause provider layout mutations. Leave the
  // mutation microtask before measuring again so the page can render and respond.
  let placementFrame;
  const observer = new MutationObserver(records => {
    if (placementFrame !== undefined ||
        records.every(record => record.target === host && record.attributeName === "style")) return;
    placementFrame = requestAnimationFrame(() => {
      placementFrame = undefined;
      place();
    });
  });
  const theme = matchMedia("(prefers-color-scheme: dark)");
  function remove() {
    observer.disconnect();
    if (placementFrame !== undefined) cancelAnimationFrame(placementFrame);
    theme.removeEventListener("change", place);
    window.removeEventListener("resize", place);
    joinSurface(undefined);
    host.remove();
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((sheet) => sheet !== joined);
    delete globalThis.continuumChatControls;
  }
  globalThis.continuumChatControls = { url: expectedLocation, update, setSummary, setRequest, remove, place };
  update(source);
  observer.observe(document.documentElement, { childList: true, subtree: true,
    attributes: true, attributeFilter: [
      "class", "style", "data-theme", "data-chatgpt-composer", "contenteditable", "hidden",
    ] });
  theme.addEventListener("change", place);
  window.addEventListener("resize", place);
  place();
}
