import type {PageServerLoad} from "./$types";
import {createStreamingLoader} from "#lib/loaders/createStreamingLoader.ts";
import {loadWorldMapData} from "#lib/loaders/loadWorldMapData.ts";
import {loadLatestMetric} from "#lib/loaders/loadLatestMetric.ts";
import {loadLatestChainMetric} from "#lib/loaders/loadLatestChainMetric.ts";
import {loadLatestCumsumMetric} from "#lib/loaders/loadLatestCumsumMetrics.ts";
import {loadLatestTokenomicMetric} from "#lib/loaders/loadLatestTokenomicMetrics.ts";
import {network} from "#lib/config/network.ts";

export const load: PageServerLoad = async (event) => {
  event.depends('data:dashboard');

  return {
    latestMetric: createStreamingLoader(loadLatestMetric())(event),
    latestChainMetric: createStreamingLoader(loadLatestChainMetric(network))(event),
    latestCumsumMetric: createStreamingLoader(loadLatestCumsumMetric())(event),
    latestTokenMetric: createStreamingLoader(loadLatestTokenomicMetric(network))(event),
    worldMap: createStreamingLoader(loadWorldMapData())(event),
  };
};
