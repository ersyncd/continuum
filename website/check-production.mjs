import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const target = process.argv[2];
const origin = target ? new URL('/', target) : new URL('https://continuum-bridge.vercel.app/');
const build = new URL('./build/', import.meta.url);
const pages = new Map([
  ['/', 'Overview'],
  ['/install/', 'Installation'],
  ['/getting-started/', 'Getting started'],
  ['/agents/', 'Coding agents'],
  ['/reference/', 'MCP reference'],
  ['/data/', 'Data &amp; recovery'],
  ['/troubleshooting/', 'Troubleshooting']
]);
const immutable = '/_app/immutable/';

async function read(pathname, type) {
  if (!target) {
    const file = pathname.endsWith('/') ? `${pathname}index.html` : pathname;
    return readFile(new URL(file.slice(1), build), 'utf8');
  }
  const url = new URL(pathname, origin);
  const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, 200, `${pathname} HTTP status`);
  const contentType = response.headers.get('content-type') ?? '';
  assert.ok(type.test(contentType), `${pathname} unexpected Content-Type: ${contentType}`);
  if (pathname.startsWith(immutable)) {
    const cache = response.headers.get('cache-control') ?? '';
    assert.match(cache, /\bmax-age=31536000\b/);
    assert.match(cache, /\bimmutable\b/);
  } else if (pages.has(pathname) || pathname.endsWith('/__data.json')) {
    const cache = response.headers.get('cache-control') ?? '';
    assert.match(cache, /\bmax-age=0\b/);
    assert.match(cache, /\bmust-revalidate\b/);
    const etag = response.headers.get('etag');
    assert.ok(etag, `${pathname} requires an ETag for revalidation`);
    const cached = await fetch(url, {
      headers: { 'If-None-Match': etag }, signal: AbortSignal.timeout(15000)
    });
    assert.equal(cached.status, 304, `${pathname} conditional request`);
  }
  return response.text();
}

const html = /^text\/html\b/;
const plain = /^text\/plain\b/;
const javascript = /^(?:text|application)\/(?:x-)?javascript\b/;
const css = /^text\/css\b/;
const json = /^application\/json\b/;
const checks = new Map([
  ...Array.from(pages.keys(), (path) => [path, html]),
  ['/llms.txt', plain],
  ['/agent-guide.md', /^text\/(?:markdown|plain)\b/],
  ['/continuum.svg', /^image\/svg\+xml\b/],
  ['/styles.css', css],
  ['/docs.js', javascript]
]);
const bodies = new Map();
const failures = [];

async function check(path, type) {
  try {
    const body = await read(path, type);
    assert.ok(body.trim(), `${path} is empty`);
    if (type === json) assert.equal(JSON.parse(body).type, 'data', `${path} must contain prerendered route data`);
    if (pages.has(path)) {
      assert.match(body, /<main id="content"/);
      assert.ok(body.includes(`<title>${pages.get(path)} · Continuum Docs</title>`), `${path} served the wrong page`);
    }
    bodies.set(path, body);
    console.log(`PASS ${path}`);
  } catch (error) {
    failures.push(`${path}: ${error.message}`);
  }
}

await Promise.all([...checks].map(([path, type]) => check(path, type)));

const assetChecks = new Map();
for (const page of pages.keys()) {
  const body = bodies.get(page);
  if (!body) continue;
  for (const [block] of body.matchAll(/<pre\b[^>]*>\s*<code\b[^>]*>/g)) {
    if (!/\bdata-language="(?:plaintext|shell|bash|zsh|fish|powershell)"/.test(block)) {
      failures.push(`${page} has a code block without a supported language label`);
    }
  }
  const pageUrl = new URL(page, origin);
  const links = [...body.matchAll(/\bhref="([^"]+)"/g)].map(([, href]) => new URL(href, pageUrl));
  for (const path of pages.keys()) {
    if (!links.some((link) => link.origin === origin.origin && link.pathname === path)) {
      failures.push(`${page} does not link ${path}`);
    }
  }
  const stylesheets = [...body.matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*>/g)];
  const stylesheet = stylesheets[0]?.[0].match(/\bhref="([^"]+)"/)?.[1];
  const stylePath = stylesheet && new URL(stylesheet, pageUrl).pathname;
  if (stylesheets.length !== 1 || !stylePath?.startsWith(immutable)) {
    failures.push(`${page} must use one fingerprinted stylesheet`);
  } else {
    assetChecks.set(stylePath, css);
  }
  const router = body.match(/import\("([^"]+\/_app\/immutable\/[^"]+\.js)"\)/)?.[1];
  const routerPath = router && new URL(router, pageUrl).pathname;
  if (!routerPath?.startsWith(immutable)) {
    failures.push(`${page} is missing its fingerprinted router bundle`);
  } else {
    assetChecks.set(routerPath, javascript);
  }
  assetChecks.set(page + '__data.json', json);

  const scripts = [...body.matchAll(/<script\b[^>]*\bsrc="([^"]+)"[^>]*>/g)];
  const scriptPath = scripts.length === 1 && new URL(scripts[0][1], pageUrl).pathname;
  if (!scriptPath || !scriptPath.startsWith(immutable) || !/\sdefer(?:\s|=|>)/.test(scripts[0][0])) {
    failures.push(`${page} must use one deferred fingerprinted script`);
  } else {
    assetChecks.set(scriptPath, javascript);
  }
}
await Promise.all([...assetChecks].map(([path, type]) => check(path, type)));

const agents = bodies.get('/agents/');
if (agents && !['agent-guide.md', 'llms.txt'].every((path) => agents.includes(path))) {
  failures.push('Coding agents page is missing the guide or index link');
}
const index = bodies.get('/llms.txt');
if (index) {
  const links = [...index.matchAll(/\]\((https:\/\/continuum-bridge\.vercel\.app\/[^)]+)\)/g)]
    .map(([, link]) => new URL(link).pathname);
  for (const path of ['/agent-guide.md', '/reference/', '/install/', '/agents/']) {
    if (!links.includes(path)) failures.push(`Agent index does not link ${path}`);
  }
  for (const path of links) {
    if (!bodies.has(path)) failures.push(`Agent index target is unavailable: ${path}`);
  }
}
const guide = bodies.get('/agent-guide.md');
if (guide && !guide.startsWith('# Continuum guide for AI agents')) {
  failures.push('Agent guide did not return Markdown');
}

if (target) {
  await Promise.all([...pages.keys()].filter((path) => path !== '/').map(async (path) => {
    const legacy = `${path.slice(0, -1)}.html`;
    try {
      const response = await fetch(new URL(legacy, origin), {
        redirect: 'manual', signal: AbortSignal.timeout(15000)
      });
      assert.equal(response.status, 308);
      assert.equal(new URL(response.headers.get('location'), origin).href, new URL(path, origin).href);
      console.log(`PASS ${legacy} → ${path}`);
    } catch (error) {
      failures.push(`${legacy}: expected permanent redirect to ${path} (${error.message})`);
    }
  }));
}

for (const failure of failures) console.error(`FAIL ${failure}`);
if (failures.length) process.exitCode = 1;
