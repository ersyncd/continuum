import { resolve } from '$app/paths';

export const pages = [
  ['index', 'Overview'],
  ['install', 'Installation'],
  ['getting-started', 'Getting started'],
  ['agents', 'Coding agents'],
  ['reference', 'MCP reference'],
  ['data', 'Data & recovery'],
  ['troubleshooting', 'Troubleshooting']
];

export const pageUrl = (slug) => slug === 'index' ? resolve('/') : resolve('/[document]/', { document: slug });
