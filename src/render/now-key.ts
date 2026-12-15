import type { CalEvent } from "../calendar/ics";
import type { CalendarStatus } from "../calendar/store";
import { MINUTE_MS, clockLabel } from "../calendar/time";
import { colorFor, fitText, xml } from "./text";

export type KeyView = {
	events: readonly CalEvent[];
	status: CalendarStatus;
	nowMs: number;
};

export type KeyLabel = { title: string; detail: string };

function duration(minutes: number): string {
	return minutes >= 60 ? `${Math.floor(minutes / 60)}時間${minutes % 60 === 0 ? "" : `${minutes % 60}分`}` : `${minutes}分`;
}

// 今の予定を優先し、無ければ次の予定、無ければ「予定なし」。終日の予定は文字には出さない。
export function keyLabel(view: KeyView): KeyLabel {
	if (view.status === "unset") {
		return { title: "URL未設定", detail: "設定欄に貼る" };
	}
	if (view.status === "loading") {
		return { title: "読み込み中", detail: "" };
	}
	if (view.status === "error") {
		return { title: "取得失敗", detail: "" };
	}
	const timed = view.events.filter((event) => !event.allDay && event.endMs > view.nowMs);
	const current = timed.find((event) => event.startMs <= view.nowMs);
	if (current !== undefined) {
		return { title: current.title, detail: `あと${duration(Math.ceil((current.endMs - view.nowMs) / MINUTE_MS))}` };
	}
	const next = timed[0];
	if (next !== undefined) {
		const until = Math.ceil((next.startMs - view.nowMs) / MINUTE_MS);
		return { title: next.title, detail: until < 60 ? `あと${until}分で開始` : `${clockLabel(next.startMs)} から` };
	}
	return { title: "予定なし", detail: "" };
}

const BAND_WIDTH_MIN = 150;
const BAND_NOW_X = 36;
const BAND_PX_PER_MIN = 128 / BAND_WIDTH_MIN;

export function nowKeySvg(view: KeyView): string {
	const label = keyLabel(view);
	const pulse = 0.45 + 0.55 * Math.abs(Math.sin(view.nowMs / 280));
	const bandX = (ms: number): number => 8 + BAND_NOW_X + ((ms - view.nowMs) / MINUTE_MS) * BAND_PX_PER_MIN;
	const blocks = view.events
		.filter((event) => !event.allDay && event.endMs > view.nowMs - 60 * MINUTE_MS && event.startMs < view.nowMs + 120 * MINUTE_MS)
		.map((event) => {
			const x = bandX(event.startMs);
			const width = Math.max(4, ((event.endMs - event.startMs) / MINUTE_MS) * BAND_PX_PER_MIN);
			return `<rect x="${x.toFixed(1)}" y="32" width="${width.toFixed(1)}" height="40" rx="6" fill="${colorFor(event.title)}"/>`;
		})
		.join("");
	const title = fitText(label.title, 128, 24, 13);
	const detail = fitText(label.detail, 128, 18, 12);
	const stale = view.status === "stale" ? `<circle cx="126" cy="16" r="9" fill="#d9822b"/><text x="126" y="21" text-anchor="middle" font-family="sans-serif" font-size="14" font-weight="bold" fill="#fff">!</text>` : "";
	return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">
  <rect width="144" height="144" rx="16" fill="#f3eee6"/>
  <text x="72" y="21" text-anchor="middle" font-family="sans-serif" font-size="18" fill="#6f675f">${clockLabel(view.nowMs)}</text>
  <g clip-path="url(#frame)">
    ${blocks}
    <rect x="${8 + BAND_NOW_X - 1}" y="28" width="3" height="48" fill="#c23b2e" opacity="${pulse.toFixed(3)}"/>
  </g>
  <text x="72" y="104" text-anchor="middle" font-family="sans-serif" font-size="${title.size.toFixed(1)}" font-weight="bold" fill="#2a2420">${xml(title.text)}</text>
  <text x="72" y="132" text-anchor="middle" font-family="sans-serif" font-size="${detail.size.toFixed(1)}" fill="#6f675f">${xml(detail.text)}</text>
  ${stale}
  <defs>
    <clipPath id="frame"><rect x="8" y="28" width="128" height="48" rx="8"/></clipPath>
  </defs>
</svg>`;
}
