/**
 * The page window of the transcript (issue 21 slice D, D-014). The phone
 * keeps the whole session record (SessionModel), but the screen draws only
 * the rows from `start` to the end: first the last page, then one more page
 * of older rows each time the reader comes near the top. New rows at the
 * end always show. The window changes only what the screen draws, never
 * the record or what the phone sends to the Mac.
 *
 * A graph link (issue 08 slice C2) opens the session at a message: the
 * window starts at that message's row and has an end, one page later.
 * Near the bottom, one more page of later rows comes in, until the window
 * reaches the end and follows it again.
 *
 * The sliding window (issue 24 part D, fix A): the rows come in by small
 * steps, two screens before the edge, and the window keeps at most
 * MAX_ROWS rows. Over the limit, the rows on the side far from the reader
 * go. All mounted views cost memory, and React Native walks all of them on
 * each 44 pt of scroll (the iPhone measurement of 2026-12-02). A step only
 * adds rows or only removes rows, so the content height change of a step
 * is the scroll shift that `maintainVisibleContentPosition` gives.
 */
import type { ScrollMetrics } from "@/components/island-viewport";
import { firstSourceTextParts, type LhViewMessage } from "./shared";
import type { TranscriptRow } from "./transcript";

/** The rows in one page: the rows that the screen draws when a session opens. */
export const PAGE_ROWS = 30;

/** The rows that one step adds near the top or the bottom. */
export const STEP_ROWS = 10;

/** The most rows that the screen keeps mounted. */
export const MAX_ROWS = 3 * PAGE_ROWS;

/** A step starts when the reader is this many screens from the edge. */
const NEAR_SCREENS = 2;

/** The first row to draw when the session opens: the last page. */
export function firstStart(total: number): number {
	return Math.max(0, total - PAGE_ROWS);
}

/** The first row to draw after one more step of older rows. */
export function earlierStart(start: number): number {
	return Math.max(0, start - STEP_ROWS);
}

/**
 * The start after the rows changed. Rows at the end keep it. A shorter
 * record (a sync) can put it after the end: then show the last page.
 */
export function keepStart(start: number, total: number): number {
	return start <= Math.max(0, total - 1) ? start : firstStart(total);
}

/** The reader is near the top, and older rows are not drawn. */
export function wantsEarlier(m: ScrollMetrics, start: number): boolean {
	return start > 0 && m.visible > 0 && m.offset < NEAR_SCREENS * m.visible;
}

/** The rows that the screen draws: from `start` to `end` (null: to the end, with new rows). */
export interface PageWindow {
	start: number;
	end: number | null;
}

/**
 * The row of a message: the row of its first teacher text, as the desktop
 * anchor (`firstSourceTextParts`). Null when the message is not in the
 * record or has no teacher text (state 15: the normal open).
 */
export function messageRow(
	rows: readonly TranscriptRow[],
	messages: readonly LhViewMessage[],
	messageId: string | null | undefined,
): number | null {
	if (!messageId) return null;
	const partId = firstSourceTextParts(messages).get(messageId);
	if (!partId) return null;
	const row = rows.findIndex((r) => r.kind === "text" && r.id === partId);
	return row < 0 ? null : row;
}

/** The window when the session opens: one page from `target`, or the last page. */
export function openWindow(total: number, target: number | null): PageWindow {
	if (target === null || target < 0 || target >= total)
		return { start: firstStart(total), end: null };
	const end = target + PAGE_ROWS;
	return { start: target, end: end >= total ? null : end };
}

/** The end after one more step of later rows; null when it reaches the end. */
export function laterEnd(end: number, total: number): number | null {
	const next = end + STEP_ROWS;
	return next >= total ? null : next;
}

/** The window after the rows changed (see keepStart). An end past the rows follows the end. */
export function keepWindow(w: PageWindow, total: number): PageWindow {
	const start = keepStart(w.start, total);
	const end = w.end !== null && w.end < total && w.end > start ? w.end : null;
	return start === w.start && end === w.end ? w : { start, end };
}

/** The reader is near the bottom, and later rows are not drawn. */
export function wantsLater(m: ScrollMetrics, end: number | null): boolean {
	return (
		end !== null && m.visible > 0 && m.content - (m.offset + m.visible) < NEAR_SCREENS * m.visible
	);
}

/**
 * One change of the window: add older rows, add later rows, or remove the
 * rows over the limit at the top or at the bottom.
 */
export type WindowStep = "earlier" | "later" | "trimTop" | "trimBottom";

/**
 * The next step, or null. Over the limit, a trim comes first, on the side
 * far from the reader. Then the rows near the reader come in.
 */
export function nextStep(w: PageWindow, total: number, m: ScrollMetrics): WindowStep | null {
	const last = w.end ?? total;
	if (last - w.start > MAX_ROWS) {
		return m.offset + m.visible / 2 <= m.content / 2 ? "trimBottom" : "trimTop";
	}
	if (wantsEarlier(m, w.start)) return "earlier";
	if (wantsLater(m, w.end)) return "later";
	return null;
}

/** The window after a step. A step adds rows on one side or removes rows on one side. */
export function applyStep(w: PageWindow, total: number, step: WindowStep): PageWindow {
	const last = w.end ?? total;
	switch (step) {
		case "earlier":
			return { start: earlierStart(w.start), end: w.end };
		case "later":
			return w.end === null ? w : { start: w.start, end: laterEnd(w.end, total) };
		case "trimTop":
			return last - w.start > MAX_ROWS ? { start: last - MAX_ROWS, end: w.end } : w;
		case "trimBottom": {
			if (last - w.start <= MAX_ROWS) return w;
			const end = w.start + MAX_ROWS;
			return { start: w.start, end: end >= total ? null : end };
		}
	}
}

/**
 * True when the step adds or removes rows over the reader. iOS then moves
 * the scroll position by the content height change, so the visible rows
 * stay in place (`maintainVisibleContentPosition`).
 */
export function stepMovesOffset(step: WindowStep): boolean {
	return step === "earlier" || step === "trimTop";
}
