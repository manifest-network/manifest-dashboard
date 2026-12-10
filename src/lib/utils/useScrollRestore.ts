import {onNavigate} from "$app/navigation";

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
  let stop: (() => void) | undefined;

  // `onNavigate` runs for every navigation that is about to render, unlike `beforeNavigate`,
  // which SvelteKit skips when a navigation starts while another is still loading.
  onNavigate(({type, to, complete}) => {
    stop?.();

    // Only back/forward navigations carry a saved offset. It has to be read here: by
    // `afterNavigate`, `to.scroll` holds the offset actually applied, already clamped.
    const target = type === "popstate" ? to?.scroll : null;
    if (!target) return;

    // `complete` settles for this navigation only, and rejects if another one supersedes
    // it, so the offset can never be applied to a different page.
    complete.then(
      () => restoreAsDocumentGrows({x: target.x, y: target.y}),
      () => {},
    );
  });

  function restoreAsDocumentGrows(target: {x: number; y: number}) {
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
  }
}
