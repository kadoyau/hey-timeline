import assert from "node:assert/strict";
import { test } from "node:test";

import { HeyError } from "../calendar/hey";
import { CalendarStore } from "../calendar/store";
import { FIXTURE_NOW_MS, sampleEvents } from "./fixture";

function makeStore(fetchEvents: () => Promise<ReturnType<typeof sampleEvents>>) {
	const logs: string[] = [];
	const store = new CalendarStore({ fetchEvents, now: () => FIXTURE_NOW_MS, log: (message) => logs.push(message) });
	return { store, logs };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

test("開始すると取得して ok になり、件数だけをログに出す", async () => {
	const { store, logs } = makeStore(async () => sampleEvents());
	assert.equal(store.snapshot(0).status, "loading");
	store.start("10");
	await settle();
	assert.equal(store.snapshot(0).status, "ok");
	assert.equal(store.snapshot(0).events.length, 5);
	assert.ok(logs.some((line) => /hey fetch ok events=5 allDay=1 ms=\d+/.test(line)));
	assert.ok(logs.every((line) => !line.includes("打合せ")));
	store.stop();
});

test("失敗しても前回の予定を出し続け stale にする。最初から失敗なら error。ログは固定の語だけ", async () => {
	let fail = false;
	const { store, logs } = makeStore(async () => {
		if (fail) {
			throw new Error("secret-detail 打合せ");
		}
		return sampleEvents();
	});
	store.start();
	await settle();
	fail = true;
	await store.refresh();
	assert.equal(store.snapshot(0).status, "stale");
	assert.equal(store.snapshot(0).events.length, 5);
	assert.ok(logs.some((line) => line.includes("failed reason=unknown status=stale")));
	assert.ok(logs.every((line) => !line.includes("secret-detail") && !line.includes("打合せ")));
	store.stop();

	const first = makeStore(async () => {
		throw new HeyError("exit", "1");
	});
	first.store.start();
	await settle();
	assert.equal(first.store.snapshot(0).status, "error");
	assert.ok(first.logs.some((line) => line.includes("reason=exit 1")));
	first.store.stop();
});

test("取得が重なっても同時に1つだけ走る", async () => {
	let running = 0;
	let peak = 0;
	const { store } = makeStore(async () => {
		running += 1;
		peak = Math.max(peak, running);
		await new Promise((resolve) => setTimeout(resolve, 30));
		running -= 1;
		return sampleEvents();
	});
	store.start();
	void store.refresh();
	void store.refresh();
	await new Promise((resolve) => setTimeout(resolve, 80));
	assert.equal(peak, 1);
	store.stop();
});
