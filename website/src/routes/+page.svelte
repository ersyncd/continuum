<script>
  import DocsPage from '#lib/DocsPage.svelte';
  let { data } = $props();
</script>

<DocsPage document={data.document} />
