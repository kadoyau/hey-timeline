// 固定の日付のダミー ICS。2026-12-15（火）12:00 JST を「いま」とする。
export const FIXTURE_NOW_MS = Date.UTC(2026, 11, 15, 3, 0, 0);

const TOKYO = [
	"BEGIN:VTIMEZONE",
	"TZID:Asia/Tokyo",
	"BEGIN:STANDARD",
	"DTSTART:19700101T000000",
	"TZOFFSETFROM:+0900",
	"TZOFFSETTO:+0900",
	"TZNAME:JST",
	"END:STANDARD",
	"END:VTIMEZONE",
];

function vevent(lines: string[]): string[] {
	return ["BEGIN:VEVENT", "DTSTAMP:20261201T000000Z", ...lines, "END:VEVENT"];
}

export function fixtureIcs(): string {
	return [
		"BEGIN:VCALENDAR",
		"VERSION:2.0",
		"PRODID:-//dummy//test//EN",
		...TOKYO,
		...vevent(["UID:a1", "DTSTART;TZID=Asia/Tokyo:20261215T130000", "DTEND;TZID=Asia/Tokyo:20261215T140000", "SUMMARY:打合せ"]),
		...vevent(["UID:a2", "DTSTART:20261215T050000Z", "DTEND:20261215T060000Z", "SUMMARY:UTCの予定"]),
		...vevent(["UID:a3", "DTSTART;TZID=America/New_York:20261215T090000", "DTEND;TZID=America/New_York:20261215T100000", "SUMMARY:NYの予定"]),
		...vevent(["UID:a4", "DTSTART;VALUE=DATE:20261216", "DTEND;VALUE=DATE:20261218", "SUMMARY:休暇"]),
		...vevent(["UID:a5", "DTSTART;TZID=Asia/Tokyo:20261215T150000", "DTEND;TZID=Asia/Tokyo:20261215T160000", "SUMMARY:中止", "STATUS:CANCELLED"]),
		...vevent([
			"UID:r1",
			"DTSTART;TZID=Asia/Tokyo:20261201T100000",
			"DTEND;TZID=Asia/Tokyo:20261201T110000",
			"RRULE:FREQ=WEEKLY;BYDAY=TU",
			"EXDATE;TZID=Asia/Tokyo:20261208T100000",
			"SUMMARY:定例",
		]),
		...vevent([
			"UID:r1",
			"RECURRENCE-ID;TZID=Asia/Tokyo:20261215T100000",
			"DTSTART;TZID=Asia/Tokyo:20261215T113000",
			"DTEND;TZID=Asia/Tokyo:20261215T123000",
			"SUMMARY:定例（変更）",
		]),
		"END:VCALENDAR",
		"",
	].join("\r\n");
}

export const jst = (month: number, day: number, hour: number, minute = 0): number => Date.UTC(2026, month - 1, day, hour - 9, minute);
