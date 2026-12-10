import {error} from "@sveltejs/kit";
import type {PageServerLoad} from "./$types";
import {configs, rateConfigs} from "./config";
import {buildStreamingTasks} from "#lib/loaders/createStreamingLoader.ts";
import {loadAggregateMetric} from "#lib/loaders/loadAggregateMetric.ts";
import {loadAggregateSupplyMetric} from "#lib/loaders/loadAggregateSupplyMetrics.ts";
import {loadStaticMetric} from "#lib/loaders/loadStaticMetric.ts";
import {loadRateBaselines} from "#lib/loaders/loadRateBaselines.ts";
import {getLaunchTime} from "#lib/server/launchTime.ts";
import type {RateBaselines} from "#lib/utils/rateCalculation.ts";
import {IntervalMap, isValidTimeInterval, TIME_SCALE_MS} from "#lib/utils/time.ts";

export const load: PageServerLoad = async (event) => {
  event.depends('data:tokenomic-details');

  // One end time for every request on the page, so the burn-rate charts know the exact range
  // their source metric was loaded for.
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

  // What the trailing burn-rate charts need beyond their source metric, one set per metric.
  // The rate charts themselves are built in the browser from the metric already sent in
  // `charts`, so each burn history is streamed once.
  const rateBaselines: Record<string, Promise<RateBaselines>> = {};
  for (const config of rateConfigs) {
    const sourcePromise = charts[config.sourceMetricId];
    if (sourcePromise && config.rateMode === 'trailing') {
      rateBaselines[config.sourceMetricId] ??= loadRateBaselines(
        event, sourcePromise, config.sourceMetricId, config.type, asOf
      );
    }
  }

  // The request the rate charts' source metrics came from: the end of the range and the
  // bucket size. The browser needs both to date each sample at the end of its bucket.
  const interval = event.url.searchParams.get("interval");
  const rateRange = {
    asOfMs: asOf.getTime(),
    bucketMs: isValidTimeInterval(interval) ? TIME_SCALE_MS[IntervalMap[interval]] : null,
  };

  const launchTime = getLaunchTime();

  return {charts, rateBaselines, rateRange, launchTime};
};
