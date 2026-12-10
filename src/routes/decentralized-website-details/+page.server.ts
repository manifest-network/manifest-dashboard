import type {PageServerLoad} from "./$types";
import {configs} from "./config";
import {buildStreamingTasks} from "#lib/loaders/createStreamingLoader.ts";
import {loadAggregateMetric} from "#lib/loaders/loadAggregateMetric.ts";
import {loadCumsumMetric} from "#lib/loaders/loadCumsumMetric.ts";

export const load: PageServerLoad = async (event) => {
  event.depends('data:decentralized-website-details');

  const charts = buildStreamingTasks(event, configs, (config) => {
    if (config.type === "cumsum") return loadCumsumMetric(config.id);
    return loadAggregateMetric(config.id, config.type);
  });

  return {charts};
};
