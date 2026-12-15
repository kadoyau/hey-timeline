// 失敗の理由は、URL を含まない固定の語だけを返す。
export class IcsFetchError extends Error {
	constructor(readonly reason: "invalid-url" | "http" | "timeout" | "network" | "too-large", detail = "") {
		super(detail === "" ? reason : `${reason} ${detail}`);
	}
}

const MAX_BYTES = 8 * 1024 * 1024;
const TIMEOUT_MS = 15000;

function isLoopback(host: string): boolean {
	return host === "localhost" || host === "127.0.0.1" || host === "[::1]";
}

export function normalizeUrl(input: string): URL {
	let url: URL;
	try {
		url = new URL(input.trim().replace(/^webcal:/i, "https:"));
	} catch {
		throw new IcsFetchError("invalid-url");
	}
	if (url.protocol !== "https:" && !(url.protocol === "http:" && isLoopback(url.hostname))) {
		throw new IcsFetchError("invalid-url");
	}
	return url;
}

export async function fetchIcsText(input: string): Promise<string> {
	const url = normalizeUrl(input);
	let response: Response;
	try {
		response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS), headers: { accept: "text/calendar, text/plain, */*" } });
	} catch (error) {
		throw new IcsFetchError(error instanceof Error && error.name === "TimeoutError" ? "timeout" : "network");
	}
	if (!response.ok) {
		throw new IcsFetchError("http", String(response.status));
	}
	let text: string;
	try {
		text = await response.text();
	} catch (error) {
		throw new IcsFetchError(error instanceof Error && error.name === "TimeoutError" ? "timeout" : "network");
	}
	if (text.length > MAX_BYTES) {
		throw new IcsFetchError("too-large");
	}
	return text;
}
