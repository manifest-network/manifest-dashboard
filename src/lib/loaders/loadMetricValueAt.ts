import type {RequestEvent} from "@sveltejs/kit";
import {AGG_METRIC_PATH, aggregateMetricParams} from "./loadAggregateMetric";
import {type ChartDataPoint, ChartDataPointArraySchema} from "#lib/schemas/charts.ts";
import {latestSampleWithValue, latestValueAt} from "#lib/utils/rateCalculation.ts";

// How far before the instant to look for a sample. Samples arrive about once a minute, so an
// hour tolerates a gap in collection while keeping the request small.
const LOOKBACK_MS = 60 * 60 * 1000;

// Both lookups refine a rate that can still be computed without them, so a failure resolves
// to null instead of failing the chart.
async function loadRows(
  {fetch}: RequestEvent,
  id: string,
  type: ChartType,
  interval: TimeScale,
  from: Date,
  to: Date
): Promise<ChartDataPoint[] | null> {
  const params = aggregateMetricParams(id, type);
  params.set("order", "timestamp.desc");
  params.set("p_interval", interval);
  params.set("p_from", from.toISOString());
  params.set("p_to", to.toISOString());
  try {
    const res = await fetch(`${AGG_METRIC_PATH}?${params.toString()}`);
    if (!res.ok) throw new Error(`API request failed: ${res.status}`);
    const parsed = ChartDataPointArraySchema(id).safeParse(await res.json());
    if (!parsed.success) throw new Error(`Invalid response format: ${parsed.error.message}`);
    return parsed.data;
  } catch (e) {
    if (import.meta.env.DEV) {
      console.error(`Error fetching ${id} between ${from.toISOString()} and ${to.toISOString()}:`, e);
    }
    return null;
  }
}

/**
 * Loads the value a rising total (e.g. total burned) had at `at`: the highest sample in the
 * hour before it. Resolves to null when that hour holds no sample or the request fails.
 */
export function loadMetricValueAt(id: string, type: ChartType, at: Date) {
  return async (event: RequestEvent): Promise<ChartDataPoint | null> => {
    const rows = await loadRows(event, id, type, "1 hour", new Date(at.getTime() - LOOKBACK_MS), at);
    return rows === null ? null : latestValueAt(rows, at);
  };
}

/**
 * Loads when the bucket [from, to) last observed `total`, the value the bucket reports, as
 * the start of the minute holding that sample (see latestSampleWithValue). Resolves to null
 * when no sample holds the total or the request fails.
 */
export function loadLatestSampleTime(id: string, type: ChartType, from: Date, to: Date, total: string) {
  return async (event: RequestEvent): Promise<Date | null> => {
    const rows = await loadRows(event, id, type, "1 minute", from, to);
    return rows === null ? null : latestSampleWithValue(rows, total);
  };
}
