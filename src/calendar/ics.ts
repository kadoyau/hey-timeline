import ICAL from "ical.js";

import { DISPLAY_TIMEZONE, isKnownTimeZone, jstDayStartMs, wallToMs } from "./time";

export type CalEvent = {
	id: string;
	title: string;
	startMs: number;
	endMs: number;
	allDay: boolean;
};

const MAX_OCCURRENCES = 20000;
const MAX_TITLE_LENGTH = 60;

function cleanTitle(raw: unknown): string {
	const text = typeof raw === "string" ? raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim() : "";
	if (text === "") {
		return "(無題)";
	}
	return text.length > MAX_TITLE_LENGTH ? `${text.slice(0, MAX_TITLE_LENGTH - 1)}…` : text;
}

// ical.js が解決できた時刻（UTC、VTIMEZONE のあるゾーン）はそのまま、
// 浮動時刻と、VTIMEZONE の無い TZID は壁時計を TZID（無ければ Asia/Tokyo）で読む。
function toMs(time: ICAL.Time, tzid: string | undefined): number {
	if (time.isDate) {
		return jstDayStartMs(time.year, time.month, time.day);
	}
	const zoneId = time.zone?.tzid;
	if (zoneId !== undefined && zoneId !== "floating") {
		return time.toUnixTime() * 1000;
	}
	const zone = tzid !== undefined && isKnownTimeZone(tzid) ? tzid : DISPLAY_TIMEZONE;
	return wallToMs(zone, time.year, time.month, time.day, time.hour, time.minute, time.second);
}

function tzidOf(component: ICAL.Component): string | undefined {
	const value = component.getFirstProperty("dtstart")?.getParameter("tzid");
	return typeof value === "string" ? value : undefined;
}

function statusCancelled(component: ICAL.Component): boolean {
	return String(component.getFirstPropertyValue("status") ?? "").toUpperCase() === "CANCELLED";
}

export function parseIcs(text: string, fromMs: number, toMsLimit: number): CalEvent[] {
	ICAL.TimezoneService.reset();
	const root = new ICAL.Component(ICAL.parse(text));
	for (const vtimezone of root.getAllSubcomponents("vtimezone")) {
		ICAL.TimezoneService.register(new ICAL.Timezone(vtimezone));
	}

	const masters = new Map<string, ICAL.Event>();
	const exceptions: ICAL.Event[] = [];
	const standalone: ICAL.Event[] = [];
	for (const vevent of root.getAllSubcomponents("vevent")) {
		const event = new ICAL.Event(vevent);
		if (vevent.hasProperty("recurrence-id")) {
			exceptions.push(event);
		} else {
			masters.set(event.uid, event);
		}
	}
	for (const exception of exceptions) {
		const master = masters.get(exception.uid);
		if (master === undefined) {
			standalone.push(exception);
		} else {
			master.relateException(exception);
		}
	}

	const result: CalEvent[] = [];
	const push = (id: string, component: ICAL.Component, summary: unknown, start: ICAL.Time, end: ICAL.Time, tzid: string | undefined): void => {
		if (statusCancelled(component)) {
			return;
		}
		const startMs = toMs(start, tzid);
		let endMs = toMs(end, tzid);
		if (endMs <= startMs) {
			endMs = start.isDate ? startMs + 24 * 60 * 60 * 1000 : startMs;
		}
		if (endMs <= fromMs && startMs < fromMs) {
			return;
		}
		if (startMs >= toMsLimit) {
			return;
		}
		result.push({ id, title: cleanTitle(summary), startMs, endMs, allDay: start.isDate });
	};

	for (const event of [...masters.values(), ...standalone]) {
		const component = event.component;
		const tzid = tzidOf(component);
		if (!event.isRecurring()) {
			push(`${event.uid}`, component, event.summary, event.startDate, event.endDate, tzid);
			continue;
		}
		const iterator = event.iterator();
		for (let count = 0; count < MAX_OCCURRENCES; count += 1) {
			const next = iterator.next();
			if (next === undefined || next === null) {
				break;
			}
			const details = event.getOccurrenceDetails(next);
			if (toMs(details.startDate, tzid) >= toMsLimit) {
				break;
			}
			push(`${event.uid}@${details.recurrenceId.toString()}`, details.item.component, details.item.summary, details.startDate, details.endDate, tzidOf(details.item.component) ?? tzid);
		}
	}

	return result.sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs || a.id.localeCompare(b.id));
}
