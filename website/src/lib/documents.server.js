import { error } from '@sveltejs/kit';
import { pages } from './pages.js';
const documents = import.meta.glob('../../../docs/site/*.html', { eager: true, query: '?raw', import: 'default' });

export function documentData(slug) {
  if (!pages.some(([id]) => id === slug)) error(404, 'Documentation page not found');

  // The offline documentation is the content source. Only read allowlisted repository pages.
  const source = documents[`../../../docs/site/${slug}.html`];
  const article = source.match(/<main id="content"[^>]*>([\s\S]*?)<\/main>/);
  if (!article) throw new Error(`Missing documentation article: ${slug}`);

  return {
    slug,
    title: pages.find(([id]) => id === slug)[1],
    article: article[1],
    headings: Array.from(article[1].matchAll(/<h2 id="([^"]+)"[^>]*>([^<]+)<\/h2>/g),
      ([, id, label]) => ({ id, label: label.replaceAll('&amp;', '&') }))
  };
}
