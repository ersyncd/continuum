import { documentData, pages } from '#lib/documents.server.js';

export const entries = () => pages.filter(([id]) => id !== 'index')
  .map(([id]) => ({ document: id }));

export const load = ({ params }) => ({
  document: documentData(params.document)
});
