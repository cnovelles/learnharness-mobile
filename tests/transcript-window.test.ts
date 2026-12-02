/**
 * The page window of the transcript (issue 21 slice D, D-014): the screen
 * draws only the last rows, and adds a page of older rows near the top.
 */
import type { LhViewMessage } from "@/lib/shared";
import { transcriptRows } from "@/lib/transcript";
import {
	MAX_ROWS,
	PAGE_ROWS,
	STEP_ROWS,
	applyStep,
	earlierStart,
	firstStart,
	keepStart,
	keepWindow,
	laterEnd,
	messageRow,
	nextStep,
	openWindow,
	stepMovesOffset,
	wantsEarlier,
	wantsLater,
} from "@/lib/transcript-window";

describe("the page window", () => {
	it("starts with the last page, or with all rows of a short session", () => {
		expect(firstStart(407)).toBe(407 - PAGE_ROWS);
		expect(firstStart(PAGE_ROWS)).toBe(0);
		expect(firstStart(3)).toBe(0);
		expect(firstStart(0)).toBe(0);
	});

	it("adds one step of older rows, and stops at the first row", () => {
		expect(earlierStart(100)).toBe(100 - STEP_ROWS);
		expect(earlierStart(STEP_ROWS - 3)).toBe(0);
		expect(earlierStart(0)).toBe(0);
	});

	it("keeps the start when rows come at the end, and clamps it when rows go", () => {
		expect(keepStart(377, 420)).toBe(377);
		// A sync that gives a shorter record: the window shows its last page.
		expect(keepStart(377, 40)).toBe(40 - PAGE_ROWS);
		expect(keepStart(5, 3)).toBe(0);
	});

	it("wants older rows within two screens of the top, only when rows are hidden", () => {
		const m = { offset: 1500, visible: 800, content: 6000 };
		expect(wantsEarlier(m, 10)).toBe(true);
		expect(wantsEarlier({ ...m, offset: 1700 }, 10)).toBe(false);
		expect(wantsEarlier(m, 0)).toBe(false);
		// Not measured yet: no page.
		expect(wantsEarlier({ offset: 0, visible: 0, content: 0 }, 10)).toBe(false);
	});
});

describe("the open at a message (issue 08 slice C2)", () => {
	const view = (messages: Partial<LhViewMessage>[]) => messages as LhViewMessage[];
	const messages = view([
		{ id: "u1", role: "user", parts: [{ type: "text", id: "u1-t0", text: "Hello" }] },
		{
			id: "a1",
			role: "assistant",
			parts: [
				{ type: "reasoning", id: "a1-r0", text: "Think" },
				{ type: "text", id: "a1-t0", text: "  " },
				{ type: "text", id: "a1-t1", text: "The first passage." },
				{ type: "text", id: "a1-t2", text: "The second passage." },
			],
		},
		{ id: "a2", role: "assistant", parts: [{ type: "text", id: "a2-t0", text: "Later." }] },
	]);

	it("finds the row of the message's first teacher text (the desktop anchor)", () => {
		const rows = transcriptRows(messages);
		const row = messageRow(rows, messages, "a1");
		expect(row).not.toBeNull();
		expect(rows[row!]).toMatchObject({ kind: "text", id: "a1-t1" });
		expect(rows[messageRow(rows, messages, "a2")!]).toMatchObject({ id: "a2-t0" });
	});

	it("a message that is not in the record, a user message or no message gives no row (state 15)", () => {
		const rows = transcriptRows(messages);
		expect(messageRow(rows, messages, "gone")).toBeNull();
		expect(messageRow(rows, messages, "u1")).toBeNull();
		expect(messageRow(rows, messages, null)).toBeNull();
		expect(messageRow(rows, messages, "")).toBeNull();
	});

	it("opens one page from the message's row; with no row, the last page", () => {
		expect(openWindow(407, 100)).toEqual({ start: 100, end: 100 + PAGE_ROWS });
		// The page reaches the end: the window follows the end.
		expect(openWindow(407, 400)).toEqual({ start: 400, end: null });
		expect(openWindow(407, null)).toEqual({ start: 407 - PAGE_ROWS, end: null });
		// A row out of the record is the normal open.
		expect(openWindow(10, 12)).toEqual({ start: 0, end: null });
	});

	it("adds one step of later rows near the bottom, and then follows the end", () => {
		expect(laterEnd(130, 407)).toBe(130 + STEP_ROWS);
		expect(laterEnd(400, 407)).toBeNull();
		// Two screens from the bottom: 4000 - (2500 + 800) = 700 < 1600.
		const m = { offset: 2500, visible: 800, content: 4000 };
		expect(wantsLater(m, 130)).toBe(true);
		expect(wantsLater({ ...m, offset: 1500 }, 130)).toBe(false);
		expect(wantsLater(m, null)).toBe(false);
		expect(wantsLater({ offset: 0, visible: 0, content: 0 }, 130)).toBe(false);
	});

	it("keeps the window when rows change, and follows the end when the window is past it", () => {
		expect(keepWindow({ start: 100, end: 130 }, 420)).toEqual({ start: 100, end: 130 });
		expect(keepWindow({ start: 100, end: null }, 420)).toEqual({ start: 100, end: null });
		expect(keepWindow({ start: 100, end: 130 }, 120)).toEqual({ start: 100, end: null });
		expect(keepWindow({ start: 100, end: 130 }, 40)).toEqual({ start: 40 - PAGE_ROWS, end: null });
	});
});

