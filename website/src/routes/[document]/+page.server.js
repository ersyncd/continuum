import { documentData, pages } from '#lib/documents.server.js';

export const entries = () => pages.filter(([id]) => id !== 'index')
  .map(([id]) => ({ document: `${id}.html` }));

export const load = ({ params }) => ({
  document: documentData(params.document.endsWith('.html') ? params.document.slice(0, -5) : '')
});
