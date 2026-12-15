import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { join } from "node:path";

import { DAY_MS, JST_OFFSET_MS, MINUTE_MS, jstDate } from "./time";

export type CalEvent = {
	id: string;
	title: string;
	startMs: number;
	endMs: number;
	allDay: boolean;
};

// hey の絶対パス。Stream Deck が起動するプラグインの PATH は /usr/bin:/bin:/usr/sbin:/sbin だけなので、
// PATH には頼らない。変えるのはここ1か所。
export const HEY_COMMAND = join(homedir(), ".local/bin/hey");

const TIMEOUT_MS = 20000;
const MAX_BYTES = 32 * 1024 * 1024;
const MAX_TITLE_LENGTH = 60;

// 失敗の理由は固定の語と終了コードだけにする。hey の出力や標準エラーは、予定の内容を含みうるので載せない。
export class HeyError extends Error {
	constructor(readonly reason: "spawn" | "timeout" | "exit" | "format" | "too-large", detail = "") {
		super(detail === "" ? reason : `${reason} ${detail}`);
	}
}

export type RunOptions = { command?: string; timeoutMs?: number };

export function runHey(args: readonly string[], options: RunOptions = {}): Promise<string> {
	return new Promise((resolve, reject) => {
		execFile(
			options.command ?? HEY_COMMAND,
			[...args],
			{ timeout: options.timeoutMs ?? TIMEOUT_MS, maxBuffer: MAX_BYTES, encoding: "utf8" },
			(error, stdout) => {
				if (error === null) {
					resolve(stdout);
					return;
				}
				const code = (error as NodeJS.ErrnoException & { killed?: boolean }).code;
				if (error.killed === true || (error as { signal?: string }).signal === "SIGTERM") {
					reject(new HeyError("timeout"));
				} else if (code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") {
					reject(new HeyError("too-large"));
				} else if (typeof code === "number") {
					reject(new HeyError("exit", String(code)));
				} else {
					reject(new HeyError("spawn", typeof code === "string" ? code : ""));
				}
			},
		);
	});
}

function cleanTitle(raw: unknown): string {
	const text = typeof raw === "string" ? raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim() : "";
	if (text === "") {
		return "(無題)";
	}
	return text.length > MAX_TITLE_LENGTH ? `${text.slice(0, MAX_TITLE_LENGTH - 1)}…` : text;
}

function parseTime(value: unknown): number {
	return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(Z|[+-]\d{2}:\d{2})$/.test(value) ? Date.parse(value) : Number.NaN;
}

// `hey event week --json` の出力を検査して、予定にする。
// 形が想定と違えば例外（前回の予定を使い続ける）。個々の予定の不備は読み飛ばすが、半分を超えたら形式の変更とみなす。
export function parseHeyEvents(output: string): CalEvent[] {
	let parsed: unknown;
	try {
		parsed = JSON.parse(output);
	} catch {
		throw new HeyError("format");
	}
	const root = parsed as { ok?: unknown; data?: unknown };
	if (root === null || typeof root !== "object" || root.ok !== true || !Array.isArray(root.data)) {
		throw new HeyError("format");
	}
	const events: CalEvent[] = [];
	let invalid = 0;
	for (const item of root.data as Record<string, unknown>[]) {
		const startMs = parseTime(item?.starts_at);
		const endMs = parseTime(item?.ends_at);
		if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) {
			invalid += 1;
			continue;
		}
		// 終日の印は出力に無い。日本時間の0時始まりで、長さが24時間の整数倍なら終日とみなす。
		const length = endMs - startMs;
		const allDay = length >= DAY_MS && length % DAY_MS === 0 && (startMs + JST_OFFSET_MS) % DAY_MS === 0;
		events.push({ id: `${String(item.id)}@${startMs}`, title: cleanTitle(item.title ?? item.summary), startMs, endMs, allDay });
	}
	if (root.data.length > 0 && invalid * 2 > root.data.length) {
		throw new HeyError("format");
	}
	return events;
}

// 表示に要る範囲（前14時間〜後7日と3時間）が3つの週にまたがることがあるので、
// 始まり、1週間後、終わりの日が属する週を取る。同じ週になる日は1回にまとめる。
export async function fetchHeyEvents(nowMs: number, options: RunOptions = {}): Promise<CalEvent[]> {
	const from = nowMs - 14 * 60 * MINUTE_MS;
	const dates = [...new Set([from, from + 7 * DAY_MS, nowMs + 7 * DAY_MS + 3 * 60 * MINUTE_MS].map(jstDate))];
	const merged = new Map<string, CalEvent>();
	for (const date of dates) {
		for (const event of parseHeyEvents(await runHey(["event", "week", date, "--json"], options))) {
			merged.set(event.id, event);
		}
	}
	return [...merged.values()].sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs || a.id.localeCompare(b.id));
}
