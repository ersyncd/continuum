// Drive the installed bridge in a disposable headless Brave process.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const [port, extensionId, step, projectId] = process.argv.slice(2);
const endpoint = `http://127.0.0.1:${port}`;
const gemini = step === "gemini" || step === "gemini-summary";
const deepseek = step === "deepseek";
const provider = gemini ? "gemini" : deepseek ? "deepseek" : "chatgpt";
const fixtures = {
  chatgpt: ["https://chatgpt.com/c/", step === "context-connect" ? "continuum-cdp-link" : "continuum-cdp-fixture", "chatgpt-virtual.html"],
  gemini: ["https://gemini.google.com/app/", "0123456789abcdef", "gemini.html"],
  deepseek: ["https://chat.deepseek.com/a/chat/s/", "00000000-0000-4000-8000-000000000001", "deepseek.html"],
};
const [baseUrl, fixtureId, fixtureName] = fixtures[provider];
const origin = new URL(baseUrl).origin;
const fixtureUrl = baseUrl + fixtureId;
const fixture = readFileSync(new URL("../tests/fixtures/" + fixtureName, import.meta.url)).toString("base64");
const logo = readFileSync(new URL("../extension/continuum.svg", import.meta.url), "utf8");

async function openTarget(url) {
  const response = await fetch(`${endpoint}/json/new?${encodeURIComponent(url)}`, { method: "PUT" });
  assert(response.ok);
  const target = await response.json();
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  const calls = new Map();
  let nextId = 0;
  let handleEvent = () => {};
  let loaded;
  socket.addEventListener("message", ({ data }) => {
    const event = JSON.parse(data);
    if (!event.id) {
      if (event.method === "Page.loadEventFired") loaded?.();
      return handleEvent(event);
    }
    const { resolve, reject } = calls.get(event.id);
    calls.delete(event.id);
    if (event.error) reject(new Error(JSON.stringify(event.error)));
    else resolve(event.result);
  });
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  function send(method, params = {}, sessionId) {
    const id = ++nextId;
    return new Promise((resolve, reject) => {
      calls.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }
  return {
    send,
    onEvent(callback) { handleEvent = callback; },
    async navigate(url) {
      await send("Page.enable");
      const ready = new Promise((resolve) => { loaded = resolve; });
      const details = await send("Page.navigate", { url });
      if (details.errorText) throw new Error(details.errorText);
      await ready;
    },
    async reload() {
      const ready = new Promise((resolve) => { loaded = resolve; });
      await send("Page.reload");
      await ready;
    },
    async evaluate(expression, sessionId) {
      const result = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true }, sessionId);
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.result.description ?? result.exceptionDetails.text);
      return result.result.value;
    },
    async close() {
      socket.close();
      await fetch(`${endpoint}/json/close/${target.id}`);
    },
  };
}

