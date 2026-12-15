// Development-only diagnostics. Launch a visible Brave session using the caller's
// approved profile and print counts from the one authorized conversation.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { summaryPrompt, submitSummary } from "../extension/summary.js";

const [selected, profile] = process.argv.slice(2);
const temporaryBridge = process.env.CONTINUUM_TEST_BRIDGE_PATH;
if (temporaryBridge && !temporaryBridge.startsWith("/")) {
  process.stderr.write("CONTINUUM_TEST_BRIDGE_PATH must be absolute.\n");
  process.exit(2);
}
if (!/^https:\/\/chatgpt\.com\/c\/[A-Za-z0-9_-]{1,128}$/.test(selected ?? "") ||
    (profile !== undefined && !profile.startsWith("/")) || process.argv.length > 4) {
  process.stderr.write("Usage: node scripts/brave-live-cdp.mjs AUTHORIZED_URL [ABSOLUTE_USER_DATA_DIR]\n");
  process.exit(2);
}

const args = ["--remote-debugging-pipe", "--profile-directory=Default"];
if (process.env.CONTINUUM_TEST_ACCESSIBILITY === "1") args.push("--force-renderer-accessibility");
if (process.env.WAYLAND_DISPLAY && !process.env.DISPLAY) args.push("--ozone-platform=wayland");
if (profile) args.push(`--user-data-dir=${profile}`);
// Restore the existing session instead of appending a second copy of the test URL.
const browser = spawn("brave", [...args, "--restore-last-session"], {
  stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"],
});

const pending = new Map();
const bridgeWorlds = new Map();
let sequence = 0;
let buffer = "";
let transportFailure;
function failTransport() {
  transportFailure = new Error("CDP pipe closed. Check whether Brave forwarded the URL to an existing session.");
  for (const callback of pending.values()) callback.reject(transportFailure);
}
browser.on("error", failTransport);
browser.on("exit", failTransport);
for (const pipe of [browser.stdio[3], browser.stdio[4]]) pipe.on("error", failTransport);
browser.stdio[4].setEncoding("utf8").on("data", (chunk) => {
  buffer += chunk;
  let end;
  while ((end = buffer.indexOf("\0")) !== -1) {
    const event = JSON.parse(buffer.slice(0, end));
    if (event.method === "Runtime.executionContextCreated" &&
        event.params.context.name === "Continuum Bridge") {
      bridgeWorlds.set(event.sessionId, event.params.context.id);
    }
    if (event.method === "Runtime.executionContextsCleared") bridgeWorlds.delete(event.sessionId);
    buffer = buffer.slice(end + 1);
    const callback = pending.get(event.id);
    if (!callback) continue;
    if (event.error) callback.reject(new Error("CDP rejected the diagnostic command."));
    else callback.resolve(event.result);
  }
});

async function send(method, params = {}, sessionId) {
  if (transportFailure) throw transportFailure;
  const id = ++sequence;
  let timer;
  try {
    return await new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      timer = setTimeout(() => reject(new Error(`Timed out during ${method}.`)), 8000);
      browser.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + "\0");
    });
  } finally {
    clearTimeout(timer);
    pending.delete(id);
  }
}

