<script lang="ts">
  import type {ChartDataPoint} from "#lib/schemas/charts.ts";
  import {AreaChart, LinearGradient, Area, ChartClipPath, Tooltip} from "layerchart";
  import {formatLargeNumber, formatBaseDenom, formatChartDate} from "#lib/utils/format.ts";
  import {cubicInOut} from "svelte/easing";
  import {page} from "$app/state";
  import {goto} from "$app/navigation";
  import {calculateRates, calculateAllTimeAverageRates, RATE_UNIT_LABELS, RATE_UNITS_BY_TIMESPAN, isValidRateUnit, isValidTimeSpan} from "#lib/utils/rateCalculation.ts";

  const {config, data, launchTime}: {config: RateChartConfig; data: ChartDataPoint[]; launchTime?: number} = $props();

  function assertNever(x: never): never {
    throw new Error(`Unhandled rateMode: ${x}`);
  }

  // Treat a non-finite launchTime (e.g. a misconfigured LAUNCH_DATE) as missing, so an
  // invalid value can't emit NaN rates or throw in new Date(...).toISOString().
  const validLaunchTime = $derived(
    launchTime !== undefined && Number.isFinite(launchTime) ? launchTime : undefined
  );

  // URL parameter name based on config id (e.g., "pwr_burn_rate" -> "pwr_burn_rateUnit")
  const urlParamName = $derived(`${config.id}Unit`);

  // Get interval from URL to determine available rate units (with validation)
  const interval = $derived.by(() => {
    const urlInterval = page.url.searchParams.get('interval');
    return isValidTimeSpan(urlInterval) ? urlInterval : '1 year';
  });

  // Get available units for current interval
  const availableUnits = $derived(RATE_UNITS_BY_TIMESPAN[interval]);

  // Get rate unit, falling back to default if current not valid for interval
  const rateUnit = $derived.by(() => {
    const urlUnit = page.url.searchParams.get(urlParamName);
    if (isValidRateUnit(urlUnit) && availableUnits.units.includes(urlUnit)) {
      return urlUnit;
    }
    return availableUnits.default;
  });

  // Calculate the series based on the chart mode
  const rateData = $derived.by(() => {
    switch (config.rateMode) {
      case 'all_time':
        // launchTime is always provided for all_time charts via the loader; guard defensively.
        return validLaunchTime === undefined ? [] : calculateAllTimeAverageRates(data, rateUnit, validLaunchTime);
      case 'trailing':
        return calculateRates(data, rateUnit);
      default:
        return assertNever(config.rateMode);
    }
  });

  // LayerChart widens an all-zero value domain to [0, 1]. A single tick avoids a column of
  // axis labels that all format to the same "0".
  const yTicks = $derived(rateData.every((d) => Number(d.value) === 0) ? [0] : undefined);

  // Format rate unit label for title (e.g., "Per Day" -> "day")
  const unitLabel = $derived(RATE_UNIT_LABELS[rateUnit].replace('Per ', '').toLowerCase());

  // Headline: the latest point of the visible series, as manifest-monitor shows it ("Latest in
  // selected range"). For all-time that is the current lifetime average; for trailing it is the
  // amount burned in the most recent window. Data is DESC, so the latest point is index 0.
  const headlineValue = $derived(rateData.length > 0 ? rateData[0].value : null);

  // Same heading as manifest-monitor ("MFX Burn Rate (trailing) · per day"), followed by the
  // value in this dashboard's "Title: value" form. The heading already names the period.
  const title = $derived(
    `${config.title} · per ${unitLabel}: ${
      headlineValue !== null ? `${formatBaseDenom(headlineValue, 4)} ${config.unitSuffix}` : "N/A"
    }`
  );

  // Per-unit y-axis dimension that tracks the selector (e.g. "MFX per day")
  const yAxisLabel = $derived(`${config.unitSuffix} per ${unitLabel}`);

  // Disclosure tooltip (hover) describing the metric construction
  const launchDateLabel = $derived(validLaunchTime !== undefined ? new Date(validLaunchTime).toISOString().slice(0, 10) : 'launch');
  // "month" is an average month (30.44 days), not a calendar month — disclose it in the
  // tooltip so the per-month unit isn't misread as calendar months (ENG-284 review).
  const unitNote = $derived(rateUnit === 'per_month' ? ' (≈30.44 days)' : '');
  // The title shows the newest plotted point, which is as of the last completed bucket, or
  // older if that point could not be computed. Say when, so it is not read as "right now".
  const asOfLabel = $derived(rateData.length > 0 ? ` As of ${formatChartDate(rateData[0].date)}.` : '');
  const description = $derived(
    (config.rateMode === 'all_time'
      ? `Total burned since mainnet launch (${launchDateLabel}) divided by elapsed time, per ${unitLabel}${unitNote}. Reacts slowly to recent bursts by design; a token launched after mainnet reads low until it catches up.`
      : `Amount burned in the ${unitLabel}${unitNote} before the latest point (trailing-window change).`)
    + asOfLabel
  );

  // Update URL when rate unit changes
  function onRateUnitChange(event: Event) {
    const select = event.target as HTMLSelectElement;
    const newUnit = select.value as RateUnit;
    const params = new URLSearchParams(page.url.search);
    params.set(urlParamName, newUnit);
    goto(`${page.url.pathname}?${params.toString()}`, {
      reset: false,
      replace: true
    });
  }
