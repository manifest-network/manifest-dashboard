import {z} from "zod/v4";
import {makePreprocessedMetricRecordSchema, MetricRecordSchema, ValuationKeySchema} from "#lib/schemas/metricRecord.ts";
import {bigNumberLike} from "#lib/schemas/common.ts";
import {memoize} from "lodash-es";

// A single data point for internal charts, representing a metric at a specific time
const MeasuredDataPointSchema = z.object({
  group: z.string(),
  key: z.string(),
  value: bigNumberLike,
  date: z.date(),
})

export const ChartDataPointSchema = MeasuredDataPointSchema.or(
  MeasuredDataPointSchema.extend({group: ValuationKeySchema, value: z.null()})
);
export type ChartDataPoint = z.infer<typeof ChartDataPointSchema>;
export type MeasuredDataPoint = z.infer<typeof MeasuredDataPointSchema>;

const MissingValuationSchema = MetricRecordSchema.extend({value: z.null()});

function preprocessPoints(group: string, arr: {timestamp: string; value: string | null}[]): ChartDataPoint[] {
  return arr.map((r) => {
    const date = new Date(r.timestamp);
    return ChartDataPointSchema.parse({
      group,
      key: date.toISOString(),
      value: r.value,
      date,
    });
  });
}

// Factory for a schema that transforms a `MetricRecord[]` (from the API) to a `ChartDataPoint[]` (for internal charts).
export const ChartDataPointArraySchema = memoize(
  (group: string) => {
    const measured = makePreprocessedMetricRecordSchema(group);
    const record = ValuationKeySchema.safeParse(group).success
      ? measured.or(MissingValuationSchema)
      : measured;
    return z.array(record).transform((arr) => preprocessPoints(group, arr));
  }
)
