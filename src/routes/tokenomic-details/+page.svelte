<script lang="ts">
  import type {PageProps} from "./$types";
  import {useAutoRefresh} from "#lib/utils/useAutoRefresh.svelte.ts";
  import ChartCardAsync from "#lib/components/ChartCardAsync.svelte";
  import {configs, rateConfigs} from "./config";
  import {toRateSource, type RateSource} from "#lib/utils/rateCalculation.ts";

  let {data}: PageProps = $props();

  // Map rate configs to their insertAfter position for ordering
  const rateChartsByInsertAfter = $derived(
    rateConfigs.reduce(
      (acc, config) => {
        const key = config.insertAfter;
        if (!acc[key]) acc[key] = [];
        acc[key].push(config);
        return acc;
      },
      {} as Record<string, RateChartConfig[]>
    )
  );

  // Each rate chart's source, built from the metric already loaded for its cumulative chart.
  // A trailing chart also waits for its baselines. An all-time chart does not use them, so
  // it is ready as soon as the metric is, and takes the newest bucket as observed up to the
  // end of the requested range. Everything a source combines comes from the same load, so a
  // refresh replaces it in one step.
  const rateSources = $derived.by(() => {
    const {asOfMs, bucketMs} = data.rateRange;
    const sources: Record<string, Promise<ChartResult<RateSource>>> = {};
    for (const config of rateConfigs) {
      const metric = data.charts[config.sourceMetricId];
      if (!metric) continue;
      const baselines = config.rateMode === 'trailing' ? data.rateBaselines[config.sourceMetricId] : undefined;
      sources[config.id] = Promise.all([metric, baselines]).then(([result, lookedUp]) =>
        toRateSource(result, lookedUp?.anchors ?? [], bucketMs, lookedUp?.observedUntilMs ?? asOfMs)
      );
    }
    return sources;
  });

  useAutoRefresh({key: 'data:tokenomic-details'});
</script>

<main>
  <div class="grid grid-cols-2">
    {#each configs as config (config.id)}
      <ChartCardAsync {config} promise={data.charts[config.id]} />
      <!-- Insert rate charts configured to appear after this chart -->
      {#if rateChartsByInsertAfter[config.id]}
        {#each rateChartsByInsertAfter[config.id] as rateConfig (rateConfig.id)}
          <ChartCardAsync config={rateConfig} promise={rateSources[rateConfig.id]} launchTime={data.launchTime} />
        {/each}
      {/if}
    {/each}
  </div>
</main>
