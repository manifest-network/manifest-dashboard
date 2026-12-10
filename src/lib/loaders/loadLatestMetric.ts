import {CommonMetricsByKeySchema} from "#lib/schemas/commonMetrics.ts";
import {createSingleLoader} from "#lib/loaders/createDataLoader.ts";

export function loadLatestMetric() {
  return createSingleLoader('/rpc/get_all_latest_common_metrics', CommonMetricsByKeySchema);
}

