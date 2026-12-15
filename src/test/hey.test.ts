import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { HeyError, fetchHeyEvents, parseHeyEvents, runHey } from "../calendar/hey";
import { FIXTURE_NOW_MS, SAMPLE, fakeHey, heyOutput, jst } from "./fixture";

test("hey の出力を予定にする。UTC の時刻のまま、終日は日本時間の0時始まりの24時間の整数倍", () => {
	const events = parseHeyEvents(heyOutput(SAMPLE));
	assert.equal(events.length, 5);
	const meeting = events.find((event) => event.title === "打合せ");
	assert.equal(meeting?.startMs, jst(12, 15, 13));
	assert.equal(meeting?.allDay, false);
	assert.equal(events.find((event) => event.title === "休暇")?.allDay, true);
	assert.equal(new Set(events.map((event) => event.id)).size, 5, "同じ id の繰り返しも開始時刻で区別する");
});

test("形が想定と違う出力は例外にする", () => {
	for (const bad of ["not json", "{}", JSON.stringify({ ok: false, data: [] }), JSON.stringify({ ok: true, data: {} })]) {
		assert.throws(() => parseHeyEvents(bad), (error: unknown) => error instanceof HeyError && error.reason === "format");
	}
	// 半分を超えて壊れていれば形式の変更とみなす。少しの不備は読み飛ばす。
	const broken = JSON.stringify({ ok: true, data: [{ id: 1, title: "x" }, { id: 2, title: "y" }, { id: 3, title: "z", starts_at: "2026-12-15T03:00:00Z", ends_at: "2026-12-15T04:00:00Z" }] });
	assert.throws(() => parseHeyEvents(broken));
	const mostlyFine = JSON.stringify({ ok: true, data: [{ id: 1 }, { id: 3, title: "z", starts_at: "2026-12-15T03:00:00Z", ends_at: "2026-12-15T04:00:00Z" }, { id: 4, starts_at: "2026-12-15T05:00:00Z", ends_at: "2026-12-15T06:00:00Z" }] });
	const parsed = parseHeyEvents(mostlyFine);
	assert.equal(parsed.length, 2);
	assert.equal(parsed[1]?.title, "(無題)");
});

test("偽の hey を呼ぶ: 成功、終了コード、タイムアウト、見つからない。標準エラーの中身は例外に載らない", async () => {
	const dir = await mkdtemp(join(tmpdir(), "hey-fake-"));
	try {
		const okFile = join(dir, "ok.json");
		await writeFile(okFile, heyOutput(SAMPLE));
		const ok = await fakeHey(join(dir, "ok"), `cat "${okFile}"`);
		assert.equal((await fetchHeyEvents(FIXTURE_NOW_MS, { command: ok })).length, 5, "2週ぶんの重複は取り除く");

		// 7日先まで見るので、週は最大3つ。呼び出しの日付は、始まり、1週間後、終わりの日。
		const logFile = join(dir, "args.log");
		const logging = await fakeHey(join(dir, "logging"), `echo "$3" >> "${logFile}"; cat "${okFile}"`);
		await fetchHeyEvents(FIXTURE_NOW_MS, { command: logging });
		assert.deepEqual((await readFile(logFile, "utf8")).trim().split("\n"), ["2026-12-14", "2026-12-21", "2026-12-22"]);

		const failing = await fakeHey(join(dir, "fail"), "echo secret-stderr-text 1>&2; exit 3");
		await assert.rejects(runHey(["x"], { command: failing }), (error: unknown) => error instanceof HeyError && error.message === "exit 3");

		const slow = await fakeHey(join(dir, "slow"), "sleep 5");
		await assert.rejects(runHey(["x"], { command: slow, timeoutMs: 200 }), (error: unknown) => error instanceof HeyError && error.reason === "timeout");

		await assert.rejects(runHey(["x"], { command: join(dir, "missing") }), (error: unknown) => error instanceof HeyError && error.reason === "spawn");
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});
