import { deflateSync } from "node:zlib";

import { Resvg } from "@resvg/resvg-js";

import { FAMILY } from "../calendar/font";
import type { CalEvent } from "../calendar/hey";
import type { CalendarStatus } from "../calendar/store";
import { MINUTE_MS, clockLabel, dateLabel } from "../calendar/time";
import { colorFor, fitText, textWidthEm, xml } from "./text";

export const TIMELINE_WIDTH = 200;
export const TIMELINE_HEIGHT = 100;
export const WINDOW_MINUTES = 180;
// 1目盛りの移動量（分）。速く回すほど大きくする。
export function tickMinutes(sinceLastRotateMs: number): number {
	return sinceLastRotateMs < 80 ? 120 : sinceLastRotateMs < 180 ? 60 : 30;
}
export const MIN_OFFSET_MIN = -12 * 60;
export const MAX_OFFSET_MIN = 7 * 24 * 60;
// 回して動かした先を、前12時間〜後7日の端で止める。端からさらに回しても動かず、逆に回せば戻れる。
export function moveOffset(offsetMin: number, ticks: number, stepMin: number): number {
	return Math.min(MAX_OFFSET_MIN, Math.max(MIN_OFFSET_MIN, offsetMin + ticks * stepMin));
}
// 見ている時刻の線。左に寄せて、先（右）を広く見せる。約-36分〜+144分。
export const NOW_X = 40;
const PULSE_PERIOD_MS = 3000;

// 下の帯で、長い予定名を横に流す。始めと終わりに止まって、終わったら頭に戻る。
const BAND_TITLE_SIZE = 18;
const BAND_TEXT_X = 12;
const BAND_TEXT_WIDTH = 184;
export const MARQUEE_PX_PER_SEC = 25;
export const MARQUEE_PAUSE_MS = 1500;

export function marqueeOffsetPx(overflowPx: number, elapsedMs: number): number {
	if (overflowPx <= 0) {
		return 0;
	}
	const scrollMs = (overflowPx / MARQUEE_PX_PER_SEC) * 1000;
	const t = elapsedMs % (MARQUEE_PAUSE_MS * 2 + scrollMs);
	if (t < MARQUEE_PAUSE_MS) {
		return 0;
	}
	return t < MARQUEE_PAUSE_MS + scrollMs ? ((t - MARQUEE_PAUSE_MS) / 1000) * MARQUEE_PX_PER_SEC : overflowPx;
}

const PX_PER_MIN = TIMELINE_WIDTH / WINDOW_MINUTES;
const BLOCK_TOP = 34;
const BLOCK_HEIGHT = 32;
// 短い予定でも、この幅（px）以上で描く。重なりの段の計算も、この幅で行う。
export const MIN_BLOCK_PX = 16;
const MIN_BLOCK_MS = (MIN_BLOCK_PX / PX_PER_MIN) * MINUTE_MS;
const BAND_TOP = 70;
const MAX_LANES = 3;
// 予定の矩形は、画面の外この幅（px）までに切る。見えている端は 0 より内側なので、幅は角丸の直径（10）以上に残り、見た目は変わらない。
// 数日にまたがる予定を、画面の何百px も左外へ描くと、右端にかかる clip-path つきの文字と同じグループで
// resvg が panic して abort し、プラグインのプロセスごと落ちる。
const EDGE_MARGIN_PX = 12;

const round1 = (value: number): number => Number(value.toFixed(1));

export type TimelineView = {
	events: readonly CalEvent[];
	status: CalendarStatus;
	nowMs: number;
	offsetMin: number;
	fontFile: string | undefined;
	// 下の帯に今の予定が出始めた時刻。予定名を流す起点。無いときは時計の0から数える。
	bandSinceMs?: number;
};

