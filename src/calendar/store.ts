import { IcsFetchError } from "./fetch";
import { type CalEvent, parseIcs } from "./ics";
import { MINUTE_MS } from "./time";

export type CalendarStatus = "unset" | "loading" | "ok" | "stale" | "error";

export type CalendarSnapshot = {
	status: CalendarStatus;
	events: CalEvent[];
	fetchedAt: number | undefined;
};

export type CalendarConfig = {
	url?: unknown;
	intervalMin?: unknown;
};

export const INTERVAL_CHOICES = [5, 10, 15] as const;
const RETRY_MS = 2 * MINUTE_MS;
const WINDOW_BEFORE_MS = 24 * 60 * MINUTE_MS;
const WINDOW_AFTER_MS = 3 * 24 * 60 * MINUTE_MS;
// 描画が見る範囲（ダイヤルは前12時間、後24時間まで動く）。
const NEED_BEFORE_MS = 14 * 60 * MINUTE_MS;
const NEED_AFTER_MS = 30 * 60 * MINUTE_MS;

export function parseInterval(value: unknown): number {
	const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
	return (INTERVAL_CHOICES as readonly number[]).includes(parsed) ? parsed : 10;
}

// 診断用: DTSTART の日付を、今日からの日数の分布にして数だけ返す。
function startSpread(text: string, nowMs: number): string {
	const days: number[] = [];
	for (const match of text.matchAll(/^DTSTART[^:\r\n]*:(\d{4})(\d{2})(\d{2})/gm)) {
		days.push(Math.floor((Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])) - nowMs) / 86400000));
	}
	if (days.length === 0) {
		return "dtstart=0";
	}
	const bucket = (from: number, to: number): number => days.filter((day) => day >= from && day < to).length;
	return `dtstart=${days.length} minDay=${Math.min(...days)} maxDay=${Math.max(...days)} past30=${bucket(-9999, -30)} past30to1=${bucket(-30, -1)} next3=${bucket(-1, 4)} next4to30=${bucket(4, 31)} later=${bucket(31, 99999)}`;
}

export type StoreDeps = {
	fetchText: (url: string) => Promise<string>;
	now: () => number;
	log: (message: string) => void;
};

export class CalendarStore {
	private url = "";
	private intervalMin = 10;
	private text: string | undefined;
	private events: CalEvent[] = [];
	private expandedFrom = 0;
	private expandedTo = 0;
	private status: CalendarStatus = "unset";
	private fetchedAt: number | undefined;
	private timer: NodeJS.Timeout | undefined;
	private generation = 0;
	private readonly listeners = new Set<() => void>();

	constructor(private readonly deps: StoreDeps) {}

	onChange(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	private emit(): void {
		for (const listener of this.listeners) {
			listener();
		}
	}

	configure(config: CalendarConfig): void {
		const url = typeof config.url === "string" ? config.url.trim() : "";
		const intervalMin = parseInterval(config.intervalMin);
		const urlChanged = url !== this.url;
		if (!urlChanged && intervalMin === this.intervalMin) {
			return;
		}
		this.intervalMin = intervalMin;
		if (!urlChanged) {
			this.schedule(this.intervalMin * MINUTE_MS);
			return;
		}
		this.url = url;
		this.generation += 1;
		this.text = undefined;
		this.events = [];
		this.fetchedAt = undefined;
		this.clearTimer();
		if (url === "") {
			this.status = "unset";
			this.emit();
			return;
		}
		this.status = "loading";
		this.emit();
		void this.refresh();
	}

	async refresh(): Promise<void> {
		if (this.url === "") {
			return;
		}
		const generation = this.generation;
		const started = this.deps.now();
		let failure = "";
		try {
			const text = await this.deps.fetchText(this.url);
			if (generation !== this.generation) {
				return;
			}
			const nowMs = this.deps.now();
			const events = parseIcs(text, nowMs - WINDOW_BEFORE_MS, nowMs + WINDOW_AFTER_MS);
			this.text = text;
			this.events = events;
			this.expandedFrom = nowMs - WINDOW_BEFORE_MS;
			this.expandedTo = nowMs + WINDOW_AFTER_MS;
			this.status = "ok";
			this.fetchedAt = nowMs;
			const count = (pattern: RegExp): number => text.match(pattern)?.length ?? 0;
			const timedUpcoming = events.filter((event) => !event.allDay && event.endMs > nowMs).length;
			this.deps.log(
				`ics fetch ok events=${events.length} ms=${Math.round(this.deps.now() - started)} bytes=${text.length} vevent=${count(/^BEGIN:VEVENT/gm)} rrule=${count(/^RRULE[:;]/gm)} tzid=${count(/^TZID:/gm)} allDay=${events.filter((event) => event.allDay).length} timedUpcoming=${timedUpcoming} ${startSpread(text, nowMs)}`,
			);
		} catch (error) {
			if (generation !== this.generation) {
				return;
			}
			// 例外の文面に URL や予定の内容が入りうるので、ログには固定の語だけを出す。
			failure = error instanceof IcsFetchError ? error.message : "parse";
			this.status = this.text === undefined ? "error" : "stale";
			this.deps.log(`ics fetch failed reason=${failure} status=${this.status} ms=${Math.round(this.deps.now() - started)}`);
		}
		this.emit();
		this.schedule(failure === "" ? this.intervalMin * MINUTE_MS : Math.min(RETRY_MS, this.intervalMin * MINUTE_MS));
	}

	private schedule(delayMs: number): void {
		this.clearTimer();
		if (this.url === "") {
			return;
		}
		this.timer = setTimeout(() => {
			void this.refresh();
		}, delayMs);
	}

	private clearTimer(): void {
		if (this.timer !== undefined) {
			clearTimeout(this.timer);
			this.timer = undefined;
		}
	}

	stop(): void {
		this.clearTimer();
		this.generation += 1;
	}

	snapshot(nowMs: number): CalendarSnapshot {
		if (this.text !== undefined && (nowMs - NEED_BEFORE_MS < this.expandedFrom || nowMs + NEED_AFTER_MS > this.expandedTo)) {
			try {
				this.events = parseIcs(this.text, nowMs - WINDOW_BEFORE_MS, nowMs + WINDOW_AFTER_MS);
			} catch {
				// 前回の展開結果を使い続ける。
			}
			this.expandedFrom = nowMs - WINDOW_BEFORE_MS;
			this.expandedTo = nowMs + WINDOW_AFTER_MS;
		}
		return { status: this.status, events: this.events, fetchedAt: this.fetchedAt };
	}
}
