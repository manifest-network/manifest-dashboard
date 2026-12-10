<script lang="ts">
  import type {PageProps} from "./$types";
  import {useAutoRefresh} from "#lib/utils/useAutoRefresh.svelte.ts";
  import ChartCardAsync from "#lib/components/ChartCardAsync.svelte";
  import {configs, rateConfigs} from "./config";
  import type {ChartDataPoint} from "#lib/schemas/charts.ts";
  import {toCompletedBucketSamples} from "#lib/utils/rateCalculation.ts";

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

  // Each rate chart's samples, built from the metric already loaded for its cumulative chart
  // (the trailing and all-time charts of one metric share them). The range end and bucket
  // size come from the same load as the metric, so a refresh replaces them together.
  const rateSamples = $derived.by(() => {
    const {asOfMs, bucketMs} = data.rateRange;
    const samples: Record<string, Promise<ChartResult<ChartDataPoint[]>>> = {};
    for (const {sourceMetricId} of rateConfigs) {
      const metric = data.charts[sourceMetricId];
      if (!metric || bucketMs === null) continue;
      samples[sourceMetricId] ??= metric.then((result) =>
        result.data === null
          ? result
          : {data: toCompletedBucketSamples(result.data, bucketMs, asOfMs), error: null}
      );
    }
    return samples;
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
          <ChartCardAsync config={rateConfig} promise={rateSamples[rateConfig.sourceMetricId] ?? data.charts[rateConfig.sourceMetricId]} launchTime={data.launchTime} />
        {/each}
      {/if}
    {/each}
  </div>
</main>
