<script lang="ts">
  import type { ChartDataPoint, MeasuredDataPoint } from "#lib/schemas/charts.ts";
  import { AreaChart, LinearGradient, Area, ChartClipPath, Tooltip } from "layerchart";
  import { formatLargeNumber, formatChartDate } from "#lib/utils/format.ts";
  import {cubicInOut} from "svelte/easing";

  const { config, data }: { config: ChartConfig; data: ChartDataPoint[] } = $props();

  // The API orders buckets newest first. Keep missing timestamps in the series so
  // neither the area nor its line bridges a feed outage. Never use a stale headline.
  function hasValue(point: ChartDataPoint): point is MeasuredDataPoint {
    return point.value !== null;
  }
  const latest = $derived(data[0]?.value == null ? undefined : data[0]);
  const title = $derived(
    typeof config.title === "function"
      ? config.title(latest)
      : `${config.title}: ${latest?.value ?? "N/A"}`
  );

  // LayerChart widens an all-zero value domain to [0, 1]. One tick avoids duplicate labels.
  const hasMeasurements = $derived(data.some(hasValue));
  const yTicks = $derived(data.every((d) => !hasValue(d) || Number(d.value) === 0) ? [0] : undefined);
</script>

<section>
  <div class="relative h-[300px] p-4 rounded-sm">
    <!-- Bounded on the right and allowed to break long words, so a narrow card (two-column
         grid on a phone) wraps the title instead of letting it run past the card. -->
    <h3 class="absolute top-2 left-4 right-4 card-title break-words">
      {title}
    </h3>
    {#if !hasMeasurements}
      <p class="flex h-full items-center justify-center text-sm">No data for this period</p>
    {:else}
      <AreaChart
        data={data}
        x="date"
        y={(v) => v.value === null ? undefined : Number(v.value)}
        yNice={true}
        padding={{ left: 50, bottom: 50, top: 28 }}
        props={{
          xAxis: {
            label: "Timestamp",
          },
          yAxis: {
            label: config.yAxisTitle,
            format: (v) => config.yAxisFormatter ? config.yAxisFormatter(String(v)) : formatLargeNumber(String(v), 0),
            ticks: yTicks,
          },
          highlight: { points: { r: 3, class: "stroke-2 stroke-surface-100" } }
        }}
      >
        {#snippet tooltip({context})}
          <Tooltip.Root>
            <Tooltip.Item
              label="Date"
              value={context.tooltip.data?.date}
              format={formatChartDate}
            />
            <Tooltip.Item
              label={config.yAxisTitle}
              value={context.tooltip.data?.value ?? "N/A"}
              format={(value) => value === "N/A" ? value : (config.tooltipValueFormatter?.(value) ?? value)}
            />
          </Tooltip.Root>
        {/snippet}
        {#snippet marks()}
          <!-- The key is used so the animation is re-rendered when the time interval changed -->
          {#key `${data?.[0]?.date}-${data?.[data.length-1]?.date}-${data.length}`}
            <ChartClipPath
              initialWidth={0}
              motion={{
                width: { type: "tween", duration: 1000, easing: cubicInOut },
              }}
            >
              <LinearGradient class="from-primary/50 to-primary/1" vertical>
                {#snippet children({ gradient })}
                  <Area defined={hasValue} line={{ class: "stroke-primary" }} fill={gradient} />
                {/snippet}
              </LinearGradient>
            </ChartClipPath>
          {/key}
        {/snippet}
      </AreaChart>
    {/if}
  </div>
</section>