const source = readFileSync(new URL("../extension/providers/chatgpt/adapter.js", import.meta.url), "utf8").replace(/^export /gm, "");
async function measureSummaryToggle() {
  const { targetInfos } = await send("Target.getTargets");
  const target = targetInfos.find(({ type, url }) => type === "page" && url === selected);
  if (!target) return { selected_page_ready: false };
  const { sessionId } = await send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
  try {
    const { result } = await send("Runtime.evaluate", {
      expression: `(async () => {
        if (location.href !== ${JSON.stringify(selected)}) return null;
        const button = document.querySelector('button[data-continuum-summary][aria-expanded=false]');
        if (!button) return null;
        const wait = () => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        button.scrollIntoView({ block: "center", behavior: "instant" });
        await wait();
        const top = button.getBoundingClientRect().top;
        button.click();
        await wait();
        const opened = button.getAttribute("aria-expanded") === "true";
        const masks = [...(button.nextElementSibling?.querySelectorAll("[data-continuum-summary-marker]") ?? [])];
        const hiddenMarkers = masks.filter(marker => getComputedStyle(marker).display === "none" &&
          marker.textContent.includes(marker.dataset.continuumSummaryMarker)).length;
        const openDelta = button.getBoundingClientRect().top - top;
        const revealing = button.nextElementSibling?.getAnimations().some(animation =>
          animation.effect.getKeyframes().some(frame => frame.clipPath?.includes("100%")));
        button.click();
        await wait();
        const closed = button.getAttribute("aria-expanded") === "false";
        const closeDelta = button.getBoundingClientRect().top - top;
        const id = button.dataset.continuumSummary;
        const started = performance.now();
        button.remove();
        const find = () => document.querySelector('button[data-continuum-summary="' + id + '"]');
        while (!find() && performance.now() - started < 500) await wait();
        return { opened, closed,
          remount_ms: find() ? Math.round(performance.now() - started) : null,
          revealing, hiddenMarkers, reducedMotion: matchMedia("(prefers-reduced-motion: reduce)").matches, openDelta, closeDelta,
          icons: button.querySelectorAll("svg").length };
      })()`,
      returnByValue: true, awaitPromise: true,
    }, sessionId);
    return { summary_toggle: result.value ?? null };
  } finally {
    await send("Target.detachFromTarget", { sessionId });
  }
}

async function inspectSelected() {
  const { targetInfos } = await send("Target.getTargets");
  const target = targetInfos.find(({ type, url }) => type === "page" && url === selected);
  if (!target) return { selected_page_ready: false };
  const { sessionId } = await send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
  try {
    const expression = `(() => {
      if (location.href !== ${JSON.stringify(selected)}) return { selected_page_ready: false };
      ${source}
      const { capture, omitted } = extractChatGpt();
      return {
        selected_page_ready: true,
        document_state: document.readyState,
        challenge_page: /just a moment/i.test(document.title),
        sign_in_visible: [...document.querySelectorAll("button, a")].some(node => /^(log in|sign in|masuk)$/i.test(node.innerText.trim())),
        legacy_nodes: document.querySelectorAll("main [data-message-author-role]").length,
        virtual_turns: document.querySelectorAll("main [data-virtualized-turn]").length,
        composer_wrappers: document.querySelectorAll('main [data-chatgpt-composer]').length,
        prompt_editors: document.querySelectorAll('#prompt-textarea[contenteditable="true"]').length,
        prompt_in_main: Boolean(document.querySelector('main #prompt-textarea')),
        collapsed_summaries: document.querySelectorAll('button[data-continuum-summary][aria-expanded="false"]').length,
        expanded_summaries: document.querySelectorAll('button[data-continuum-summary][aria-expanded="true"]').length,
        summary_setting: Boolean(document.querySelector('[data-continuum-chat-controls]')?.shadowRoot
          ?.querySelector('input[type=checkbox]')),
        empty_composer: [...document.querySelectorAll('main [data-chatgpt-composer] [contenteditable="true"]')]
          .some(node => node.getClientRects().length && !node.innerText.trim() &&
            !node.querySelector("img, video, [contenteditable=false]")),
        composer_button_structure: [...document.querySelectorAll("main button")]
          .filter(button => /send|submit|stop/i.test([button.getAttribute("aria-label"), button.title,
            button.getAttribute("data-testid"), button.id].filter(Boolean).join(" ")))
          .map(button => ({
            send_label: /^(send|kirim)( message| pesan)?$/i.test(button.getAttribute("aria-label") ?? ""),
            testid: button.getAttribute("data-testid")?.match(/^[a-z-]{1,40}$/)?.[0] ?? null,
            id: button.id.match(/^[a-z-]{1,40}$/)?.[0] ?? null,
            submit: button.type === "submit",
            in_composer: Boolean(button.closest("[data-chatgpt-composer]")),
            visible: button.checkVisibility(),
          })).slice(0, 12),
        summary_send_control: Boolean(document.querySelector('main [data-chatgpt-composer] button[data-testid="send-button"]')),
        prompt_form: Boolean(document.querySelector('#prompt-textarea')?.closest('form')),
        composer_editors: [...document.querySelectorAll('main [data-chatgpt-composer] [contenteditable], main [data-chatgpt-composer] textarea')]
          .slice(0, 5).map(node => ({ tag: node.localName,
            id: node.id === "prompt-textarea" ? node.id : null,
            editable: node.getAttribute("contenteditable"), visible: Boolean(node.getClientRects().length) })),
        inline_panel: Boolean(document.querySelector('[data-continuum-chat-controls]')),
        inline_status: document.querySelector('[data-continuum-chat-controls]')?.shadowRoot
          ?.querySelector('[role="status"]')?.textContent ?? null,
        supported_messages: capture?.messages.length ?? 0,
        known_ids: capture?.messages.filter(message => message.source_id).length ?? 0,
        partial: capture?.partial ?? null,
        omitted: omitted ?? 0
      };
    })()`;
    const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, returnByValue: true }, sessionId);
    if (exceptionDetails) throw new Error("Adapter evaluation failed.");
    return result.value;
  } finally {
    await send("Target.detachFromTarget", { sessionId });
  }
}

