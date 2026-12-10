<script lang="ts">
  import {page} from "$app/state";
  import {goto, preloadData} from "$app/navigation";
  import {SegmentedControl} from "@skeletonlabs/skeleton-svelte";
  import {isValidTimeInterval} from "#lib/utils/time.ts";

  /** Delay before preloading data on hover (ms) */
  const PRELOAD_DEBOUNCE_MS = 80;

  const intervalOptions: { label: string; value: TimeScale }[] = [
    {label: '1 Year', value: '1 year'},
    {label: '3 Months', value: '3 months'},
    {label: '1 Month', value: '1 month'},
    {label: '1 Week', value: '1 week'},
    {label: '1 Day', value: '1 day'},
  ];

  const defaultInterval: TimeSpan = '1 year'
  let selectedInterval: TimeSpan | null = $state(null)

  // Get the display prop from the parent component
  const {display}: {display: boolean} = $props();

  const urlFor = (interval: TimeSpan) => {
    const params = new URLSearchParams(page.url.search);
    params.set("interval", interval);
    return `${page.url.pathname}?${params.toString()}`;
  };

  let hoverTimer: number | undefined;

  // Preload data for the given interval after a short delay
  const preloadInterval = (interval: TimeSpan) => {
    if (!display) return;
    const href = urlFor(interval);
    // Skip if we're already on it
    if (href === `${page.url.pathname}?${page.url.searchParams.toString()}`) return;
    clearTimeout(hoverTimer);
    hoverTimer = window.setTimeout(() => {
      preloadData(href);
      hoverTimer = undefined;
    }, PRELOAD_DEBOUNCE_MS);
  };

  // Cleanup hover timer on component unmount
  $effect(() => {
    return () => clearTimeout(hoverTimer);
  });

  // URL parameter sync effect
  $effect(() => {
    // Only apply the interval change if we are on a detail page
    if (!display) {
      return;
    }

    // Make sure the interval is set to a valid value
    const urlInterval = page.url.searchParams.get('interval');
    if (!isValidTimeInterval(urlInterval)) {
      const params = new URLSearchParams(page.url.search);
      params.set('interval', defaultInterval);
      goto(`${page.url.pathname}?${params.toString()}`, {replace: true});
      return; // Let the next effect tick sync back the selectedInterval
    }

    if (selectedInterval !== urlInterval) {
      selectedInterval = urlInterval;
    }
  });

  // On narrow screens the selector is wider than the toolbar and scrolls horizontally.
  // Keep the selected option in view, e.g. when a link opens the page on "1 day".
  let scroller = $state<HTMLElement>();

  $effect(() => {
    const el = scroller;
    const index = intervalOptions.findIndex((option) => option.value === selectedInterval);
    if (!el || index < 0) return;

    const reveal = () => {
      const item = el.querySelectorAll<HTMLElement>('[data-part="item"]')[index];
      if (!item) return;
      const box = el.getBoundingClientRect();
      const rect = item.getBoundingClientRect();
      // Centre the option; the browser clamps this, so it is a no-op when everything fits.
      el.scrollLeft += rect.left + rect.width / 2 - (box.left + box.width / 2);
    };

    // The observer fires once on `observe`, then whenever the selector's width changes
    // (rotating a phone, resizing the window, the logo finishing loading).
    const observer = new ResizeObserver(reveal);
    observer.observe(el);
    return () => observer.disconnect();
  });

  function onIntervalChange(newInterval: TimeSpan) {
    const href = urlFor(newInterval);
    if (href !== `${page.url.pathname}?${page.url.searchParams.toString()}`) {
      goto(href, {reset: false, replace: true});
    }
  }
</script>

{#if display && selectedInterval}
  <div bind:this={scroller} class="overflow-x-auto [scrollbar-width:none]">
    <SegmentedControl value={selectedInterval}
           name="interval"
           orientation="horizontal"
           onValueChange={(e) => onIntervalChange(e.value as TimeSpan)}>
      <SegmentedControl.Control>
        <SegmentedControl.Indicator />
        {#each intervalOptions as option (option.value)}
          <!-- Explicit padding/leading keep the Skeleton 4 sizing; Skeleton 5's default items are more compact. -->
          <SegmentedControl.Item
                  class="px-4 py-1 leading-[1.6]"
                  value={option.value}
                  onmouseenter={() => preloadInterval(option.value as TimeSpan)}
                  onfocus={() => preloadInterval(option.value as TimeSpan)}
                  onpointerenter={() => preloadInterval(option.value as TimeSpan)}
          >
            <SegmentedControl.ItemText>{option.value}</SegmentedControl.ItemText>
            <SegmentedControl.ItemHiddenInput />
          </SegmentedControl.Item>
        {/each}
      </SegmentedControl.Control>
    </SegmentedControl>
  </div>
{/if}