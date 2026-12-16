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

async function read(pathname, type) {
  if (!target) {
    const file = pathname.endsWith('/') ? `${pathname}index.html` : pathname;
    return readFile(new URL(file.slice(1), build), 'utf8');
  }
  const response = await fetch(new URL(pathname, origin), { signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, 200, `${pathname} HTTP status`);
  const contentType = response.headers.get('content-type') ?? '';
  assert.ok(type.test(contentType), `${pathname} unexpected Content-Type: ${contentType}`);
  return response.text();
}

const html = /^text\/html\b/;
const plain = /^text\/plain\b/;
const checks = new Map([
  ...Array.from(pages.keys(), (path) => [path, html]),
  ['/llms.txt', plain],
  ['/agent-guide.md', /^text\/(?:markdown|plain)\b/],
  ['/continuum.svg', /^image\/svg\+xml\b/],
  ['/styles.css', /^text\/css\b/],
  ['/docs.js', /^(?:text|application)\/(?:x-)?javascript\b/]
]);
const bodies = new Map();
const failures = [];

async function check(path, type) {
  try {
    const body = await read(path, type);
    assert.ok(body.trim(), `${path} is empty`);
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
  const pageUrl = new URL(page, origin);
  const links = [...body.matchAll(/\bhref="([^"]+)"/g)].map(([, href]) => new URL(href, pageUrl));
  for (const path of pages.keys()) {
    if (!links.some((link) => link.origin === origin.origin && link.pathname === path)) {
      failures.push(`${page} does not link ${path}`);
    }
  }
  const stylesheets = links.filter((link) => link.pathname.startsWith('/_app/immutable/assets/') &&
    link.pathname.endsWith('.css'));
  if (!stylesheets.length) failures.push(`${page} has no built stylesheet`);
  for (const { pathname } of stylesheets) assetChecks.set(pathname, /^text\/css\b/);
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
