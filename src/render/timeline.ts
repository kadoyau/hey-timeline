import { Resvg } from "@resvg/resvg-js";

import { FAMILY } from "../calendar/font";
import type { CalEvent } from "../calendar/hey";
import type { CalendarStatus } from "../calendar/store";
import { MINUTE_MS, clockLabel, dateLabel } from "../calendar/time";
import { colorFor, fitText, xml } from "./text";

export const TIMELINE_WIDTH = 200;
export const TIMELINE_HEIGHT = 100;
export const WINDOW_MINUTES = 180;
// 1目盛りの移動量（分）。速く回すほど大きくする。
export function tickMinutes(sinceLastRotateMs: number): number {
	return sinceLastRotateMs < 80 ? 120 : sinceLastRotateMs < 180 ? 60 : 30;
}
export const MIN_OFFSET_MIN = -12 * 60;
export const MAX_OFFSET_MIN = 24 * 60;
// 見ている時刻の線。左に寄せて、先（右）を広く見せる。約-36分〜+144分。
export const NOW_X = 40;

const PX_PER_MIN = TIMELINE_WIDTH / WINDOW_MINUTES;
const BLOCK_TOP = 38;
const BLOCK_HEIGHT = 46;
const MAX_LANES = 3;

export type TimelineView = {
	events: readonly CalEvent[];
	status: CalendarStatus;
	nowMs: number;
	offsetMin: number;
	fontFile: string | undefined;
};

type Placed = { event: CalEvent; lane: number };

function placeLanes(events: readonly CalEvent[]): { placed: Placed[]; lanes: number } {
	const laneEnds: number[] = [];
	const placed: Placed[] = [];
	for (const event of events) {
		let lane = laneEnds.findIndex((end) => end <= event.startMs);
		if (lane === -1) {
			lane = laneEnds.length < MAX_LANES ? laneEnds.length : MAX_LANES - 1;
		}
		laneEnds[lane] = Math.max(laneEnds[lane] ?? 0, event.endMs);
		placed.push({ event, lane });
	}
	return { placed, lanes: Math.max(1, laneEnds.length) };
}

function centered(lines: readonly string[]): string {
	return lines
		.map((line, index) => `<text x="100" y="${(54 + index * 18).toFixed(0)}" text-anchor="middle" font-family="${FAMILY}" font-size="${index === 0 ? 14 : 10}" fill="#a3a3ad">${xml(line)}</text>`)
		.join("");
}

export function timelineSvg(view: TimelineView): string {
	const cursorMs = view.nowMs + view.offsetMin * MINUTE_MS;
	const viewStartMs = cursorMs - (NOW_X / PX_PER_MIN) * MINUTE_MS;
	const viewEndMs = viewStartMs + WINDOW_MINUTES * MINUTE_MS;
	const xOf = (ms: number): number => NOW_X + ((ms - cursorMs) / MINUTE_MS) * PX_PER_MIN;
	const pulse = 0.4 + 0.6 * Math.abs(Math.sin(view.nowMs / 280));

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
	const fontSize = lanes === 1 ? 12 : lanes === 2 ? 10 : 8;

	const clips: string[] = [];
	const blocks = placed
		.map(({ event, lane }, index) => {
			const x = xOf(event.startMs);
			const width = Math.max(6, ((event.endMs - event.startMs) / MINUTE_MS) * PX_PER_MIN);
			const y = BLOCK_TOP + lane * laneHeight;
			const height = laneHeight - (lanes > 1 ? 2 : 0);
			clips.push(`<clipPath id="b${index}"><rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${width.toFixed(1)}" height="${height.toFixed(1)}"/></clipPath>`);
			const label = width >= 24 ? fitText(event.title, width - 6, fontSize, fontSize) : { text: "", size: fontSize };
			const text = label.text === "" ? "" : `<text x="${(x + 4).toFixed(1)}" y="${(y + height / 2 + fontSize * 0.35).toFixed(1)}" clip-path="url(#b${index})" font-family="${FAMILY}" font-size="${fontSize}" fill="#17171b">${xml(label.text)}</text>`;
			return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${width.toFixed(1)}" height="${height.toFixed(1)}" rx="6" fill="${colorFor(event.title)}"/>${text}`;
		})
		.join("");

	// 終日の予定は、下の細い帯にする。
	const allDayBars = allDay
		.slice(0, 2)
		.map((event, index) => {
			const x = Math.max(0, xOf(event.startMs));
			const right = Math.min(TIMELINE_WIDTH, xOf(event.endMs));
			const y = 88 + index * 6;
			const label = fitText(event.title, Math.max(0, right - x - 6), 5, 5);
			return `<rect x="${x.toFixed(1)}" y="${y}" width="${Math.max(2, right - x).toFixed(1)}" height="5" rx="2" fill="${colorFor(event.title)}" opacity="0.8"/>${right - x > 30 ? `<text x="${(x + 3).toFixed(1)}" y="${y + 4}" font-family="${FAMILY}" font-size="5" fill="#17171b">${xml(label.text)}</text>` : ""}`;
		})
		.join("");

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
	const dateText = `<rect x="136" y="0" width="64" height="17" fill="#1b1b1f"/><text x="196" y="13" text-anchor="end" font-family="${FAMILY}" font-size="10" fill="#d4d4da">${dateLabel(cursorMs)}</text>`;

	return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${TIMELINE_WIDTH}" height="${TIMELINE_HEIGHT}" viewBox="0 0 ${TIMELINE_WIDTH} ${TIMELINE_HEIGHT}">
  <rect width="${TIMELINE_WIDTH}" height="${TIMELINE_HEIGHT}" fill="#1b1b1f"/>
  <g clip-path="url(#strip)">
    ${marks.join("")}
    ${blocks}
    ${allDayBars}
    <rect x="${NOW_X - 1}" y="8" width="2" height="78" fill="#ff5a4d" opacity="${pulse.toFixed(3)}"/>
  </g>
  ${overlay}${stale}${dateText}
  <defs>
    <clipPath id="strip"><rect width="${TIMELINE_WIDTH}" height="${TIMELINE_HEIGHT}"/></clipPath>
    ${clips.join("")}
  </defs>
</svg>`;
}

export function timelinePng(view: TimelineView): string {
	const png = new Resvg(timelineSvg(view), {
		fitTo: { mode: "width", value: TIMELINE_WIDTH },
		font: {
			fontFiles: view.fontFile === undefined ? [] : [view.fontFile],
			loadSystemFonts: false,
			defaultFontFamily: FAMILY,
		},
		textRendering: 1,
	})
		.render()
		.asPng();
	return `data:image/png;base64,${png.toString("base64")}`;
}
