import { rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import streamDeck from "@elgato/streamdeck";

import { STATIC_TEXT } from "../render/text";
import type { GlobalSettings } from "../settings";
import { fetchIcsText } from "./fetch";
import { FontManager } from "./font";
import { CalendarStore } from "./store";

const log = (message: string): void => {
	streamDeck.logger.info(message);
};

const cacheDir = join(dirname(fileURLToPath(import.meta.url)), "font-cache");

export const fonts = new FontManager({ cacheDir, log });
export const store = new CalendarStore({ fetchText: fetchIcsText, now: Date.now, log });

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
	store.onChange(() => {
		void fonts.ensure(STATIC_TEXT + titles());
	});
	// 繰り返しの予定を先の日へ展開し直したとき、新しい字が増えることがある。
	setInterval(() => {
		void fonts.ensure(titles());
	}, 30000);
	streamDeck.settings.onDidReceiveGlobalSettings<GlobalSettings>((ev) => {
		store.configure({ url: ev.settings.icsUrl, intervalMin: ev.settings.intervalMin });
	});
	const settings = await streamDeck.settings.getGlobalSettings<GlobalSettings>();
	store.configure({ url: settings.icsUrl, intervalMin: settings.intervalMin });
}
