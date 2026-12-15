import {
	type DidReceiveSettingsEvent,
	type KeyDownEvent,
	SingletonAction,
	type WillAppearEvent,
	type WillDisappearEvent,
} from "@elgato/streamdeck";

import { type FramePump, startFramePump } from "../frame-pump";
import { store } from "../calendar/runtime";
import { resetTimelines } from "./timeline-dial";
import { nowKeySvg } from "../render/now-key";
import { type ProbeSettings, parseFps } from "../settings";

export const NOW_KEY_UUID = "dev.kadoyau.hey-streamdeck.now";

export class NowKey extends SingletonAction<ProbeSettings> {
	override readonly manifestId = NOW_KEY_UUID;
	private readonly pumps = new Map<string, FramePump>();

	// 押すと、ダイヤルのタイムラインを現在に戻す。
	override onKeyDown(_ev: KeyDownEvent<ProbeSettings>): void {
		resetTimelines();
	}

	override async onWillAppear(ev: WillAppearEvent<ProbeSettings>): Promise<void> {
		if (!ev.action.isKey()) {
			return;
		}
		this.pumps.get(ev.action.id)?.stop();
		const fps = parseFps(ev.payload.settings.fps);
		const action = ev.action;
		await action.setTitle("");
		const column = action.coordinates?.column ?? "-";
		const row = action.coordinates?.row ?? "-";
		this.pumps.set(
			action.id,
			startFramePump({
				name: "now",
				place: `${column},${row}`,
				fps,
				draw: () => {
						const nowMs = Date.now();
						const snapshot = store.snapshot(nowMs);
						return nowKeySvg({ events: snapshot.events, status: snapshot.status, nowMs });
					},
				publish: (image) => action.setImage(image),
			}),
		);
	}

	override onDidReceiveSettings(ev: DidReceiveSettingsEvent<ProbeSettings>): void {
		const fps = parseFps(ev.payload.settings.fps);
		const pump = this.pumps.get(ev.action.id);
		pump?.setFps(fps);
		if (pump !== undefined && ev.action.isKey()) {
			const action = ev.action;
			pump.stop();
			const column = action.coordinates?.column ?? "-";
			const row = action.coordinates?.row ?? "-";
			this.pumps.set(
				action.id,
				startFramePump({
					name: "now",
					place: `${column},${row}`,
					fps,
					draw: () => {
						const nowMs = Date.now();
						const snapshot = store.snapshot(nowMs);
						return nowKeySvg({ events: snapshot.events, status: snapshot.status, nowMs });
					},
					publish: (image) => action.setImage(image),
				}),
			);
		}
	}

	override onWillDisappear(ev: WillDisappearEvent<ProbeSettings>): void {
		this.pumps.get(ev.action.id)?.stop();
		this.pumps.delete(ev.action.id);
	}
}