</script>

<section>
  <!-- The header is in the layout flow and the plot starts below it, so a tall header (wrapped
       title, selector on its own row) never covers the plot. With a one-line header the card
       is 300px tall; it grows only when the plot would otherwise drop below 180px. -->
  <div class="flex flex-col min-h-[300px] px-4 pt-2 pb-4 rounded-sm">
    <!-- The title takes the space left of the unit selector and wraps within it. When the card
         is too narrow for both (two-column grid on a phone), the selector moves to its own
         row instead of overflowing the card. -->
    <div class="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
      <h3 class="card-title flex-1 basis-32" title={description}>
        {title}
        <!-- Expose the disclosure text to assistive tech / touch (native `title` is not reliably announced) -->
        <span class="sr-only"> — {description}</span>
      </h3>

      <select
        value={rateUnit}
        onchange={onRateUnitChange}
        class="max-w-full px-2 py-1 text-sm rounded border border-surface-300-700 bg-surface-100-900 cursor-pointer"
      >
        {#each availableUnits.units as unit}
          <option value={unit}>{RATE_UNIT_LABELS[unit]}</option>
        {/each}
      </select>
    </div>

    <!-- The inner absolute box gives the chart a definite size to fill. -->
    <div class="relative flex-1 min-h-[180px]">
      <div class="absolute inset-0">
        {#if rateData.length > 0}
          <AreaChart
            data={rateData}
            x="date"
            y={(v) => Number(v.value)}
            yNice={true}
            padding={{left: 50, bottom: 50, top: 5}}
            props={{
              xAxis: {
                label: "Timestamp",
              },
              yAxis: {
                label: yAxisLabel,
                format: (v) => config.yAxisFormatter ? config.yAxisFormatter(String(v)) : formatLargeNumber(v, 0),
                ticks: yTicks,
              },
              highlight: {points: {r: 3, class: "stroke-2 stroke-surface-100"}}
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
                  label={yAxisLabel}
                  value={context.tooltip.data?.value}
                  format={config.tooltipValueFormatter ?? ((v) => v)}
                />
              </Tooltip.Root>
            {/snippet}
            {#snippet marks()}
              {#key `${rateData?.[0]?.date}-${rateData?.[rateData.length-1]?.date}-${rateData.length}-${rateUnit}`}
                <ChartClipPath
                  initialWidth={0}
                  motion={{
                    width: {type: "tween", duration: 1000, easing: cubicInOut},
                  }}
                >
                  <LinearGradient class="from-primary/50 to-primary/1" vertical>
                    {#snippet children({gradient})}
                      <Area line={{class: "stroke-primary"}} fill={gradient} />
                    {/snippet}
                  </LinearGradient>
                </ChartClipPath>
              {/key}
            {/snippet}
          </AreaChart>
        {:else}
          <div class="flex items-center justify-center h-full text-surface-500">
            Insufficient data to calculate rate
          </div>
        {/if}
      </div>
    </div>
  </div>
</section>