// 下の帯に出す予定。出さないとき（読み込み中、取得失敗、予定なし）は undefined。
export function bandFocus(view: Pick<TimelineView, "events" | "status" | "nowMs" | "offsetMin">): CalEvent | undefined {
	if (view.status === "loading" || view.status === "error") {
		return undefined;
	}
	const cursorMs = view.nowMs + view.offsetMin * MINUTE_MS;
	const viewStartMs = cursorMs - (NOW_X / PX_PER_MIN) * MINUTE_MS;
	const viewEndMs = viewStartMs + WINDOW_MINUTES * MINUTE_MS;
	return focusEvent(focusableEvents(view.events, view.nowMs, view.offsetMin, viewStartMs, viewEndMs), cursorMs);
}

// 現在モードでは終わった予定を外す。ダイヤルで動かしているときは見えている範囲のまま。
function focusableEvents(events: readonly CalEvent[], nowMs: number, offsetMin: number, viewStartMs: number, viewEndMs: number): CalEvent[] {
	return events.filter(
		(event) =>
			event.endMs > viewStartMs &&
			event.startMs < viewEndMs &&
			(offsetMin !== 0 || event.endMs > nowMs),
	);
}

type Placed = { event: CalEvent; lane: number };

function placeLanes(events: readonly CalEvent[]): { placed: Placed[]; lanes: number } {
	const laneEnds: number[] = [];
	const placed: Placed[] = [];
	for (const event of events) {
		let lane = laneEnds.findIndex((end) => end <= event.startMs);
		if (lane === -1) {
			lane = laneEnds.length < MAX_LANES ? laneEnds.length : MAX_LANES - 1;
		}
		laneEnds[lane] = Math.max(laneEnds[lane] ?? 0, Math.max(event.endMs, event.startMs + MIN_BLOCK_MS));
		placed.push({ event, lane });
	}
	return { placed, lanes: Math.max(1, laneEnds.length) };
}

// 中央の線（見ている時刻）にかかる予定を優先し、無ければ一番近い予定。時刻つきを優先し、無ければ終日。
export function focusEvent(events: readonly CalEvent[], cursorMs: number): CalEvent | undefined {
	const pick = (list: readonly CalEvent[]): CalEvent | undefined => {
		const covering = list.filter((event) => event.startMs <= cursorMs && cursorMs < event.endMs);
		if (covering.length > 0) {
			return covering.reduce((best, event) => (event.startMs > best.startMs ? event : best));
		}
		const distance = (event: CalEvent): number => (cursorMs < event.startMs ? event.startMs - cursorMs : cursorMs - event.endMs);
		return list.reduce<CalEvent | undefined>((best, event) => (best === undefined || distance(event) < distance(best) ? event : best), undefined);
	};
	return pick(events.filter((event) => !event.allDay)) ?? pick(events.filter((event) => event.allDay && event.startMs <= cursorMs && cursorMs < event.endMs));
}

function centered(lines: readonly string[]): string {
	return lines
		.map((line, index) => `<text x="100" y="${(48 + index * 16).toFixed(0)}" text-anchor="middle" font-family="${FAMILY}" font-size="${index === 0 ? 14 : 10}" fill="#a3a3ad">${xml(line)}</text>`)
		.join("");
}

export function pulseOpacity(nowMs: number): number {
	return 0.4 + 0.6 * (0.5 + 0.5 * Math.sin((2 * Math.PI * nowMs) / PULSE_PERIOD_MS));
}