async function checkRefresh(requireSummaries = false) {
  const { targetInfos } = await send("Target.getTargets");
  const targets = targetInfos.filter(({ type, url }) => type === "page" && url === selected);
  if (targets.length === 0) return { refresh_test: "authorized tab not found" };
  let [target] = targets;
  if (targets.length > 1) {
    target = undefined;
    for (const candidate of targets) {
      const { sessionId } = await send("Target.attachToTarget", { targetId: candidate.targetId, flatten: true });
      try {
        const { result } = await send("Runtime.evaluate", { expression: "document.hasFocus()", returnByValue: true }, sessionId);
        if (result.value) { target = candidate; break; }
      } finally {
        await send("Target.detachFromTarget", { sessionId });
      }
    }
    if (!target) return { refresh_test: "no focused authorized tab among existing duplicates" };
  }
  const { sessionId } = await send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
  const marker = "continuum-live-refresh-check";
  try {
    await send("Runtime.enable", {}, sessionId);
    await send("Runtime.evaluate", { expression: `window[${JSON.stringify(marker)}] = true` }, sessionId);
    await send("Page.enable", {}, sessionId);
    if (requireSummaries) await send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => {
      if (window !== top) return;
      window.continuumRefreshProbe = { sampled: 0, visibleMarkerFrames: 0 };
      const sample = () => {
        if (location.href !== ${JSON.stringify(selected)} || performance.now() > 20000) return;
        const turns = document.querySelectorAll("main [data-message-id], main [data-chatgpt-search-message-ids]");
        if (turns.length) window.continuumRefreshProbe.sampled++;
        if ([...turns].some(turn => turn.checkVisibility({ checkVisibilityCSS: true }) &&
          turn.innerText.includes("[Continuum Summary: "))) {
          window.continuumRefreshProbe.visibleMarkerFrames++;
        }
        if (!document.querySelector("button[data-continuum-summary]")) requestAnimationFrame(sample);
      };
      requestAnimationFrame(sample);
    })()` }, sessionId);
    await send("Page.reload", {}, sessionId);
    const start = performance.now();
    while (performance.now() - start < 20000) {
      const { result } = await send("Runtime.evaluate", { expression: `(() => {
        if (location.href !== ${JSON.stringify(selected)} || window[${JSON.stringify(marker)}]) return null;
        const root = document.querySelector("[data-continuum-chat-controls]")?.shadowRoot;
        const button = root?.querySelector("button");
        const summaries = document.querySelectorAll("button[data-continuum-summary]").length;
        return button && !button.disabled && button.getClientRects().length && (!${requireSummaries} || summaries)
          ? { button: button.textContent.trim(), status: root.querySelector('[role="status"]').textContent,
              summaries, flash_probe: window.continuumRefreshProbe }
          : null;
      })()`, returnByValue: true }, sessionId).catch(() => ({ result: null }));
      if (result?.value) return { refresh_test: "PASS", elapsed_ms: Math.round(performance.now() - start), ...result.value };
      await new Promise(resolve => setTimeout(resolve, 150));
    }
    const contextId = bridgeWorlds.get(sessionId);
    let bridgeStartup;
    if (contextId) {
      const { result } = await send("Runtime.evaluate", {
        contextId, awaitPromise: true, returnByValue: true,
        expression: `(async () => {
          if (location.href !== ${JSON.stringify(selected)}) return null;
          return {
            bootstrap: globalThis.continuumSyncEntryInstalled === true,
            extension_id: chrome.runtime.id,
            extension_version: chrome.runtime.getManifest().version,
            response: await chrome.runtime.sendMessage({type:"continuum-start",url:location.href})
              .catch(error => ({error:error.message})),
          };
        })()`,
      }, sessionId);
      bridgeStartup = result?.value;
    }
    const worker = (await send("Target.getTargets")).targetInfos.find(({ type, url }) =>
      type === "service_worker" && bridgeStartup?.extension_id &&
      url === `chrome-extension://${bridgeStartup.extension_id}/sync-worker.js`);
    if (worker) {
      const attached = await send("Target.attachToTarget", { targetId: worker.targetId, flatten: true });
      try {
        const { result } = await send("Runtime.evaluate", {
          awaitPromise: true, returnByValue: true,
          expression: `(async () => {
            const tabs = await chrome.tabs.query({url: ${JSON.stringify(selected)}});
            if (tabs.length !== 1) return { authorized_tabs: tabs.length };
            try {
              await chrome.scripting.executeScript({target:{tabId:tabs[0].id},files:["sync-entry.js"]});
              return { injected: true };
            } catch (error) { return { injected: false, error: error.message }; }
          })()`,
        }, attached.sessionId);
        bridgeStartup = { ...bridgeStartup, worker: result?.value };
      } finally {
        await send("Target.detachFromTarget", attached);
      }
    }
    return { refresh_test: "FAIL", bridge_isolated_world: Boolean(contextId), bridge_startup: bridgeStartup, ...await inspectSelected() };
  } finally {
    await send("Target.detachFromTarget", { sessionId });
  }
}

