<script lang="ts" generics="TConfig extends ChartConfig | RateChartConfig">
  import type {ChartDataPoint} from "#lib/schemas/charts.ts";
  import type {Snippet} from "svelte";
  import {useStreamingData} from "#lib/utils/useStreamingData.svelte.ts";
  import {isRateSource, type RateSource} from "#lib/utils/rateCalculation.ts";
  import ChartCard from "./ChartCard.svelte";
  import RateChartCard from "./RateChartCard.svelte";
  import ErrorCard from "./ErrorCard.svelte";

  // Type predicate for type-safe narrowing
  function isRateChartConfig(cfg: ChartConfig | RateChartConfig): cfg is RateChartConfig {
    return "sourceMetricId" in cfg;
  }

  const {
    config,
    promise,
    launchTime,
    children,
  }: {
    config: TConfig;
    // A rate chart config takes a RateSource; every other config takes the plotted points.
    promise: Promise<ChartResult<ChartDataPoint[] | RateSource>>;
    launchTime?: number;
    children?: Snippet<[{config: TConfig; data: ChartDataPoint[]}]>;
  } = $props();

  const state = useStreamingData<ChartDataPoint[] | RateSource>(() => promise);
</script>

{#if state.isInitialLoad}
  <div class="card w-full p-4 mb-4 animate-pulse">
    <div class="h-[300px] flex items-center justify-center">
      <div
        class="w-8 h-8 border-2 border-primary-500 border-t-transparent rounded-full animate-spin"
      ></div>
    </div>
  </div>
{:else if state.error}
  <ErrorCard title="Chart Failed" error={state.error} />
{:else if state.data}
  <div class="card w-full p-4 mb-4 relative">
    {#if state.isRefreshing}
      <div
        class="absolute top-2 right-2 w-4 h-4 border-2 border-primary-500 border-t-transparent rounded-full animate-spin z-10"
      ></div>
    {/if}
    {#if isRateSource(state.data)}
      {#if isRateChartConfig(config)}
        <RateChartCard config={config} source={state.data} {launchTime} />
      {/if}
    {:else if children}
      {@render children({config, data: state.data})}
    {:else}
      <ChartCard config={config} data={state.data} />
    {/if}
  </div>
{/if}
