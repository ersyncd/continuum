import { copyFile, mkdir } from 'node:fs/promises';

const assets = new URL('./static/', import.meta.url);
await mkdir(assets, { recursive: true });
await Promise.all([
  ['../docs/site/docs.js', 'docs.js'],
  ['../docs/site/styles.css', 'styles.css'],
  ['../docs/site/llms.txt', 'llms.txt'],
  ['../docs/site/agent-guide.md', 'agent-guide.md'],
  ['../extension/continuum.svg', 'continuum.svg']
].map(([source, name]) => copyFile(new URL(source, import.meta.url), new URL(name, assets))));
