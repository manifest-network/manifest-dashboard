import type {RequestEvent} from "@sveltejs/kit";
import {AGG_METRIC_PATH, aggregateMetricParams} from "./loadAggregateMetric";
import {type ChartDataPoint, ChartDataPointArraySchema} from "#lib/schemas/charts.ts";
import {latestValueAt} from "#lib/utils/rateCalculation.ts";

// How far before the instant to look for a sample. Samples arrive about once a minute, so an
// hour tolerates a gap in collection while keeping the request small.
const LOOKBACK_MS = 60 * 60 * 1000;

/**
 * Loads the value a rising total (e.g. total burned) had at `at`: the highest sample in the
 * hour before it.
 *
 * Resolves to null when that hour holds no sample or the request fails. The value refines a
 * rate that can still be computed without it, so a failure here must not fail the chart.
 */
export function loadMetricValueAt(id: string, type: ChartType, at: Date) {
  return async ({fetch}: RequestEvent): Promise<ChartDataPoint | null> => {
    const params = aggregateMetricParams(id, type);
    params.set("order", "timestamp.desc");
    params.set("p_interval", "1 hour");
    params.set("p_from", new Date(at.getTime() - LOOKBACK_MS).toISOString());
    params.set("p_to", at.toISOString());
    try {
      const res = await fetch(`${AGG_METRIC_PATH}?${params.toString()}`);
      if (!res.ok) throw new Error(`API request failed: ${res.status}`);
      const parsed = ChartDataPointArraySchema(id).safeParse(await res.json());
      if (!parsed.success) throw new Error(`Invalid response format: ${parsed.error.message}`);
      return latestValueAt(parsed.data, at);
    } catch (e) {
      if (import.meta.env.DEV) {
        console.error(`Error fetching ${id} at ${at.toISOString()}:`, e);
      }
      return null;
    }
  };
}
