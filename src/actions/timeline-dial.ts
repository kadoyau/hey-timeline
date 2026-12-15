import streamDeck, {
	type DialDownEvent,
	type DialRotateEvent,
	type DidReceiveSettingsEvent,
	SingletonAction,
	type TouchTapEvent,
	type WillAppearEvent,
	type WillDisappearEvent,
} from "@elgato/streamdeck";

import { type FramePump, startFramePump } from "../frame-pump";
import { fonts, store } from "../calendar/runtime";
import { MAX_OFFSET_MIN, MIN_OFFSET_MIN, timelinePng, tickMinutes } from "../render/timeline";
import { type ProbeSettings, parseFps } from "../settings";

export const TIMELINE_DIAL_UUID = "dev.kadoyau.hey-streamdeck.timeline";
const CALENDAR_URL = "https://app.hey.com/calendar/";
const LAYOUT = "layouts/timeline.json";

type DialView = {
	offsetMin: number;
	lastRotateMs: number;
	fps: number;
};

// 「いま」のキーからも現在に戻せるよう、状態はモジュールで持つ。
const pumps = new Map<string, FramePump>();
const views = new Map<string, DialView>();

export function resetTimelines(): void {
	for (const [id, view] of views) {
		view.offsetMin = 0;
		pumps.get(id)?.request("rotate");
	}
}

export class TimelineDial extends SingletonAction<ProbeSettings> {
	override readonly manifestId = TIMELINE_DIAL_UUID;
	private readonly pumps = pumps;
	private readonly views = views;

	override async onWillAppear(ev: WillAppearEvent<ProbeSettings>): Promise<void> {
		if (!ev.action.isDial()) {
			return;
		}
		const action = ev.action;
		const view = this.views.get(action.id) ?? { offsetMin: 0, lastRotateMs: 0, fps: parseFps(ev.payload.settings.fps) };
		view.fps = parseFps(ev.payload.settings.fps);
		this.views.set(action.id, view);
		await action.setFeedbackLayout(LAYOUT);
		this.start(action.id, action, view);
	}

	override onDialRotate(ev: DialRotateEvent<ProbeSettings>): void {
		const view = this.views.get(ev.action.id);
		if (view === undefined) {
			return;
		}
		const nowMs = performance.now();
		const step = tickMinutes(nowMs - view.lastRotateMs);
		view.lastRotateMs = nowMs;
		view.offsetMin = Math.min(MAX_OFFSET_MIN, Math.max(MIN_OFFSET_MIN, view.offsetMin + ev.payload.ticks * step));
		this.pumps.get(ev.action.id)?.request("rotate");
	}

	// 押し込みで現在に戻す。
	override onDialDown(ev: DialDownEvent<ProbeSettings>): void {
		this.reset(ev.action.id);
	}

	// タッチ画面のタップで、HEY のカレンダーを既定のブラウザで開く。
	override async onTouchTap(_ev: TouchTapEvent<ProbeSettings>): Promise<void> {
		await streamDeck.system.openUrl(CALENDAR_URL);
	}

	private reset(id: string): void {
		const view = this.views.get(id);
		if (view !== undefined) {
			view.offsetMin = 0;
			this.pumps.get(id)?.request("rotate");
		}
	}

	override onDidReceiveSettings(ev: DidReceiveSettingsEvent<ProbeSettings>): void {
		if (!ev.action.isDial()) {
			return;
		}
		const view = this.views.get(ev.action.id);
		if (view === undefined) {
			return;
		}
		view.fps = parseFps(ev.payload.settings.fps);
		this.start(ev.action.id, ev.action, view);
	}

	override onWillDisappear(ev: WillDisappearEvent<ProbeSettings>): void {
		this.pumps.get(ev.action.id)?.stop();
		this.pumps.delete(ev.action.id);
		this.views.delete(ev.action.id);
	}

	private start(id: string, action: { setFeedback(feedback: { canvas: string }): Promise<void>; coordinates: { column: number; row: number } }, view: DialView): void {
		this.pumps.get(id)?.stop();
		this.pumps.set(
			id,
			startFramePump({
				name: "timeline",
				place: `${action.coordinates.column},${action.coordinates.row}`,
				fps: view.fps,
				draw: () => {
					const nowMs = Date.now();
					const snapshot = store.snapshot(nowMs);
					return timelinePng({ events: snapshot.events, status: snapshot.status, nowMs, offsetMin: view.offsetMin, fontFile: fonts.path });
				},
				publish: (image) => action.setFeedback({ canvas: image }),
				detail: () => ` offsetMin=${view.offsetMin}`,
			}),
		);
	}
}
