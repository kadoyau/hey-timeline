import { rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import streamDeck from "@elgato/streamdeck";

import { STATIC_TEXT } from "../render/text";
import type { GlobalSettings } from "../settings";
import { FontManager } from "./font";
import { fetchHeyEvents } from "./hey";
import { CalendarStore } from "./store";

const log = (message: string): void => {
	streamDeck.logger.info(message);
};

const cacheDir = join(dirname(fileURLToPath(import.meta.url)), "font-cache");

export const fonts = new FontManager({ cacheDir, log });
export const store = new CalendarStore({ fetchEvents: (nowMs) => fetchHeyEvents(nowMs), now: Date.now, log });

function titles(): string {
	return store
		.snapshot(Date.now())
		.events.map((event) => event.title)
		.join("");
}

export async function startRuntime(): Promise<void> {
	rmSync(cacheDir, { recursive: true, force: true });
	process.on("exit", () => rmSync(cacheDir, { recursive: true, force: true }));
	await fonts.ensure(STATIC_TEXT);
	// 取得のたびに、新しい予定名の字をフォントへ足す。
	store.onChange(() => {
		void fonts.ensure(STATIC_TEXT + titles());
	});
	streamDeck.settings.onDidReceiveGlobalSettings<GlobalSettings>((ev) => {
		store.setInterval(ev.settings.intervalMin);
	});
	const settings = await streamDeck.settings.getGlobalSettings<GlobalSettings>();
	// 旧版が保存した ICS の URL を消す（値は読まない、ログにも出さない）。
	if ("icsUrl" in settings) {
		const { icsUrl: _removed, ...rest } = settings;
		await streamDeck.settings.setGlobalSettings(rest);
		log("legacy ics setting removed");
	}
	store.start(settings.intervalMin);
}
