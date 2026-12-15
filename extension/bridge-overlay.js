export async function mountBridgePanel(expectedUrl, frameUrl, frameOrigin) {
  if (location.href !== expectedUrl) return false;
  const current = globalThis.continuumBridgePanel;
  if (current?.dialog.isConnected && current.dialog.open && current.url === expectedUrl) {
    current.frame.focus();
    return current.ready;
  }
  if (current?.dialog.open) current.dialog.close();

  const host = document.createElement("div");
  host.dataset.continuumBridgePanel = "";
  const shadow = host.attachShadow({ mode: "closed" });
  const style = new CSSStyleSheet();
  style.replaceSync(`
    dialog {
      box-sizing: border-box;
      width: min(640px, calc(100% - 24px));
      height: min(540px, calc(100% - 24px));
      max-width: none;
      max-height: none;
      padding: 0;
      border: 1px solid light-dark(#d7dfed, #36445e);
      border-radius: 18px;
      background: light-dark(#fff, #171f2f);
      color-scheme: light dark;
      box-shadow: 0 16px 54px #0004;
      overflow: hidden;
    }
    dialog::backdrop { background: #080f1d88; }
    iframe { display: block; width: 100%; height: 100%; border: 0; }
  `);
  shadow.adoptedStyleSheets = [style];
  const dialog = document.createElement("dialog");
  dialog.setAttribute("aria-label", "Continuum Bridge");
  const frame = document.createElement("iframe");
  frame.title = "Continuum Bridge";
  frame.src = frameUrl;
  dialog.append(frame);
  shadow.append(dialog);
  const events = new AbortController();
  const { signal } = events;
  const ready = new Promise(resolve => {
    const timeout = setTimeout(() => {
      dialog.close();
      resolve(false);
    }, 4000);
    window.addEventListener("message", event => {
      if (event.source !== frame.contentWindow || event.origin !== frameOrigin) return;
      if (event.data === "continuum-panel-ready" && location.href === expectedUrl) {
        clearTimeout(timeout);
        resolve(true);
      }
      if (event.data === "continuum-close-panel") dialog.close();
    }, { signal });
    window.navigation?.addEventListener("navigatesuccess", () => {
      if (location.href !== expectedUrl) dialog.close();
    }, { signal });
    dialog.addEventListener("click", event => {
      if (event.target === dialog) dialog.close();
    }, { signal });
    dialog.addEventListener("close", () => {
      clearTimeout(timeout);
      events.abort();
      host.remove();
      if (globalThis.continuumBridgePanel?.dialog === dialog) delete globalThis.continuumBridgePanel;
      resolve(false);
    }, { once: true });
  });
  globalThis.continuumBridgePanel = { dialog, frame, ready, url: expectedUrl };
  document.documentElement.append(host);
  dialog.showModal();
  return ready;
}
