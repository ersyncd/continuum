<script>
  import { asset } from '$app/paths';
  import { pages, pageUrl } from './pages.js';
  let { document } = $props();

  const article = $derived(document.article.replace(
    /href="([a-z-]+)\.html(#[^"]*)?"|href="(agent-guide\.md|llms\.txt)"/g,
    (link, slug, fragment = '', file) => {
      if (file) return `href="${asset(`/${file}`)}"`;
      return pages.some(([id]) => id === slug) ? `href="${pageUrl(slug)}${fragment}"` : link;
    }
  ));
</script>

<svelte:head><title>{document.title} · Continuum Docs</title></svelte:head>
{#if document.slug !== 'index'}
  <details class="section-menu">
    <summary>On this page</summary>
    <nav class="page-nav" aria-label="On this page">
      <p>On this page</p>
      <ul role="list">
        {#each document.headings as { id, label } (id)}
          <li><a href={'#' + id}>{label}</a></li>
        {/each}
      </ul>
    </nav>
  </details>
{/if}
<main id="content" class:prose={document.slug !== 'index'}>
  <!-- This HTML is authored in the repository and ships in the offline release. -->
  {@html article}
</main>
