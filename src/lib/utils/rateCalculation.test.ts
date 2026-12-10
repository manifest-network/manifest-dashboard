import { describe, it, expect } from 'vitest';
import {
  dropNonMonotonicSamples,
  calculateRates,
  calculateAllTimeAverageRates,
  toCompletedBucketSamples,
  MIN_ELAPSED_MS,
  MS_PER_UNIT,
  RATE_UNITS_BY_TIMESPAN,
} from './rateCalculation';
import { IntervalMap, TIME_SCALE_MS } from './time';
import type { ChartDataPoint } from '#lib/schemas/charts.ts';

// Build a DESC-sorted (newest first) ChartDataPoint[] from [iso, value] rows.
function pts(...rows: Array<[string, string]>): ChartDataPoint[] {
  return rows.map(([iso, value]) => ({ group: 't', key: iso, value, date: new Date(iso) }));
}

describe('dropNonMonotonicSamples', () => {
  it('removes a zero dropout between higher values', () => {
    const data = pts(
      ['2026-01-03T00:00:00Z', '320'],
      ['2026-01-02T00:00:00Z', '0'],
      ['2026-01-01T00:00:00Z', '300'],
    );
    const out = dropNonMonotonicSamples(data);
    expect(out.map((p) => p.value)).toEqual(['320', '300']);
  });

  it('preserves legitimate leading zeros', () => {
    const data = pts(
      ['2026-01-04T00:00:00Z', '10'],
      ['2026-01-03T00:00:00Z', '5'],
      ['2026-01-02T00:00:00Z', '0'],
      ['2026-01-01T00:00:00Z', '0'],
    );
    const out = dropNonMonotonicSamples(data);
    expect(out.map((p) => p.value)).toEqual(['10', '5', '0', '0']);
  });

  it('removes a non-zero mid-series decrease', () => {
    const data = pts(
      ['2026-01-03T00:00:00Z', '300'],
      ['2026-01-02T00:00:00Z', '250'],
      ['2026-01-01T00:00:00Z', '280'],
    );
    expect(dropNonMonotonicSamples(data).map((p) => p.value)).toEqual(['300', '280']);
  });

  it('returns [] for empty input', () => {
    expect(dropNonMonotonicSamples([])).toEqual([]);
  });
});

describe('calculateRates with bad data', () => {
  it('does not emit a current-minus-zero false spike', () => {
    const data = pts(
      ['2026-01-03T00:00:00Z', '320'],
      ['2026-01-02T00:00:00Z', '0'],
      ['2026-01-01T00:00:00Z', '300'],
    );
    const out = calculateRates(data, 'per_day');
    // After dropping the bad 0 sample, the only delta is 320-300=20; the 320-0=320 false spike must never appear.
    for (const p of out) {
      expect(Number(p.value)).toBeLessThanOrEqual(20);
    }
  });

  it('leaves clean monotonic data intact (one-day deltas)', () => {
    const data = pts(
      ['2026-01-03T00:00:00Z', '30'],
      ['2026-01-02T00:00:00Z', '20'],
      ['2026-01-01T00:00:00Z', '10'],
    );
    const out = calculateRates(data, 'per_day');
    expect(out.map((p) => p.value)).toEqual(['10', '10']);
  });
});

const LAUNCH = new Date('2026-01-01T00:00:00Z').getTime();

describe('calculateAllTimeAverageRates', () => {
  it('computes value / elapsed * unit (per_day)', () => {
    // 10 days after launch, cumulative = 1000 -> 1000/10days * 1day = 100/day
    const data = pts(['2026-01-11T00:00:00Z', '1000']);
    const out = calculateAllTimeAverageRates(data, 'per_day', LAUNCH);
    expect(out).toHaveLength(1);
    expect(Number(out[0].value)).toBeCloseTo(100, 6);
  });

  it('scales linearly with unit: per_day = per_hour * 24', () => {
    const data = pts(['2026-01-11T00:00:00Z', '1000']);
    const perHour = calculateAllTimeAverageRates(data, 'per_hour', LAUNCH);
    const perDay = calculateAllTimeAverageRates(data, 'per_day', LAUNCH);
    const ratio = Number(perDay[0].value) / Number(perHour[0].value);
    expect(ratio).toBeCloseTo(24, 6);
  });

  it('skips points within the fixed warm-up window regardless of unit', () => {
    // 12h after launch is < MIN_ELAPSED_MS (1 day) -> skipped for any unit
    const data = pts(['2026-01-01T12:00:00Z', '500']);
    expect(calculateAllTimeAverageRates(data, 'per_5min', LAUNCH)).toEqual([]);
    expect(calculateAllTimeAverageRates(data, 'per_month', LAUNCH)).toEqual([]);
  });

  it('produces a finite, non-huge first point just past the warm-up floor', () => {
    const justPast = new Date(LAUNCH + MIN_ELAPSED_MS + 60_000).toISOString();
    const data = pts([justPast, '1000']);
    const out = calculateAllTimeAverageRates(data, 'per_day', LAUNCH);
    expect(out).toHaveLength(1);
    const n = Number(out[0].value);
    expect(Number.isFinite(n)).toBe(true);
    expect(n).toBeLessThan(2000);
  });

  it('drops a zero dropout instead of emitting a zero (no false dropout)', () => {
    const data = pts(
      ['2026-01-21T00:00:00Z', '2000'],
      ['2026-01-11T00:00:00Z', '0'],
      ['2026-01-06T00:00:00Z', '500'],
    );
    const out = calculateAllTimeAverageRates(data, 'per_day', LAUNCH);
    expect(out).toHaveLength(2);
    expect(out.every((p) => Number(p.value) > 0)).toBe(true);
  });

  it('returns [] for empty input', () => {
    expect(calculateAllTimeAverageRates([], 'per_day', LAUNCH)).toEqual([]);
  });
});

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

