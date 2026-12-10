import {createSingleLoader} from "#lib/loaders/createDataLoader.ts";
import {TokenomicMetricsByKeySchema} from "#lib/schemas/tokenomicMetrics.ts";

export function loadLatestTokenomicMetric(network: NetworkType) {
  const params = new URLSearchParams({"p_schema": network});
  return createSingleLoader(`/rpc/get_all_latest_token_metrics?${params.toString()}`, TokenomicMetricsByKeySchema);
}
