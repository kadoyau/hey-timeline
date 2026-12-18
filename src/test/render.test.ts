import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { inflateSync } from "node:zlib";

import { Resvg } from "@resvg/resvg-js";

import { FAMILY, FontManager } from "../calendar/font";
import { dateLabel } from "../calendar/time";
import { STATIC_TEXT } from "../render/text";
import { MARQUEE_PAUSE_MS, MAX_OFFSET_MIN, MIN_OFFSET_MIN, TimelineRenderer, moveOffset, bandFocus, TIMELINE_HEIGHT, TIMELINE_WIDTH, focusEvent, marqueeOffsetPx, tickMinutes, timelinePng, timelineSvg } from "../render/timeline";
import type { CalEvent } from "../calendar/hey";
import { FIXTURE_NOW_MS, jst, sampleEvents } from "./fixture";

const events = sampleEvents();
const noop = () => undefined;

function pngSize(image: string): { width: number; height: number } {
	const png = Buffer.from(image.slice("data:image/png;base64,".length), "base64");
	assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
	return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

function decodePng(image: string): { width: number; height: number; pixels: Buffer } {
	const png = Buffer.from(image.slice("data:image/png;base64,".length), "base64");
	assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
	let offset = 8;
	let width = 0;
	let height = 0;
	const idats: Buffer[] = [];
	while (offset < png.length) {
		const length = png.readUInt32BE(offset);
		const type = png.subarray(offset + 4, offset + 8).toString("ascii");
		const data = png.subarray(offset + 8, offset + 8 + length);
		if (type === "IHDR") {
			width = data.readUInt32BE(0);
			height = data.readUInt32BE(4);
			assert.equal(data[8], 8);
			assert.equal(data[9], 6);
		} else if (type === "IDAT") {
			idats.push(data);
		}
		offset += 12 + length;
	}
	const raw = inflateSync(Buffer.concat(idats));
	const stride = width * 4;
	const pixels = Buffer.alloc(stride * height);
	for (let y = 0; y < height; y += 1) {
		assert.equal(raw[y * (stride + 1)], 0);
		raw.copy(pixels, y * stride, y * (stride + 1) + 1, (y + 1) * (stride + 1));
	}
	return { width, height, pixels };
}

function resvgPixels(view: Parameters<typeof timelineSvg>[0]): Buffer {
	return new Resvg(timelineSvg(view), {
		fitTo: { mode: "width", value: TIMELINE_WIDTH },
		font: {
			fontFiles: view.fontFile === undefined ? [] : [view.fontFile],
			loadSystemFonts: false,
			defaultFontFamily: FAMILY,
		},
		textRendering: 1,
	})
		.render()
		.pixels;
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
		await fonts.ensure(STATIC_TEXT + events.map((event: { title: string }) => event.title).join(""));
		const view = { events, status: "ok" as const, nowMs: FIXTURE_NOW_MS, offsetMin: 0, fontFile: fonts.path };
		const image = timelinePng(view);
		assert.deepEqual(pngSize(image), { width: TIMELINE_WIDTH, height: TIMELINE_HEIGHT });
		assert.notEqual(image, timelinePng({ ...view, offsetMin: 15 }));
		assert.notEqual(image, timelinePng({ ...view, fontFile: undefined }), "字が描かれている");
		assert.notEqual(image, timelinePng({ ...view, events: [] }));
		assert.notEqual(timelinePng({ ...view, events: [] }), timelinePng({ ...view, events: [], status: "error" }));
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

test("赤線の不透明度だけが変わるときは描き直さず、画素は resvg の描画と一致する", async () => {
	const dir = await mkdtemp(join(tmpdir(), "hey-font-"));
	try {
		const fonts = new FontManager({ cacheDir: dir, log: noop });
		await fonts.ensure(STATIC_TEXT + events.map((event: { title: string }) => event.title).join(""));
		const view = { events, status: "ok" as const, nowMs: FIXTURE_NOW_MS, offsetMin: 0, fontFile: fonts.path, bandSinceMs: FIXTURE_NOW_MS };
		const renderer = new TimelineRenderer();
		const first = renderer.png(view);
		assert.equal(renderer.baseRenders, 1);
		const later = view.nowMs + 100;
		const second = renderer.png({ ...view, nowMs: later });
		assert.equal(renderer.baseRenders, 1, "赤線だけが変わるときは予定や文字を描き直さない");
		assert.notEqual(second, first, "赤線の不透明度は変わる");
		assert.equal(decodePng(second).width, TIMELINE_WIDTH);
		assert.equal(decodePng(second).height, TIMELINE_HEIGHT);
		assert.deepEqual(decodePng(second).pixels, resvgPixels({ ...view, nowMs: later }), "画素は resvg の描画と同じ");
		assert.deepEqual(decodePng(first).pixels, resvgPixels(view), "別の不透明度でも同じ");
		const noBand = { ...view, events: [], status: "loading" as const };
		assert.deepEqual(decodePng(renderer.png(noBand)).pixels, resvgPixels(noBand), "帯が無いときは赤線が下まで見える");
		renderer.png({ ...view, nowMs: later, offsetMin: 30 });
		assert.equal(renderer.baseRenders, 3, "見ている位置が変われば描き直す");
		const pulseRenderer = new TimelineRenderer();
		for (const delta of [500, 750, 2250]) {
			const pulseView = { ...view, nowMs: view.nowMs + delta };
			assert.deepEqual(decodePng(pulseRenderer.png(pulseView)).pixels, resvgPixels(pulseView), `不透明度 ${delta}ms でも同じ`);
		}
		await fonts.dispose();
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

test("回転の移動量は、速く回すほど大きい。背景はダーク", () => {
	assert.equal(tickMinutes(1000), 30);
	assert.equal(tickMinutes(150), 60);
	assert.equal(tickMinutes(50), 120);
	assert.ok(timelineSvg({ events, status: "ok", nowMs: FIXTURE_NOW_MS, offsetMin: 0, fontFile: undefined }).includes('fill="#1b1b1f"'));
});

test("先の予定は、回すと窓に入ってくる", () => {
	const base = { events, status: "ok" as const, nowMs: jst(12, 15, 12), fontFile: undefined };
	const visible = (offsetMin: number) => timelineSvg({ ...base, offsetMin }).includes("夜の予定");
	assert.equal(visible(0), false, "21:00 は12:00の窓（約-36分〜+144分）に入らない");
	assert.equal(visible(480), true);
});

test("右上に、見ている位置の日付を出す", () => {
	assert.equal(dateLabel(jst(12, 15, 12)), "12/15(火)");
	assert.equal(dateLabel(jst(12, 16, 0)), "12/16(水)");
	const base = { events, status: "ok" as const, nowMs: jst(12, 15, 12), fontFile: undefined };
	assert.ok(timelineSvg({ ...base, offsetMin: 0 }).includes("12/15(火)"));
	assert.ok(timelineSvg({ ...base, offsetMin: 720 }).includes("12/16(水)"));
});

test("短い予定も最小幅で描き、重なりの段は最小幅で数える", () => {
	const short = (start: number, minutes: number, title: string) => ({ id: title, title, startMs: jst(12, 15, 12, start), endMs: jst(12, 15, 12, start + minutes), allDay: false });
	const base = { status: "ok" as const, nowMs: jst(12, 15, 12), offsetMin: 0, fontFile: undefined };
	const one = timelineSvg({ ...base, events: [short(10, 2, "短い")] });
	// 2分の予定は 2.2px ではなく、最小幅 16px の矩形になる。
	assert.ok(/<rect x="[\d.]+" y="34\.0" width="16\.0"/.test(one));
	// 5分あけた2つの短い予定は、最小幅で重なるので2段になる（段の高さ 16）。
	const two = timelineSvg({ ...base, events: [short(10, 2, "あ"), short(15, 2, "い")] });
	assert.ok(two.includes('y="50.0"'));
	// 20分あけたら重ならず、1段のまま。
	const apart = timelineSvg({ ...base, events: [short(10, 2, "あ"), short(30, 2, "い")] });
	assert.ok(!apart.includes('y="50.0"'));
});

test("中央の予定の名前と時刻を下の帯に出す。中央にかかる予定を優先し、無ければ一番近い予定", () => {
	const mk = (id: string, start: number, end: number, allDay = false) => ({ id, title: id, startMs: jst(12, 15, start), endMs: jst(12, 15, end), allDay });
	const list = [mk("前", 9, 10), mk("中", 11, 13), mk("後", 14, 15), mk("終日", 0, 24, true)];
	assert.equal(focusEvent(list, jst(12, 15, 12))?.id, "中");
	assert.equal(focusEvent(list, jst(12, 15, 13, 40))?.id, "後", "どれにもかからなければ、一番近い時刻つき");
	assert.equal(focusEvent(list, jst(12, 15, 9, 20))?.id, "前");
	assert.equal(focusEvent([mk("終日", 0, 24, true)], jst(12, 15, 12))?.id, "終日");
	assert.equal(focusEvent([], jst(12, 15, 12)), undefined);
	const svg = timelineSvg({ events: [mk("中", 11, 13)], status: "ok", nowMs: jst(12, 15, 12), offsetMin: 0, fontFile: undefined });
	assert.ok(svg.includes(">中<") && svg.includes("11:00–13:00"));
	const allDay = timelineSvg({ events: [mk("終日", 0, 24, true)], status: "ok", nowMs: jst(12, 15, 12), offsetMin: 0, fontFile: undefined });
	assert.ok(allDay.includes("終日</text>"));
});

test("現在モードでは終わった予定にフォーカスしない。進行中、無ければ次に始まる予定", () => {
	const mk = (id: string, start: number, end: number) => ({ id, title: id, startMs: jst(12, 15, start), endMs: jst(12, 15, end), allDay: false });
	const ended = mk("終了", 11, 13);
	const next = mk("次", 14, 15);
	const base = { events: [ended, next], status: "ok" as const, offsetMin: 0 };
	assert.equal(bandFocus({ ...base, nowMs: jst(12, 15, 12, 59) })?.id, "終了", "終了直前はまだ進行中");
	assert.equal(bandFocus({ ...base, nowMs: jst(12, 15, 13) })?.id, "次", "終了直後は次に始まる予定");
	assert.equal(bandFocus({ ...base, nowMs: jst(12, 15, 13), events: [ended] }), undefined, "次が無ければフォーカスしない");
	const svg = timelineSvg({ ...base, nowMs: jst(12, 15, 13), fontFile: undefined });
	assert.ok(svg.includes(">次<") && svg.includes("14:00–15:00"), "帯も次の予定になる");
	assert.equal(bandFocus({ events: [mk("先", 11, 14), mk("後", 12, 15)], status: "ok", nowMs: jst(12, 15, 13), offsetMin: 0 })?.id, "後", "進行中が複数なら既存の優先規則");
	assert.equal(bandFocus({ events: [ended], status: "ok", nowMs: jst(12, 15, 14), offsetMin: -120 })?.id, "終了", "動かしているときは従来どおり");
});

test("現在モードでは、終わった終日予定にもフォーカスしない", () => {
	const pastAllDay = { id: "昨日", title: "昨日", startMs: jst(12, 14, 0), endMs: jst(12, 15, 0), allDay: true };
	assert.equal(bandFocus({ events: [pastAllDay], status: "ok", nowMs: jst(12, 15, 13), offsetMin: 0 }), undefined);
});

test("長い予定名は帯の中で横に流れ、短い名前は止まる。7日先まで動かせる", () => {
	assert.equal(MAX_OFFSET_MIN, 7 * 24 * 60);
	assert.equal(marqueeOffsetPx(0, 123456), 0, "収まる名前は動かない");
	assert.equal(marqueeOffsetPx(100, 0), 0, "始めは止まっている");
	assert.equal(marqueeOffsetPx(100, MARQUEE_PAUSE_MS + 2000), 50, "1秒あたり25px");
	assert.equal(marqueeOffsetPx(100, MARQUEE_PAUSE_MS + 4000 + 500), 100, "終わりで止まる");
	assert.equal(marqueeOffsetPx(100, MARQUEE_PAUSE_MS * 2 + 4000), 0, "頭に戻る");
});

test("帯の予定名は、その予定が帯に出た時刻から頭を止めて流れ始める", () => {
	const events = [{ id: "1@0", title: "四半期の全社振り返りと来期計画の合同ミーティング", startMs: jst(12, 15, 11), endMs: jst(12, 15, 13), allDay: false }];
	const base = { events, status: "ok" as const, nowMs: FIXTURE_NOW_MS, offsetMin: 0, fontFile: undefined };
	assert.equal(bandFocus(base)?.id, "1@0");
	assert.equal(bandFocus({ ...base, offsetMin: 600 }), undefined, "範囲に予定が無ければ帯は出ない");
	assert.equal(bandFocus({ ...base, status: "loading" }), undefined);
	const x = (since: number | undefined): string => /<text x="(-?[\d.]+)" y="\d+" clip-path="url\(#bandClip\)"/.exec(timelineSvg({ ...base, bandSinceMs: since }))?.[1] ?? "";
	assert.equal(x(FIXTURE_NOW_MS), "12.0", "出た瞬間は先頭");
	assert.equal(x(FIXTURE_NOW_MS - 1000), "12.0", "先頭で止まっている間");
	assert.notEqual(x(FIXTURE_NOW_MS - 4000), "12.0", "止まりが終われば流れる");
});

test("回すと前12時間と後7日の端で止まり、端からさらに回しても動かず、逆に回せば戻れる", () => {
	assert.equal(moveOffset(MAX_OFFSET_MIN - 30, 1, 30), MAX_OFFSET_MIN);
	assert.equal(moveOffset(MAX_OFFSET_MIN, 5, 120), MAX_OFFSET_MIN, "端からさらに回しても今に戻らない");
	assert.equal(moveOffset(MAX_OFFSET_MIN - 60, 3, 120), MAX_OFFSET_MIN, "端をまたぐ回転も端で止まる");
	assert.equal(moveOffset(MAX_OFFSET_MIN, -1, 30), MAX_OFFSET_MIN - 30, "逆に回せば戻れる");
	assert.equal(moveOffset(MIN_OFFSET_MIN + 30, -1, 30), MIN_OFFSET_MIN);
	assert.equal(moveOffset(MIN_OFFSET_MIN, -5, 120), MIN_OFFSET_MIN);
	assert.equal(moveOffset(MIN_OFFSET_MIN, 1, 30), MIN_OFFSET_MIN + 30);
});

test("端の位置でも、描画と帯の判定は例外を出さず、端の日付を出す", () => {
	const renderer = new TimelineRenderer();
	for (const offsetMin of [MIN_OFFSET_MIN, MAX_OFFSET_MIN]) {
		const view = { events, status: "ok" as const, nowMs: FIXTURE_NOW_MS, offsetMin, fontFile: undefined };
		assert.deepEqual(pngSize(renderer.png(view)), { width: TIMELINE_WIDTH, height: TIMELINE_HEIGHT });
		bandFocus(view);
		assert.ok(timelineSvg(view).includes(dateLabel(FIXTURE_NOW_MS + offsetMin * 60000)));
	}
});

// resvg は、画面の左外へ大きくはみ出した矩形と、右端にかかる clip-path つきの文字が同じグループにあると、
// Rust の panic から abort してプロセスごと落ちる。落ちると例外では捕まえられないので、別プロセスで描いて終了状態を見る。
test("画面の外へ大きくはみ出す予定と、右端にかかる短い予定があっても、resvg が落ちない", async () => {
	const dir = await mkdtemp(join(tmpdir(), "hey-edge-"));
	try {
		const fonts = new FontManager({ cacheDir: dir, log: noop });
		await fonts.ensure(STATIC_TEXT + "ニコニ長い");
		const hour = 60 * 60000;
		const mk = (id: number, title: string, startMs: number, endMs: number): CalEvent => ({ id: `${id}@${startMs}`, title, startMs, endMs, allDay: false });
		const cursorMs = FIXTURE_NOW_MS + 3 * 24 * hour;
		const crafted = [
			mk(1, "長い", FIXTURE_NOW_MS, FIXTURE_NOW_MS + 6 * 24 * hour),
			mk(2, "ニコニ", cursorMs + 130 * 60000, cursorMs + 160 * 60000),
		];
		const offsets = [3 * 24 * 60, ...Array.from({ length: 24 }, (_, i) => MIN_OFFSET_MIN + i * 30 * 30)];
		const svgs = offsets.map((offsetMin) => timelineSvg({ events: crafted, status: "ok", nowMs: FIXTURE_NOW_MS, offsetMin, fontFile: fonts.path }));
		const input = join(dir, "svgs.json");
		await writeFile(input, JSON.stringify({ svgs, font: fonts.path }));
		const script = `const { Resvg } = require(process.argv[1]); const { svgs, font } = JSON.parse(require("fs").readFileSync(process.argv[2], "utf8"));
for (const svg of svgs) new Resvg(svg, { fitTo: { mode: "width", value: 200 }, font: { fontFiles: [font], loadSystemFonts: false, defaultFontFamily: "Arial Unicode MS" }, textRendering: 1 }).render();`;
		const run = spawnSync(process.execPath, ["-e", script, createRequire(import.meta.url).resolve("@resvg/resvg-js"), input], { encoding: "utf8" });
		assert.equal(run.status, 0, `signal=${run.signal} ${run.stderr.slice(0, 300)}`);
		await fonts.dispose();
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});
