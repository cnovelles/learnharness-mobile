/**
 * Run a function when the JS thread is idle (issue 24 part D, fix A). The
 * transcript adds and removes rows in small steps between the frames of a
 * scroll, not in the middle of one. The timeout makes sure that the step
 * comes, also when the JS thread is busy for a long time.
 */
type IdleGlobals = {
	requestIdleCallback?: (fn: () => void, options?: { timeout: number }) => number;
	cancelIdleCallback?: (handle: number) => void;
};

/** The longest wait for an idle moment, in ms. */
const IDLE_TIMEOUT_MS = 250;

/** Run `fn` at the next idle moment. Returns a function that cancels it. */
export function whenIdle(fn: () => void): () => void {
	const g = globalThis as IdleGlobals;
	if (typeof g.requestIdleCallback === "function") {
		const handle = g.requestIdleCallback(fn, { timeout: IDLE_TIMEOUT_MS });
		return () => g.cancelIdleCallback?.(handle);
	}
	const timer = setTimeout(fn, 0);
	return () => clearTimeout(timer);
}
