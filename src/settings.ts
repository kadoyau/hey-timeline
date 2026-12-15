export const FPS_CHOICES = [5, 10, 15, 30] as const;

export type ProbeSettings = {
	fps?: string;
};

export type GlobalSettings = {
	intervalMin?: string;
	// 旧版が保存した ICS の URL。値は読まず、あれば消すだけ。
	icsUrl?: string;
};

export function parseFps(value: unknown): number {
	const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
	return (FPS_CHOICES as readonly number[]).includes(parsed) ? parsed : 10;
}
