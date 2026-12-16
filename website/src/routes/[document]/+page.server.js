import { documentData } from '#lib/documents.server.js';
import { pages } from '#lib/pages.js';

export const entries = () => pages.filter(([id]) => id !== 'index')
  .map(([id]) => ({ document: id }));

export const load = ({ params }) => ({
  document: documentData(params.document)
});
