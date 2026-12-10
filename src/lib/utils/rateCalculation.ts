import {BigNumber} from "#lib/utils/bignumber.ts";
import type {ChartDataPoint} from "#lib/schemas/charts.ts";

// Average number of days in a month (365.25 days per year / 12 months).
// Kept as a literal (30.44) to preserve existing behavior.
const AVERAGE_DAYS_PER_MONTH = 30.44;

// Locally-configured BigNumber for the all-time division (explicit precision,
// no global side-effects).
const RateBN = BigNumber.clone({ DECIMAL_PLACES: 20, ROUNDING_MODE: BigNumber.ROUND_HALF_UP, STRICT: false });

// Fixed warm-up: skip points within this elapsed window after launch to avoid a
// divide-by-near-zero spike. Fixed (not unit-dependent) so the all-time line's start
// does not move when the user changes the display unit.
export const MIN_ELAPSED_MS = 24 * 60 * 60 * 1000; // 1 day

export const MS_PER_UNIT: Record<RateUnit, number> = {
  per_5min: 5 * 60 * 1000,
  per_15min: 15 * 60 * 1000,
  per_hour: 60 * 60 * 1000,
  per_day: 24 * 60 * 60 * 1000,
  per_week: 7 * 24 * 60 * 60 * 1000,
  per_month: AVERAGE_DAYS_PER_MONTH * 24 * 60 * 60 * 1000,
};

export const RATE_UNIT_LABELS: Record<RateUnit, string> = {
  per_5min: "Per 5 Min",
  per_15min: "Per 15 Min",
  per_hour: "Per Hour",
  per_day: "Per Day",
  per_week: "Per Week",
  per_month: "Per Month",
};

export const RATE_UNITS_BY_TIMESPAN: Record<TimeSpan, { units: RateUnit[], default: RateUnit }> = {
  '1 hour': { units: ['per_5min', 'per_15min'], default: 'per_5min' },
  '1 day': { units: ['per_15min', 'per_hour'], default: 'per_hour' },
  '1 week': { units: ['per_hour', 'per_day'], default: 'per_day' },
  '1 month': { units: ['per_day', 'per_week'], default: 'per_day' },
  '3 months': { units: ['per_day', 'per_week', 'per_month'], default: 'per_week' },
  '1 year': { units: ['per_day', 'per_week', 'per_month'], default: 'per_month' },
};

export const ALLOWED_RATE_UNITS: RateUnit[] = [
  'per_5min', 'per_15min', 'per_hour', 'per_day', 'per_week', 'per_month'
];

export const VALID_TIMESPANS: TimeSpan[] = [
  '1 hour', '1 day', '1 week', '1 month', '3 months', '1 year'
];

export function isValidRateUnit(unit: string | null): unit is RateUnit {
  return !!unit && ALLOWED_RATE_UNITS.includes(unit as RateUnit);
}

export function isValidTimeSpan(span: string | null): span is TimeSpan {
  return !!span && VALID_TIMESPANS.includes(span as TimeSpan);
}

/**
 * The cumulative total behind a burn-rate chart.
 * - `samples`: the bucketed total, newest first, each dated at the end of its bucket
 *   (see toBucketEndSamples).
 * - `anchors`: the total at the exact instant a trailing window starts, for windows whose
 *   start falls between samples. calculateRates uses an anchor only for the window that
 *   starts exactly at its date.
 */
export interface RateSource {
  samples: ChartDataPoint[];
  anchors: ChartDataPoint[];
}

/**
 * What the server looks up for a trailing chart beyond the bucketed metric.
 * - `observedUntilMs`: how far the newest bucket was actually observed (see observedUntil).
 *   Null when the metric itself failed to load.
 * - `anchors`: see RateSource.
 */
export interface RateBaselines {
  observedUntilMs: number | null;
  anchors: ChartDataPoint[];
}

export function isRateSource(data: ChartDataPoint[] | RateSource): data is RateSource {
  return !Array.isArray(data);
}

// Samples are located to the minute: the API's finest bucket.
export const SAMPLE_RESOLUTION_MS = 60 * 1000;

/**
 * How far the newest bucket of a bucketed metric was actually observed.
 *
 * A bucket row says nothing about when its last sample was taken. If collection stopped
 * early in the bucket, dating the row at the end of the requested range would present an old
 * total as current, and a trailing window would silently slide past burns it should count.
 *
 * `latestSampleMs` is the start of the minute that last observed the bucket's total (see
 * latestSampleWithValue), or null when that is unknown; the bucket is then assumed to be
 * observed to its end. A one-minute bucket needs no lookup: it is its own last minute.
 */
