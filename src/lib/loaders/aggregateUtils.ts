import {ALLOWED_INTERVALS, getIntervalStartDate, IntervalMap, isValidTimeInterval} from "#lib/utils/time.ts";
import {error} from "@sveltejs/kit";

/**
 * Extracts, validates, and prepares URL search parameters for the API call.
 * Throws SvelteKit errors for invalid parameters.
 * Returns a URLSearchParams object ready for the API request.
 *
 * `asOf` is the end of the requested range. Pass it when the caller needs to know the exact
 * range that was requested; it defaults to the time of the call.
 */
export function extractAndPrepareTimeParams(url: URL, asOf: Date = new Date()): URLSearchParams | null {
  const interval = url.searchParams.get("interval");
  if (!interval) {
    return null
  }
  if (!isValidTimeInterval(interval)) {
    error(400, `Invalid interval parameter. Allowed values are: ${ALLOWED_INTERVALS.join(', ')}`);
  }

  const scale = IntervalMap[interval];
  const p_from = getIntervalStartDate(interval, asOf).toISOString();
  const p_to = asOf.toISOString();

  // Prepare validated parameters for API call
  return new URLSearchParams({
    order: 'timestamp.desc',
    p_interval: scale,
    p_from,
    p_to,
  });
}