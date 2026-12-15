import { HeyError, type CalEvent } from "./hey";
import { MINUTE_MS } from "./time";

export type CalendarStatus = "loading" | "ok" | "stale" | "error";

export type CalendarSnapshot = {
	status: CalendarStatus;
	events: CalEvent[];
	fetchedAt: number | undefined;
};

export const INTERVAL_CHOICES = [1, 5, 10, 15] as const;
const RETRY_MS = MINUTE_MS;

export function parseInterval(value: unknown): number {
	const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
	return (INTERVAL_CHOICES as readonly number[]).includes(parsed) ? parsed : 5;
}

export type StoreDeps = {
	fetchEvents: (nowMs: number) => Promise<CalEvent[]>;
	now: () => number;
	log: (message: string) => void;
};

export class CalendarStore {
	private intervalMin = 5;
	private events: CalEvent[] = [];
	private status: CalendarStatus = "loading";
	private fetchedAt: number | undefined;
	private timer: NodeJS.Timeout | undefined;
	private running = false;
	private stopped = true;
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

	start(intervalMin?: unknown): void {
		this.stopped = false;
		this.intervalMin = parseInterval(intervalMin);
		void this.refresh();
	}

	setInterval(intervalMin: unknown): void {
		const next = parseInterval(intervalMin);
		if (next === this.intervalMin) {
			return;
		}
		this.intervalMin = next;
		if (!this.stopped && !this.running) {
			this.schedule(next * MINUTE_MS);
		}
	}

	async refresh(): Promise<void> {
		if (this.running || this.stopped) {
			return;
		}
		this.running = true;
		const started = this.deps.now();
		let failed = false;
		try {
			const events = await this.deps.fetchEvents(started);
			this.events = events;
			this.status = "ok";
			this.fetchedAt = this.deps.now();
			this.deps.log(`hey fetch ok events=${events.length} allDay=${events.filter((event) => event.allDay).length} ms=${Math.round(this.deps.now() - started)}`);
		} catch (error) {
			failed = true;
			// 例外の文面は出さず、固定の語だけをログに出す。
			const reason = error instanceof HeyError ? error.message : "unknown";
			this.status = this.fetchedAt === undefined ? "error" : "stale";
			this.deps.log(`hey fetch failed reason=${reason} status=${this.status} ms=${Math.round(this.deps.now() - started)}`);
		}
		this.running = false;
		if (this.stopped) {
			return;
		}
		this.emit();
		this.schedule(failed ? Math.min(RETRY_MS, this.intervalMin * MINUTE_MS) : this.intervalMin * MINUTE_MS);
	}

	private schedule(delayMs: number): void {
		if (this.timer !== undefined) {
			clearTimeout(this.timer);
		}
		this.timer = setTimeout(() => {
			void this.refresh();
		}, delayMs);
	}

	stop(): void {
		this.stopped = true;
		if (this.timer !== undefined) {
			clearTimeout(this.timer);
			this.timer = undefined;
		}
	}

	snapshot(_nowMs: number): CalendarSnapshot {
		return { status: this.status, events: this.events, fetchedAt: this.fetchedAt };
	}
}
