import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { brotliCompressSync } from 'node:zlib';

const args = process.argv.slice(2);
const buildMode = args[0] === '--build';
if (buildMode) args.shift();
const [target, runCount = '12'] = args;
const samples = Number(runCount);
if (!target || !Number.isInteger(samples) || samples < 1) {
  throw new Error('Usage: node measure-navigation.mjs <site-url | --build directory> [samples]');
}

function serveBuild(root) {
  const assets = new Map();
  const types = { html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript', json: 'application/json', svg: 'image/svg+xml' };
  return createServer(async (request, response) => {
    let path = new URL(request.url, 'http://localhost').pathname;
    if (path.endsWith('/')) path += 'index.html';
    try {
      if (!assets.has(path)) {
        const raw = await readFile(join(root, path));
        const etag = '"' + createHash('sha256').update(raw).digest('hex').slice(0, 16) + '"';
        assets.set(path, { body: brotliCompressSync(raw), etag });
      }
      const { body, etag } = assets.get(path);
      const headers = {
        'Content-Type': types[path.split('.').at(-1)] ?? 'text/plain',
        'Cache-Control': path.startsWith('/_app/immutable/')
          ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate',
        ETag: etag
      };
      if (request.headers['if-none-match'] === etag) {
        response.writeHead(304, headers).end();
      } else {
        response.writeHead(200, { ...headers, 'Content-Encoding': 'br', 'Content-Length': body.length }).end(body);
      }
    } catch {
      response.writeHead(404).end();
    }
  }).listen(0, '127.0.0.1');
}

const server = buildMode ? serveBuild(target) : null;
if (server) await once(server, 'listening');
const origin = server ? `http://127.0.0.1:${server.address().port}` : new URL('/', target).origin;
const profile = await mkdtemp(join(tmpdir(), 'continuum-docs-'));
const browser = spawn(process.env.BROWSER ?? 'brave', [
  '--headless', '--no-first-run', '--disable-background-networking',
  '--remote-debugging-pipe', `--user-data-dir=${profile}`, '--window-size=1280,900', 'about:blank'
], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
const exited = once(browser, 'close');
exited.catch(() => {});
const pending = new Map();
let messageId = 0;
let sessionId;
let incoming = '';
browser.stdio[4].setEncoding('utf8').on('data', (chunk) => {
  incoming += chunk;
  const messages = incoming.split('\0');
  incoming = messages.pop();
  for (const message of messages) {
    const { id, result, error } = JSON.parse(message);
    pending.get(id)?.(result, error);
  }
});
browser.stdio[3].on('error', () => {});

function send(method, params = {}) {
  const id = ++messageId;
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`${method} timed out`));
    }, 5000);
    pending.set(id, (result, error) => {
      clearTimeout(timeout);
      pending.delete(id);
      if (error) reject(new Error(`${method}: ${error.message}`));
      else resolve(result);
    });
    browser.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0');
  });
}

async function evaluate(expression) {
  const response = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (response.exceptionDetails) throw new Error(response.result.description);
  return response.result.value;
}

async function waitFor(path, before) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    const timing = await evaluate(`(async () => {
      if (location.pathname !== ${JSON.stringify(path)} ||
          document.querySelector('.sidebar a[aria-current="page"]')?.pathname !== location.pathname ||
          !document.querySelector('main h1')?.getClientRects().length) return null;
      const nav = performance.getEntriesByType('navigation')[0];
      const fcp = performance.getEntriesByName('first-contentful-paint')[0];
      const router = performance.getEntriesByName('continuum-docs-router-ready')[0];
      const previous = ${JSON.stringify(before ?? null)};
      const soft = previous?.origin === performance.timeOrigin;
      if (!nav?.loadEventEnd || !fcp || !document.querySelector('[data-theme-picker]:not([hidden])')) return null;
      if (!previous && ${process.env.REQUIRE_PERSISTENT === '1'} && !router) return null;
      if (previous) await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const resources = performance.getEntriesByType('resource').filter((entry) =>
        new URL(entry.name).origin === location.origin && entry.transferSize > 0 &&
        (!soft || entry.startTime >= previous.started - performance.timeOrigin));
      return {
        ...(previous ? {
          clickToVisible: performance.timeOrigin + performance.now() - previous.started,
          soft: Number(soft),
          retained: Number(soft && window.benchChrome?.every(node => node.isConnected))
        } : { ttfb: nav.responseStart, fcp: fcp.startTime, load: nav.loadEventEnd,
          ready: router?.startTime ?? nav.loadEventEnd }),
        transfers: resources.length + Number(!soft),
        bytes: (soft ? 0 : nav.transferSize) + resources.reduce((total, item) => total + item.transferSize, 0)
      };
    })()`).catch((error) => {
      if (!/context|navigation/i.test(error.message)) throw error;
    });
    if (timing) return timing;
    await delay(20);
  }
  throw new Error(`No completed view for ${path}`);
}

