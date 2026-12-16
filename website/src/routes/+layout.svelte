<script>
  import { afterNavigate } from '$app/navigation';
  import { page } from '$app/state';
  import { pages, pageUrl } from '#lib/pages.js';
  import './utilities.css';
  import docsScript from '../../../docs/site/docs.js?url&no-inline';
  import brandMark from '../../../extension/continuum.svg?url&inline';
  let { children } = $props();
  const slug = $derived(page.data.document?.slug);

  afterNavigate(({ type }) => {
    window.dispatchEvent(new Event('continuum:docs-navigated'));
    if (type === 'enter') performance.mark('continuum-docs-router-ready');
  });
</script>

<svelte:head>
  <script src={docsScript} defer></script>
</svelte:head>

<a class="skip" href="#content">Skip to content</a>
<header class="site-header">
  <div class="header-inner">
    <a class="brand" href={pageUrl('index')}>
      <img class="brand-mark shrink-0" src={brandMark} width="32" height="32" alt="">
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
<div class="layout" class:layout-overview={slug === 'index'}>
  <details class="docs-menu">
    <summary>Documentation</summary>
    <nav class="sidebar" aria-label="Documentation" data-sveltekit-preload-data="hover">
      {#each pages as [id, label] (id)}
        <a href={pageUrl(id)} aria-current={id === slug ? 'page' : undefined}>{label}</a>
      {/each}
    </nav>
  </details>
  {@render children()}
</div>
<footer>Continuum Lite · Local-first context for browser chats and coding agents</footer>
