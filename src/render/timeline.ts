import { fileURLToPath } from "node:url";

import { Resvg } from "@resvg/resvg-js";

export const TIMELINE_WIDTH = 200;
export const TIMELINE_HEIGHT = 100;
export const WINDOW_MINUTES = 180;
export const MINUTES_PER_TICK = 15;
export const NOW_X = 64;
export const TIMELINE_FONT = process.env.HEY_TIMELINE_FONT ?? fileURLToPath(new URL("./timeline-font.ttf", import.meta.url));

const PX_PER_MIN = TIMELINE_WIDTH / WINDOW_MINUTES;

export type DummyEvent = {
	title: string;
	startMin: number;
	endMin: number;
	fill: string;
};

export const DUMMY_EVENTS: readonly DummyEvent[] = [
	{ title: "移動", startMin: -50, endMin: -20, fill: "#d7c4a3" },
	{ title: "集中", startMin: -5, endMin: 35, fill: "#e07a5f" },
	{ title: "打合せ", startMin: 50, endMin: 80, fill: "#7ea8c4" },
	{ title: "昼", startMin: 100, endMin: 130, fill: "#e2b656" },
	{ title: "読書", startMin: 160, endMin: 210, fill: "#8eaa8b" },
];

function xml(text: string): string {
	return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function clockLabel(minute: number): string {
	const day = 24 * 60;
	const clock = (((12 * 60 + minute) % day) + day) % day;
	const hour = Math.floor(clock / 60);
	const min = clock % 60;
	return `${hour}:${min.toString().padStart(2, "0")}`;
}

export function timelineSvg(offsetMin: number, nowMs: number, fps: number): string {
	const pulse = 0.4 + 0.6 * Math.abs(Math.sin(nowMs / 280));
	const viewStart = offsetMin - NOW_X / PX_PER_MIN;
	const viewEnd = viewStart + WINDOW_MINUTES;
	const firstMark = Math.floor(viewStart / 30) * 30;
	const marks: string[] = [];
	for (let minute = firstMark; minute <= viewEnd; minute += 30) {
		const x = NOW_X + (minute - offsetMin) * PX_PER_MIN;
		const hour = minute % 60 === 0;
		marks.push(
			`<line x1="${x.toFixed(1)}" y1="4" x2="${x.toFixed(1)}" y2="${hour ? 18 : 12}" stroke="#b7aea3" stroke-width="1"/>`,
		);
		if (hour) {
			marks.push(
				`<text x="${x.toFixed(1)}" y="30" text-anchor="middle" font-family="Arial Unicode MS" font-size="9" fill="#6f675f">${clockLabel(minute)}</text>`,
			);
		}
	}

	const blocks = DUMMY_EVENTS.map((event) => {
		const x = NOW_X + (event.startMin - offsetMin) * PX_PER_MIN;
		const width = Math.max(8, (event.endMin - event.startMin) * PX_PER_MIN);
		const title = width >= 28 ? `<text x="${(x + 4).toFixed(1)}" y="68" font-family="Arial Unicode MS" font-size="12" fill="#2a2420">${xml(event.title)}</text>` : "";
		return `<rect x="${x.toFixed(1)}" y="38" width="${width.toFixed(1)}" height="48" rx="7" fill="${event.fill}"/>${title}`;
	}).join("");

	const offsetLabel = `${offsetMin > 0 ? "+" : ""}${offsetMin}分`;
	return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${TIMELINE_WIDTH}" height="${TIMELINE_HEIGHT}" viewBox="0 0 ${TIMELINE_WIDTH} ${TIMELINE_HEIGHT}">
  <rect width="${TIMELINE_WIDTH}" height="${TIMELINE_HEIGHT}" fill="#f4efe6"/>
  <g clip-path="url(#strip)">
    ${marks.join("")}
    ${blocks}
    <rect x="${NOW_X - 1}" y="8" width="2" height="84" fill="#c23b2e" opacity="${pulse.toFixed(3)}"/>
  </g>
  <text x="192" y="14" text-anchor="end" font-family="Arial Unicode MS" font-size="9" fill="#6f675f">${fps}fps ${xml(offsetLabel)}</text>
  <defs>
    <clipPath id="strip"><rect width="${TIMELINE_WIDTH}" height="${TIMELINE_HEIGHT}"/></clipPath>
  </defs>
</svg>`;
}

export function timelinePng(offsetMin: number, nowMs: number, fps: number): string {
	const svg = timelineSvg(offsetMin, nowMs, fps);
	const png = new Resvg(svg, {
		fitTo: { mode: "width", value: TIMELINE_WIDTH },
		font: {
			fontFiles: [TIMELINE_FONT],
			loadSystemFonts: false,
			defaultFontFamily: "Arial Unicode MS",
		},
		textRendering: 1,
	})
		.render()
		.asPng();
	return `data:image/png;base64,${png.toString("base64")}`;
}

export function currentEvent(minute: number): { event: DummyEvent; remainingMin: number } | undefined {
	const event = DUMMY_EVENTS.find((item) => item.startMin <= minute && minute < item.endMin);
	return event === undefined ? undefined : { event, remainingMin: Math.ceil(event.endMin - minute) };
}

export { clockLabel };
