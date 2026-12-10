import {createDataLoader} from "./createDataLoader";
import {network} from "#lib/config/network.ts";

/**
 * Loads a metric bucketed over the interval in the URL. `asOf` fixes the end of the requested
 * range; it defaults to the time of the request.
 */
export function loadAggregateMetric(id: string, type: ChartType, asOf?: Date) {
  return createDataLoader(id,'/rpc/get_agg_metric', new URLSearchParams({
    p_metric_name: id,
    p_schema: type === "chain" ? network : type,
  }), asOf);
}
