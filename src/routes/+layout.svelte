<script lang="ts">
  import '../app.css';
  import {theme} from '#lib/stores/theme.svelte.ts';
  import {AppBar, Progress} from '@skeletonlabs/skeleton-svelte';
  import TimeIntervalSegment from "#lib/components/TimeIntervalSegment.svelte";
  import {page, navigating} from "$app/state";
  import {useScrollRestore} from "#lib/utils/useScrollRestore.ts";

  // Initialize theme on client mount
  $effect(() => {
    theme.init();
  });

  // Only display the TimeIntervalSegment on detail pages
  const isDetailPage = $derived(
    page.url.pathname.endsWith('details') || page.url.pathname.includes('details/')
  );

  let {children} = $props();

  useScrollRestore();
</script>

{#if theme.initialized}
  <!-- Navigation progress bar -->
  {#if navigating.to}
    <div class="fixed top-0 left-0 right-0 z-50">
      <Progress value={null}>
        <Progress.Track class="h-0.5 bg-transparent">
          <Progress.Range class="nav-progress-bar" />
        </Progress.Track>
      </Progress>
    </div>
  {/if}

  <!-- The document itself scrolls (no inner scroll container), so SvelteKit resets the
       scroll position on navigation and restores it on back/forward.
       `overflow-x-clip` keeps content wider than the viewport from widening the document;
       unlike `overflow-x-hidden` it creates no scroll container, so the app bar stays sticky. -->
  <div class="flex flex-col min-h-screen overflow-x-clip">
    <AppBar class="sticky top-0 z-20">
      <AppBar.Toolbar class="grid-cols-[auto_auto_auto]">
       <AppBar.Lead>
          <div class="relative">
            <a href="/" class="inline-block">
              <img src={theme.isDark ? "/manifest_dark.svg" : "/manifest_light.svg"} alt="Logo" fetchpriority="high" />
            </a>
          </div>
       </AppBar.Lead>

        <!-- `min-w-0` lets this column shrink below the selector's width on narrow screens;
             the selector then scrolls inside it instead of widening the document. -->
        <AppBar.Headline class="min-w-0">
          <TimeIntervalSegment display={isDetailPage} />
        </AppBar.Headline>
      </AppBar.Toolbar>
    </AppBar>

    {@render children?.()}
  </div>
{/if}