// What the API returns for a total that rises by 1 every minute, sampled once a minute:
// one row per bucket, dated at the bucket's START, holding the highest sample in the bucket.
// Only samples in [fromMs, asOfMs) are read, so the newest bucket is partly filled.
function apiRows(bucketMs: number, fromMs: number, asOfMs: number): ChartDataPoint[] {
  const rows = new Map<number, number>();
  for (let t = Math.ceil(fromMs / MINUTE) * MINUTE; t < asOfMs; t += MINUTE) {
    rows.set(Math.floor(t / bucketMs) * bucketMs, t / MINUTE);
  }
  return [...rows.entries()]
    .sort(([a], [b]) => b - a)
    .map(([start, value]) => ({
      group: 't',
      key: new Date(start).toISOString(),
      value: String(value),
      date: new Date(start),
    }));
}

describe('toCompletedBucketSamples', () => {
  const data = pts(
    ['2026-01-03T12:00:00Z', '30'],
    ['2026-01-03T06:00:00Z', '20'],
    ['2026-01-03T00:00:00Z', '10'],
  );

  it('dates completed buckets at their end and leaves out the one still filling', () => {
    const asOf = new Date('2026-01-03T16:35:00Z').getTime();
    const out = toCompletedBucketSamples(data, 6 * HOUR, asOf);
    expect(out.map((p) => [p.date.toISOString(), p.value])).toEqual([
      ['2026-01-03T12:00:00.000Z', '20'],
      ['2026-01-03T06:00:00.000Z', '10'],
    ]);
    expect(out.map((p) => p.key)).toEqual(out.map((p) => p.date.toISOString()));
  });

  it('keeps a bucket that ends exactly at the end of the range', () => {
    const asOf = new Date('2026-01-03T18:00:00Z').getTime();
    expect(toCompletedBucketSamples(data, 6 * HOUR, asOf)).toHaveLength(3);
  });

  it('returns [] when no bucket has ended', () => {
    const asOf = new Date('2026-01-03T05:00:00Z').getTime();
    expect(toCompletedBucketSamples(data.slice(2), 6 * HOUR, asOf)).toEqual([]);
  });
});

describe('trailing rates from bucketed API data', () => {
  // 16:35 is part-way through a six-hour bucket and part-way through a twelve-hour one.
  const asOf = new Date('2026-03-10T16:35:00Z').getTime();
  const DAY_BURN = 24 * 60; // 1 per minute
  const WEEK_BURN = 7 * DAY_BURN;

  it('spans exactly one day on every point (6-hour buckets)', () => {
    const samples = toCompletedBucketSamples(apiRows(6 * HOUR, asOf - 30 * 24 * HOUR, asOf), 6 * HOUR, asOf);
    const out = calculateRates(samples, 'per_day');
    expect(out.length).toBeGreaterThan(100);
    // The newest point is the last completed bucket: 12:00, not the request time.
    expect(out[0].date.toISOString()).toBe('2026-03-10T12:00:00.000Z');
    expect(new Set(out.map((p) => p.value))).toEqual(new Set([String(DAY_BURN)]));
  });

  it('spans exactly one week on every point (12-hour buckets)', () => {
    const samples = toCompletedBucketSamples(apiRows(12 * HOUR, asOf - 60 * 24 * HOUR, asOf), 12 * HOUR, asOf);
    const out = calculateRates(samples, 'per_week');
    expect(out[0].date.toISOString()).toBe('2026-03-10T12:00:00.000Z');
    expect(new Set(out.map((p) => p.value))).toEqual(new Set([String(WEEK_BURN)]));
  });

  it('overstates a day by a bucket when rows are left dated at their start', () => {
    // Why the dating matters: same data, without toCompletedBucketSamples, in the old
    // five-hour buckets. The first row at or before "24 hours earlier" is 25 hours back.
    const out = calculateRates(apiRows(5 * HOUR, asOf - 30 * 24 * HOUR, asOf).slice(1), 'per_day');
    expect(out[0].value).toBe(String(25 * 60));
  });

  it('is within one bucket of a 30.44-day month, which no bucket size divides', () => {
    const samples = toCompletedBucketSamples(apiRows(12 * HOUR, asOf - 90 * 24 * HOUR, asOf), 12 * HOUR, asOf);
    const out = calculateRates(samples, 'per_month');
    const exact = MS_PER_UNIT.per_month / MINUTE;
    expect(Number(out[0].value)).toBeGreaterThanOrEqual(Math.floor(exact));
    expect(Number(out[0].value)).toBeLessThanOrEqual(exact + 12 * 60);
  });
});

describe('bucket sizes', () => {
  it('divide every rate unit offered for the interval, except the 30.44-day month', () => {
    for (const [span, {units}] of Object.entries(RATE_UNITS_BY_TIMESPAN)) {
      const bucketMs = TIME_SCALE_MS[IntervalMap[span as TimeSpan]];
      for (const unit of units.filter((u) => u !== 'per_month')) {
        expect(MS_PER_UNIT[unit] % bucketMs, `${unit} in the ${span} view`).toBe(0);
      }
    }
  });
});
