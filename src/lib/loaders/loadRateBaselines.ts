import type {RequestEvent} from "@sveltejs/kit";
import type {ChartDataPoint} from "#lib/schemas/charts.ts";
import {loadMetricValueAt} from "./loadMetricValueAt";
import {IntervalMap, isValidTimeInterval, TIME_SCALE_MS} from "#lib/utils/time.ts";
import {newestWindowStarts, RATE_UNITS_BY_TIMESPAN, toBucketEndSamples} from "#lib/utils/rateCalculation.ts";

/**
 * Loads the exact window starts for the newest point of a metric's trailing burn-rate chart:
 * the total one rate unit before that point, for each unit the interval offers.
 *
 * The start of the newest point's window rarely falls on a bucket edge, so the bucketed
 * metric cannot supply it. These values make the newest rate, the one in the title, exact.
 *
 * `source` must be the metric loaded with the same `asOf` (see loadAggregateMetric). The
 * lookups wait for it, because they depend on which sample turns out to be the newest. They
 * run one at a time: the page already loads every chart at once, and these are small.
 *
 * Never rejects. A value that cannot be loaded is left out, and the rate falls back to the
 * nearest bucket edge.
 */
export async function loadRateBaselines(
  event: RequestEvent,
  source: Promise<ChartResult<ChartDataPoint[]>>,
  id: string,
  type: ChartType,
  asOf: Date
): Promise<ChartDataPoint[]> {
  const interval = event.url.searchParams.get("interval");
  if (!isValidTimeInterval(interval)) {
    return [];
  }

  const baselines: ChartDataPoint[] = [];
  try {
    const {data} = await source;
    if (data === null) {
      return [];
    }
    const samples = toBucketEndSamples(data, TIME_SCALE_MS[IntervalMap[interval]], asOf.getTime());
    for (const at of newestWindowStarts(samples, RATE_UNITS_BY_TIMESPAN[interval].units)) {
      const baseline = await loadMetricValueAt(id, type, at)(event);
      if (baseline !== null) {
        baselines.push(baseline);
      }
    }
  } catch (e) {
    if (import.meta.env.DEV) {
      console.error(`Error loading rate baselines for ${id}:`, e);
    }
  }
  return baselines;
}
