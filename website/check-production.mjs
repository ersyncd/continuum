import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const target = process.argv[2];
const origin = target ? new URL('/', target) : new URL('https://continuum-bridge.vercel.app/');
const build = new URL('./build/', import.meta.url);
const pages = ['/', '/install.html', '/getting-started.html', '/agents.html', '/reference.html',
  '/data.html', '/troubleshooting.html'];

async function read(pathname, type) {
  if (!target) {
    return readFile(new URL(pathname === '/' ? 'index.html' : pathname.slice(1), build), 'utf8');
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
  ...pages.map((path) => [path, html]),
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
    if (pages.includes(path)) assert.match(body, /<main id="content"/);
    bodies.set(path, body);
    console.log(`PASS ${path}`);
  } catch (error) {
    failures.push(`${path}: ${error.message}`);
  }
}

await Promise.all([...checks].map(([path, type]) => check(path, type)));

const home = bodies.get('/');
if (home) {
  for (const path of pages.slice(1)) {
    if (!home.includes(`href=".${path}"`)) failures.push(`Overview does not link ${path}`);
  }
  const stylesheets = [...home.matchAll(/href="\.(\/_app\/immutable\/assets\/[^"]+\.css)"/g)];
  if (!stylesheets.length) failures.push('Overview has no built stylesheet');
  for (const [, path] of stylesheets) await check(path, /^text\/css\b/);
}

const agents = bodies.get('/agents.html');
if (agents && !['agent-guide.md', 'llms.txt'].every((path) => agents.includes(path))) {
  failures.push('Coding agents page is missing the guide or index link');
}
const index = bodies.get('/llms.txt');
if (index) {
  const links = [...index.matchAll(/\]\((https:\/\/continuum-bridge\.vercel\.app\/[^)]+)\)/g)]
    .map(([, link]) => new URL(link).pathname);
  for (const path of ['/agent-guide.md', '/reference.html', '/install.html', '/agents.html']) {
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

for (const failure of failures) console.error(`FAIL ${failure}`);
if (failures.length) process.exitCode = 1;
