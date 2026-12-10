import {error} from "@sveltejs/kit";
import type {PageServerLoad} from "./$types";
import {configs, rateConfigs} from "./config";
import {buildStreamingTasks} from "#lib/loaders/createStreamingLoader.ts";
import {loadAggregateMetric} from "#lib/loaders/loadAggregateMetric.ts";
import {loadAggregateSupplyMetric} from "#lib/loaders/loadAggregateSupplyMetrics.ts";
import {loadStaticMetric} from "#lib/loaders/loadStaticMetric.ts";
import {loadRateSource} from "#lib/loaders/loadRateSource.ts";
import {getLaunchTime} from "#lib/server/launchTime.ts";
import type {RateSource} from "#lib/utils/rateCalculation.ts";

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

  // Rate charts are derived from their source metric's promise (the metric is not requested
  // again). The trailing and all-time charts of one metric share a single rate source.
  const rateSources: Record<string, Promise<ChartResult<RateSource>>> = {};
  const rateCharts = rateConfigs.reduce(
    (acc, config) => {
      const sourcePromise = charts[config.sourceMetricId];
      if (sourcePromise) {
        rateSources[config.sourceMetricId] ??= loadRateSource(
          event, sourcePromise, config.sourceMetricId, config.type, asOf
        );
        acc[config.id] = rateSources[config.sourceMetricId];
      }
      return acc;
    },
    {} as Record<string, Promise<ChartResult<RateSource>>>
  );

  const launchTime = getLaunchTime();

  return {charts, rateCharts, launchTime};
};
