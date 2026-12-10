import type {PageServerLoad} from "./$types";
import {configs} from "./config";
import {buildStreamingTasks} from "#lib/loaders/createStreamingLoader.ts";
import {loadCumsumMetric} from "#lib/loaders/loadCumsumMetric.ts";

export const load: PageServerLoad = async (event) => {
  event.depends('data:network-details');

  const charts = buildStreamingTasks(event, configs, (config) =>
    loadCumsumMetric(config.id)
  );

  return {charts};
};
