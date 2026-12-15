// 表示は常に Asia/Tokyo。日本は夏時間が無いので、固定の +9時間で扱える。
export const DISPLAY_TIMEZONE = "Asia/Tokyo";
export const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
export const MINUTE_MS = 60 * 1000;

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

export function clockLabel(ms: number): string {
	const { hour, minute } = jstParts(ms);
	return `${hour}:${minute.toString().padStart(2, "0")}`;
}

export function jstDayStartMs(year: number, month: number, day: number): number {
	return Date.UTC(year, month - 1, day) - JST_OFFSET_MS;
}

function offsetAt(timeZone: string, ms: number): number {
	const parts = new Intl.DateTimeFormat("en-US", {
		timeZone,
		hourCycle: "h23",
		year: "numeric",
		month: "numeric",
		day: "numeric",
		hour: "numeric",
		minute: "numeric",
		second: "numeric",
	}).formatToParts(new Date(Math.floor(ms / 1000) * 1000));
	const get = (type: string): number => Number(parts.find((part) => part.type === type)?.value);
	return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second")) - Math.floor(ms / 1000) * 1000;
}

export function isKnownTimeZone(name: string): boolean {
	try {
		new Intl.DateTimeFormat("en-US", { timeZone: name });
		return true;
	} catch {
		return false;
	}
}

// 指定のタイムゾーンの壁時計（年月日時分秒）を、UTC のミリ秒にする。
export function wallToMs(timeZone: string, year: number, month: number, day: number, hour: number, minute: number, second: number): number {
	const guess = Date.UTC(year, month - 1, day, hour, minute, second);
	const first = guess - offsetAt(timeZone, guess);
	return guess - offsetAt(timeZone, first);
}
