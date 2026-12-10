import { describe, it, expect } from 'vitest';
import {
  dropNonMonotonicSamples,
  calculateRates,
  calculateAllTimeAverageRates,
  toBucketEndSamples,
  toRateSource,
  newestWindowStarts,
  observedUntil,
  latestValueAt,
  latestSampleWithValue,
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
// `scrapeOffsetMs` is when in each minute the sample is taken.
function apiRows(bucketMs: number, fromMs: number, asOfMs: number, scrapeOffsetMs = 0): ChartDataPoint[] {
  const rows = new Map<number, number>();
  for (let minute = Math.floor(fromMs / MINUTE) * MINUTE; minute < asOfMs; minute += MINUTE) {
    const t = minute + scrapeOffsetMs;
    if (t < fromMs || t >= asOfMs) continue;
    rows.set(Math.floor(t / bucketMs) * bucketMs, minute / MINUTE);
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

// The exact total at `at` for the same series: the last sample before it.
function exactValueAt(at: number, scrapeOffsetMs = 0): ChartDataPoint {
  const rows = apiRows(HOUR, at - HOUR, at, scrapeOffsetMs);
  return latestValueAt(rows, new Date(at))!;
}

describe('toBucketEndSamples', () => {
  it('dates completed buckets at their end and the newest bucket at asOf', () => {
    const asOf = new Date('2026-01-03T16:35:00Z').getTime();
    const data = pts(
      ['2026-01-03T12:00:00Z', '30'],
      ['2026-01-03T06:00:00Z', '20'],
      ['2026-01-03T00:00:00Z', '10'],
    );
    const out = toBucketEndSamples(data, 6 * HOUR, asOf);
    expect(out.map((p) => p.date.toISOString())).toEqual([
      '2026-01-03T16:35:00.000Z',
      '2026-01-03T12:00:00.000Z',
      '2026-01-03T06:00:00.000Z',
    ]);
    expect(out.map((p) => p.key)).toEqual(out.map((p) => p.date.toISOString()));
    expect(out.map((p) => p.value)).toEqual(['30', '20', '10']);
  });
});

describe('latestValueAt', () => {
  it('returns the highest sample, dated at the requested instant', () => {
    const at = new Date('2026-01-02T16:35:00Z');
    const out = latestValueAt(pts(['2026-01-02T16:00:00Z', '25'], ['2026-01-02T15:00:00Z', '21']), at);
    expect(out).toEqual({ group: 't', key: at.toISOString(), value: '25', date: at });
  });

  it('returns null without samples', () => {
    expect(latestValueAt([], new Date())).toBeNull();
  });
});

describe('trailing rates from bucketed API data', () => {
  // 16:35 is part-way through a six-hour bucket and part-way through a twelve-hour one.
  const asOf = new Date('2026-03-10T16:35:00Z').getTime();
  const DAY_BURN = 24 * 60; // 1 per minute
  const WEEK_BURN = 7 * DAY_BURN;

  it('spans exactly one day on every point, newest included (6-hour buckets)', () => {
    const samples = toBucketEndSamples(apiRows(6 * HOUR, asOf - 30 * 24 * HOUR, asOf), 6 * HOUR, asOf);
    const anchors = [exactValueAt(asOf - MS_PER_UNIT.per_day)];
    const out = calculateRates(samples, 'per_day', anchors);
    expect(out.length).toBeGreaterThan(100);
    expect(out[0].date.getTime()).toBe(asOf);
    expect(new Set(out.map((p) => p.value))).toEqual(new Set([String(DAY_BURN)]));
  });

  it('spans exactly one week on every point, newest included (12-hour buckets)', () => {
    const samples = toBucketEndSamples(apiRows(12 * HOUR, asOf - 60 * 24 * HOUR, asOf), 12 * HOUR, asOf);
    const anchors = [exactValueAt(asOf - MS_PER_UNIT.per_week)];
    const out = calculateRates(samples, 'per_week', anchors);
    expect(out[0].date.getTime()).toBe(asOf);
    expect(new Set(out.map((p) => p.value))).toEqual(new Set([String(WEEK_BURN)]));
  });

  it('makes the newest month exact even though a month is not a whole number of buckets', () => {
    const samples = toBucketEndSamples(apiRows(12 * HOUR, asOf - 90 * 24 * HOUR, asOf), 12 * HOUR, asOf);
    const anchors = [exactValueAt(asOf - MS_PER_UNIT.per_month)];
    const out = calculateRates(samples, 'per_month', anchors);
    // 30.44 days of one-per-minute burn, to the minute.
    expect(Number(out[0].value)).toBe(Math.floor(MS_PER_UNIT.per_month / MINUTE));
  });

  it('plots no point for an anchor and leaves completed points unchanged', () => {
    const samples = toBucketEndSamples(apiRows(6 * HOUR, asOf - 30 * 24 * HOUR, asOf), 6 * HOUR, asOf);
    const anchors = [exactValueAt(asOf - MS_PER_UNIT.per_day), exactValueAt(asOf - MS_PER_UNIT.per_week)];
    const withAnchors = calculateRates(samples, 'per_day', anchors);
    const without = calculateRates(samples, 'per_day');
    expect(withAnchors.map((p) => p.date.getTime())).toEqual(without.map((p) => p.date.getTime()));
    expect(withAnchors.slice(1)).toEqual(without.slice(1));
  });

  it('falls back to the sample at or before the window start when there is no anchor', () => {
    const samples = toBucketEndSamples(apiRows(6 * HOUR, asOf - 30 * 24 * HOUR, asOf), 6 * HOUR, asOf);
    const out = calculateRates(samples, 'per_day');
    // 16:35 minus a day falls 4h35 into a bucket, so the window reaches back to that bucket's start.
    expect(Number(out[0].value)).toBe(DAY_BURN + 4 * 60 + 35);
    expect(new Set(out.slice(1).map((p) => p.value))).toEqual(new Set([String(DAY_BURN)]));
  });
});

describe('newestWindowStarts', () => {
  it('counts back from the newest sample, one start per unit', () => {
    const samples = pts(['2026-01-03T16:35:00Z', '30'], ['2026-01-03T12:00:00Z', '20']);
    expect(newestWindowStarts(samples, ['per_day', 'per_week']).map((d) => d.toISOString())).toEqual([
      '2026-01-02T16:35:00.000Z',
      '2025-12-27T16:35:00.000Z',
    ]);
  });

  it('skips a newest sample that calculateRates will drop', () => {
    const samples = pts(['2026-01-03T16:35:00Z', '0'], ['2026-01-03T12:00:00Z', '20']);
    expect(newestWindowStarts(samples, ['per_day']).map((d) => d.toISOString())).toEqual([
      '2026-01-02T12:00:00.000Z',
    ]);
  });

  it('returns [] without samples', () => {
    expect(newestWindowStarts([], ['per_day'])).toEqual([]);
  });
});

describe('newest point just after a bucket edge', () => {
  // The request arrives at 12:00:15. Samples are taken 30 seconds into each minute, so the
  // bucket that opened at 12:00 holds none yet and the newest sample is the previous
  // bucket's, ending at 12:00:00.
  const asOf = new Date('2026-03-10T12:00:15Z').getTime();
  const SCRAPE = 30_000;
  const edge = new Date('2026-03-10T12:00:00Z').getTime();
  const samples = toBucketEndSamples(
    apiRows(12 * HOUR, asOf - 90 * 24 * HOUR, asOf, SCRAPE), 12 * HOUR, asOf
  );

  it('dates the newest sample at the bucket edge, not at asOf', () => {
    expect(samples[0].date.getTime()).toBe(edge);
  });

  it('is exact for the month when the anchor follows the newest sample', () => {
    const [start] = newestWindowStarts(samples, ['per_month']);
    expect(start.getTime()).toBe(Math.trunc(edge - MS_PER_UNIT.per_month));
    const out = calculateRates(samples, 'per_month', [exactValueAt(start.getTime(), SCRAPE)]);
    expect(out[0].date.getTime()).toBe(edge);
    // 30.44 days of one-per-minute burn: 43,833.6 minutes, 43,834 samples in the window.
    expect(out[0].value).toBe('43834');
  });

  it('does not use an anchor counted back from asOf: it is not at the window start', () => {
    const late = exactValueAt(asOf - MS_PER_UNIT.per_month, SCRAPE);
    const out = calculateRates(samples, 'per_month', [late]);
    // Falls back to the bucket edge before the window start: 61 buckets, 30.5 days.
    expect(out[0].value).toBe(String(30.5 * 24 * 60));
  });
});

describe('anchors apply to their own window only', () => {
  it('does not turn another unit\'s anchor into a start sample for an older point', () => {
    // One-week view, hourly samples. The 00:00 point has no sample an hour before it, so it
    // has no hourly rate. The daily anchor for the newest point (01:00 the day before) must
    // not stand in: that would plot 23 units over 23 hours as an hourly rate.
    const samples = pts(['2026-01-02T01:00:00Z', '25'], ['2026-01-02T00:00:00Z', '24']);
    const dailyAnchor = pts(['2026-01-01T01:00:00Z', '1']);
    const hourly = calculateRates(samples, 'per_hour', dailyAnchor);
    expect(hourly.map((p) => [p.date.toISOString(), p.value])).toEqual([['2026-01-02T01:00:00.000Z', '1']]);
    // The same anchor is used where it belongs: the newest point's daily window.
    const daily = calculateRates(samples, 'per_day', dailyAnchor);
    expect(daily.map((p) => [p.date.toISOString(), p.value])).toEqual([['2026-01-02T01:00:00.000Z', '24']]);
  });

  it('computes a rate from a single sample and its anchor', () => {
    const out = calculateRates(pts(['2026-01-02T01:00:00Z', '25']), 'per_day', pts(['2026-01-01T01:00:00Z', '1']));
    expect(out.map((p) => p.value)).toEqual(['24']);
  });
});

describe('observedUntil', () => {
  const bucketStart = new Date('2026-03-10T12:00:00Z').getTime();
  const asOf = new Date('2026-03-10T17:00:00Z').getTime();

  it('ends one minute after the start of the minute holding the last sample', () => {
    const lastSample = new Date('2026-03-10T12:05:00Z').getTime();
    expect(new Date(observedUntil(bucketStart, 6 * HOUR, asOf, lastSample)).toISOString()).toBe('2026-03-10T12:06:00.000Z');
  });

  it('never passes the end of the requested range or of the bucket', () => {
    const justNow = new Date('2026-03-10T16:59:00Z').getTime();
    expect(observedUntil(bucketStart, 6 * HOUR, asOf - 30_000, justNow)).toBe(asOf - 30_000);
    const lastMinute = new Date('2026-03-10T17:59:00Z').getTime();
    expect(observedUntil(bucketStart, 6 * HOUR, asOf + 6 * HOUR, lastMinute)).toBe(bucketStart + 6 * HOUR);
  });

  it('assumes the bucket was observed to its end when the last sample is unknown', () => {
    expect(observedUntil(bucketStart, 6 * HOUR, asOf, null)).toBe(asOf);
    expect(observedUntil(bucketStart - 6 * HOUR, 6 * HOUR, asOf, null)).toBe(bucketStart);
  });
});

describe('collection stops early in the newest bucket', () => {
  // One-month view, six-hour buckets. 80 burned at 14:00 yesterday. Collection stopped after
  // the 12:05 sample today; the page is refreshed at 17:00.
  const asOf = new Date('2026-03-10T17:00:00Z').getTime();
  const rows = pts(
    ['2026-03-10T12:00:00Z', '80'], // one sample, at 12:05
    ['2026-03-10T06:00:00Z', '80'],
    ['2026-03-10T00:00:00Z', '80'],
    ['2026-03-09T18:00:00Z', '80'],
    ['2026-03-09T12:00:00Z', '80'], // the burn, at 14:00
    ['2026-03-09T06:00:00Z', '0'],
    ['2026-03-09T00:00:00Z', '0'],
  );
  // The total at any instant, for the anchor lookups.
  const totalAt = (iso: string) => pts([iso, new Date(iso) > new Date('2026-03-09T14:00:00Z') ? '80' : '0']);

  it('dates the newest point at the last sample and still counts the burn', () => {
    const lastSample = new Date('2026-03-10T12:05:00Z').getTime();
    const until = observedUntil(rows[0].date.getTime(), 6 * HOUR, asOf, lastSample);
    const samples = toBucketEndSamples(rows, 6 * HOUR, until);
    expect(samples[0].date.toISOString()).toBe('2026-03-10T12:06:00.000Z');

    const [start] = newestWindowStarts(samples, ['per_day']);
    expect(start.toISOString()).toBe('2026-03-09T12:06:00.000Z');
    const out = calculateRates(samples, 'per_day', totalAt(start.toISOString()));
    expect([out[0].date.toISOString(), out[0].value]).toEqual(['2026-03-10T12:06:00.000Z', '80']);
  });

  it('would read 0 if the stale total were dated at the refresh time', () => {
    const samples = toBucketEndSamples(rows, 6 * HOUR, asOf);
    const [start] = newestWindowStarts(samples, ['per_day']);
    const out = calculateRates(samples, 'per_day', totalAt(start.toISOString()));
    expect([out[0].date.toISOString(), out[0].value]).toEqual(['2026-03-10T17:00:00.000Z', '0']);
  });
});

describe('an anchor that contradicts the samples around it', () => {
  // One-month view. The total is 1,000 on both sides of the daily window start and 1,010 now.
  const samples = pts(
    ['2026-03-10T16:35:00Z', '1010'],
    ['2026-03-10T12:00:00Z', '1000'],
    ['2026-03-09T18:00:00Z', '1000'],
    ['2026-03-09T12:00:00Z', '1000'],
  );
  const at = '2026-03-09T16:35:00Z';

  it('is ignored when it reads zero during an outage, instead of plotting the lifetime total', () => {
    expect(calculateRates(samples, 'per_day', pts([at, '0']))[0].value).toBe('10');
  });

  it('is ignored when it reads above the next sample', () => {
    expect(calculateRates(samples, 'per_day', pts([at, '1005']))[0].value).toBe('10');
  });

  it('is used when it lies between them', () => {
    const rising = pts(['2026-03-10T16:35:00Z', '1010'], ['2026-03-09T18:00:00Z', '1004'], ['2026-03-09T12:00:00Z', '1000']);
    expect(calculateRates(rising, 'per_day', pts([at, '1003']))[0].value).toBe('7');
  });

  it('is used when it is a genuine zero before the first burn', () => {
    const young = pts(['2026-03-10T16:35:00Z', '10'], ['2026-03-09T18:00:00Z', '0'], ['2026-03-09T12:00:00Z', '0']);
    expect(calculateRates(young, 'per_day', pts([at, '0']))[0].value).toBe('10');
  });
});

describe('anchors check each other', () => {
  // One-week view after a long outage: a single usable sample, so no sample can vouch for
  // either anchor. The daily anchor read 1,000; the hourly one, a day later, read outage zeros.
  const samples = pts(['2026-04-03T17:06:00Z', '1010']);
  const daily = pts(['2026-04-02T17:06:00Z', '1000']);
  const hourlyZero = pts(['2026-04-03T16:06:00Z', '0']);
  const anchors = [...hourlyZero, ...daily];

  it('rejects a later anchor that is below an earlier one', () => {
    // The total had reached 1,000 a day earlier, so it was not 0 an hour ago. The hourly
    // point has no usable start value and is omitted, rather than reading 1,010.
    expect(calculateRates(samples, 'per_hour', anchors)).toEqual([]);
    expect(calculateRates(samples, 'per_day', anchors).map((p) => p.value)).toEqual(['10']);
  });

  it('still keeps each anchor to its own window', () => {
    const hourly = pts(['2026-04-03T16:06:00Z', '1007']);
    const both = [...hourly, ...daily];
    expect(calculateRates(samples, 'per_hour', both).map((p) => p.value)).toEqual(['3']);
    expect(calculateRates(samples, 'per_day', both).map((p) => p.value)).toEqual(['10']);
  });

  it('does not let an anchor discard a sample', () => {
    // The anchor at the newest point's hourly window start reads above the next sample
    // after it. The anchor is the one that goes; both samples stay.
    const history = pts(['2026-04-03T17:06:00Z', '1010'], ['2026-04-03T16:30:00Z', '1002']);
    const tooHigh = pts(['2026-04-03T16:06:00Z', '1005']);
    expect(calculateRates(history, 'per_hour', tooHigh)).toEqual([]);
    // With an anchor that fits, the same point is plotted from it.
    const fits = pts(['2026-04-03T16:06:00Z', '1001']);
    expect(calculateRates(history, 'per_hour', fits).map((p) => p.value)).toEqual(['9']);
  });
});

describe('a kept anchor bounds the fallback sample', () => {
  // One-hour view during an outage with zeros. Both windows end at 17:40 on a total of 1,010.
  const samples = pts(['2026-04-03T17:40:00Z', '1010'], ['2026-04-03T17:21:00Z', '0']);
  const fifteen = pts(['2026-04-03T17:25:00Z', '1000']);
  const fiveZero = pts(['2026-04-03T17:35:00Z', '0']);

  it('omits the five-minute point instead of falling back to a sample the anchor rules out', () => {
    // The 17:35 zero is rejected. The 17:21 zero must not replace it: the 17:25 reading
    // shows the total was already at least 1,000 by 17:35.
    const anchors = [...fiveZero, ...fifteen];
    expect(calculateRates(samples, 'per_5min', anchors)).toEqual([]);
    expect(calculateRates(samples, 'per_15min', anchors).map((p) => p.value)).toEqual(['10']);
  });

  it('still falls back when the sample agrees with the anchor', () => {
    const agreeing = pts(['2026-04-03T17:40:00Z', '1010'], ['2026-04-03T17:31:00Z', '1000']);
    expect(calculateRates(agreeing, 'per_5min', fifteen).map((p) => p.value)).toEqual(['10']);
  });

  it('still falls back for points whose window starts before the anchor', () => {
    const history = pts(
      ['2026-04-03T17:40:00Z', '1010'],
      ['2026-04-03T17:24:00Z', '900'],
      ['2026-04-03T17:10:00Z', '500'],
    );
    // 17:24 minus five minutes is 17:19, before the 17:25 anchor; the 17:10 sample is used.
    expect(calculateRates(history, 'per_5min', fifteen).map((p) => [p.date.toISOString(), p.value])).toEqual([
      ['2026-04-03T17:24:00.000Z', '400'],
    ]);
  });
});

describe('latestSampleWithValue', () => {
  it('finds the newest minute that holds the bucket total, skipping later zeros', () => {
    const rows = pts(
      ['2026-03-10T16:59:00Z', '0'],
      ['2026-03-10T16:58:00Z', '0'],
      ['2026-03-10T12:05:00Z', '80'],
      ['2026-03-10T12:04:00Z', '80'],
    );
    expect(latestSampleWithValue(rows, '80')?.toISOString()).toBe('2026-03-10T12:05:00.000Z');
  });

  it('compares numerically', () => {
    expect(latestSampleWithValue(pts(['2026-03-10T12:05:00Z', '80.0']), '80')).not.toBeNull();
  });

  it('returns null when no minute holds the total', () => {
    expect(latestSampleWithValue(pts(['2026-03-10T12:05:00Z', '0']), '80')).toBeNull();
    expect(latestSampleWithValue([], '80')).toBeNull();
  });
});

describe('the exporter writes zeros through an outage', () => {
  // Same burn as above: 80 at 14:00 yesterday, last valid sample at 12:05 today, refresh at
  // 17:00. This time zeros keep arriving until 16:59. The six-hour bucket still reports 80.
  const asOf = new Date('2026-03-10T17:00:00Z').getTime();
  const rows = pts(
    ['2026-03-10T12:00:00Z', '80'],
    ['2026-03-10T06:00:00Z', '80'],
    ['2026-03-10T00:00:00Z', '80'],
    ['2026-03-09T18:00:00Z', '80'],
    ['2026-03-09T12:00:00Z', '80'],
    ['2026-03-09T06:00:00Z', '0'],
  );
  const minuteRows = pts(['2026-03-10T16:59:00Z', '0'], ['2026-03-10T12:06:00Z', '0'], ['2026-03-10T12:05:00Z', '80']);

  it('dates the newest point at the last sample that saw the total', () => {
    const lastSeen = latestSampleWithValue(minuteRows, rows[0].value)!;
    const until = observedUntil(rows[0].date.getTime(), 6 * HOUR, asOf, lastSeen.getTime());
    const {samples} = toRateSource({ data: rows, error: null }, [], 6 * HOUR, until).data!;
    const [start] = newestWindowStarts(samples, ['per_day']);
    const out = calculateRates(samples, 'per_day', pts([start.toISOString(), '0']));
    expect([out[0].date.toISOString(), out[0].value]).toEqual(['2026-03-10T12:06:00.000Z', '80']);
  });

  it('falls back to the previous bucket when the newest one holds only zeros', () => {
    const zeroNewest = pts(['2026-03-10T12:00:00Z', '0'], ...rows.slice(1).map((r) => [r.key, r.value] as [string, string]));
    // The newest usable bucket (06:00 to 12:00) was observed to its end.
    const until = observedUntil(new Date('2026-03-10T06:00:00Z').getTime(), 6 * HOUR, asOf, null);
    const {samples} = toRateSource({ data: zeroNewest, error: null }, [], 6 * HOUR, until).data!;
    expect([samples[0].date.toISOString(), samples[0].value]).toEqual(['2026-03-10T12:00:00.000Z', '80']);
  });
});

describe('toRateSource', () => {
  const asOf = new Date('2026-01-03T16:35:00Z').getTime();
  const metric = { data: pts(['2026-01-03T12:00:00Z', '30'], ['2026-01-03T06:00:00Z', '20']), error: null };

  it('dates the samples at their bucket ends and carries the anchors', () => {
    const anchors = pts(['2026-01-02T16:35:00Z', '5']);
    const out = toRateSource(metric, anchors, 6 * HOUR, asOf);
    expect(out.error).toBeNull();
    expect(out.data!.samples.map((p) => p.date.toISOString())).toEqual([
      '2026-01-03T16:35:00.000Z',
      '2026-01-03T12:00:00.000Z',
    ]);
    expect(out.data!.anchors).toBe(anchors);
  });

  it('passes a failed metric through', () => {
    expect(toRateSource({ data: null, error: 'boom' }, [], 6 * HOUR, asOf)).toEqual({ data: null, error: 'boom' });
  });

  it('drops unusable rows before dating, so the newest sample is the newest usable one', () => {
    const withDropout = { data: pts(['2026-01-03T12:00:00Z', '0'], ['2026-01-03T06:00:00Z', '20']), error: null };
    const out = toRateSource(withDropout, [], 6 * HOUR, new Date('2026-01-03T12:00:00Z').getTime());
    expect(out.data!.samples.map((p) => [p.date.toISOString(), p.value])).toEqual([
      ['2026-01-03T12:00:00.000Z', '20'],
    ]);
  });

  it('leaves the samples as they are without a bucket size', () => {
    expect(toRateSource(metric, [], null, asOf).data!.samples).toBe(metric.data);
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
