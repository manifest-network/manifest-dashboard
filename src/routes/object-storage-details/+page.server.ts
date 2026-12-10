import type {PageServerLoad} from "./$types";
import {configs} from "./config";
import {buildStreamingTasks} from "#lib/loaders/createStreamingLoader.ts";
import {loadAggregateMetric} from "#lib/loaders/loadAggregateMetric.ts";

export const load: PageServerLoad = async (event) => {
  event.depends('data:object-storage-details');

  const charts = buildStreamingTasks(event, configs, (config) =>
    loadAggregateMetric(config.id, config.type)
  );

  return {charts};
};
