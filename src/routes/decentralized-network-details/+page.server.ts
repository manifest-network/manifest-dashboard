import type {PageServerLoad} from "./$types";
import {configs} from "./config";
import {buildStreamingTasks, createStreamingLoader} from "#lib/loaders/createStreamingLoader.ts";
import {loadAggregateMetric} from "#lib/loaders/loadAggregateMetric.ts";
import {loadWorldMapData} from "#lib/loaders/loadWorldMapData.ts";

export const load: PageServerLoad = async (event) => {
  event.depends('data:decentralized-network-details');

  const charts = buildStreamingTasks(event, configs, (config) =>
    loadAggregateMetric(config.id, config.type)
  );

  // Stream worldMap data separately
  const worldMap = createStreamingLoader(loadWorldMapData())(event);

  return {charts, worldMap};
};
