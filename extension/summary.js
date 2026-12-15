export function summaryPrompt(marker) {
  return marker + "\nSummarize the project context available to you in this chat. Include relevant decisions, constraints, open tasks, and uncertainty. Stay within 250 words. End with this exact line:\n" + marker;
}

export function isSummaryPrompt(message, entry) {
  const normalize = text => text.trim().replace(/\s+/g, " ");
  return message.role === "user" && normalize(message.content) === normalize(summaryPrompt(entry.marker));
}

export function summaryPair(messages, entry, markerIdentity = false) {
  const index = messages.findIndex(message => isSummaryPrompt(message, entry));
  if (index < 0) return null;
  const prompt = messages[index];
  const reply = messages[index + 1];
  if ((!markerIdentity && (!prompt.source_id || !reply?.source_id)) || reply?.role !== "assistant" ||
      reply.response_state === "streaming" ||
      !reply.content.endsWith("\n" + entry.marker)) return null;
  const text = reply.content.slice(0, -entry.marker.length).trim();
  if (!text || new TextEncoder().encode(text).length > 4096) return null;
  if (markerIdentity) {
    const marker = /^\[Continuum Summary: ([a-f0-9]{32})\]$/.exec(entry.marker)?.[1];
    if (!marker) return null;
    return { prompt: `summary-user-${marker}`, reply: `summary-assistant-${marker}`, text };
  }
  return { prompt: prompt.source_id, reply: reply.source_id, text };
}

// A definitive pre-click failure may leave our staged draft in the composer.
export function clearUnsentSummary(expectedUrl, text) {
  if (location.href !== expectedUrl || document.hidden) return;
  const editor = document.activeElement;
  if (editor?.matches("._77cefa5 textarea.ds-scroll-area")) {
    if (editor.value !== text) return;
    editor.select();
    document.execCommand("delete");
    return;
  }
  if (!editor?.matches('rich-textarea .ql-editor[contenteditable="true"], main [data-chatgpt-composer] [contenteditable="true"]') ||
      editor.querySelector("img,video,[contenteditable=false]")) return;
  const normalize = value => value.trim().replace(/\s+/g, " ");
  if (normalize(editor.innerText) !== normalize(text)) return;
  const selection = window.getSelection();
  if (!selection) return;
  selection.selectAllChildren(editor);
  document.execCommand("delete");
}

