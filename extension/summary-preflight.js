(() => {
  const savedRoute = location.origin === "https://chat.deepseek.com"
    ? /^\/a\/chat\/s\/[a-f0-9-]{36}\/?$/ : location.origin === "https://gemini.google.com"
    ? /^\/app\/[a-f0-9]{16}\/?$/ : /^\/c\/[A-Za-z0-9_-]{1,128}\/?$/;
  if (!savedRoute.test(location.pathname)) return;
  const root = document.documentElement;
  const attribute = "data-continuum-summary-preflight";
  const release = () => root.removeAttribute(attribute);
  root.setAttribute(attribute, "");
  // Fail open if the browser worker or local host is unavailable.
  const deadline = setTimeout(release, 1200);
  void chrome.runtime.sendMessage({ type: "continuum-summary-preflight", url: location.href })
    .catch(() => {})
    .finally(() => {
      clearTimeout(deadline);
      release();
    });
})();
