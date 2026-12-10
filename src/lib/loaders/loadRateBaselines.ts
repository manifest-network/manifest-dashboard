import type {RequestEvent} from "@sveltejs/kit";
import type {ChartDataPoint} from "#lib/schemas/charts.ts";
import {loadLatestSampleTime, loadMetricValueAt} from "./loadMetricValueAt";
import {IntervalMap, isValidTimeInterval, TIME_SCALE_MS} from "#lib/utils/time.ts";
import {
  dropNonMonotonicSamples,
  newestWindowStarts,
  observedUntil,
  RATE_UNITS_BY_TIMESPAN,
  SAMPLE_RESOLUTION_MS,
  toBucketEndSamples,
  type RateBaselines,
} from "#lib/utils/rateCalculation.ts";

/**
 * Looks up what a metric's trailing burn-rate chart needs beyond the bucketed metric, both
 * for its newest point, the one shown in the title:
 *
 * - how far the newest usable bucket was actually observed, so an old total is not presented
 *   as current when collection has stopped or the exporter is writing zeros;
 * - the total exactly one rate unit before that point, for each unit the interval offers.
 *   That instant rarely falls on a bucket edge, so the bucketed metric cannot supply it.
 *
 * `source` must be the metric loaded with the same `asOf` (see loadAggregateMetric). The
 * lookups wait for it, because they depend on which sample turns out to be the newest. They
 * run one at a time: the page already loads every chart at once, and these are small.
 *
 * Never rejects. A lookup that fails is left out: the newest bucket is then taken as
 * observed to its end, and the rate falls back to the nearest bucket edge.
 */
export async function loadRateBaselines(
  event: RequestEvent,
  source: Promise<ChartResult<ChartDataPoint[]>>,
  id: string,
  type: ChartType,
  asOf: Date
): Promise<RateBaselines> {
  const baselines: RateBaselines = {observedUntilMs: null, anchors: []};
  const interval = event.url.searchParams.get("interval");
  if (!isValidTimeInterval(interval)) {
    return baselines;
  }

  try {
    const {data} = await source;
    if (data === null || data.length === 0) {
      return baselines;
    }
    const asOfMs = asOf.getTime();
    const bucketMs = TIME_SCALE_MS[IntervalMap[interval]];

    // Rows are newest first and dated at the start of their bucket. The newest usable one is
    // the newest point the chart will plot.
    const usable = dropNonMonotonicSamples(data);
    if (usable.length === 0) {
      return baselines;
    }
    const newestStartMs = usable[0].date.getTime();
    // A one-minute bucket is its own last minute, so there is nothing to look up.
    const latestSample = bucketMs <= SAMPLE_RESOLUTION_MS
      ? null
      : await loadLatestSampleTime(
          id, type, usable[0].date, new Date(Math.min(newestStartMs + bucketMs, asOfMs)), usable[0].value
        )(event);
    baselines.observedUntilMs = observedUntil(newestStartMs, bucketMs, asOfMs, latestSample?.getTime() ?? null);

    const samples = toBucketEndSamples(usable, bucketMs, baselines.observedUntilMs);
    for (const at of newestWindowStarts(samples, RATE_UNITS_BY_TIMESPAN[interval].units)) {
      const anchor = await loadMetricValueAt(id, type, at)(event);
      if (anchor !== null) {
        baselines.anchors.push(anchor);
      }
    }
  } catch (e) {
    if (import.meta.env.DEV) {
      console.error(`Error loading rate baselines for ${id}:`, e);
    }
  }
  return baselines;
}
