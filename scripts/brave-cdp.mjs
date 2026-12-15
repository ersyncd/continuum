// Drive the extension page in a disposable Brave process via a loopback CDP port.
const [port, extensionId, operation, key, value] = process.argv.slice(2);
const response = await fetch(
  `http://127.0.0.1:${port}/json/new?${encodeURIComponent(`chrome-extension://${extensionId}/proof.html`)}`,
  { method: "PUT" },
);
if (!response.ok) throw new Error(await response.text());
const target = await response.json();
const socket = new WebSocket(target.webSocketDebuggerUrl);
let id = 0;
await new Promise((resolve, reject) => {
  socket.addEventListener("open", resolve, { once: true });
  socket.addEventListener("error", reject, { once: true });
});

function evaluate(expression) {
  return new Promise((resolve, reject) => {
    const requestId = ++id;
    function onMessage(event) {
      const message = JSON.parse(event.data);
      if (message.id !== requestId) return;
      socket.removeEventListener("message", onMessage);
      const error = message.error ?? message.result.exceptionDetails;
      if (error) reject(new Error(JSON.stringify(error)));
      else resolve(message.result.result.value);
    }
    socket.addEventListener("message", onMessage);
    socket.send(JSON.stringify({
      id: requestId,
      method: "Runtime.evaluate",
      params: { expression, awaitPromise: true, returnByValue: true },
    }));
  });
}

try {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await evaluate("document.readyState === 'complete' && !!document.querySelector('form')")) break;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  const result = await evaluate(`(async () => {
    const [op, key, value] = ${JSON.stringify([operation, key, value])};
    const form = document.querySelector('form');
    form.elements.namedItem('key').value = key;
    form.elements.namedItem('value').value = value;
    form.querySelector('button[value="' + op + '"]').click();
    for (let attempt = 0; attempt < 100; attempt++) {
      const text = document.querySelector('#result').textContent;
      if (text) return JSON.parse(text);
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw new Error('Native Messaging did not respond');
  })()`);
  console.log(JSON.stringify(result));
} finally {
  socket.close();
}
