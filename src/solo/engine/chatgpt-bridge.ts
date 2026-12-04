/**
 * The phone's version of the fork's agent/chatgpt-bridge.ts: the desktop asks
 * its Electron process for the account; the phone has the account itself.
 * The engine's ChatGPT stream (agent/chatgpt-stream.ts) calls this file.
 */
interface Scope {
	accountId: string;
	epoch: number;
	authorityRevision: number;
	selectedModelId: string;
}

let token: (() => Promise<string>) | null = null;

/** The app gives the engine a fresh access token for each request. */
export function configureChatGPT(accessToken: () => Promise<string>): void {
	token = accessToken;
}

export function chatGPTScope(selectedModelId: string): Scope {
	return { accountId: "phone", epoch: 0, authorityRevision: 0, selectedModelId };
}
export const chatGPTScopeCurrent = (): boolean => token !== null;

export async function chatGPTLease(): Promise<{ accessToken: string }> {
	if (!token) throw new Error("expired");
	try {
		return { accessToken: await token() };
	} catch (error) {
		// The stream makes its error text from these words.
		const code = (error as { code?: unknown }).code;
		throw new Error(code === "network" ? "connection failed" : "expired", { cause: error });
	}
}
export const chatGPTDenial = async (): Promise<"other"> => "other";
export const chatGPTAbortController = () => ({
	controller: new AbortController(),
	release: () => {},
});
