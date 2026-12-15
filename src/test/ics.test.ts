import assert from "node:assert/strict";
import { test } from "node:test";

import { parseIcs } from "../calendar/ics";
import { FIXTURE_NOW_MS, fixtureIcs, jst } from "./fixture";

const events = parseIcs(fixtureIcs(), jst(12, 1, 0), jst(12, 23, 0));
const byTitle = (title: string) => events.filter((event) => event.title === title);

test("VTIMEZONE 付きの時刻つき予定を Asia/Tokyo の時刻で読む", () => {
	const [meeting] = byTitle("打合せ");
	assert.equal(meeting?.startMs, jst(12, 15, 13));
	assert.equal(meeting?.endMs, jst(12, 15, 14));
	assert.equal(meeting?.allDay, false);
});

test("UTC の予定と、VTIMEZONE の無い TZID の予定を正しく読む", () => {
	assert.equal(byTitle("UTCの予定")[0]?.startMs, jst(12, 15, 14));
	// 冬の New York は UTC-5。9:00 は 14:00Z で、日本時間の 23:00。
	assert.equal(byTitle("NYの予定")[0]?.startMs, jst(12, 15, 23));
});

test("終日の予定は日本時間の0時から、終了日の0時まで", () => {
	const [holiday] = byTitle("休暇");
	assert.equal(holiday?.allDay, true);
	assert.equal(holiday?.startMs, jst(12, 16, 0));
	assert.equal(holiday?.endMs, jst(12, 18, 0));
});

test("中止の予定は出さない", () => {
	assert.equal(byTitle("中止").length, 0);
});

test("繰り返しは EXDATE を除き、変更した回は変更後の内容になる", () => {
	const regular = byTitle("定例").map((event) => event.startMs);
	assert.deepEqual(regular, [jst(12, 1, 10), jst(12, 22, 10)]);
	const [moved] = byTitle("定例（変更）");
	assert.equal(moved?.startMs, jst(12, 15, 11, 30));
	assert.equal(moved?.endMs, jst(12, 15, 12, 30));
});

test("表示の範囲に掛からない予定は出さず、開始順に並べる", () => {
	const narrow = parseIcs(fixtureIcs(), jst(12, 15, 12), jst(12, 15, 16));
	assert.deepEqual(narrow.map((event) => event.title), ["定例（変更）", "打合せ", "UTCの予定"]);
	assert.ok(narrow.every((event) => event.endMs > jst(12, 15, 12) && event.startMs < jst(12, 15, 16)));
	assert.ok(FIXTURE_NOW_MS === jst(12, 15, 12));
});