export function observedUntil(
  newestBucketStartMs: number,
  bucketMs: number,
  asOfMs: number,
  latestSampleMs: number | null
): number {
  const bucketEndMs = Math.min(newestBucketStartMs + bucketMs, asOfMs);
  return latestSampleMs === null
    ? bucketEndMs
    : Math.min(latestSampleMs + SAMPLE_RESOLUTION_MS, bucketEndMs);
}

/**
 * Re-dates bucketed samples of a rising total from the start of their bucket to its end.
 *
 * The API dates each row at the start of its bucket and returns the highest value in the
 * bucket. For a total that only rises, that is the value at the END of the bucket. The
 * newest bucket is usually still filling, so it is dated at `observedUntilMs` instead: the
 * end of the requested range, or earlier if its last sample is older (see observedUntil).
 * With each sample dated where its value belongs, a trailing window spans exactly the
 * selected period whenever that period is a whole number of buckets.
 */
export function toBucketEndSamples(
  data: ChartDataPoint[],
  bucketMs: number,
  observedUntilMs: number
): ChartDataPoint[] {
  return data.map((point) => {
    const date = new Date(Math.min(point.date.getTime() + bucketMs, observedUntilMs));
    return {...point, key: date.toISOString(), date};
  });
}

/**
 * The value a rising total had at `at`, given the samples from just before it: their highest
 * value, dated `at`. Returns null when there are no samples to read it from.
 */
export function latestValueAt(samples: ChartDataPoint[], at: Date): ChartDataPoint | null {
  if (samples.length === 0) {
    return null;
  }
  const value = BigNumber.max(...samples.map((s) => s.value));
  if (!value.isFinite()) {
    return null;
  }
  return {group: samples[0].group, key: at.toISOString(), value: value.toFixed(), date: at};
}

/**
 * When a bucket's total was last observed: the date of the newest of its one-minute `rows`
 * (newest first) that holds `total`, the value the bucket itself reports.
 *
 * Not simply the newest row. An exporter that keeps writing zeros through an outage produces
 * recent rows that never saw the total; the bucket still reports it, because it keeps its
 * highest value. Returns null when no row holds the total.
 */
export function latestSampleWithValue(rows: ChartDataPoint[], total: string): Date | null {
  const wanted = new BigNumber(total);
  return rows.find((row) => wanted.isEqualTo(row.value))?.date ?? null;
}

/**
 * Builds a rate chart's source from its cumulative metric as loaded for a chart.
 *
 * `bucketMs` is the bucket size the metric was requested with and `observedUntilMs` how far
 * its newest usable bucket was observed. A failed metric passes its error through. Without a bucket
 * size (the interval was invalid, so the metric failed too) the samples are left as they are.
 */
export function toRateSource(
  metric: ChartResult<ChartDataPoint[]>,
  anchors: ChartDataPoint[],
  bucketMs: number | null,
  observedUntilMs: number
): ChartResult<RateSource> {
  if (metric.data === null) {
    return {data: null, error: metric.error};
  }
  // Unusable rows go first, so the newest sample is the newest usable one and
  // `observedUntilMs`, which describes that sample's bucket, lands on it.
  const samples = bucketMs === null
    ? metric.data
    : toBucketEndSamples(dropNonMonotonicSamples(metric.data), bucketMs, observedUntilMs);
  return {data: {samples, anchors}, error: null};
}

// Where a trailing window ending at `endMs` starts. Whole milliseconds, so the date an
// anchor is loaded for and the date calculateRates looks up are the same number (a
// 30.44-day month is not a whole number of milliseconds).
function windowStartMs(endMs: number, rateUnit: RateUnit): number {
  return Math.trunc(endMs - MS_PER_UNIT[rateUnit]);
}

/**
 * Where the trailing window of the newest plotted point starts, for each unit.
 *
 * The newest plotted point is the newest sample that survives dropNonMonotonicSamples. It is
 * usually dated at the end of the requested range, but not always: just after a bucket edge
 * the new bucket may hold no sample yet, and collection may have stopped. Anchors must be
 * loaded for exactly these instants, or calculateRates will not use them.
 */
