/**
 * The desktop lesson engine for the phone (issue 12). This is the entry of
 * the bundle `lh-solo-engine` (scripts/solo-engine/build.cjs): Metro, Jest and
 * `npm run hermes:run` all use that one file.
 */
import { clampThinkingLevel, getSupportedThinkingLevels } from "@earendil-works/pi-ai";
import { streamSimple as anthropic } from "@earendil-works/pi-ai/api/anthropic-messages";
import { streamSimple as google } from "@earendil-works/pi-ai/api/google-generative-ai";
import { streamSimple as mistral } from "@earendil-works/pi-ai/api/mistral-conversations";
import { streamSimple as completions } from "@earendil-works/pi-ai/api/openai-completions";
import { streamSimple as responses } from "@earendil-works/pi-ai/api/openai-responses";
import { streamSimple as piMessages } from "@earendil-works/pi-ai/api/pi-messages";
import { AssistantMessageEventStream } from "@earendil-works/pi-ai/utils/event-stream";
import { MODELS } from "lh-model-catalog";
import { chatGPTStream } from "@lh/src/agent/chatgpt-stream";
import { DEFAULT_THINKING_ORDER } from "@lh/src/core/settings";
import type { PiEngine } from "@lh/src/agent/models";
import { configureGoogle } from "./google-fetch";
import { createPracticeAgent, type AgentBuildOptions } from "@lh/src/agent/teacher-agent";
import { practiceTools, type PracticeToolContext } from "@lh/src/agent/tools/practice";

export {
	composeInstructions,
	createProberAgent,
	createTeacherAgent,
} from "@lh/src/agent/teacher-agent";
export {
	abortExtraction,
	createExtractionPipeline,
	extractionStatuses,
} from "@lh/src/agent/subagents/extraction";
export {
	compactionInFlight,
	effectiveThresholdTokens,
	ensureCompacted,
	kickCompaction,
} from "@lh/src/server/compaction";
export { graphSnapshot } from "@lh/src/core/graph";
export { graphCostSummary } from "@lh/src/core/cost-summary";
export type { AgentBuildOptions, TeachingAgent } from "@lh/src/agent/teacher-agent";
export type { PiEngine } from "@lh/src/agent/models";
export { chatGPTStreamError } from "@lh/src/agent/chatgpt-stream";
export { runPiTurn, type PiTurnHandle } from "@lh/src/server/pi/ui-stream";
export { collectToolCallIds } from "@lh/src/server/pi/call-ids";
export { persistTurn, triggerExtraction, TurnPersistenceError } from "@lh/src/server/turn-service";
export { configureChatGPT } from "./chatgpt-bridge";

/** Tools that cannot run on the phone (no files, no sub-agents). */
export const PHONE_TOOLS_OFF: Record<string, boolean> = Object.fromEntries(
	["read", "ls", "find", "grep", "show_image", "research", "pdf", "demo", "visual"].map((t) => [
		t,
		false,
	]),
);

/** The desktop's practice agent. It does not filter its own tools, so the phone does. */
export function createPhonePracticeAgent(context: PracticeToolContext, options: AgentBuildOptions) {
	const tools = Object.entries(practiceTools(context)).filter(([t]) => !(t in PHONE_TOOLS_OFF));
	return createPracticeAgent(context, { ...options, tools: Object.fromEntries(tools) });
}

type Model = PiEngine["model"];
type Stream = PiEngine["streamFn"];
const STREAMS = {
	"anthropic-messages": anthropic,
	"google-generative-ai": google,
	"mistral-conversations": mistral,
	"openai-completions": completions,
	"openai-responses": responses,
	"pi-messages": piMessages,
} as unknown as Record<string, Stream | undefined>;

/** The chat models of a provider that the phone can use with a key. */
export function providerModels(provider: string): Model[] {
	const all = Object.values((MODELS as Record<string, Record<string, Model>>)[provider] ?? {});
	// Google's package has one fetch for the whole engine (google-fetch.ts).
	return all.filter(
		(m) => STREAMS[m.api] && (m.api !== "google-generative-ai" || provider === "google"),
	);
}
const CATALOG = providerModels("openai");

export const thinkingLevels = (model: Model): string[] => getSupportedThinkingLevels(model);

/** The desktop's rule: the chosen level, or the first default that the model supports. */
function levelFor(model: Model, chosen?: string) {
	const supported = getSupportedThinkingLevels(model);
	return clampThinkingLevel(
		model,
		(chosen as (typeof supported)[number] | undefined) ??
			DEFAULT_THINKING_ORDER.find((l) => supported.includes(l)) ??
			"off",
	);
}

/**
 * The saved text of a provider's error. The provider's own text can have a part
 * of the key, so it is not saved. src/lib/user-error.ts has the message of each.
 */
export function providerStreamError(message: string): string {
	if (/\b(402|429)\b|quota|rate.?limit|credit|billing|balance/i.test(message))
		return "The provider's usage limit is reached.";
	if (/\b40[13]\b|api.?key|unauthori[sz]ed|authentication|permission/i.test(message))
		return "The provider refused the API key.";
	if (/\b404\b|model.{0,80}(not found|not exist|unavailable|not supported)/i.test(message))
		return "The provider does not offer this model.";
	if (/\b5\d\d\b|overloaded|unavailable/i.test(message)) return "The provider is not available.";
	return "The reply stopped before it was complete.";
}

/** The same stream, with the saved text in place of the provider's error. */
function withSavedError(stream: Stream): Stream {
	return (model, context, options) => {
		const output = new AssistantMessageEventStream();
		void (async () => {
			for await (const event of await stream(model, context, options))
				output.push(
					event.type === "error" && event.reason === "error"
						? {
								...event,
								error: {
									...event.error,
									errorMessage: providerStreamError(event.error.errorMessage ?? ""),
								},
							}
						: event,
				);
			output.end();
		})();
		return output;
	};
}

/** A provider's model with the learner's key (the desktop's piEngineForSpec). */
export function keyEngine(
	model: Model,
	apiKey: string,
	doFetch: typeof fetch,
	thinking?: string,
): PiEngine {
	const level = levelFor(model, thinking);
	const isGoogle = model.api === "google-generative-ai";
	if (isGoogle) configureGoogle(doFetch);
	return {
		model,
		level,
		streamFn: (requestModel, context, options) =>
			withSavedError(STREAMS[model.api]!)(
				requestModel.provider === "anthropic"
					? ({
							...requestModel,
							compat: { ...requestModel.compat, supportsMessageThreads: false },
						} as Model)
					: requestModel,
				context,
				{
					...options,
					apiKey,
					...(isGoogle ? {} : { fetch: doFetch }),
					reasoning: level === "off" ? undefined : level,
				},
			),
	};
}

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

export function chatGPTEngine(model: Model, doFetch: typeof fetch, thinking?: string): PiEngine {
	const level = levelFor(model, thinking);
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
export const modelCatalog = () =>
	[
		...CATALOG.flatMap((m) => chatGPTModel(m.id) ?? []),
		...Object.keys(MODELS).flatMap(providerModels),
	].map(({ provider, id, contextWindow }) => ({ provider, id, contextWindow }));