export function timelineSvg(view: TimelineView, options: { pulse?: boolean } = {}): string {
	const cursorMs = view.nowMs + view.offsetMin * MINUTE_MS;
	const viewStartMs = cursorMs - (NOW_X / PX_PER_MIN) * MINUTE_MS;
	const viewEndMs = viewStartMs + WINDOW_MINUTES * MINUTE_MS;
	const xOf = (ms: number): number => NOW_X + ((ms - cursorMs) / MINUTE_MS) * PX_PER_MIN;

	// 30分ごとの目盛り。日本は固定で +9時間なので、正時は UTC の30分刻みと同じ位置になる。
	const marks: string[] = [];
	for (let ms = Math.ceil(viewStartMs / (30 * MINUTE_MS)) * 30 * MINUTE_MS; ms <= viewEndMs; ms += 30 * MINUTE_MS) {
		const x = xOf(ms);
		const hour = new Date(ms).getUTCMinutes() === 0;
		marks.push(`<line x1="${x.toFixed(1)}" y1="4" x2="${x.toFixed(1)}" y2="${hour ? 18 : 12}" stroke="#5d5d66" stroke-width="1"/>`);
		if (hour) {
			marks.push(`<text x="${x.toFixed(1)}" y="30" text-anchor="middle" font-family="${FAMILY}" font-size="9" fill="#a3a3ad">${clockLabel(ms)}</text>`);
		}
	}

	const visible = view.events.filter((event) => event.endMs > viewStartMs && event.startMs < viewEndMs);
	const timed = visible.filter((event) => !event.allDay);
	const allDay = visible.filter((event) => event.allDay);
	const { placed, lanes } = placeLanes(timed);
	const laneHeight = BLOCK_HEIGHT / lanes;
	const fontSize = lanes === 1 ? 11 : lanes === 2 ? 9 : 8;
	const focus = focusEvent(focusableEvents(view.events, view.nowMs, view.offsetMin, viewStartMs, viewEndMs), cursorMs);

	const clips: string[] = [];
	const blocks = placed
		.map(({ event, lane }, index) => {
			const startX = xOf(event.startMs);
			const fullWidth = Math.max(MIN_BLOCK_PX, ((event.endMs - event.startMs) / MINUTE_MS) * PX_PER_MIN);
			// 切る前の出力と同じ位置に右端が来るよう、0.1px に丸めた値のまま切る。
			const x = Math.max(-EDGE_MARGIN_PX, round1(startX));
			const width = Math.min(TIMELINE_WIDTH + EDGE_MARGIN_PX, round1(startX) + round1(fullWidth)) - x;
			const y = BLOCK_TOP + lane * laneHeight;
			const height = laneHeight - (lanes > 1 ? 2 : 0);
			clips.push(`<clipPath id="b${index}"><rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${width.toFixed(1)}" height="${height.toFixed(1)}"/></clipPath>`);
			// 文字は予定の始まりから置く（左へはみ出した分は、画面の外へ流れていく）。画面の外に出きった文字は描かない。
			const label = fitText(event.title, fullWidth - 4, fontSize, fontSize);
			const textX = startX + 3;
			const textVisible = label.text !== "" && textX + textWidthEm(label.text) * fontSize > 0;
			const text = textVisible ? `<text x="${textX.toFixed(1)}" y="${(y + height / 2 + fontSize * 0.35).toFixed(1)}" clip-path="url(#b${index})" font-family="${FAMILY}" font-size="${fontSize}" fill="#17171b">${xml(label.text)}</text>` : "";
			return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${width.toFixed(1)}" height="${height.toFixed(1)}" rx="5" fill="${colorFor(event.title)}"${event === focus ? ' stroke="#ffffff" stroke-width="1.5"' : ""}/>${text}`;
		})
		.join("");

	// 終日の予定は、ブロックの下の細い線にする。名前は下の帯に出る（中央にかかるとき）。
	const allDayBars = allDay
		.slice(0, 2)
		.map((event, index) => {
			const x = Math.max(0, xOf(event.startMs));
			const right = Math.min(TIMELINE_WIDTH, xOf(event.endMs));
			return `<rect x="${x.toFixed(1)}" y="${BLOCK_TOP + BLOCK_HEIGHT + 2 + index * 3}" width="${Math.max(2, right - x).toFixed(1)}" height="2" rx="1" fill="${colorFor(event.title)}" opacity="0.9"/>`;
		})
		.join("");

	// 下の帯: 中央の予定の名前と時刻。
	let band = "";
	if (focus !== undefined && view.status !== "loading" && view.status !== "error") {
		const overflow = textWidthEm(focus.title) * BAND_TITLE_SIZE - BAND_TEXT_WIDTH;
		const titleX = BAND_TEXT_X - marqueeOffsetPx(overflow > 0 ? overflow + 8 : 0, Math.max(0, view.nowMs - (view.bandSinceMs ?? 0)));
		const time = focus.allDay ? "終日" : `${clockLabel(focus.startMs)}–${clockLabel(focus.endMs)}`;
		band = `<rect x="0" y="${BAND_TOP}" width="${TIMELINE_WIDTH}" height="${TIMELINE_HEIGHT - BAND_TOP}" fill="#26262c"/><rect x="0" y="${BAND_TOP}" width="5" height="${TIMELINE_HEIGHT - BAND_TOP}" fill="${colorFor(focus.title)}"/><text x="${titleX.toFixed(1)}" y="${BAND_TOP + 17}" clip-path="url(#bandClip)" font-family="${FAMILY}" font-size="${BAND_TITLE_SIZE}" font-weight="bold" fill="#f2f2f4">${xml(focus.title)}</text><text x="12" y="${BAND_TOP + 29}" font-family="${FAMILY}" font-size="13" fill="#a3a3ad">${time}</text>`;
	}

	let overlay = "";
	if (view.status === "loading") {
		overlay = centered(["読み込み中"]);
	} else if (view.status === "error") {
		overlay = centered(["取得失敗"]);
	} else if (visible.length === 0) {
		overlay = centered(["予定なし"]);
	}
	const stale = view.status === "stale" ? `<text x="6" y="14" font-family="${FAMILY}" font-size="9" font-weight="bold" fill="#f0a53a">! 古い</text>` : "";
	// 見ている位置の日付。右上の目盛りに重なるので、背景色の板を敷く。
	const dateText = `<rect x="116" y="0" width="84" height="21" fill="#1b1b1f"/><text x="197" y="16" text-anchor="end" font-family="${FAMILY}" font-size="16" font-weight="bold" fill="#e8e8ec">${dateLabel(cursorMs)}</text>`;

	return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${TIMELINE_WIDTH}" height="${TIMELINE_HEIGHT}" viewBox="0 0 ${TIMELINE_WIDTH} ${TIMELINE_HEIGHT}">
  <rect width="${TIMELINE_WIDTH}" height="${TIMELINE_HEIGHT}" fill="#1b1b1f"/>
  <g clip-path="url(#strip)">
    ${marks.join("")}
    ${blocks}
    ${allDayBars}
  </g>
  ${options.pulse === false ? "" : `<rect x="${NOW_X - 1}" y="8" width="2" height="64" fill="#ff5a4d" opacity="${pulseOpacity(view.nowMs).toFixed(3)}"/>`}
  ${band}${overlay}${stale}${dateText}
  <defs>
    <clipPath id="bandClip"><rect x="${BAND_TEXT_X}" y="${BAND_TOP}" width="${BAND_TEXT_WIDTH}" height="${TIMELINE_HEIGHT - BAND_TOP}"/></clipPath>
    <clipPath id="strip"><rect width="${TIMELINE_WIDTH}" height="${TIMELINE_HEIGHT}"/></clipPath>
    ${clips.join("")}
  </defs>
</svg>`;
}

const STRIDE = TIMELINE_WIDTH * 4;
const SCANLINE_STRIDE = STRIDE + 1;
const PULSE_RGB = [255, 90, 77] as const;
const PULSE_NORMALIZED = PULSE_RGB.map((c) => Math.fround(c / 255));
const PULSE_X = NOW_X - 1;
const PULSE_Y = 8;
const PULSE_HEIGHT = 64;
const PULSE_WIDTH = 2;
const U8_TO_F32 = Math.fround(1 / 255);

function roundToEven(value: number): number {
	const floor = Math.floor(value);
	const fraction = value - floor;
	if (fraction < 0.5) {
		return floor;
	}
	if (fraction > 0.5) {
		return floor + 1;
	}
	return floor % 2 === 0 ? floor : floor + 1;
}

// resvg (tiny-skia) は、色を 0..1 の f32 にしてから source-over し、255 倍して
// 最近接偶数へ丸める。画素単位の実装と一致させるため、同じ順序で計算する。
function blendChannel(dst: number, src: number, inverse: number): number {
	const d = Math.fround(dst * U8_TO_F32);
	const out = Math.fround(Math.fround(d * inverse) + src);
	return roundToEven(Math.fround(out * 255));
}

function applyPulse(raw: Buffer, opacity: number, bottom: number): void {
	if (opacity <= 0) {
		return;
	}
	const alpha = Math.fround(opacity);
	const inverse = Math.fround(1 - alpha);
	const source = PULSE_NORMALIZED.map((c) => Math.fround(c * alpha));
	for (let y = PULSE_Y; y < Math.min(bottom, PULSE_Y + PULSE_HEIGHT); y += 1) {
		const row = y * SCANLINE_STRIDE + 1;
		for (let x = PULSE_X; x < PULSE_X + PULSE_WIDTH; x += 1) {
			const offset = row + x * 4;
			for (let channel = 0; channel < 3; channel += 1) {
				raw[offset + channel] = blendChannel(raw[offset + channel]!, source[channel]!, inverse);
			}
		}
	}
}

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
	let c = n;
	for (let k = 0; k < 8; k += 1) {
		c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
	}
	CRC_TABLE[n] = c >>> 0;
}

function crc32(bytes: Buffer): number {
	let crc = 0xffffffff;
	for (let i = 0; i < bytes.length; i += 1) {
		crc = CRC_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
	}
	return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
	const head = Buffer.alloc(8);
	head.writeUInt32BE(data.length, 0);
	head.write(type, 4, "ascii");
	const crc = Buffer.alloc(4);
	crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
	return Buffer.concat([head, data, crc]);
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_IHDR = (() => {
	const ihdr = Buffer.alloc(13);
	ihdr.writeUInt32BE(TIMELINE_WIDTH, 0);
	ihdr.writeUInt32BE(TIMELINE_HEIGHT, 4);
	ihdr[8] = 8;
	ihdr[9] = 6;
	return pngChunk("IHDR", ihdr);
})();
const PNG_IEND = pngChunk("IEND", Buffer.alloc(0));

// フィルタなしの走査線（各行の先頭に 0）を PNG にする。
function encodePng(raw: Buffer): Buffer {
	const idat = deflateSync(raw, { level: 1 });
	return Buffer.concat([PNG_SIGNATURE, PNG_IHDR, pngChunk("IDAT", idat), PNG_IEND]);
}

type CachedBase = {
	svg: string;
	fontFile: string | undefined;
	raw: Buffer;
};

// 変わらない部分（枠、予定、文字）は描き直さず、毎フレーム変わる赤線だけを画素に足す。
export class TimelineRenderer {
	private cache: CachedBase | undefined;
	private readonly raw = Buffer.alloc(SCANLINE_STRIDE * TIMELINE_HEIGHT);
	baseRenders = 0;

	png(view: TimelineView): string {
		const svg = timelineSvg(view, { pulse: false });
		let cached = this.cache;
		if (cached === undefined || cached.svg !== svg || cached.fontFile !== view.fontFile) {
			const pixels = new Resvg(svg, {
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
			const raw = Buffer.alloc(SCANLINE_STRIDE * TIMELINE_HEIGHT);
			for (let y = 0; y < TIMELINE_HEIGHT; y += 1) {
				raw[y * SCANLINE_STRIDE] = 0;
				pixels.copy(raw, y * SCANLINE_STRIDE + 1, y * STRIDE, (y + 1) * STRIDE);
			}
			cached = { svg, fontFile: view.fontFile, raw };
			this.cache = cached;
			this.baseRenders += 1;
		}
		cached.raw.copy(this.raw);
		const bottom = bandFocus(view) === undefined ? TIMELINE_HEIGHT : BAND_TOP;
		applyPulse(this.raw, Number(pulseOpacity(view.nowMs).toFixed(3)), bottom);
		return `data:image/png;base64,${encodePng(this.raw).toString("base64")}`;
	}
}

const defaultRenderer = new TimelineRenderer();

export function timelinePng(view: TimelineView): string {
	return defaultRenderer.png(view);
}
