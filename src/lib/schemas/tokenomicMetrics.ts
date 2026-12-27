import {z} from "zod/v4";
import {bigNumberLike} from "#lib/schemas/common.ts";
import {AllMetricRecordSchema, makePreprocessedMetricRecordSchema, ValuationKeySchema} from "#lib/schemas/metricRecord.ts";

export const TokenomicMetricSchema = z.object({
  circulating_supply: bigNumberLike.default("0"),
  burned_supply: bigNumberLike.default("0"),
  fdv: bigNumberLike.nullable().default(null),
  market_cap: bigNumberLike.nullable().default(null),
})
export const PartialTokenomicMetricSchema = TokenomicMetricSchema.partial();
export type PartialTokenomicMetric = z.infer<typeof PartialTokenomicMetricSchema>;

export type TokenomicMetricKey = keyof z.infer<typeof TokenomicMetricSchema>;

// Only the two valuations may have a timestamp without a measurement.
const MissingValuationSchema = AllMetricRecordSchema.extend({
  table_name: ValuationKeySchema,
  value: z.null(),
});

export const TokenomicMetricsByKeySchema = z.array(AllMetricRecordSchema.or(MissingValuationSchema)).transform(
  (arr) => TokenomicMetricSchema.parse(
    arr.reduce((acc, raw) => {
      if (raw.value === null) {
        acc[raw.table_name] = null;
        return acc;
      }
      const key = raw.table_name as TokenomicMetricKey;
      const parsed = makePreprocessedMetricRecordSchema(key).parse(raw);
      acc[key] = parsed.value;
      return acc
    }, {} as PartialTokenomicMetric)
  ));
