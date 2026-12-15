// 表示は常に Asia/Tokyo。日本は夏時間が無いので、固定の +9時間で扱える。
export const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
export const MINUTE_MS = 60 * 1000;
export const DAY_MS = 24 * 60 * MINUTE_MS;

export function jstParts(ms: number): { year: number; month: number; day: number; hour: number; minute: number } {
	const date = new Date(ms + JST_OFFSET_MS);
	return {
		year: date.getUTCFullYear(),
		month: date.getUTCMonth() + 1,
		day: date.getUTCDate(),
		hour: date.getUTCHours(),
		minute: date.getUTCMinutes(),
	};
}

export function jstDate(ms: number): string {
	const { year, month, day } = jstParts(ms);
	return `${year}-${month.toString().padStart(2, "0")}-${day.toString().padStart(2, "0")}`;
}

export function clockLabel(ms: number): string {
	const { hour, minute } = jstParts(ms);
	return `${hour}:${minute.toString().padStart(2, "0")}`;
}

const WEEKDAYS = "日月火水木金土";

// 「12月15日(火)」の形。
export function dateLabel(ms: number): string {
	const { month, day } = jstParts(ms);
	return `${month}月${day}日(${WEEKDAYS[new Date(ms + JST_OFFSET_MS).getUTCDay()]})`;
}
