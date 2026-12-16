<script>
  import { asset, resolve } from '$app/paths';
  let { document } = $props();

  const pageUrl = (slug) => slug === 'index' ? resolve('/') : resolve('/[document]/', { document: slug });
  const article = $derived(document.article.replace(
    /href="([a-z-]+)\.html(#[^"]*)?"|href="(agent-guide\.md|llms\.txt)"/g,
    (link, slug, fragment = '', file) => {
      if (file) return `href="${asset(`/${file}`)}"`;
      return document.pages.some(([id]) => id === slug) ? `href="${pageUrl(slug)}${fragment}"` : link;
    }
  ));
</script>

<svelte:head><title>{document.title} · Continuum Docs</title></svelte:head>
<a class="skip" href="#content">Skip to content</a>
<header class="site-header">
  <div class="header-inner">
    <a class="brand" href={pageUrl('index')}>
      <img class="brand-mark shrink-0" src={asset('/continuum.svg')} width="32" height="32" alt="">
      <span>Continuum <small>Docs</small></span>
    </a>
    <div class="flex items-center gap-3">
      <div class="theme-picker" role="group" aria-label="Color theme" data-theme-picker hidden>
        <button type="button" data-theme-choice="light" aria-pressed="false">Light</button>
        <button type="button" data-theme-choice="dark" aria-pressed="false">Dark</button>
      </div>
    </div>
  </div>
</header>
<div class="layout" class:layout-overview={document.slug === 'index'}>
  <details class="docs-menu">
    <summary>Documentation</summary>
    <nav class="sidebar" aria-label="Documentation">
      {#each document.pages as [id, label] (id)}
        <a href={pageUrl(id)} aria-current={id === document.slug ? 'page' : undefined}>{label}</a>
      {/each}
    </nav>
  </details>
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
</div>
<footer>Continuum Lite · Local-first context for browser chats and coding agents</footer>
