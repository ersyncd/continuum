import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { extractChatGpt } from "../extension/providers/chatgpt/adapter.js";
import { matchedReply, requestPrompt } from "../extension/chat-controls.js";

// Narrow DOM double for the sanitized fixture's article elements.
const html = readFileSync(new URL("./fixtures/chatgpt.html", import.meta.url), "utf8");
const articles = Array.from(html.matchAll(/<article ([^>]+)>([^<]+)<\/article>/g), ([, attributes, content]) => {
  const fields = Object.fromEntries(Array.from(attributes.matchAll(/(data-[a-z-]+)="([^"]+)"/g), ([, name, value]) => [name, value]));
  const article = {
    parentElement: { closest: () => null },
    getClientRects: () => attributes.includes("hidden") ? [] : [{}],
    checkVisibility: () => !attributes.includes("hidden"),
    matches: () => false,
    getAttribute: (name) => fields[name] ?? null,
    closest: () => fields["data-message-id"] ? article : null,
    innerText: content,
  };
  return article;
});
globalThis.location = { origin: "https://chatgpt.com", pathname: "/c/fixture-chat" };
globalThis.document = {
  querySelectorAll(selector) {
    if (selector.includes("stop-button")) return [];
    assert.ok(selector.startsWith("main [data-message-author-role]"));
    return articles;
  },
};
const extraction = extractChatGpt();
assert.equal(extraction.capture.messages.length, 3);
assert.equal(extraction.capture.messages[0].source_id, "user-1");
assert.equal(extraction.capture.messages[2].source_id, null);
assert.equal(extraction.capture.partial, true);
assert.equal(extraction.capture.messages[0].original_at_ms, undefined);
assert.equal(extraction.capture.messages[1].response_state, undefined);
assert.match(extractChatGpt("https://chatgpt.com/c/another").error, /page changed/);
location.pathname = "/new";
assert.match(extractChatGpt().error, /supported ChatGPT/);

location.pathname = "/c/fixture-chat";
const originalNodes = document.querySelectorAll;
document.querySelectorAll = (selector) => selector.includes("stop-button") ? [articles[0]] :
  [articles[0], articles[1]];
assert.equal(extractChatGpt().capture.messages[1].response_state, "streaming");
document.querySelectorAll = (selector) => selector.includes("stop-button") ? [articles[0]] : articles;
assert.equal(extractChatGpt().capture.messages[1].response_state, undefined);
document.querySelectorAll = () => [];
assert.match(extractChatGpt().error, /No supported visible messages/);
document.querySelectorAll = () => [articles[0], articles[0]];
assert.match(extractChatGpt().error, /repeats a message ID/);
const overLimit = { ...articles[2], innerText: "x".repeat(16385) };
document.querySelectorAll = () => [overLimit, articles[0]];
assert.equal(extractChatGpt().omitted, 1);
document.querySelectorAll = originalNodes;

// Sanitized shape from the selected real page. Each virtual turn contains both roles.
const virtualBody = (role, searchIds, selectionIds) => ({
  matches: () => true,
  getAttribute: () => null,
  parentElement: { closest: () => null },
  innerText: role === "user" ? "Halo, synthetic fixture" : "Synthetic response",
  getClientRects: () => [{}],
  checkVisibility: () => true,
  hasAttribute: () => role === "user",
  closest: (selector) => selector === "[data-virtualized-turn]"
    ? { querySelector: (query) => query === `[data-conversation-role="${role}"]` }
    : { getAttribute: () => searchIds },
  querySelectorAll: () => selectionIds.map((id) => ({ getAttribute: () => id })),
});
const virtualNodes = [
  virtualBody("user", "fixture-user", []),
  virtualBody("assistant", "fixture-assistant widget-id", ["fixture-assistant"]),
  virtualBody("assistant", "ambiguous-a ambiguous-b", ["ambiguous-a", "ambiguous-b"]),
];
document.querySelectorAll = (selector) => selector.includes("[data-virtualized-turn]") ? virtualNodes : [];
assert.deepEqual(extractChatGpt().capture.messages.map(({ role, source_id }) => [role, source_id]), [
  ["user", "fixture-user"], ["assistant", "fixture-assistant"], ["assistant", null],
]);
const systemNode = { ...articles[0], getAttribute: () => "system" };
document.querySelectorAll = (selector) => selector.includes("[data-virtualized-turn]")
  ? [systemNode, articles[0], virtualNodes[1]]
  : [systemNode, articles[0]];
assert.deepEqual(extractChatGpt().capture.messages.map(({ source_id }) => source_id), [
  "user-1", "fixture-assistant",
]);
document.querySelectorAll = originalNodes;

const request = { id: 42, question: "What is the synthetic answer?" };
const sent = { role: "user", content: requestPrompt(request) };
const reply = { role: "assistant", content: "BIRU-42\nContinuum reply 42" };
assert.equal(matchedReply([sent, reply], request), "BIRU-42");
assert.equal(matchedReply([{ ...sent, content: sent.content.replace(/\n/g, "\n\n") }, reply], request), "BIRU-42");
assert.equal(matchedReply([sent, { ...reply, response_state: "streaming" }], request), null);
assert.equal(matchedReply([sent, { ...reply, content: "Continuum reply 42" }], request), null);
assert.equal(matchedReply([sent, { ...reply, content: "Wrong\nContinuum reply 41" }], request), null);
assert.equal(matchedReply([sent, reply, sent, reply], request), null);
assert.equal(matchedReply([sent, { role: "user", content: "Other" }, reply], request), null);
assert.equal(matchedReply([sent, { ...reply, content: "😀".repeat(1025) + "\nContinuum reply 42" }], request), null);
console.log(JSON.stringify({ op: "ingest", capture: { ...extraction.capture, project_id: "" } }));

// DeepSeek's virtual turn keys are not treated as stable message identifiers.
const { extractDeepseek } = await import("../extension/providers/deepseek/adapter.js");
const deepseekUrl = new URL("https://chat.deepseek.com/a/chat/s/00000000-0000-4000-8000-000000000001");
globalThis.location = deepseekUrl;
const deepseekTurn = (assistant, innerText) => ({
  getClientRects: () => [{}],
  checkVisibility: () => true,
  querySelectorAll: selector => selector.includes("assistant") === assistant
    ? [{ innerText, getClientRects: () => [{}], checkVisibility: () => true }] : [],
});
document.title = "Synthetic chat - DeepSeek";
document.querySelector = () => null;
document.querySelectorAll = () => [deepseekTurn(false, "Halo"), deepseekTurn(true, "Answer")];
const { capture: deepseek } = extractDeepseek(deepseekUrl.href);
assert.equal(deepseek.provider, "deepseek");
assert.equal(deepseek.title, "Synthetic chat");
assert.equal(deepseek.partial, true);
assert.deepEqual(deepseek.messages.map(({ role, source_id }) => [role, source_id]),
  [["user", null], ["assistant", null]]);
assert.match(extractDeepseek("https://chat.deepseek.com/").error, /saved DeepSeek/);

const { summaryPair, summaryPrompt } = await import("../extension/summary.js");
const markerId = "0123456789abcdef0123456789abcdef";
const entry = { marker: `[Continuum Summary: ${markerId}]` };
const prompt = { role: "user", content: summaryPrompt(entry.marker) };
const summaryReply = { role: "assistant", content: `Synthetic summary\n${entry.marker}` };
assert.equal(summaryPair([prompt, summaryReply], entry), null);
assert.deepEqual(summaryPair([prompt, summaryReply], entry, true), {
  prompt: `summary-user-${markerId}`, reply: `summary-assistant-${markerId}`, text: "Synthetic summary",
});
assert.equal(summaryPair([prompt, { ...summaryReply, response_state: "streaming" }], entry, true), null);
