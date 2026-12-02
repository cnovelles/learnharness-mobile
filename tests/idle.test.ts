/** The idle helper of the sliding window (issue 24 part D, fix A). */
import { whenIdle } from "@/lib/idle";

type IdleGlobals = {
	requestIdleCallback?: (fn: () => void, options?: { timeout: number }) => number;
	cancelIdleCallback?: (handle: number) => void;
};
const g = globalThis as IdleGlobals;

afterEach(() => {
	delete g.requestIdleCallback;
	delete g.cancelIdleCallback;
	jest.useRealTimers();
});

it("uses requestIdleCallback with a timeout, and cancels it", () => {
	const calls: { timeout?: number }[] = [];
	const cancelled: number[] = [];
	g.requestIdleCallback = (_fn, options) => {
		calls.push(options ?? {});
		return 7;
	};
	g.cancelIdleCallback = (handle) => void cancelled.push(handle);
	const cancel = whenIdle(() => {});
	expect(calls).toEqual([{ timeout: 250 }]);
	cancel();
	expect(cancelled).toEqual([7]);
});

it("without requestIdleCallback, runs after a timer, and a cancel stops it", () => {
	jest.useFakeTimers();
	const run = jest.fn();
	whenIdle(run);
	const stopped = jest.fn();
	whenIdle(stopped)();
	expect(run).not.toHaveBeenCalled();
	jest.runAllTimers();
	expect(run).toHaveBeenCalledTimes(1);
	expect(stopped).not.toHaveBeenCalled();
});
