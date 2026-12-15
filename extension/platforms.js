import { extractDeepseek, deepseekComposer } from "./providers/deepseek/adapter.js";
import { extractChatGpt, chatgptComposer } from "./providers/chatgpt/adapter.js";
import { extractGemini, geminiComposer } from "./providers/gemini/adapter.js";

const platforms = [
  { provider: "deepseek", origin: "https://chat.deepseek.com", name: "DeepSeek",
    path: /^\/a\/chat\/s\/([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\/?$/,
    extract: extractDeepseek, composer: deepseekComposer, summaries: true },
  { provider: "chatgpt", origin: "https://chatgpt.com", name: "ChatGPT",
    path: /^\/c\/([A-Za-z0-9_-]{1,128})\/?$/, extract: extractChatGpt, composer: chatgptComposer, summaries: true },
  { provider: "gemini", origin: "https://gemini.google.com", name: "Gemini",
    path: /^\/app\/([a-f0-9]{16})\/?$/, extract: extractGemini, composer: geminiComposer, summaries: true },
];

export function conversationAt(value, includeGeminiLanding = false) {
  if (typeof value !== "string") return null;
  const url = URL.canParse(value) ? new URL(value) : null;
  const platform = platforms.find(({ origin }) => origin === url?.origin);
  if (!platform || url.username || url.password) return null;
  const match = platform.path.exec(url.pathname);
  if (match) return { ...platform, sourceId: match[1] };
  if (includeGeminiLanding && platform.provider === "gemini" && /^\/app\/?$/.test(url.pathname)) {
    return { ...platform, sourceId: null };
  }
  return null;
}
