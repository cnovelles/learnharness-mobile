/**
 * The desktop lesson engine for the phone (issue 12). This is the entry of
 * the bundle `lh-solo-engine` (scripts/solo-engine/build.cjs): Metro, Jest and
 * `npm run hermes:run` all use that one file.
 */
import { clampThinkingLevel, getSupportedThinkingLevels } from "@earendil-works/pi-ai";
import { OPENAI_MODELS } from "@earendil-works/pi-ai/providers/openai.models";
import { chatGPTStream } from "@lh/src/agent/chatgpt-stream";
import { DEFAULT_THINKING_ORDER } from "@lh/src/core/settings";
import type { PiEngine } from "@lh/src/agent/models";

export { createProberAgent, createTeacherAgent } from "@lh/src/agent/teacher-agent";
export type { AgentBuildOptions, TeachingAgent } from "@lh/src/agent/teacher-agent";
export type { PiEngine } from "@lh/src/agent/models";
export { chatGPTStreamError } from "@lh/src/agent/chatgpt-stream";
export { runPiTurn, type PiTurnHandle } from "@lh/src/server/pi/ui-stream";
export { collectToolCallIds } from "@lh/src/server/pi/call-ids";
export { persistTurn, TurnPersistenceError } from "@lh/src/server/turn-service";
export { configureChatGPT } from "./chatgpt-bridge";

/** Tools that cannot run on the phone (no files, no sub-agents). */
export const PHONE_TOOLS_OFF: Record<string, boolean> = Object.fromEntries(
	["read", "ls", "find", "grep", "show_image", "research", "pdf", "demo", "visual"].map((t) => [
		t,
		false,
	]),
);

type Model = PiEngine["model"];
const CATALOG = Object.values(OPENAI_MODELS) as unknown as Model[];

/** The engine's facts for a model of the ChatGPT plan (the desktop's rule): null when unknown. */
export function chatGPTModel(id: string): Model | null {
	const known = CATALOG.find((m) => m.id === id && m.api === "openai-responses");
	return known
		? {
				...known,
				provider: "chatgpt",
				headers: undefined,
				samplingParams: undefined,
				cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
			}
		: null;
}

export function chatGPTEngine(model: Model, doFetch: typeof fetch): PiEngine {
	const supported = getSupportedThinkingLevels(model);
	const level = clampThinkingLevel(
		model,
		DEFAULT_THINKING_ORDER.find((l) => supported.includes(l)) ?? "off",
	);
	const stream = chatGPTStream(() => false);
	return {
		model,
		level,
		streamFn: (requestModel, context, options) =>
			stream(requestModel, context, {
				...options,
				fetch: doFetch,
				reasoning: level === "off" ? undefined : level,
			}),
	};
}

/** Each known model's context window, as the desktop's `GET /api/models` gives it. */
export const chatGPTCatalog = () =>
	CATALOG.filter((m) => m.api === "openai-responses").map((m) => ({
		provider: "chatgpt",
		id: m.id,
		contextWindow: m.contextWindow,
	}));
