import { currentEvent } from "./timeline";

const STARTED_MS = performance.now();

function slide(nowMs: number): number {
	const span = 96;
	const travel = (nowMs / 1400) % span;
	return travel - span;
}

export function nowKeySvg(nowMs: number, _fps: number): string {
	// ダミー予定の「いま」は 0 分。起動からの経過で進める。
	const minute = (nowMs - STARTED_MS) / 60000;
	const current = currentEvent(minute);
	const title = current?.event.title ?? "予定なし";
	const date = new Date();
	const clock = `${date.getHours()}:${date.getMinutes().toString().padStart(2, "0")}`;
	const remain = current === undefined ? "" : `あと${current.remainingMin}分`;
	const x = slide(nowMs);
	const pulse = 0.45 + 0.55 * Math.abs(Math.sin(nowMs / 280));
	return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">
  <rect width="144" height="144" rx="16" fill="#f3eee6"/>
  <text x="72" y="21" text-anchor="middle" font-family="sans-serif" font-size="18" fill="#6f675f">${clock}</text>
  <g clip-path="url(#frame)">
    <g transform="translate(${x.toFixed(1)} 0)">
      <rect x="8" y="32" width="40" height="40" rx="8" fill="#d7c4a3"/>
      <rect x="54" y="32" width="52" height="40" rx="8" fill="#e07a5f"/>
      <rect x="112" y="32" width="36" height="40" rx="8" fill="#7ea8c4"/>
      <rect x="154" y="32" width="40" height="40" rx="8" fill="#d7c4a3"/>
      <rect x="200" y="32" width="52" height="40" rx="8" fill="#e07a5f"/>
    </g>
    <rect x="70" y="28" width="3" height="48" fill="#c23b2e" opacity="${pulse.toFixed(3)}"/>
  </g>
  <text x="72" y="104" text-anchor="middle" font-family="sans-serif" font-size="24" font-weight="bold" fill="#2a2420">${title}</text>
  <text x="72" y="132" text-anchor="middle" font-family="sans-serif" font-size="18" fill="#6f675f">${remain}</text>
  <defs>
    <clipPath id="frame"><rect x="8" y="28" width="128" height="48" rx="8"/></clipPath>
  </defs>
</svg>`;
}