async function waitForCondition(expression, message) {
  const deadline = Date.now() + 15000;
  while (Date.now() < deadline) {
    try {
      if (await evaluate(expression)) return;
    } catch (error) {
      if (!/context|navigation/i.test(error.message)) throw error;
    }
    await delay(20);
  }
  throw new Error(message);
}

async function sidebarPoint(path) {
  return evaluate(`(() => {
    const link = [...document.querySelectorAll('.sidebar a')].find(
      (anchor) => anchor.pathname === ${JSON.stringify(path)});
    link.scrollIntoView({ block: 'nearest', behavior: 'instant' });
    const rect = link.getBoundingClientRect();
    window.benchChrome = [...document.querySelectorAll('.site-header, .sidebar')];
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  })()`);
}

async function click(path, prepare = false) {
  const point = await sidebarPoint(path);
  if (prepare) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
    await waitForCondition(`performance.getEntriesByType('resource').some(entry =>
      new URL(entry.name).pathname === ${JSON.stringify(path + '__data.json')})`, `No hover prefetch for ${path}`);
  }
  const before = await evaluate('({ origin: performance.timeOrigin, started: performance.timeOrigin + performance.now() })');
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point });
  for (const type of ['mousePressed', 'mouseReleased']) {
    await send('Input.dispatchMouseEvent', { type, ...point, button: 'left', clickCount: 1 });
  }
  return waitFor(path, before);
}

async function checkNavigation() {
  assert.equal(await evaluate(`document.querySelector('.sidebar a[aria-current="page"]')?.pathname`), '/agents/');
  assert.equal(await evaluate(`getComputedStyle(document.querySelector('.header-inner .items-center')).display`), 'flex');
  const section = await evaluate(`(() => {
    const link = document.querySelector('.page-nav a');
    link.click();
    return link.hash;
  })()`);
  await evaluate(`new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))`);
  assert.ok(await evaluate(`location.hash === ${JSON.stringify(section)} &&
    document.querySelector('.page-nav a[aria-current="location"]')?.hash === location.hash`));
  await evaluate(`document.querySelector('[data-theme-choice="dark"]').click()`);
  await evaluate(`document.querySelector('[data-shell-choice="fish"]').click()`);
  if (process.env.REQUIRE_PERSISTENT === '1') {
    await evaluate('history.back()');
    await waitFor('/agents/');
    await evaluate('history.forward()');
    await waitForCondition(`location.hash === ${JSON.stringify(section)} &&
      document.querySelector('.page-nav a[aria-current="location"]')?.hash === location.hash`, 'Forward lost the section');
  }
  await followSidebar('/install/');
  assert.equal(await evaluate('document.documentElement.dataset.theme'), 'dark');
  assert.ok(await evaluate(`Boolean(document.querySelector('.copy-actions button'))`));
  await send('Browser.grantPermissions', { origin, permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] });
  assert.equal(await evaluate(`(async () => {
    const button = [...document.querySelectorAll('.copy-actions button')].find(button => button.getClientRects().length);
    button.click();
    return await navigator.clipboard.readText() === button.closest('.command').querySelector('code').textContent;
  })()`), true, 'Copy must write the selected command');
  assert.equal(await evaluate(`[...document.querySelectorAll('.command-head')].every(
    heading => heading.querySelectorAll('.copy-actions').length === 1)`), true);
  await followSidebar('/agents/');
  assert.ok(await evaluate(`document.documentElement.dataset.shellPreference === 'fish' &&
    document.querySelector('[data-shell-choice="fish"]').getAttribute('aria-pressed') === 'true'`));
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await evaluate(`document.querySelector('.docs-menu summary').click()`);
  await followSidebar('/getting-started/');
  assert.ok(await evaluate(`innerWidth === 390 && [...document.querySelectorAll('.sidebar a[aria-current="page"]')]
    .some(link => link.pathname === '/getting-started/')`));
}

