function slide(nowMs: number): number {
	const span = 96;
	const travel = (nowMs / 1400) % span;
	return travel - span;
}

export function nowKeySvg(nowMs: number, fps: number): string {
	const x = slide(nowMs);
	const pulse = 0.45 + 0.55 * Math.abs(Math.sin(nowMs / 280));
	return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">
  <rect width="144" height="144" rx="16" fill="#f3eee6"/>
  <g clip-path="url(#frame)">
    <g transform="translate(${x.toFixed(1)} 0)">
      <rect x="8" y="36" width="40" height="52" rx="8" fill="#d7c4a3"/>
      <rect x="54" y="36" width="52" height="52" rx="8" fill="#e07a5f"/>
      <rect x="112" y="36" width="36" height="52" rx="8" fill="#7ea8c4"/>
      <rect x="154" y="36" width="40" height="52" rx="8" fill="#d7c4a3"/>
      <rect x="200" y="36" width="52" height="52" rx="8" fill="#e07a5f"/>
    </g>
    <rect x="70" y="24" width="3" height="78" fill="#c23b2e" opacity="${pulse.toFixed(3)}"/>
  </g>
  <text x="72" y="128" text-anchor="middle" font-family="sans-serif" font-size="16" fill="#6f675f">${fps}</text>
  <defs>
    <clipPath id="frame"><rect x="8" y="20" width="128" height="88" rx="8"/></clipPath>
  </defs>
</svg>`;
}