describe("the sliding window (issue 24 part D, fix A)", () => {
	const top = { offset: 100, visible: 800, content: 20_000 };
	const middle = { offset: 10_000, visible: 800, content: 20_000 };
	const bottom = { offset: 19_000, visible: 800, content: 20_000 };

	it("keeps at most three pages of rows", () => {
		expect(MAX_ROWS).toBe(3 * PAGE_ROWS);
	});

	it("asks for older rows near the top and for later rows near the bottom", () => {
		expect(nextStep({ start: 350, end: null }, 407, top)).toBe("earlier");
		expect(nextStep({ start: 200, end: 260 }, 407, bottom)).toBe("later");
		expect(nextStep({ start: 200, end: 260 }, 407, middle)).toBeNull();
		// Nothing more to draw at the edges.
		expect(nextStep({ start: 0, end: null }, 50, top)).toBeNull();
		expect(nextStep({ start: 0, end: null }, 50, bottom)).toBeNull();
	});

	it("a step adds rows on one side only, and never removes rows", () => {
		expect(applyStep({ start: 200, end: null }, 407, "earlier")).toEqual({ start: 190, end: null });
		expect(applyStep({ start: 200, end: 260 }, 407, "later")).toEqual({ start: 200, end: 270 });
		expect(applyStep({ start: 200, end: 400 }, 407, "later")).toEqual({ start: 200, end: null });
	});

	it("over the limit, removes the rows on the side far from the reader first", () => {
		// The reader is near the top: rows go at the bottom, and the window gets an end.
		const tall = { start: 100, end: null };
		expect(nextStep(tall, 200, top)).toBe("trimBottom");
		expect(applyStep(tall, 200, "trimBottom")).toEqual({ start: 100, end: 100 + MAX_ROWS });
		// The reader is near the bottom: rows go at the top.
		expect(nextStep({ start: 100, end: 200 }, 407, bottom)).toBe("trimTop");
		expect(applyStep({ start: 100, end: 200 }, 407, "trimTop")).toEqual({
			start: 200 - MAX_ROWS,
			end: 200,
		});
		// At the limit: no trim.
		expect(nextStep({ start: 100, end: 100 + MAX_ROWS }, 407, middle)).toBeNull();
	});

	it("a trim removes only rows; the window keeps the end when it follows the end", () => {
		const w = { start: 10, end: null };
		expect(applyStep(w, 407, "trimTop")).toEqual({ start: 407 - MAX_ROWS, end: null });
		// No trim under the limit.
		expect(applyStep({ start: 10, end: 50 }, 407, "trimTop")).toEqual({ start: 10, end: 50 });
		expect(applyStep({ start: 10, end: 50 }, 407, "trimBottom")).toEqual({ start: 10, end: 50 });
	});

	it("only rows over the reader move the scroll position", () => {
		expect(stepMovesOffset("earlier")).toBe(true);
		expect(stepMovesOffset("trimTop")).toBe(true);
		expect(stepMovesOffset("later")).toBe(false);
		expect(stepMovesOffset("trimBottom")).toBe(false);
	});
});
