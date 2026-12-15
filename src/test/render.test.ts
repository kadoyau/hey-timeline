import assert from "node:assert/strict";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { FontManager } from "../calendar/font";
import { parseIcs } from "../calendar/ics";
import { keyLabel, nowKeySvg } from "../render/now-key";
import { STATIC_TEXT } from "../render/text";
import { TIMELINE_HEIGHT, TIMELINE_WIDTH, timelinePng } from "../render/timeline";
import { FIXTURE_NOW_MS, fixtureIcs, jst } from "./fixture";

const events = parseIcs(fixtureIcs(), jst(12, 1, 0), jst(12, 23, 0));
const noop = () => undefined;

function pngSize(image: string): { width: number; height: number } {
	const png = Buffer.from(image.slice("data:image/png;base64,".length), "base64");
	assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
	return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

test("実行時に予定名の字だけの部分フォントを作り、字が増えたときだけ作り直す", async () => {
	const dir = await mkdtemp(join(tmpdir(), "hey-font-"));
	try {
		const fonts = new FontManager({ cacheDir: dir, log: noop });
		assert.equal(await fonts.ensure(STATIC_TEXT + "打合せ定例"), true);
		const first = fonts.path!;
		assert.ok((await stat(first)).size < 400_000);
		assert.equal(await fonts.ensure("打合せ"), false);
		assert.equal(await fonts.ensure("嚢"), true);
		assert.notEqual(fonts.path, first);
		await assert.rejects(stat(first));
		await fonts.dispose();
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

test("本物の予定でタイムラインを描き、1フレームは数msで済む", async () => {
	const dir = await mkdtemp(join(tmpdir(), "hey-font-"));
	try {
		const fonts = new FontManager({ cacheDir: dir, log: noop });
		await fonts.ensure(STATIC_TEXT + events.map((event) => event.title).join(""));
		const view = { events, status: "ok" as const, nowMs: FIXTURE_NOW_MS, offsetMin: 0, fontFile: fonts.path };
		const image = timelinePng(view);
		assert.deepEqual(pngSize(image), { width: TIMELINE_WIDTH, height: TIMELINE_HEIGHT });
		assert.notEqual(image, timelinePng({ ...view, offsetMin: 15 }));
		assert.notEqual(image, timelinePng({ ...view, fontFile: undefined }), "字が描かれている");
		assert.notEqual(image, timelinePng({ ...view, events: [] }));
		assert.notEqual(timelinePng({ ...view, events: [] }), timelinePng({ ...view, events: [], status: "unset" }));
		assert.notEqual(image, timelinePng({ ...view, status: "stale" }));
		const started = performance.now();
		for (let i = 0; i < 20; i += 1) {
			timelinePng({ ...view, nowMs: FIXTURE_NOW_MS + i * 100, offsetMin: i * 15 });
		}
		const perFrame = (performance.now() - started) / 20;
		assert.ok(perFrame < 20, `1フレーム ${perFrame.toFixed(1)}ms`);
		await fonts.dispose();
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

test("キーは今の予定と残り時間、無ければ次の予定、無ければ予定なしを出す", () => {
	const at = (min: number) => ({ events, status: "ok" as const, nowMs: jst(12, 15, 12) + min * 60000 });
	assert.deepEqual(keyLabel(at(0)), { title: "定例（変更）", detail: "あと30分" });
	assert.deepEqual(keyLabel({ ...at(0), nowMs: jst(12, 15, 11, 40) }), { title: "定例（変更）", detail: "あと50分" });
	assert.deepEqual(keyLabel({ ...at(0), nowMs: jst(12, 15, 12, 40) }), { title: "打合せ", detail: "あと20分で開始" });
	assert.deepEqual(keyLabel({ ...at(0), nowMs: jst(12, 15, 13, 10) }), { title: "打合せ", detail: "あと50分" });
	assert.deepEqual(keyLabel({ events: [], status: "ok", nowMs: FIXTURE_NOW_MS }), { title: "予定なし", detail: "" });
	assert.equal(keyLabel({ events: [], status: "unset", nowMs: 0 }).title, "URL未設定");
	assert.ok(nowKeySvg({ ...at(0), status: "stale" }).includes("fill=\"#d9822b\""));
	assert.notEqual(nowKeySvg(at(0)), nowKeySvg(at(1)));
});