export function newestWindowStarts(samples: ChartDataPoint[], units: RateUnit[]): Date[] {
  const newest = dropNonMonotonicSamples(samples)[0];
  if (newest === undefined) {
    return [];
  }
  return units.map((unit) => new Date(windowStartMs(newest.date.getTime(), unit)));
}

/**
 * Drop bad/missing samples from a monotonically non-decreasing cumulative counter.
 * Input/output are sorted DESC by date (newest first). Walking oldest->newest,
 * any point that falls below the running maximum (a decrease, including a drop to 0
 * between higher values) or is non-finite is removed. Legitimate leading zeros are
 * preserved because they never fall below the running max.
 */
export function dropNonMonotonicSamples(data: ChartDataPoint[]): ChartDataPoint[] {
  if (!data || data.length === 0) {
    return [];
  }
  const keptOldestFirst: ChartDataPoint[] = [];
  let runningMax: BigNumber | null = null;
  for (let i = data.length - 1; i >= 0; i--) {
    const v = new BigNumber(data[i].value);
    if (!v.isFinite()) continue;
    if (runningMax !== null && v.isLessThan(runningMax)) continue;
    runningMax = v;
    keptOldestFirst.push(data[i]);
  }
  return keptOldestFirst.reverse();
}

/**
 * Calculates burn rate per time unit from cumulative data points.
 *
 * Filters out non-monotonic samples first (e.g. exporter gaps that drop to 0),
 * then for each data point finds the cumulative value at (current time - window size)
 * and returns the difference. This represents the amount burned in that time window,
 * i.e., the burn rate per selected time unit.
 *
 * Example: with "per_day", if cumulative burn is 1000 now and was 900 yesterday,
 * the rate is 100 (burned 100 in the last day).
 *
 * Data arrives sorted DESC (newest first) from API.
 *
 * Uses two-pointer technique for O(n) complexity: since data is sorted DESC,
 * as i advances to older dates, the required j (window start) can only move
 * forward, never backward.
 *
 * The window start is normally the first sample at or before `t - window`. When no sample
 * sits exactly there, the window is longer than the unit by up to one sample spacing, or
 * more if samples are missing.
 *
 * `anchors` close that gap where it matters most. The newest sample is dated "now", so its
 * window start never falls on a sample; an anchor dated exactly `t - window` supplies the
 * total at that instant (see newestWindowStarts). An anchor is used for that one window
 * only. It is never a fallback for another point or another unit: read as "the sample at
 * or before", an anchor far behind a window would turn a point with no start sample into a
 * rate over a much longer period.
 *
 * An anchor is a separate reading and can be bad in the same way a sample can (an exporter
 * writing zeros through an outage). Anchors that contradict the rest of what is known are
 * ignored, and the sample at or before the window start is used instead (see
 * consistentAnchors). The anchors that are kept also bound that fallback: a sample below a
 * kept anchor that is closer to the window start is not used, and the point is left out.
 * Together these keep a shorter window from ever showing more than a longer one that ends
 * at the same point.
 *
 * @param data - Cumulative ChartDataPoint[] sorted by date DESC
 * @param rateUnit - The target rate unit (determines window size)
 * @param anchors - Cumulative values at exact window starts
 * @returns ChartDataPoint[] with burn rate per time unit
 */
export function calculateRates(
  data: ChartDataPoint[],
  rateUnit: RateUnit,
  anchors: ChartDataPoint[] = []
): ChartDataPoint[] {
  const clean = dropNonMonotonicSamples(data);
  const anchorByTime = consistentAnchors(clean, anchors);
  const rates: ChartDataPoint[] = [];
  // Two-pointer: j tracks the window-start position and only advances forward
  let j = 0;

  for (let i = 0; i < clean.length; i++) {
    const current = clean[i];
    const startMs = windowStartMs(current.date.getTime(), rateUnit);
    let start = anchorByTime.get(startMs);
    if (start === undefined) {
      // Ensure j stays ahead of i (window start must precede the current point)
      j = Math.max(j, i + 1);
      // Advance j to the first sample at or before the window start
      while (j < clean.length && clean[j].date.getTime() > startMs) {
        j++;
      }
      if (j >= clean.length) {
        // No value at/before the window start — skip
        continue;
      }
      // A kept anchor dated at or before the window start is a lower bound on the total
      // there. A sample below it is older than the anchor and no longer describes the start
      // of this window, so the point has no usable start value. The anchor does not stand in
      // for it: it belongs to another window.
      if (knownFloorAt(anchorByTime, startMs)?.isGreaterThan(clean[j].value)) {
        continue;
      }
      start = clean[j];
    }
    const valueDiff = new BigNumber(current.value).minus(start.value);
    // Defensive clamp; negatives are unreachable after dropNonMonotonicSamples
    const rate = valueDiff.isNegative() ? new BigNumber(0) : valueDiff;
    rates.push({
      group: current.group,
      key: current.key,
      value: rate.toFixed(),
      date: current.date,
    });
  }

  return rates;
}