async function checkReadingFallbacks() {
  await send('Emulation.setScriptExecutionDisabled', { value: true });
  await send('Page.navigate', { url: origin + '/reference/' });
  await waitForCondition(`location.pathname === '/reference/' && Boolean(document.querySelector('main h1')?.textContent)
    && Boolean(document.querySelector('main code'))`, 'Direct entry must work with JavaScript disabled');
  await send('Emulation.setScriptExecutionDisabled', { value: false });

  const offline = new URL('../docs/site/agents.html', import.meta.url);
  await send('Page.navigate', { url: offline.href });
  await waitForCondition(`location.protocol === 'file:' && Boolean(document.querySelector('.copy-actions button'))`,
    'Offline page enhancement is missing');
  await evaluate(`document.querySelector('[data-shell-choice="fish"]').click();
    document.querySelector('.docs-menu').open = true;
    document.querySelector('.sidebar a[href*="install.html"]').click()`);
  await waitForCondition(`location.protocol === 'file:' && location.pathname.endsWith('/install.html') &&
    document.documentElement.dataset.shellPreference === 'fish' && Boolean(document.querySelector('.copy-actions button'))`,
    'Offline navigation lost the shell preference or copy controls');
}

async function followSidebar(path) {
  assert.equal(await evaluate(`(() => {
    const link = [...document.querySelectorAll('.sidebar a')].find(
      (anchor) => anchor.pathname === ${JSON.stringify(path)});
    if (!link?.getClientRects().length) return false;
    link.click();
    return true;
  })()`), true, `Sidebar link for ${path} must be visible`);
  await waitFor(path);
}

function summarize(rows) {
  const summary = {};
  for (const field of Object.keys(rows[0])) {
    const sorted = rows.map((row) => row[field]).sort((a, b) => a - b);
    const percentile = (fraction) => Number(sorted[Math.ceil(sorted.length * fraction) - 1].toFixed(1));
    summary[field] = [percentile(.5), percentile(.95)];
  }
  return summary;
}

try {
  const { product } = await send('Browser.getVersion');
  const { targetInfos } = await send('Target.getTargets');
  const { targetId } = targetInfos.find((target) => target.type === 'page') ??
    await send('Target.createTarget', { url: 'about:blank' });
  ({ sessionId } = await send('Target.attachToTarget', { targetId, flatten: true }));
  await send('Network.enable');
  if (process.env.THROTTLE === '1') {
    await send('Network.emulateNetworkConditions', {
      offline: false, latency: 150, downloadThroughput: 200000, uploadThroughput: 93750
    });
  }
  const requirePersistent = process.env.REQUIRE_PERSISTENT === '1';
  const flows = { coldOverview: [], warmInstall: [], warmAgents: [] };
  if (requirePersistent) flows.hoveredReference = [];
  for (let index = 0; index < samples; index += 1) {
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 1, y: 1 });
    await send('Page.navigate', { url: 'about:blank' });
    await send('Network.clearBrowserCache');
    await send('Page.navigate', { url: `${origin}/` });
    flows.coldOverview.push(await waitFor('/'));
    flows.warmInstall.push(await click('/install/'));
    flows.warmAgents.push(await click('/agents/'));
    if (requirePersistent) flows.hoveredReference.push(await click('/reference/', true));
  }
  if (requirePersistent) {
    for (const row of [...flows.warmInstall, ...flows.warmAgents, ...flows.hoveredReference]) {
      assert.equal(row.soft, 1, 'Navigation must retain the original document');
      assert.equal(row.retained, 1, 'Navigation must retain the header and sidebar nodes');
    }
    await click('/agents/');
  }
  await checkNavigation();
  if (requirePersistent) {
    for (const path of ['/data/', '/troubleshooting/', '/']) {
      await evaluate("document.querySelector('.docs-menu').open = true");
      await followSidebar(path);
    }
  }
  if (buildMode) await checkReadingFallbacks();
  console.log(JSON.stringify({
    origin, product, samples, throttle: process.env.THROTTLE === '1',
    navigationChecks: 'passed',
    results: Object.fromEntries(Object.entries(flows).map(([flow, rows]) => [flow, summarize(rows)]))
  }, null, 2));
} finally {
  server?.close();
  browser.kill();
  await exited.catch(() => {});
  await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
