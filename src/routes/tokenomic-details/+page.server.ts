import {error} from "@sveltejs/kit";
import type {PageServerLoad} from "./$types";
import {configs} from "./config";
import {buildStreamingTasks} from "#lib/loaders/createStreamingLoader.ts";
import {loadAggregateMetric} from "#lib/loaders/loadAggregateMetric.ts";
import {loadAggregateSupplyMetric} from "#lib/loaders/loadAggregateSupplyMetrics.ts";
import {loadStaticMetric} from "#lib/loaders/loadStaticMetric.ts";
import {getLaunchTime} from "#lib/server/launchTime.ts";
import {IntervalMap, isValidTimeInterval, TIME_SCALE_MS} from "#lib/utils/time.ts";

export const load: PageServerLoad = async (event) => {
  event.depends('data:tokenomic-details');

  // One end time for every request on the page, so the burn-rate charts know which bucket of
  // their source metric was still filling when it was loaded.
  const asOf = new Date();

  const charts = buildStreamingTasks(event, configs, (config) => {
    if (config.type === "common" || config.type === "chain") {
      return loadAggregateMetric(config.id, config.type, asOf);
    } else if (config.type === "supply") {
      return loadAggregateSupplyMetric(config.id);
    } else if (config.type === "static") {
      if (config.staticValue === undefined) {
        error(500, `Static chart "${config.id}" must have a staticValue`);
      }
      return loadStaticMetric(config.id, config.staticValue);
    }
    return loadAggregateMetric(config.id, config.type, asOf);
  });

  // The request the metrics came from: the end of the range and the bucket size. The rate
  // charts are built in the browser from the metric already sent in `charts` (each burn
  // history is streamed once), and need both to date each sample at the end of its bucket.
  const interval = event.url.searchParams.get("interval");
  const rateRange = {
    asOfMs: asOf.getTime(),
    bucketMs: isValidTimeInterval(interval) ? TIME_SCALE_MS[IntervalMap[interval]] : null,
  };

  const launchTime = getLaunchTime();

  return {charts, rateRange, launchTime};
};
