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
import { MAX_OFFSET_MIN, MIN_OFFSET_MIN, TimelineRenderer, bandFocus, moveOffset, tickMinutes } from "../render/timeline";
import { type ProbeSettings, parseFps } from "../settings";

export const TIMELINE_DIAL_UUID = "dev.kadoyau.hey-streamdeck.timeline";
const CALENDAR_URL = "https://app.hey.com/calendar/";
const LAYOUT = "layouts/timeline.json";

type DialView = {
	offsetMin: number;
	lastRotateMs: number;
	fps: number;
};

export class TimelineDial extends SingletonAction<ProbeSettings> {
	override readonly manifestId = TIMELINE_DIAL_UUID;
	private readonly pumps = new Map<string, FramePump>();
	private readonly views = new Map<string, DialView>();

	override async onWillAppear(ev: WillAppearEvent<ProbeSettings>): Promise<void> {
		if (!ev.action.isDial()) {
			return;
		}
		streamDeck.logger.info(`timeline will appear pid=${process.pid} restored=${this.views.has(ev.action.id)}`);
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
		const before = view.offsetMin;
		view.offsetMin = moveOffset(before, ev.payload.ticks, step);
		// 端での動きを後から追えるように、端に着いた回だけ残す（端で回し続けた分は残さない）。
		if (view.offsetMin !== before && (view.offsetMin === MAX_OFFSET_MIN || view.offsetMin === MIN_OFFSET_MIN)) {
			streamDeck.logger.info(`timeline edge offsetMin=${view.offsetMin} before=${before} ticks=${ev.payload.ticks}`);
		}
		this.pumps.get(ev.action.id)?.request("rotate");
	}

	// 押し込みで現在に戻す。
	override onDialDown(ev: DialDownEvent<ProbeSettings>): void {
		streamDeck.logger.info(`timeline dial down offsetMin=${this.views.get(ev.action.id)?.offsetMin}`);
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
		streamDeck.logger.info(`timeline will disappear offsetMin=${this.views.get(ev.action.id)?.offsetMin}`);
		this.pumps.get(ev.action.id)?.stop();
		this.pumps.delete(ev.action.id);
		this.views.delete(ev.action.id);
	}

	private start(id: string, action: { setFeedback(feedback: { canvas: string }): Promise<void>; coordinates: { column: number; row: number } }, view: DialView): void {
		this.pumps.get(id)?.stop();
		let band = { key: "", sinceMs: 0 };
		const renderer = new TimelineRenderer();
		this.pumps.set(
			id,
			startFramePump({
				name: "timeline",
				place: `${action.coordinates.column},${action.coordinates.row}`,
				fps: view.fps,
				draw: () => {
					const nowMs = Date.now();
					const snapshot = store.snapshot(nowMs);
					// 帯の予定が変わった（出始めた）時刻を起点にして、予定名を頭から流す。
					const focus = bandFocus({ events: snapshot.events, status: snapshot.status, nowMs, offsetMin: view.offsetMin });
					const key = focus === undefined ? "" : `${focus.id}|${focus.title}`;
					if (key !== band.key) {
						band = { key, sinceMs: nowMs };
					}
					return renderer.png({ events: snapshot.events, status: snapshot.status, nowMs, offsetMin: view.offsetMin, fontFile: fonts.path, bandSinceMs: band.sinceMs });
				},
				publish: (image) => action.setFeedback({ canvas: image }),
				detail: () => ` offsetMin=${view.offsetMin}`,
			}),
		);
	}
}
