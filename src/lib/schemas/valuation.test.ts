import {describe, expect, it, vi} from "vitest";
import {ChartDataPointArraySchema} from "./charts";
import {TokenomicMetricsByKeySchema} from "./tokenomicMetrics";
import {formatBaseDenom} from "#lib/utils/format.ts";
import {configs} from "../../routes/tokenomic-details/config";

vi.mock("$app/env/private", () => ({NETWORK: "testnet", LAUNCH_DATE: "2025-01-01T00:00:00Z"}));

const timestamp = "2026-01-01T00:01:00+00:00";

describe.each(["fdv", "market_cap"] as const)("%s availability", (key) => {
  it("preserves gaps, descending order, numeric zeroes and the existing valuation scale", () => {
    const samples = ChartDataPointArraySchema(key).parse([
      {timestamp: "2026-01-01T00:03:00Z", value: "1234567890123456789.25"},
      {timestamp: "2026-01-01T00:02:00Z", value: null},
      {timestamp, value: 0},
      {timestamp: "2026-01-01T00:00:00Z", value: "20"},
    ]);
    expect(samples.map((p) => p.value)).toEqual(["123456789012345678.925", null, "0", "2"]);
    expect(samples[1].date.toISOString()).toBe("2026-01-01T00:02:00.000Z");
  });

  it("allows missing valuations without erasing unrelated token metrics", () => {
    const data = TokenomicMetricsByKeySchema.parse([
      {timestamp, table_name: "circulating_supply", value: "7000"},
      {timestamp, table_name: key, value: null},
    ]);
    expect(data.circulating_supply).toBe("7000");
    expect(data[key]).toBeNull();
    expect(formatBaseDenom(data[key])).toBe("N/A");
    expect(TokenomicMetricsByKeySchema.parse([])[key]).toBeNull();
  });

  it("keeps the latest measured zero visible on cards and in chart titles", () => {
    const data = TokenomicMetricsByKeySchema.parse([{timestamp, table_name: key, value: "0"}]);
    expect(data[key]).toBe("0");
    expect(formatBaseDenom(data[key])).toBe("0.0");
    const title = configs.find((c) => c.id === key)?.title;
    if (typeof title !== "function") throw new Error("Expected a dynamic chart title");
    expect(title(ChartDataPointArraySchema(key).parse([{timestamp, value: null}])[0])).toMatch(/: N\/A$/);
    expect(title()).toMatch(/: N\/A$/);
    expect(title(ChartDataPointArraySchema(key).parse([{timestamp, value: "0"}])[0])).toMatch(/: \$0\.00000000$/);
  });

  it("rejects malformed values and timestamps", () => {
    const schema = ChartDataPointArraySchema(key);
    expect(schema.safeParse([{timestamp, value: "NaN"}]).success).toBe(false);
    expect(schema.safeParse([{timestamp: "not-a-date", value: null}]).success).toBe(false);
    expect(schema.safeParse([{timestamp}]).success).toBe(false);
  });
});

it("keeps non-valuation measurements strict", () => {
  const row = {timestamp, value: null, table_name: "circulating_supply"};
  expect(ChartDataPointArraySchema(row.table_name).safeParse([row]).success).toBe(false);
  expect(TokenomicMetricsByKeySchema.safeParse([row]).success).toBe(false);
});
