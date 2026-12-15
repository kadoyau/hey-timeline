export const FPS_CHOICES = [5, 10, 15, 30] as const;

export type ProbeSettings = {
	fps?: string;
};

// URL は秘密の値。ログにも他のどこにも出さない。
export type GlobalSettings = {
	icsUrl?: string;
	intervalMin?: string;
};

export function parseFps(value: unknown): number {
	const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
	return (FPS_CHOICES as readonly number[]).includes(parsed) ? parsed : 10;
}