// Only target the authorized conversation and the explicitly selected extension.
async function inspectAction(extensionId) {
  const { extensions } = await send("Extensions.getExtensions");
  const bridge = extensions.find(({ id, name, enabled }) =>
    id === extensionId && name === "Continuum Bridge" && enabled);
  if (!bridge) return { bridge_enabled: false };
  const { targetInfos } = await send("Target.getTargets", { filter: [{ type: "tab" }] });
  const target = targetInfos.find(({ url }) => url === selected);
  if (!target) return { bridge_enabled: true, authorized_tab_found: false };
  await send("Target.activateTarget", { targetId: target.targetId });
  await send("Extensions.triggerAction", { id: extensionId, targetId: target.targetId });
  const popup = "chrome-extension://" + extensionId + "/bridge.html";
  const deadline = Date.now() + 2000;
  while (Date.now() < deadline) {
    const { targetInfos: targets } = await send("Target.getTargets", { filter: [{}] });
    const popupTarget = targets.find(({ url }) => url === popup);
    if (popupTarget) {
      const { sessionId } = await send("Target.attachToTarget", {
        targetId: popupTarget.targetId, flatten: true
      });
      try {
        const expression = `(async () => {
          const find = id => document.getElementById(id);
          const until = async ready => {
            const end = performance.now() + 5000;
            while (!ready() && performance.now() < end) {
              await new Promise(resolve => setTimeout(resolve, 50));
            }
            return ready();
          };
          if (!await until(() => find("check-host") && find("context-list"))) return { popup_ready: false };
          find("check-host").click();
          await until(() => find("host-status").textContent && !find("check-host").disabled);
          return { popup_ready: true, host_status: find("host-status").textContent };
        })()`;
        const { result, exceptionDetails } = await send("Runtime.evaluate", {
          expression, awaitPromise: true, returnByValue: true
        }, sessionId);
        if (exceptionDetails) throw new Error("Popup evaluation failed.");
        return { bridge_enabled: true, action_accepted: true, ...result.value };
      } finally {
        await send("Target.detachFromTarget", { sessionId });
      }
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  return { bridge_enabled: true, action_accepted: true, popup_inspectable: false };
}

async function reloadInstalledBridge(id) {
  const { targetInfos } = await send("Target.getTargets");
  const pages = targetInfos.filter(({ type }) => type === "page");
  let anchor = pages.find(({ url }) => url === selected);
  if (!anchor) {
    const windows = await Promise.all(pages.map(({ targetId }) => send("Browser.getWindowForTarget", { targetId })));
    if (new Set(windows.map(({ windowId }) => windowId)).size === 1) [anchor] = pages;
  }
  if (!anchor) throw new Error("Could not identify the existing Brave window for the Extensions tab.");
  const { windowId } = await send("Browser.getWindowForTarget", { targetId: anchor.targetId });
  await send("Target.activateTarget", { targetId: anchor.targetId });
  const { targetId } = await send("Target.createTarget", {
    url: "brave://extensions/", newWindow: false, background: true,
  });
  try {
    const tab = await send("Browser.getWindowForTarget", { targetId });
    if (tab.windowId !== windowId) throw new Error("Brave opened Extensions outside the authorized window.");
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const { result } = await send("Runtime.evaluate", {
      expression: `(async () => {
        for (let attempt = 0; attempt < 60; attempt++) {
          const manager = document.querySelector("extensions-manager")?.shadowRoot;
          const list = manager?.querySelector("extensions-item-list")?.shadowRoot;
          const item = [...(list?.querySelectorAll("extensions-item") ?? [])]
            .find(item => item.data?.id === ${JSON.stringify(id)});
          const reload = item?.shadowRoot?.querySelector("#dev-reload-button");
          if (reload && !reload.hidden && !reload.disabled) { reload.click(); return true; }
          await new Promise(resolve => setTimeout(resolve, 100));
        }
        return false;
      })()`, awaitPromise: true, returnByValue: true
    }, sessionId);
    return { reloaded: result.value === true };
  } finally {
    const { success } = await send("Target.closeTarget", { targetId });
    if (!success) throw new Error("Could not close the temporary Extensions tab.");
  }
}

// Recover a verified unsent test draft after diagnosing the failed send control.
async function sendPreparedSummary(marker) {
  const { targetInfos } = await send("Target.getTargets");
  const target = targetInfos.find(({ type, url }) => type === "page" && url === selected);
  if (!target) return { prepared_summary_sent: false };
  const { sessionId } = await send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
  try {
    const expression = `(() => {
      ${source}
      const messages = extractChatGpt().capture?.messages;
      if (!messages?.some(message => message.source_id) ||
          messages.some(message => message.content.includes(${JSON.stringify(marker)}))) return false;
      return (${submitSummary})(${JSON.stringify(selected)}, ${JSON.stringify(summaryPrompt(marker))}, true);
    })()`;
    const { result } = await send("Runtime.evaluate", {
      expression, awaitPromise: true, returnByValue: true
    }, sessionId);
    return { prepared_summary_sent: result.value === true };
  } finally {
    await send("Target.detachFromTarget", { sessionId });
  }
}

async function setSummaryConsent(enabled) {
  const status = await inspectSelected();
  if (enabled && (!status.known_ids || !status.empty_composer || status.challenge_page)) {
    return { summary_consent: "blocked", ...status };
  }
  const { targetInfos } = await send("Target.getTargets");
  const target = targetInfos.find(({ type, url }) => type === "page" && url === selected);
  if (!target) return { summary_consent: "missing selected target" };
  const { sessionId } = await send("Target.attachToTarget", { targetId: target.targetId, flatten: true });
  try {
    const { result } = await send("Runtime.evaluate", {
      expression: `(() => {
        if (location.href !== ${JSON.stringify(selected)}) return "navigated";
        const checkbox = document.querySelector("[data-continuum-chat-controls]")?.shadowRoot
          ?.querySelector("input[type=checkbox]");
        if (!checkbox || checkbox.disabled) return "unavailable";
        if (checkbox.checked === ${enabled}) return "unchanged";
        checkbox.closest("details").open = true;
        checkbox.focus();
        return checkbox.getRootNode().activeElement === checkbox ? "focused" : "unavailable";
      })()`, returnByValue: true
    }, sessionId);
    if (result.value !== "focused") return { summary_consent: result.value };
    for (const type of ["keyDown", "keyUp"]) {
      await send("Input.dispatchKeyEvent", { type, key: " ", code: "Space", windowsVirtualKeyCode: 32 }, sessionId);
    }
    return { summary_consent: "toggle dispatched" };
  } finally {
    await send("Target.detachFromTarget", { sessionId });
  }
}

try {
  await send("Browser.getVersion");
  if (temporaryBridge) {
    const { id } = await send("Extensions.loadUnpacked", { path: temporaryBridge });
    console.log(JSON.stringify({ temporary_bridge_id: id }));
  }
  console.log("Private CDP pipe ready. Type check, refresh, or close.");
  console.log(JSON.stringify(await inspectSelected()));
  const input = createInterface({ input: process.stdin });
  browser.once("exit", () => input.close());
  for await (const line of input) {
    if (line.trim() === "close") break;
    if (line.trim() === "summary-toggle") console.log(JSON.stringify(await measureSummaryToggle()));
    if (line.trim() === "check") console.log(JSON.stringify(await inspectSelected()));
    if (line.trim() === "refresh" || line.trim() === "summary-refresh") {
      console.log(JSON.stringify(await checkRefresh(line.trim() === "summary-refresh")));
    }
    if (line.trim() === "summary-on" || line.trim() === "summary-off") {
      try {
        console.log(JSON.stringify(await setSummaryConsent(line.trim() === "summary-on")));
      } catch (error) {
        console.log(JSON.stringify({ summary_error: error.message }));
      }
    }
    const reload = /^reload ([a-p]{32})$/.exec(line.trim());
    if (reload) {
      try {
        console.log(JSON.stringify(await reloadInstalledBridge(reload[1])));
      } catch (error) {
        console.log(JSON.stringify({ reload_error: error.message }));
      }
    }
    const prepared = /^send-prepared ([a-f0-9]{32})$/.exec(line.trim());
    if (prepared) console.log(JSON.stringify(await sendPreparedSummary(`[Continuum Summary: ${prepared[1]}]`)));
    const action = /^action ([a-p]{32})$/.exec(line.trim());
    if (action) {
      try {
        const status = await inspectSelected();
        console.log(JSON.stringify(status.selected_page_ready
          ? await inspectAction(action[1])
          : { action_deferred: true, supported_messages: status.supported_messages ?? 0 }));
      } catch (error) {
        console.log(JSON.stringify({ action_error: error.message }));
      }
    }
  }
  if (!transportFailure) await send("Browser.close").catch(() => {});
} catch (error) {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
  browser.unref();
  browser.stdio[3].destroy();
  browser.stdio[4].destroy();
}
