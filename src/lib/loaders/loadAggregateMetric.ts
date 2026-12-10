import {createDataLoader} from "./createDataLoader";
import {network} from "#lib/config/network.ts";

export const AGG_METRIC_PATH = '/rpc/get_agg_metric';

export function aggregateMetricParams(id: string, type: ChartType): URLSearchParams {
  return new URLSearchParams({
    p_metric_name: id,
    p_schema: type === "chain" ? network : type,
  });
}

/**
 * Loads a metric bucketed over the interval in the URL. `asOf` fixes the end of the requested
 * range; it defaults to the time of the request.
 */
export function loadAggregateMetric(id: string, type: ChartType, asOf?: Date) {
  return createDataLoader(id, AGG_METRIC_PATH, aggregateMetricParams(id, type), asOf);
}