/**
 * The anchors that fit a total that only rises, keyed by their time.
 *
 * Walking oldest to newest, an anchor is kept when it is not below anything known before
 * it (the usable samples and the anchors already kept) and not above the next usable sample
 * after it. This is dropNonMonotonicSamples' rule, extended to anchors, with one difference:
 * a sample is never dropped because of an anchor.
 *
 * Anchors check each other because the samples alone may say nothing. After a long outage
 * the visible history can start after every anchor, and then only an earlier anchor shows
 * that a later one, read from outage zeros, is too low.
 *
 * `clean` is sorted DESC and already monotonic.
 */
function consistentAnchors(
  clean: ChartDataPoint[],
  anchors: ChartDataPoint[]
): Map<number, ChartDataPoint> {
  const kept = new Map<number, ChartDataPoint>();
  const oldestFirst = [...anchors].sort((a, b) => a.date.getTime() - b.date.getTime());
  let floor: BigNumber | null = null;
  // The oldest sample not yet passed; samples are passed as the anchors move forward in time.
  let k = clean.length - 1;

  for (const anchor of oldestFirst) {
    const at = anchor.date.getTime();
    while (k >= 0 && clean[k].date.getTime() <= at) {
      floor = floor === null ? new BigNumber(clean[k].value) : BigNumber.max(floor, clean[k].value);
      k--;
    }
    const value = new BigNumber(anchor.value);
    const aboveNext = k >= 0 && value.isGreaterThan(clean[k].value);
    const belowFloor = floor !== null && value.isLessThan(floor);
    if (!value.isFinite() || aboveNext || belowFloor) {
      continue;
    }
    kept.set(at, anchor);
    floor = value;
  }

  return kept;
}

// The highest total a kept anchor establishes at or before `atMs`, or null if none does.
// Kept anchors rise with time, so this is the latest one at or before `atMs`.
function knownFloorAt(kept: Map<number, ChartDataPoint>, atMs: number): BigNumber | null {
  let floor: BigNumber | null = null;
  for (const [time, anchor] of kept) {
    if (time <= atMs) {
      floor = floor === null ? new BigNumber(anchor.value) : BigNumber.max(floor, anchor.value);
    }
  }
  return floor;
}

/**
 * All-time average burn rate: value(t) / (t - launchTime) * MS_PER_UNIT[rateUnit].
 * This is the exact time-average of the rate over [launch, t] (secant slope of the
 * launch-anchored cumulative curve), valid because the source is offset-subtracted to 0
 * at launch. Irregular sample spacing does not bias it. Data sorted DESC by date.
 */
export function calculateAllTimeAverageRates(
  data: ChartDataPoint[],
  rateUnit: RateUnit,
  launchTime: number
): ChartDataPoint[] {
  const clean = dropNonMonotonicSamples(data);
  if (clean.length === 0) {
    return [];
  }

  // per_month ms is a non-integer float; round to a whole ms to avoid propagating float noise.
  const unitMs = new RateBN(MS_PER_UNIT[rateUnit]).integerValue(BigNumber.ROUND_HALF_UP);
  const rates: ChartDataPoint[] = [];

  for (const point of clean) {
    const elapsedMs = point.date.getTime() - launchTime;
    if (elapsedMs < MIN_ELAPSED_MS) {
      continue; // pre-launch or within the warm-up window
    }
    const rate = new RateBN(point.value).multipliedBy(unitMs).dividedBy(elapsedMs);
    const clamped = rate.isNegative() ? new RateBN(0) : rate; // unreachable for monotonic data
    rates.push({
      group: point.group,
      key: point.key,
      value: clamped.toFixed(),
      date: point.date,
    });
  }

  return rates;
}
