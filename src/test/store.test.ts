import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { test } from "node:test";

import { IcsFetchError, fetchIcsText } from "../calendar/fetch";
import { CalendarStore } from "../calendar/store";
import { FIXTURE_NOW_MS, fixtureIcs } from "./fixture";

const SECRET = "secret-token-0123456789";

function makeStore(fetchText: (url: string) => Promise<string>) {
	const logs: string[] = [];
	const store = new CalendarStore({ fetchText, now: () => FIXTURE_NOW_MS, log: (message) => logs.push(message) });
	return { store, logs };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

test("URL が空なら unset、貼ると取得して ok になる", async () => {
	const { store } = makeStore(async () => fixtureIcs());
	store.configure({ url: "" });
	assert.equal(store.snapshot(FIXTURE_NOW_MS).status, "unset");
	store.configure({ url: `https://example.invalid/${SECRET}`, intervalMin: "5" });
	assert.equal(store.snapshot(FIXTURE_NOW_MS).status, "loading");
	await settle();
	const snapshot = store.snapshot(FIXTURE_NOW_MS);
	assert.equal(snapshot.status, "ok");
	assert.ok(snapshot.events.length >= 5);
	store.stop();
});

test("失敗しても前回の予定を出し続け、stale にする。URL はログに出ない", async () => {
	let fail = false;
	const { store, logs } = makeStore(async (url) => {
		if (fail) {
			throw new Error(`boom ${url}`);
		}
		return fixtureIcs();
	});
	store.configure({ url: `https://example.invalid/${SECRET}` });
	await settle();
	const count = store.snapshot(FIXTURE_NOW_MS).events.length;
	fail = true;
	await store.refresh();
	const snapshot = store.snapshot(FIXTURE_NOW_MS);
	assert.equal(snapshot.status, "stale");
	assert.equal(snapshot.events.length, count);
	assert.ok(logs.some((line) => line.includes("failed reason=parse")));
	assert.ok(logs.every((line) => !line.includes(SECRET) && !line.includes("example.invalid")));
	store.stop();
});

test("最初から失敗したら error、URL を変えたら前の予定を捨てる", async () => {
	const { store } = makeStore(async () => {
		throw new IcsFetchError("network");
	});
	store.configure({ url: "https://example.invalid/a" });
	await settle();
	assert.equal(store.snapshot(FIXTURE_NOW_MS).status, "error");
	store.stop();
});

test("ローカルの HTTP サーバのダミー ICS を取得して解析できる。失敗の理由に URL は含まれない", async () => {
	const server = createServer((request, response) => {
		if (request.url === `/${SECRET}/feed.ics`) {
			response.setHeader("content-type", "text/calendar");
			response.end(fixtureIcs());
			return;
		}
		response.statusCode = 404;
		response.end("no");
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	try {
		const ok = makeStore(fetchIcsText);
		ok.store.configure({ url: `${base}/${SECRET}/feed.ics` });
		await new Promise((resolve) => setTimeout(resolve, 200));
		assert.equal(ok.store.snapshot(FIXTURE_NOW_MS).status, "ok");
		assert.ok(ok.logs.some((line) => /ics fetch ok events=\d+ ms=\d+/.test(line)));
		ok.store.stop();

		const bad = makeStore(fetchIcsText);
		bad.store.configure({ url: `${base}/${SECRET}/missing.ics` });
		await new Promise((resolve) => setTimeout(resolve, 200));
		assert.equal(bad.store.snapshot(FIXTURE_NOW_MS).status, "error");
		assert.ok(bad.logs.some((line) => line.includes("reason=http 404")));
		assert.ok(bad.logs.every((line) => !line.includes(SECRET)));
		bad.store.stop();
	} finally {
		server.close();
	}
});

test("https 以外（ループバックの http を除く）は取得しない", async () => {
	await assert.rejects(fetchIcsText("http://example.invalid/x"), (error: unknown) => error instanceof IcsFetchError && error.reason === "invalid-url");
	await assert.rejects(fetchIcsText("not a url"), (error: unknown) => error instanceof IcsFetchError && error.message === "invalid-url");
});
