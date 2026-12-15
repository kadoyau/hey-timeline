import { writeFile } from "node:fs/promises";

import type { CalEvent } from "../calendar/hey";

// 2026-12-15（火）12:00 JST を「いま」とする。件名は架空。
export const FIXTURE_NOW_MS = Date.UTC(2026, 11, 15, 3, 0, 0);

export const jst = (month: number, day: number, hour: number, minute = 0): number => Date.UTC(2026, month - 1, day, hour - 9, minute);

const iso = (ms: number): string => new Date(ms).toISOString().replace(".000Z", "Z");

type Raw = { id: number; title: string; start: number; end: number };

// `hey event week --json` と同じ形の出力。繰り返しは、同じ id で開始時刻が違う行になる。
export function heyOutput(items: Raw[], extra: Record<string, unknown> = {}): string {
	return JSON.stringify({
		ok: true,
		data: items.map((item) => ({
			id: item.id,
			title: item.title,
			summary: item.title,
			type: "Calendar::Event",
			starts_at: iso(item.start),
			ends_at: iso(item.end),
			starts_at_time_zone: "Asia/Tokyo",
			ends_at_time_zone: "Asia/Tokyo",
			calendar: { id: 1 },
			...extra,
		})),
		summary: `${items.length} events (this week)`,
		breadcrumbs: [],
	});
}

export const SAMPLE: Raw[] = [
	{ id: 1, title: "定例", start: jst(12, 15, 10), end: jst(12, 15, 11) },
	{ id: 2, title: "打合せ", start: jst(12, 15, 13), end: jst(12, 15, 14) },
	{ id: 1, title: "定例", start: jst(12, 22, 10), end: jst(12, 22, 11) },
	{ id: 3, title: "休暇", start: jst(12, 16, 0), end: jst(12, 18, 0) },
	{ id: 4, title: "夜の予定", start: jst(12, 15, 21), end: jst(12, 15, 22) },
];

export function sampleEvents(): CalEvent[] {
	return SAMPLE.map((item) => ({ id: `${item.id}@${item.start}`, title: item.title, startMs: item.start, endMs: item.end, allDay: item.end - item.start >= 86400000 }));
}

// 標準出力に決まった文字列を出す、偽の hey。
export async function fakeHey(path: string, script: string): Promise<string> {
	await writeFile(path, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
	return path;
}
