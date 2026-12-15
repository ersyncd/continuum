const form = document.querySelector("form");
const result = document.querySelector("#result");

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const op = event.submitter.value;
  const request = { op, key: form.elements.namedItem("key").value };
  if (op === "put") {
    request.value = form.elements.namedItem("value").value;
  }

  result.textContent = "";
  try {
    const response = await chrome.runtime.sendNativeMessage("local.continuum.phase1", request);
    result.textContent = JSON.stringify(response);
  } catch (error) {
    result.textContent = JSON.stringify({ ok: false, error: error.message });
  }
});
