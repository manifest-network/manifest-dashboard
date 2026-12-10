import type {RequestEvent} from "@sveltejs/kit";
import type {ChartDataPoint} from "#lib/schemas/charts.ts";
import {loadMetricValueAt} from "./loadMetricValueAt";
import {IntervalMap, isValidTimeInterval, TIME_SCALE_MS} from "#lib/utils/time.ts";
import {
  MS_PER_UNIT,
  RATE_UNITS_BY_TIMESPAN,
  toBucketEndSamples,
  type RateSource,
} from "#lib/utils/rateCalculation.ts";

/**
 * Turns a bucketed cumulative metric into the source for its burn-rate charts.
 *
 * - Dates each sample at the end of its bucket, where its value belongs.
 * - Loads the total at exactly `asOf - unit` for each rate unit the interval offers. The
 *   newest sample is dated `asOf`, so the start of its trailing window never falls on a
 *   bucket edge; these values make the newest rate, the one shown in the title, exact.
 *
 * `source` must be the metric loaded with the same `asOf` (see loadAggregateMetric).
 */
export function loadRateSource(
  event: RequestEvent,
  source: Promise<ChartResult<ChartDataPoint[]>>,
  id: string,
  type: ChartType,
  asOf: Date
): Promise<ChartResult<RateSource>> {
  const interval = event.url.searchParams.get("interval");
  if (!isValidTimeInterval(interval)) {
    // The source request rejects the same interval; pass its error through.
    return source.then(({data, error}) =>
      data === null ? {data: null, error} : {data: {samples: data, anchors: []}, error: null}
    );
  }

  const asOfMs = asOf.getTime();
  const bucketMs = TIME_SCALE_MS[IntervalMap[interval]];
  const anchors = loadAnchors(event, id, type, asOfMs, RATE_UNITS_BY_TIMESPAN[interval].units);

  return Promise.all([source, anchors]).then(([{data, error}, loaded]) =>
    data === null
      ? {data: null, error}
      : {data: {samples: toBucketEndSamples(data, bucketMs, asOfMs), anchors: loaded}, error: null}
  );
}

// One request at a time: the page already loads every chart at once, and these are small.
async function loadAnchors(
  event: RequestEvent,
  id: string,
  type: ChartType,
  asOfMs: number,
  units: RateUnit[]
): Promise<ChartDataPoint[]> {
  const anchors: ChartDataPoint[] = [];
  for (const unit of units) {
    const anchor = await loadMetricValueAt(id, type, new Date(asOfMs - MS_PER_UNIT[unit]))(event);
    if (anchor !== null) {
      anchors.push(anchor);
    }
  }
  return anchors;
}
