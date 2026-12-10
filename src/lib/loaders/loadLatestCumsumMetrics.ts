import {CumsumMetricsByKeySchema} from "#lib/schemas/cumsumMetrics.ts";
import {createSingleLoader} from "#lib/loaders/createDataLoader.ts";

export function loadLatestCumsumMetric() {
  return createSingleLoader(`/rpc/get_all_latest_cumsum_metrics`, CumsumMetricsByKeySchema);
}
