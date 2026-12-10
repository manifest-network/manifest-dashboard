import {afterNavigate, beforeNavigate} from "$app/navigation";

/** Stop waiting for the document to grow after this long (ms). */
const RESTORE_TIMEOUT_MS = 10_000;

/** Input that means the user has taken over scrolling. */
const USER_INPUT_EVENTS = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

/**
 * Completes back/forward scroll restoration on pages whose content streams in.
 *
 * SvelteKit applies the saved offset once, right after the page renders. Streamed cards are
 * still placeholders at that point, so the document can be too short and the browser clamps
 * the offset. This reapplies the saved offset as the document grows. It stops once the offset
 * is reached, the user interacts with the page, another navigation starts, or the timeout
 * elapses.
 *
 * Must be called during component initialisation.
 */
export function useScrollRestore() {
  let saved: {x: number; y: number} | null = null;
  let stop: (() => void) | undefined;

  beforeNavigate(({type, to}) => {
    stop?.();
    // Only back/forward navigations carry a saved offset. In `afterNavigate`, `to.scroll` is
    // the offset actually applied (already clamped), so it has to be read here.
    saved = type === "popstate" ? (to?.scroll ?? null) : null;
  });

  afterNavigate(() => {
    const target = saved;
    saved = null;
    if (!target) return;

    const reached = () => Math.abs(window.scrollY - target.y) < 1;
    if (reached()) return;

    const observer = new ResizeObserver(() => {
      window.scrollTo({left: target.x, top: target.y, behavior: "instant"});
      if (reached()) stop?.();
    });
    const timer = setTimeout(() => stop?.(), RESTORE_TIMEOUT_MS);
    const onUserInput = () => stop?.();

    stop = () => {
      stop = undefined;
      observer.disconnect();
      clearTimeout(timer);
      for (const name of USER_INPUT_EVENTS) window.removeEventListener(name, onUserInput);
    };

    for (const name of USER_INPUT_EVENTS) {
      window.addEventListener(name, onUserInput, {passive: true});
    }
    observer.observe(document.body);
  });
}