// Executed in the isolated world of the exact linked document.
export async function submitSummary(expectedUrl, text, retry = false, deadline = Infinity) {
  if (Date.now() >= deadline) return false;
  if (location.origin === "https://chat.deepseek.com") {
    const editors = [...document.querySelectorAll("._77cefa5 textarea.ds-scroll-area")]
      .filter(node => node.checkVisibility());
    if (location.href !== expectedUrl || editors.length !== 1) return false;
    const [editor] = editors;
    const composer = editor.closest("._77cefa5");
    const sendButton = () => {
      const buttons = [...composer.querySelectorAll('[role="button"]._52c986b.ds-button--primary')]
        .filter(button => button.checkVisibility() &&
          button.querySelector('path[d^="M8.3125 0.980206"]'));
      return buttons.length === 1 ? buttons[0] : null;
    };
    if ((editor.value && !(retry && editor.value === text)) || !sendButton() || composer.querySelector('input[type=file]')?.files.length ||
        composer.querySelector("img, video")) return false;
    if (text === null) return true;
    if (!editor.value) {
      editor.focus();
      if (document.activeElement !== editor || !document.execCommand("insertText", false, text)) return false;
    }
    for (let attempt = 0; attempt < 12; attempt++) {
      if (Date.now() >= deadline || location.href !== expectedUrl || !editor.isConnected || editor.value !== text) return false;
      const send = sendButton();
      if (send && send.getAttribute("aria-disabled") !== "true" && !send.classList.contains("ds-button--disabled")) {
        send.click();
        return true;
      }
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    return false;
  }
  const gemini = location.origin === "https://gemini.google.com";
  // Gemini's rich-text editor needs a visible document for reliable staging.
  // Apply this during preflight too, so a background poll leaves the request queued.
  if (gemini && document.hidden) return false;
  const visible = node => node?.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  const busy = () => [...document.querySelectorAll(gemini
    ? 'button[aria-label="Stop response" i], .send-button [data-mat-icon-name="stop_circle"], .chat-history[aria-busy="true"]'
    : 'main button[data-testid="stop-button"]')].some(visible);
  if (location.href !== expectedUrl || busy()) return false;
  const editors = [...document.querySelectorAll(gemini
    ? 'rich-textarea .ql-editor[role="textbox"][contenteditable="true"]'
    : 'main [data-chatgpt-composer] [contenteditable="true"]')].filter(visible);
  if (editors.length !== 1) return false;
  const [editor] = editors;
  const composer = editor.closest(gemini ? "rich-textarea" : "[data-chatgpt-composer]");
  const sendButton = () => {
    if (gemini) {
      const candidates = [...document.querySelectorAll('button.send-button.submit, gem-icon-button.send-button.submit')]
        .filter(node => visible(node) && (
          /^(send|kirim)( message| pesan)?$/i.test(node.getAttribute("aria-label") ?? "") ||
          node.querySelector('mat-icon:is([data-mat-icon-name="send"],[data-mat-icon-name="arrow_upward"])')
        ));
      return candidates.length === 1 ? candidates[0] : null;
    }
    const known = composer?.querySelector('button[data-testid="send-button"]') ??
      composer?.closest("form")?.querySelector('button[data-testid="send-button"]');
    if (known) return known;
    const candidates = [...(composer?.querySelectorAll('button[type="submit"][aria-label]') ?? [])]
      .filter(node => /^(send|kirim)( message| pesan)?$/i.test(node.getAttribute("aria-label")) &&
        node.checkVisibility());
    return candidates.length === 1 ? candidates[0] : null;
  };
  const normalize = value => value.trim().replace(/\s+/g, " ");
  if ((gemini && composer.closest("input-area-v2")?.querySelector("file-chip, attachment-chip, image-preview")) || editor.querySelector("img,video,[contenteditable=false]")) return false;
  if (!(retry && text && normalize(editor.innerText) === normalize(text))) {
    if (editor.innerText.trim()) return false;
    if (text === null) return true;
    editor.focus();
    const selection = window.getSelection();
    if (document.activeElement !== editor || !selection) return false;
    selection.collapse(editor, 0);
    if (!document.execCommand("insertText", false, text)) return false;
  }
  for (let attempt = 0; attempt < 12; attempt++) {
    if (Date.now() >= deadline || location.href !== expectedUrl || (gemini && document.hidden) || busy() || !editor.isConnected ||
        normalize(editor.innerText) !== normalize(text)) return false;
    const send = sendButton();
    if (send?.checkVisibility() && !send.disabled && send.getAttribute("aria-disabled") !== "true") {
      send.click();
      return true;
    }
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  return false;
}

export function collapseSummaries(expectedUrl, entries) {
  if (location.href !== expectedUrl) return;
  const gemini = location.origin === "https://gemini.google.com";
  const deepseek = location.origin === "https://chat.deepseek.com";
  const historySelector = deepseek ? ".ds-virtual-list-visible-items" : gemini ? "infinite-scroller.chat-history" : "main";
  let observer = document.continuumSummaryObserver;
  if (observer?.url !== expectedUrl) {
    observer?.watcher.disconnect();
    observer = undefined;
  }
  if (!observer && entries.length) {
    observer = { url: expectedUrl, entries, frame: 0 };
    observer.watcher = new MutationObserver(records => {
      if (location.href !== expectedUrl) {
        observer.watcher.disconnect();
        return;
      }
      if (observer.frame || !records.some(({ target, addedNodes }) =>
        target.closest?.(historySelector) || [...addedNodes].some(node =>
          node.matches?.(historySelector) || node.querySelector?.(historySelector)))) return;
      observer.frame = requestAnimationFrame(() => {
        observer.frame = 0;
        collapseSummaries(expectedUrl, observer.entries);
      });
    });
    observer.watcher.observe(document.documentElement, {
      childList: true, subtree: true,
    });
    document.continuumSummaryObserver = observer;
  }
  if (observer) observer.entries = entries;
  const turns = new Map();
  const selector = "main [data-chatgpt-search-message-ids], main [data-message-id]";
  for (const node of document.querySelectorAll(selector)) {
    const searchIds = (node.getAttribute("data-chatgpt-search-message-ids") ?? "").trim().split(/\s+/);
    const selectedIds = new Set([...node.querySelectorAll("[data-chatgpt-selection-message-id]")]
      .map(child => child.getAttribute("data-chatgpt-selection-message-id")));
    const [selected] = selectedIds;
    const id = node.dataset.messageId || (searchIds.length === 1 ? searchIds[0] :
      selectedIds.size === 1 && searchIds.includes(selected) ? selected : null);
    if (!id) continue;
    if (turns.has(id)) {
      turns.set(id, null);
      continue;
    }
    turns.set(id, node);
  }
  if (gemini) {
    for (const turn of document.querySelectorAll("infinite-scroller.chat-history > .conversation-container[id]")) {
      if (!/^[a-f0-9]{16}$/.test(turn.id)) continue;
      const prompt = turn.querySelector("user-query");
      const reply = turn.querySelector("model-response");
      if (!prompt || !reply?.querySelector(`message-content#message-content-id-r_${turn.id}`)) continue;
      for (const [id, node] of [[`user-${turn.id}`, prompt], [`assistant-${turn.id}`, reply]]) {
        turns.set(id, turns.has(id) ? null : node);
      }
    }
  }
  if (deepseek) {
    const rows = [...document.querySelectorAll(".ds-virtual-list-visible-items > [data-virtual-list-item-key]")];
    const normalize = text => text.trim().replace(/\s+/g, " ");
    for (const entry of entries) {
      const marker = /^\[Continuum Summary: ([a-f0-9]{32})\]$/.exec(entry.marker)?.[1];
      if (!marker || entry.prompt_source_id !== `summary-user-${marker}` ||
          entry.reply_source_id !== `summary-assistant-${marker}`) continue;
      const matching = rows.filter((row, index) => {
        const prompt = row.querySelector(".ds-message .ds-collapsible-text");
        const reply = rows[index + 1]?.querySelector(".ds-message .ds-assistant-message-main-content");
        const expected = entry.marker + "\nSummarize the project context available to you in this chat. Include relevant decisions, constraints, open tasks, and uncertainty. Stay within 250 words. End with this exact line:\n" + entry.marker;
        return prompt && normalize(prompt.textContent) === normalize(expected) &&
          reply?.textContent.trimEnd().endsWith(entry.marker);
      });
      if (matching.length !== 1) continue;
      turns.set(entry.prompt_source_id, matching[0]);
      turns.set(entry.reply_source_id, rows[rows.indexOf(matching[0]) + 1]);
    }
  }
  const maskMarker = (node, marker) => {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const matches = [];
    while (walker.nextNode()) {
      const text = walker.currentNode;
      if (text.data.includes(marker) && !text.parentElement.closest("[data-continuum-summary-marker]")) {
        matches.push(text);
      }
    }
    for (const text of matches) {
      const parent = text.parentElement;
      const standaloneBlock = parent !== node && parent.matches("p, div") &&
        parent.textContent.trim() === marker;
      const fragment = document.createDocumentFragment();
      const pattern = /(\r?\n)?\[Continuum Summary: [a-f0-9]{32}\](\r?\n)?/g;
      let offset = 0;
      for (const match of text.data.matchAll(pattern)) {
        if (!match[0].includes(marker)) continue;
        const [line, before, after] = match;
        const token = before && after ? line.slice(before.length) : line;
        const index = match.index + (line.length - token.length);
        fragment.append(text.data.slice(offset, index));
        const masked = document.createElement("span");
        masked.dataset.continuumSummaryMarker = marker;
        masked.setAttribute("aria-hidden", "true");
        masked.style.setProperty("display", "none", "important");
        masked.textContent = token;
        fragment.append(masked);
        offset = index + token.length;
      }
      fragment.append(text.data.slice(offset));
      if (standaloneBlock) parent.style.setProperty("display", "none", "important");
      text.replaceWith(fragment);
    }
  };
  const guards = document.continuumSummaryGuards ??= new Map();
  for (const entry of entries) {
    if (!/^\[Continuum Summary: [a-f0-9]{32}\]$/.test(entry.marker) ||
        !Number.isSafeInteger(entry.id) || !entry.prompt_source_id || !entry.reply_source_id) continue;
    const expandedAttr = `data-continuum-summary-open-${entry.id}`;
    if (!deepseek && !guards.has(entry.id)) {
      // Match newly rendered nodes before paint, including when the button is
      // temporarily detached by ChatGPT's virtualized conversation renderer.
      const turn = gemini && /^user-([a-f0-9]{16})$/.exec(entry.prompt_source_id)?.[1];
      if (gemini && (!turn || entry.reply_source_id !== `assistant-${turn}`)) continue;
      const turnSelector = turn && `html:not([${expandedAttr}]) infinite-scroller.chat-history > .conversation-container[id="${turn}"]`;
      const buttonSelector = `button[data-continuum-summary="${entry.id}"]`;
      const selectors = turnSelector ? [`${turnSelector} > :not(${buttonSelector})`]
        : [entry.prompt_source_id, entry.reply_source_id].flatMap(id => {
        const value = CSS.escape(id);
        return ["data-message-id", "data-chatgpt-search-message-ids", "data-chatgpt-selection-message-id"]
          .map(attr => `html:not([${expandedAttr}]) main [${attr}="${value}"]`);
      });
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(`${selectors.join(",")} { display: none !important; }
        ${turnSelector ? `${turnSelector} {
          display: flow-root !important;
          block-size: auto !important;
          min-block-size: 0 !important;
          margin-block: 0 !important;
          padding-block: 0 !important;
        }
        ${turnSelector}:not(:has(~ .conversation-container)) {
          padding-block-end: var(--continuum-summary-composer-clearance, 0px) !important;
        }` : ""}`);
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
      guards.set(entry.id, sheet);
    }
    const promptNode = turns.get(entry.prompt_source_id);
    const replyNode = turns.get(entry.reply_source_id);
    if (!promptNode || !replyNode) continue;
    const wrapper = node => gemini ? node : node.closest("[data-virtualized-turn], article") ?? node;
    let prompt = wrapper(promptNode);
    let reply = wrapper(replyNode);
    if (prompt === reply) [prompt, reply] = [promptNode, replyNode];
    if (prompt === reply || prompt.contains(reply) || reply.contains(prompt)) continue;
    maskMarker(promptNode, entry.marker);
    maskMarker(replyNode, entry.marker);
    const selector = `button[data-continuum-summary="${entry.id}"]`;
    let control = document.querySelector(selector);
    const geminiTurn = gemini ? prompt.closest(".conversation-container") : null;
    if (gemini && (!geminiTurn || reply.closest(".conversation-container") !== geminiTurn)) continue;
    const mounted = geminiTurn ? control?.parentElement === geminiTurn : control?.nextElementSibling === prompt;
    if (mounted && control.continuumPrompt === prompt && control.continuumReply === reply) {
      control.continuumUpdateClearance?.();
      continue;
    }
    control?.continuumClearanceObserver?.disconnect();
    control?.remove();
    control = document.createElement("button");
    control.type = "button";
    control.dataset.continuumSummary = entry.id;
    control.continuumPrompt = prompt;
    control.continuumReply = reply;
    control.style.cssText = `
      display:flex;align-items:center;gap:8px;width:fit-content;
      margin:8px auto;padding:6px 10px;border:1px solid transparent;
      border-radius:10px;background:var(--surface-tertiary, color-mix(in srgb, currentColor 7%, transparent));
      color:var(--text-secondary, inherit);font:inherit;font-size:12px;
      font-weight:500;line-height:18px;cursor:pointer;
    `;
    if (deepseek) {
      // DeepSeek's page palette can apply an accent color to injected buttons.
      const editor = document.querySelector("textarea.ds-scroll-area");
      const ink = editor ? getComputedStyle(editor).color : "CanvasText";
      control.style.color = ink;
      control.style.background = "color-mix(in srgb, currentColor 7%, transparent)";
    }
    const icon = (size, stroke, pathData) => {
      const ns = "http://www.w3.org/2000/svg";
      const svg = document.createElementNS(ns, "svg");
      for (const [name, value] of Object.entries({
        width: size, height: size, viewBox: "0 0 24 24", fill: "none",
        stroke: "currentColor", "stroke-width": stroke, "stroke-linecap": "round",
        "stroke-linejoin": "round", "aria-hidden": "true",
      })) svg.setAttribute(name, value);
      const path = document.createElementNS(ns, "path");
      path.setAttribute("d", pathData);
      svg.append(path);
      return svg;
    };
    const label = document.createElement("span");
    label.textContent = "Continuum summary";
    const chevron = icon(12, 2, "m9 6 6 6-6 6");
    control.append(icon(14, 1.6, "M6 3h9l4 4v14H6zM14 3v5h5M9 12h7M9 16h7"), label, chevron);
    control.addEventListener("pointerenter", () => {
      control.style.borderColor = "var(--border-light, currentColor)";
    });
    control.addEventListener("pointerleave", () => control.style.removeProperty("border-color"));
    const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
    chevron.style.transition = "transform 180ms ease-out";
    let reveal = [];
    const render = (expanded) => {
      chevron.style.transitionDuration = reduceMotion.matches ? "0ms" : "";
      document.documentElement.toggleAttribute(expandedAttr, expanded);
      control.setAttribute("aria-expanded", String(expanded));
      chevron.style.transform = expanded ? "rotate(90deg)" : "";
      for (const turn of [prompt, reply]) {
        if (expanded) turn.style.removeProperty("display");
        else turn.style.setProperty("display", "none", "important");
      }
      for (const animation of reveal) animation.cancel();
      reveal = [];
      if (expanded && !reduceMotion.matches) {
        reveal = [prompt, reply].map((turn, index) => turn.animate([
          { clipPath: "inset(0 0 100% 0)", opacity: 0 },
          { clipPath: "inset(0 0 0 0)", opacity: 1 },
        ], { duration: 200, delay: index * 30, easing: "ease-out", fill: "backwards" }));
      }
    };
    let releaseScroll;
    control.addEventListener("click", () => {
      releaseScroll?.();
      let scroller = control.parentElement;
      while (scroller && !/^(auto|scroll|overlay)$/.test(getComputedStyle(scroller).overflowY)) {
        scroller = scroller.parentElement;
      }
      scroller ??= document.scrollingElement;
      const top = control.getBoundingClientRect().top;
      const anchor = scroller?.style.getPropertyValue("overflow-anchor");
      const priority = scroller?.style.getPropertyPriority("overflow-anchor");
      scroller?.style.setProperty("overflow-anchor", "none", "important");
      maskMarker(promptNode, entry.marker);
      maskMarker(replyNode, entry.marker);
      render(control.getAttribute("aria-expanded") !== "true");
      let frame;
      const input = ["wheel", "touchstart", "pointerdown", "keydown"];
      const finish = () => {
        releaseScroll = undefined;
        cancelAnimationFrame(frame);
        for (const type of input) window.removeEventListener(type, finish, true);
        if (anchor) scroller.style.setProperty("overflow-anchor", anchor, priority);
        else scroller?.style.removeProperty("overflow-anchor");
      };
      const deadline = performance.now() + 250;
      const hold = () => {
        const delta = control.getBoundingClientRect().top - top;
        if (Math.abs(delta) > 1) scroller?.scrollBy({ top: delta, behavior: "instant" });
        if (!control.isConnected || performance.now() >= deadline) finish();
        else frame = requestAnimationFrame(hold);
      };
      for (const type of input) window.addEventListener(type, finish, { capture: true, passive: true });
      releaseScroll = finish;
      hold();
    });
    if (geminiTurn) {
      control.style.pointerEvents = "auto";
      control.style.fontFamily = "system-ui, sans-serif";
      geminiTurn.prepend(control);
      const editor = document.querySelector('rich-textarea .ql-editor[role="textbox"]');
      const composer = editor?.closest("input-area-v2") ??
        editor?.closest("[data-continuum-composer-surface]");
      if (composer) {
        let viewport = geminiTurn.parentElement;
        while (viewport && !/^(auto|scroll|overlay)$/.test(getComputedStyle(viewport).overflowY)) {
          viewport = viewport.parentElement;
        }
        let observedPanel;
        const updateClearance = () => {
          if (!control.isConnected || location.href !== expectedUrl) {
            control.continuumClearanceObserver.disconnect();
            return;
          }
          const bottom = Math.min(innerHeight, viewport?.getBoundingClientRect().bottom ?? innerHeight);
          const panel = document.querySelector("[data-continuum-chat-controls][data-continuum-gemini]");
          if (observedPanel !== panel) {
            if (observedPanel) resize.unobserve(observedPanel);
            observedPanel = panel;
            if (panel) resize.observe(panel);
          }
          const visibleTop = element => element?.checkVisibility()
            ? element.getBoundingClientRect().top : Infinity;
          const top = Math.min(visibleTop(composer), visibleTop(panel));
          const overlap = Math.max(0, Math.ceil(bottom - top));
          const padding = `${overlap ? overlap + 16 : 0}px`;
          const property = "--continuum-summary-composer-clearance";
          if (geminiTurn.style.getPropertyValue(property) !== padding) {
            geminiTurn.style.setProperty(property, padding);
          }
        };
        const resize = new ResizeObserver(updateClearance);
        control.continuumClearanceObserver = resize;
        control.continuumUpdateClearance = updateClearance;
        resize.observe(composer);
        resize.observe(viewport ?? document.documentElement);
        updateClearance();
      }
    } else prompt.before(control);
    render(false);
  }
}
