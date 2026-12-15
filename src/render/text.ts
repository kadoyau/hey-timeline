export function xml(text: string): string {
	return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

// 全角はおよそ 1em、半角はおよそ 0.55em の幅として見積もる。
export function textWidthEm(text: string): number {
	let width = 0;
	for (const char of text) {
		width += char.codePointAt(0)! < 0x250 ? 0.55 : 1;
	}
	return width;
}

export function fitText(text: string, maxPx: number, maxSize: number, minSize: number): { text: string; size: number } {
	const size = Math.max(minSize, Math.min(maxSize, maxPx / Math.max(textWidthEm(text), 0.001)));
	let result = text;
	while (result.length > 1 && textWidthEm(result) * size > maxPx) {
		result = result.slice(0, -1);
		if (textWidthEm(`${result}…`) * size <= maxPx) {
			return { text: `${result}…`, size };
		}
	}
	return { text: result, size };
}

const PALETTE = ["#e3cc9f", "#f28b72", "#8fbbd9", "#efc25f", "#9fc49c"] as const;

export function colorFor(title: string): string {
	let hash = 0;
	for (const char of title) {
		hash = (hash * 31 + char.codePointAt(0)!) >>> 0;
	}
	return PALETTE[hash % PALETTE.length]!;
}

// 描画が固定で使う字。フォントに必ず入れる。
export const STATIC_TEXT = "予定なし 読み込み中 取得失敗 古い あと分時間から月日火水木金土()終日– ! :0123456789+-…";