const popup = await openTarget("about:blank");
const page = await openTarget("about:blank");
try {
  await page.send("Fetch.enable", { patterns: [{ urlPattern: origin + "/*" }] });
  const frames = new Set();
  if (step === "context-connect") {
    await page.send("Target.setAutoAttach", {
      autoAttach: true, waitForDebuggerOnStart: false, flatten: true,
      filter: [{ type: "iframe" }, { exclude: true }],
    });
  }
  page.onEvent(({ method, params, sessionId }) => {
    if (method === "Target.attachedToTarget") frames.add(params.sessionId);
    if (method === "Target.detachedFromTarget") frames.delete(params.sessionId);
    if (method !== "Fetch.requestPaused") return;
    if (sessionId) return; // Only the top-frame provider request is intercepted.
    const { requestId, request: { url } } = params;
    if (url !== fixtureUrl && !(gemini && url === origin + "/app")) {
      void page.send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" });
      return;
    }
    void page.send("Fetch.fulfillRequest", {
      requestId, responseCode: 200, body: fixture,
      responseHeaders: [{ name: "Content-Type", value: "text/html; charset=utf-8" }],
    });
  });
  if (gemini) {
    await page.navigate(origin + "/app");
    const waiting = 'document.querySelector("[data-continuum-chat-controls]")?.shadowRoot.querySelector("button")?.disabled';
    for (let i = 0; i < 50 && !await page.evaluate(waiting); i++) {
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert(await page.evaluate(waiting), "Gemini landing panel must disable capture without a saved chat ID");
  }
  await page.navigate(fixtureUrl);
  await page.send("Page.bringToFront");
  assert.equal(await page.evaluate("location.href"), fixtureUrl);
  const firstTurn = { chatgpt: "[data-user-message-bubble]", gemini: "user-query", deepseek: ".ds-collapsible-text" };
  assert(await page.evaluate(`Boolean(document.querySelector(${JSON.stringify(firstTurn[provider])}))`));

  await popup.navigate(`chrome-extension://${extensionId}/${step === "capture" ? "proof.html" : "bridge.html"}`);

  if (step === "capture" || step === "gemini" || deepseek) {
    const button = 'document.querySelector("[data-continuum-chat-controls]")?.shadowRoot.querySelector("button")';
    async function waitForButton(active) {
      for (let index = 0; index < 100; index++) {
        if (await page.evaluate(`(${button})?.dataset.active === "${active}" && !(${button}).disabled`)) return;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw new Error(`Chat control did not reach active=${active}`);
    }
    async function clickInline() {
      const { x, y } = await page.evaluate(`(() => {
        const rect = (${button}).getBoundingClientRect();
        return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
      })()`);
      await page.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
      await page.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
    }
    const source = () => popup.evaluate(`(async () => (await chrome.runtime.sendNativeMessage(
      "local.continuum.phase1", { op: "source_status", provider: ${JSON.stringify(provider)}, source_id: ${JSON.stringify(fixtureId)} })).source)()`);

    async function verifyInlineLogo() {
      const actualPaths = await page.evaluate(`Array.from(
        (${button}).getRootNode().querySelectorAll(".chat-brand svg path"),
        path => path.getAttribute("d")
      )`);
      const expectedPaths = Array.from(logo.matchAll(/<path\b[^>]*\bd="([^"]+)"/g), match => match[1]);
      assert(expectedPaths.length > 0);
      assert.deepEqual(actualPaths, expectedPaths);
    }

    await waitForButton(false);
    await verifyInlineLogo();
    assert(await page.evaluate(`(() => {
      const root = document.querySelector("[data-continuum-chat-controls]").shadowRoot;
      const toggle = root.querySelector('input[role="switch"]');
      root.querySelector("details").open = true;
      return toggle?.labels[0]?.querySelector("strong").textContent === "Allow coding agents" &&
        getComputedStyle(toggle).appearance === "none" && toggle.offsetWidth >= 32;
    })()`), "Chat settings must render the same custom coding-agent switch across providers");
    await page.evaluate('document.querySelector("[data-continuum-chat-controls]").shadowRoot.querySelector("details").open = false');
    if (gemini) {
      assert(await page.evaluate(`(() => {
        const composer = document.querySelector("#gemini-composer");
        const panel = composer.previousElementSibling?.shadowRoot?.querySelector("section");
        const style = getComputedStyle(composer);
        if (!panel) return false;
        const panelStyle = getComputedStyle(panel);
        return style.backgroundColor === panelStyle.backgroundColor &&
          style.borderTopLeftRadius === "0px" && panelStyle.borderTopLeftRadius === "40px" &&
          panelStyle.paddingLeft === "24px" && panelStyle.paddingRight === "24px" &&
          panelStyle.paddingTop === "12px" &&
          Math.abs(panel.getBoundingClientRect().bottom - composer.getBoundingClientRect().top) < 1;
      })()`), "Gemini panel must sit above and join the painted outer composer");
    }
    if (deepseek) {
      assert(await page.evaluate(`(() => {
        const composer = document.querySelector("._77cefa5");
        const panel = composer.previousElementSibling?.shadowRoot?.querySelector("section");
        const editor = composer.querySelector("textarea");
        if (!panel) return false;
        const panelBounds = panel.getBoundingClientRect();
        const composerBounds = composer.getBoundingClientRect();
        const panelStyle = getComputedStyle(panel);
        const composerStyle = getComputedStyle(composer);
        return panelStyle.backgroundColor === composerStyle.backgroundColor &&
          panelStyle.color === getComputedStyle(editor).color &&
          panelStyle.borderTopLeftRadius === "24px" && composerStyle.borderTopLeftRadius === "0px" &&
          Math.abs(panelBounds.bottom - composerBounds.top) < 1 &&
          panelBounds.left === composerBounds.left && panelBounds.right === composerBounds.right;
      })()`), "DeepSeek panel must match the painted composer and use neutral text");
    }
    if (provider === "chatgpt") {
      await page.evaluate(`(async () => {
        const composer = document.querySelector("[data-chatgpt-composer]");
        composer.removeAttribute("data-chatgpt-composer");
        composer.classList.add("fixture-hydrating");
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
      })()`);
      assert.equal(await page.evaluate(`Boolean(${button})`), false);
      await page.evaluate('document.querySelector(".fixture-hydrating").setAttribute("data-chatgpt-composer", "")');
      await waitForButton(false);
      assert(await page.evaluate(`Boolean((${button}).querySelector("svg path:not([hidden])"))`));
      await page.evaluate(`(async () => {
        const composer = document.querySelector("[data-chatgpt-composer]");
        const field = composer.querySelector("form");
        field.style.backgroundColor = "rgb(30, 33, 38)";
        field.style.borderRadius = "22px";
        field.style.marginInline = "14px";
        await new Promise(requestAnimationFrame);
        await new Promise(requestAnimationFrame);
      })()`);
      const style = await page.evaluate(`(() => {
        const section = (${button}).getRootNode().querySelector("section");
        const css = getComputedStyle(section);
        const shell = document.querySelector("[data-chatgpt-composer] form");
        const shellCss = getComputedStyle(shell);
        const panelBounds = section.getBoundingClientRect();
        const shellBounds = shell.getBoundingClientRect();
        return [css.backgroundColor, css.borderTopLeftRadius, css.borderBottomLeftRadius,
          shellCss.borderTopLeftRadius, shellCss.borderBottomLeftRadius,
          panelBounds.left === shellBounds.left && panelBounds.right === shellBounds.right];
      })()`);
      assert.deepEqual(style, ["rgb(30, 33, 38)", "22px", "0px", "0px", "22px", true]);
    }
    await page.evaluate(`(${button}).click()`);
    assert.equal(await source(), null, "An untrusted click must not start capture");
    if (gemini) await page.evaluate('document.title = "Google Gemini"');
    await clickInline();
    await waitForButton(true);
    const syncingColor = await page.evaluate(`getComputedStyle( (${button}).getRootNode()
      .querySelector('[role="status"][data-state="syncing"]')).backgroundColor`);
    assert(await page.evaluate(`Boolean((${button}).querySelector("svg rect:not([hidden])"))`));
    const linked = await source();
    assert.equal(linked.sync_enabled, true);
    await clickInline();
    await waitForButton(false);
    assert.equal((await source()).sync_enabled, false);
    await page.evaluate('document.body.dataset.beforeContinuumReload = "yes"');
    await page.reload();
    assert.equal(await page.evaluate('Boolean(document.body.dataset.beforeContinuumReload)'), false);
    await waitForButton(false);
    await verifyInlineLogo();
    assert.equal(await page.evaluate(`(${button}).getRootNode().querySelector('[role="status"]').textContent`), "Paused");
    const pausedColor = await page.evaluate(`getComputedStyle((${button}).getRootNode()
      .querySelector('[role="status"][data-state="paused"]')).backgroundColor`);
    assert.notEqual(pausedColor, syncingColor, "Paused and Syncing must have distinct badge colors");
    assert.equal((await source()).sync_enabled, false);
    await clickInline();
    await waitForButton(true);
    assert.equal((await source()).project_id, linked.project_id);
    if (gemini) {
      const title = () => popup.evaluate(`(async () => {
        const response = await chrome.runtime.sendNativeMessage("local.continuum.phase1", { op: "list_projects" });
        return response.projects.find(project => project.id === ${JSON.stringify(linked.project_id)})?.name;
      })()`);
      for (let attempt = 0; attempt < 60 && await title() !== "Rencana pemulihan data"; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      assert.equal(await title(), "Rencana pemulihan data");
    }
    console.log(JSON.stringify({ project_id: linked.project_id, inline_controls: true }));
  } else if (step === "context-connect") {
    const linked = await popup.evaluate(`chrome.runtime.sendNativeMessage("local.continuum.phase1", {
      op: "source_link",
      capture: { provider: "chatgpt", source_id: ${JSON.stringify(fixtureId)},
        project_id: ${JSON.stringify(projectId)}, partial: true,
        messages: [{ role: "user", content: "Synthetic linked conversation." }] }
    })`);
    assert.equal(linked.ok, true, JSON.stringify(linked));
    // A provider can respond to panel geometry with further layout changes.
    // Measuring those changes must leave the rendering loop responsive.
    await page.evaluate(`(async () => {
      const selector = "[data-continuum-chat-controls]";
      for (let attempt = 0; !document.querySelector(selector) && attempt < 60; attempt++) {
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      if (!document.querySelector(selector)) throw new Error("Missing chat controls");
      const style = document.createElement("style");
      style.textContent = '[data-chatgpt-composer] form { border-radius: 15px; background: white; margin-left: 2px; }' +
        'main:has(> ' + selector + '[style*="inset-left: 2px"]) form { margin-left: 4px; }';
      document.head.append(style);
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      style.remove();
    })()`);
    await popup.reload();
    const project = await popup.evaluate(`(async () => {
      const $ = (selector) => document.querySelector(selector);
      const waitFor = async (condition) => {
        for (let index = 0; index < 100; index++) {
          if (await condition()) return;
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        throw new Error($("#context-status").textContent);
      };
      const call = (payload) => chrome.runtime.sendNativeMessage("local.continuum.phase1", payload);
      await waitFor(() => $("#bridge-state")?.dataset.state === "connected");
      await waitFor(() => $(".brand-mark")?.naturalWidth > 0);
      if (new URL($(".brand-mark").src).pathname !== "/continuum.svg") {
        throw new Error("Bridge must display the shared Continuum brand mark");
      }
      if ($("#source-link") || $('[data-state="unverified"]')) {
        throw new Error("Toolbar popup must omit duplicate chat controls and unverified MCP status");
      }
      const { source } = await call({ op: "source_status", source_id: ${JSON.stringify(fixtureId)} });
      await waitFor(() => document.querySelector(".context-name[aria-pressed=true]")?.closest("li").dataset.contextId === source.project_id &&
        $("#context-status").textContent === "No requests for this context.");
      const row = document.querySelector(".context-name[aria-pressed=true]").closest("li");
      const center = (button) => {
        const rect = button.getBoundingClientRect();
        return rect.top + rect.height / 2;
      };
      const rename = row.querySelector(".rename-icon");
      if (!rename.querySelector("svg") ||
          Math.abs(center(row.querySelector("[role=switch]")) - center(rename)) > 1) {
        throw new Error("Context icons are not aligned");
      }
      const input = $("#rename-project input");
      const originalName = row.querySelector(".context-name").textContent;
      rename.click();
      if (input !== document.activeElement || input.value !== originalName) {
        throw new Error("Rename should focus the current title");
      }
      input.value = "Discard this edit";
      $("#cancel-rename").click();
      if (!$("#rename-project").hidden || document.activeElement !== rename ||
          row.querySelector(".context-name").textContent !== originalName) {
        throw new Error("Cancel rename should restore focus and leave the title unchanged");
      }
      if ($("#ask-context")) throw new Error("Manual inbox question form must be absent");
      row.querySelector("[role=switch]").click();
      await waitFor(() => row.isConnected === false);
      const offSwitch = '.context-name[aria-pressed=true] + [role="switch"][aria-checked="false"]:enabled';
      await waitFor(() => $(offSwitch));
      $(offSwitch).click();
      await waitFor(() => $('.context-name[aria-pressed=true] + [role="switch"][aria-checked="true"]:enabled'));
      const openPanel = $("#open-panel");
      const before = (await chrome.tabs.query({ currentWindow: true })).map(tab => tab.id).join();
      for (let attempt = 0; attempt < 2; attempt++) {
        openPanel.click();
        await waitFor(() => !openPanel.disabled);
        const after = (await chrome.tabs.query({ currentWindow: true })).map(tab => tab.id).join();
        if (before !== after || $("#panel-error").textContent) {
          throw new Error($("#panel-error").textContent || "Full panel must keep the same tabs");
        }
      }
      return source.project_id;
    })()`);
    assert.equal(await page.evaluate('document.querySelectorAll("[data-continuum-bridge-panel]").length'), 1);
    assert.equal(await page.evaluate('document.querySelector("[data-continuum-bridge-panel]").shadowRoot'), null);
    assert.equal(await page.evaluate("location.href"), fixtureUrl);
    const { root } = await page.send("DOM.getDocument", { depth: -1, pierce: true });
    function find(node, matches) {
      if (matches(node)) return node;
      for (const child of [...node.children ?? [], ...node.shadowRoots ?? []]) {
        const match = find(child, matches);
        if (match) return match;
      }
    }
    const host = find(root, node => node.attributes?.includes("data-continuum-bridge-panel"));
    const dialog = find(host, node => node.nodeName === "DIALOG");
    const { model: { border } } = await page.send("DOM.getBoxModel", { backendNodeId: dialog.backendNodeId });
    const [width, height] = await page.evaluate("[innerWidth, innerHeight]");
    assert(Math.abs((border[0] + border[4]) / 2 - width / 2) <= 1);
    assert(Math.abs((border[1] + border[5]) / 2 - height / 2) <= 1);
    async function waitForPanel(expression) {
      for (let attempt = 0; attempt < 60; attempt++) {
        for (const session of frames) {
          try {
            if (await page.evaluate(`location.protocol === "chrome-extension:" &&
                location.pathname === "/bridge-panel.html" &&
                Boolean(location.hash) && (${expression})`, session)) return session;
          } catch {
            // A replaced or closing frame can detach during evaluation.
          }
        }
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      throw new Error("Expected full panel frame did not become ready");
    }
    const connected = `document.querySelector("#bridge-state")?.dataset.state === "connected" &&
      document.querySelector(".context-name[aria-pressed=true]")?.closest("li").dataset.contextId === ${JSON.stringify(project)}`;
    const frame = await waitForPanel(connected);
    const readDatabase = '(document.querySelector("#host-status")?.textContent ?? "").match(/Database ID: ([^.]+)\\./)?.[1]';
    const database = await popup.evaluate(readDatabase);
    assert(database);
    assert.equal(await page.evaluate(readDatabase, frame), database);
    await page.evaluate('document.querySelector("#close-panel").click()', frame);
    const countPanel = 'document.querySelectorAll("[data-continuum-bridge-panel]").length';
    const waitForDismissal = `new Promise(resolve => {
      const observer = new MutationObserver(() => {
        if (!(${countPanel})) { observer.disconnect(); resolve(); }
      });
      if (!(${countPanel})) resolve();
      else observer.observe(document.documentElement, { childList: true });
    })`;
    await page.evaluate(waitForDismissal);
    await popup.evaluate('document.querySelector("#open-panel").click()');
    await waitForPanel(connected);
    await page.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await page.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    await page.evaluate(waitForDismissal);
    await popup.evaluate('document.querySelector("#open-panel").click()');
    await waitForPanel(connected);
    await page.send("Input.dispatchMouseEvent", { type: "mousePressed", x: 2, y: 2, button: "left", clickCount: 1 });
    await page.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 2, y: 2, button: "left", clickCount: 1 });
    await page.evaluate(waitForDismissal);
    await page.evaluate(`(() => {
      const iframe = document.createElement("iframe");
      iframe.src = "chrome-extension://${extensionId}/bridge-panel.html#unauthorized";
      document.body.append(iframe);
    })()`);
    await waitForPanel('document.readyState === "complete" && !document.querySelector(".popup-shell")');
    await popup.close();
    const reopened = await openTarget("about:blank");
    try {
      await reopened.send("Fetch.enable", { patterns: [{ urlPattern: origin + "/*" }] });
      reopened.onEvent(({ method, params }) => {
        if (method !== "Fetch.requestPaused") return;
        const body = Buffer.from(Buffer.from(fixture, "base64").toString().replace("sentinelbrave", "reopenedsynthetic")).toString("base64");
        void reopened.send("Fetch.fulfillRequest", { requestId: params.requestId, responseCode: 200, body,
          responseHeaders: [{ name: "Content-Type", value: "text/html; charset=utf-8" }] });
      });
      await reopened.navigate(fixtureUrl);
      const control = await openTarget("about:blank");
      await control.navigate(`chrome-extension://${extensionId}/proof.html`);
      await reopened.send("Page.bringToFront");
      try {
        // Only call Native Messaging here. Without the toolbar or active use the
        // reopened tab must be synchronized by the registered content script.
        await control.evaluate(`(async () => {
          for (let index = 0; index < 80; index++) {
            if (!chrome.runtime?.sendNativeMessage) {
              await new Promise((resolve) => setTimeout(resolve, 50));
              continue;
            }
            const result = await chrome.runtime.sendNativeMessage("local.continuum.phase1", {
              op: "search", search: { project_id: ${JSON.stringify(project)}, query: "reopenedsynthetic" },
            });
            if (result.hits?.length) return;
            await new Promise((resolve) => setTimeout(resolve, 100));
          }
          throw new Error("Reopened chat did not sync");
        })()`);
      } finally { await control.close(); }
    } finally { await reopened.close(); }
    console.log(JSON.stringify({ project_id: project, reopened_synced: true }));
  } else if (step === "revision") {
    await page.evaluate(`(() => {
      document.querySelector("[data-user-message-bubble]").textContent = "Synthetic revised question revisionbrave.";
      const answer = document.querySelector("[data-response-body] > div");
      answer.textContent = "Synthetic regenerated response.";
      answer.setAttribute("data-chatgpt-selection-message-id", "synthetic-regenerated");
      answer.closest("[data-chatgpt-search-message-ids]")
        .setAttribute("data-chatgpt-search-message-ids", "synthetic-regenerated");
    })()`);
    const synced = await popup.evaluate(`(async () => {
      for (let i = 0; i < 80; i++) {
        const result = await chrome.runtime.sendNativeMessage("local.continuum.phase1", {
          op: "search", search: { project_id: ${JSON.stringify(projectId)}, query: "revisionbrave" },
        });
        if (result.hits?.length === 1) return true;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      return false;
    })()`);
    console.log(JSON.stringify({ synced }));
  } else if (step === "gemini-summary") {
    await popup.send("Page.bringToFront");
    assert(await page.evaluate("document.hidden"));
    await page.evaluate(`(() => {
      const editor = document.querySelector(".ql-editor");
      const composer = document.querySelector("#gemini-composer");
      const shell = document.createElement("input-area-v2");
      composer.before(shell);
      shell.append(composer);
      const send = document.createElement("button");
      send.className = "send-button submit";
      send.setAttribute("aria-label", "Kirim pesan");
      send.textContent = "Send";
      editor.after(send);
      editor.addEventListener("input", () => {
        send.disabled = true;
        setTimeout(() => { send.disabled = false; }, 850);
      }, { once: true });
      send.onclick = () => {
        document.body.dataset.summarySends = String(Number(document.body.dataset.summarySends ?? 0) + 1);
        const lines = editor.innerText.trim().split("\\n").filter(Boolean);
        const turn = document.createElement("div");
        turn.className = "conversation-container";
        turn.id = "1234567890abcdea";
        turn.style.cssText = "min-block-size:240px;padding-block:20px;margin-block:32px";
        turn.innerHTML = '<user-query><div class="query-text"></div></user-query>' +
          '<model-response><message-content id="message-content-id-r_1234567890abcdea">' +
          '<div class="markdown-main-panel"><p>Synthetic Gemini summary.</p><p></p></div>' +
          '</message-content></model-response>';
        for (const line of lines) {
          const paragraph = document.createElement("p");
          paragraph.className = "query-text-line";
          paragraph.textContent = line;
          turn.querySelector(".query-text").append(paragraph);
        }
        turn.querySelector(".markdown-main-panel p:last-child").textContent = lines[0];
        document.querySelector(".chat-history").append(turn);
        editor.textContent = "";
      };
    })()`);
    // Allow the periodic poll to run while Gemini is backgrounded.
    await new Promise(resolve => setTimeout(resolve, 9500));
    assert(await page.evaluate("document.hidden && !document.body.dataset.summarySends && !document.querySelector('.ql-editor').innerText.trim()"),
      "Gemini must leave the queued request unstaged until its tab is visible");
    await page.send("Page.bringToFront");
    const control = 'document.querySelector("[data-continuum-summary]")';
    for (let attempt = 0; attempt < 170; attempt++) {
      if (await page.evaluate(`Boolean(${control})`)) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert(await page.evaluate(`(${control})?.getAttribute("aria-expanded") === "false"`));
    await page.evaluate(`(${control}).click()`);
    assert(await page.evaluate(`(() => {
      const turn = document.getElementById("1234567890abcdea");
      const markers = [...turn.querySelectorAll("[data-continuum-summary-marker]")];
      return getComputedStyle(turn).minBlockSize === "240px" &&
        turn.querySelector("model-response").innerText.includes("Synthetic Gemini summary.") &&
        !turn.innerText.includes("[Continuum Summary:") &&
        markers.length === 3 && markers.every(marker =>
          marker.textContent.startsWith("[Continuum Summary:") && !marker.checkVisibility());
    })()`), "Expanded Gemini summary must retain markers in the DOM while hiding them visually");
    assert.equal(await page.evaluate("document.body.dataset.summarySends"), "1");
    await page.evaluate(`(${control}).click()`);
    assert.equal(await page.evaluate(`document.getElementById("1234567890abcdea").querySelector("model-response").checkVisibility()`), false);
    assert(await page.evaluate(`(() => {
      const turn = document.getElementById("1234567890abcdea");
      const button = turn.querySelector("[data-continuum-summary]");
      const css = getComputedStyle(turn);
      return turn.getBoundingClientRect().height - parseFloat(css.paddingBlockEnd) <= button.offsetHeight + 16 &&
        css.marginBlockStart === "0px" && css.marginBlockEnd === "0px";
    })()`), "Collapsed Gemini turn must reserve only the summary button and its spacing");
    await page.evaluate(`(async () => {
      const shell = document.querySelector("input-area-v2");
      shell.style.cssText = "position:fixed;inset:auto 0 0;height:130px";
      const panel = document.querySelector("[data-continuum-chat-controls][data-continuum-gemini]");
      panel.style.cssText += ";position:fixed;inset:auto 0 130px;height:65px";
      const turn = document.getElementById("1234567890abcdea");
      for (let i = 0; i < 30; i++) {
        if (parseFloat(getComputedStyle(turn).paddingBlockEnd) >= 211) return;
        await new Promise(resolve => requestAnimationFrame(resolve));
      }
      throw new Error("Last summary must clear the overlapping Gemini Bridge panel and composer");
    })()`);
    console.log(JSON.stringify({ summarized: true }));
  } else if (step === "summary") {
    await popup.send("Page.bringToFront");
    assert(await page.evaluate("document.hidden"), "Summary fixture must start in a background tab");
    await page.evaluate(`(() => {
      const form = document.querySelector("form");
      const editor = form.querySelector("[contenteditable]");
      form.querySelector("button").type = "submit";
      form.querySelector("button").setAttribute("aria-label", "Send message");
      form.onsubmit = event => {
        event.preventDefault();
        document.body.dataset.summarySends = String(Number(document.body.dataset.summarySends ?? 0) + 1);
        const prompt = editor.innerText.trim();
        const append = (role, id, text) => {
          const article = document.createElement("article");
          article.dataset.messageAuthorRole = role;
          article.dataset.messageId = id;
          article.style.whiteSpace = "pre-wrap";
          article.textContent = text;
          form.closest("[data-chatgpt-composer]").before(article);
        };
        append("user", "test-summary-prompt", prompt);
        append("assistant", "test-summary-reply", "Synthetic summary.\\n" + prompt.split("\\n")[0]);
        editor.textContent = "";
      };
    })()`);
    for (let attempt = 0; attempt < 200; attempt++) {
      if (await page.evaluate("document.body.dataset.summarySends === '1'")) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert(await page.evaluate("document.hidden && document.body.dataset.summarySends === '1'"),
      "Bridge must submit the queued summary while the conversation is in the background");
    await page.send("Page.bringToFront");
    const control = 'document.querySelector("[data-continuum-summary]")';
    for (let attempt = 0; attempt < 150; attempt++) {
      if (await page.evaluate(`Boolean(${control})`)) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert(await page.evaluate(`(${control})?.getAttribute("aria-expanded") === "false"`),
      JSON.stringify(await page.evaluate(`({
        sends: document.body.dataset.summarySends ?? "0", hidden: document.hidden,
        draft: document.querySelector("[contenteditable]").innerText.length,
        panel: document.querySelector("[data-continuum-chat-controls]")?.shadowRoot.querySelector('[role=status]').textContent
      })`)));
    const toggleWithStablePosition = async () => assert(await page.evaluate(`(async () => {
      const button = ${control};
      const top = button.getBoundingClientRect().top;
      const closing = button.getAttribute("aria-expanded") === "true";
      const reply = document.querySelector("[data-message-id=test-summary-reply]");
      button.click();
      if (closing && reply.checkVisibility()) return false;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return Math.abs(button.getBoundingClientRect().top - top) <= 1 &&
        (!closing || !reply.checkVisibility());
    })()`), "Summary toggle moved its button");
    assert.equal(await page.evaluate("document.body.dataset.summarySends"), "1");
    await toggleWithStablePosition();
    assert(await page.evaluate(`["prompt", "reply"].every(role => {
      const turn = document.querySelector("[data-message-id=test-summary-" + role + "]");
      const markers = [...turn.querySelectorAll("[data-continuum-summary-marker]")];
      return markers.length === (role === "prompt" ? 2 : 1) && markers.every(marker =>
        marker.getAttribute("aria-hidden") === "true" && getComputedStyle(marker).display === "none" &&
        turn.textContent.includes(marker.dataset.continuumSummaryMarker) &&
        !turn.innerText.includes(marker.dataset.continuumSummaryMarker));
    }) && document.querySelector("[data-message-id=test-summary-prompt]").innerText.trim()
      .split("\\n").length === 1`), "Summary markers must stay readable by Bridge without appearing in the expanded turns");
    assert(await page.evaluate(`(${control}).getAttribute("aria-expanded") === "true"`));
    assert(await page.evaluate(`matchMedia("(prefers-reduced-motion: reduce)").matches ||
      document.querySelector("[data-message-id=test-summary-reply]").getAnimations().some(
        animation => animation.effect.getKeyframes().some(frame => frame.clipPath?.includes("100%")))`),
    "Summary reply must reveal from top to bottom");
    assert(await page.evaluate('document.querySelector("[data-message-id=test-summary-reply]").checkVisibility()'));
    await toggleWithStablePosition();
    assert.equal(await page.evaluate('document.querySelector("[data-message-id=test-summary-reply]").checkVisibility()'), false);
    assert(await page.evaluate(`(() => {
      const button = ${control};
      const prompt = document.querySelector("[data-message-id=test-summary-prompt]");
      const reply = document.querySelector("[data-message-id=test-summary-reply]");
      const rawTurns = [prompt, reply].map(turn => {
        const fresh = turn.cloneNode(false);
        fresh.style.display = "";
        fresh.textContent = turn.textContent;
        turn.after(fresh);
        return fresh;
      });
      button.remove();
      const stayedHidden = rawTurns.every(turn => !turn.checkVisibility());
      rawTurns.forEach(turn => turn.remove());
      prompt.before(button);
      return stayedHidden;
    })()`), "Fresh provider turns must stay hidden even while the summary button is detached");
    assert(await page.evaluate(`(async () => {
      const button = ${control};
      const prompt = document.querySelector("[data-message-id=test-summary-prompt]");
      const replacement = prompt.cloneNode(true);
      button.remove();
      prompt.replaceWith(replacement);
      const deadline = performance.now() + 500;
      while (!${control} && performance.now() < deadline) {
        await new Promise(requestAnimationFrame);
      }
      return (${control})?.nextElementSibling === replacement &&
        (${control}).getAttribute("aria-expanded") === "false";
    })()`), "Bridge must remount the collapsed button on message replacement without waiting for the poll");
    const originalTurns = await page.evaluate(`[...document.querySelectorAll('[data-message-id^="test-summary-"]')]
      .map(node => ({ role: node.dataset.messageAuthorRole, id: node.dataset.messageId, text: node.textContent }))`);
    await page.reload();
    await page.evaluate(`for (const turn of ${JSON.stringify(originalTurns)}) {
      const article = document.createElement("article");
      article.dataset.messageAuthorRole = turn.role;
      article.dataset.messageId = turn.id;
      article.style.whiteSpace = "pre-wrap";
      article.textContent = turn.text;
      document.querySelector("[data-chatgpt-composer]").before(article);
    }`);
    for (let attempt = 0; attempt < 120; attempt++) {
      if (await page.evaluate(`(${control})?.getAttribute("aria-expanded") === "false"`)) break;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert(await page.evaluate(`(${control})?.getAttribute("aria-expanded") === "false"`));
    assert.equal(await page.evaluate("document.body.dataset.summarySends"), undefined);
    console.log(JSON.stringify({ summarized: true }));
  } else if (step === "remove-context") {
    const result = await popup.evaluate(`(async () => {
      const id = ${JSON.stringify(projectId)};
      const row = () => document.querySelector('[data-context-id="' + id + '"]');
      const wait = async (ready) => {
        for (let i = 0; i < 80; i++) {
          if (ready()) return;
          await new Promise(resolve => setTimeout(resolve, 50));
        }
        throw new Error("Context row did not reach expected state");
      };
      const dialog = document.querySelector("#remove-context");
      await wait(row);
      row().querySelector(".remove-icon").click();
      if (!dialog.open) throw new Error("Missing confirmation dialog");
      dialog.querySelector('[value=cancel]').click();
      const { projects } = await chrome.runtime.sendNativeMessage("local.continuum.phase1", { op: "list_projects" });
      if (dialog.open || !row() || !projects.some(project => project.id === id)) {
        throw new Error("Cancel modified saved context");
      }
      row().querySelector(".remove-icon").click();
      dialog.querySelector('[value=remove]').click();
      await wait(() => !row() && !dialog.open);
      return { removed: true };
    })()`);
    console.log(JSON.stringify(result));
  } else if (step === "context-answer") {
    const request = await popup.evaluate(`(async () => {
      const $ = selector => document.querySelector(selector);
      $("#request-panel").open = true;
      $("#refresh-requests").click();
      for (let i = 0; i < 80; i++) {
        const button = $("#context-requests .request-action");
        if (button && !button.disabled) {
          button.click();
          break;
        }
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      for (let i = 0; i < 80; i++) {
        if ($("#context-status").textContent.startsWith("Review and send")) break;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      if (!$("#context-status").textContent.startsWith("Review and send")) {
        throw new Error($("#context-status").textContent);
      }
      const { requests } = await chrome.runtime.sendNativeMessage("local.continuum.phase1", {
        op: "context_requests", project_id: ${JSON.stringify(projectId)},
      });
      return requests.find(request => request.requested_by === "agent" && request.answer === null);
    })()`);
    const inserted = await page.evaluate(`(() => {
      const editor = document.querySelector("[contenteditable=true]");
      if (document.body.dataset.submitted || !editor.innerText.includes("What is the synthetic acceptance marker?")) {
        throw new Error("Expected the request draft without submission");
      }
      function append(role, id, content) {
        const element = document.createElement("article");
        element.dataset.messageAuthorRole = role;
        element.dataset.messageId = id;
        element.style.whiteSpace = "pre-wrap";
        element.textContent = content;
        document.querySelector("main").append(element);
      }
      append("user", "request-fixture", editor.innerText);
      append("assistant", "reply-fixture", "Synthetic response from Bridge.\\nContinuum reply ${request.id}");
      return true;
    })()`);
    assert(inserted);
    const answered = await popup.evaluate(`(async () => {
      for (let i = 0; i < 80; i++) {
        const { requests } = await chrome.runtime.sendNativeMessage("local.continuum.phase1", {
          op: "context_requests", project_id: ${JSON.stringify(projectId)},
        });
        if (requests.find(entry => entry.id === ${request.id})?.answer === "Synthetic response from Bridge.") {
          const refresh = document.querySelector("#refresh-requests");
          refresh.click();
          for (let attempt = 0; attempt < 50; attempt++) {
            if (document.querySelector("#context-requests").textContent.includes("Synthetic response from Bridge.")) return true;
            await new Promise(resolve => setTimeout(resolve, 50));
          }
          return false;
        }
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      return false;
    })()`);
    console.log(JSON.stringify({ answered }));
  }
} finally {
  await Promise.all([popup.close(), page.close()]);
}
