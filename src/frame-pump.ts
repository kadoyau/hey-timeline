import streamDeck from "@elgato/streamdeck";

export type FramePump = {
	setFps(fps: number): void;
	request(reason: "tick" | "rotate"): void;
	stop(): void;
};

type FrameStats = {
	sent: number;
	skipped: number;
	errors: number;
	renderMs: number;
	sendMs: number;
	maxRenderMs: number;
	maxSendMs: number;
	bytes: number;
	rotates: number;
};

function emptyStats(): FrameStats {
	return {
		sent: 0,
		skipped: 0,
		errors: 0,
		renderMs: 0,
		sendMs: 0,
		maxRenderMs: 0,
		maxSendMs: 0,
		bytes: 0,
		rotates: 0,
	};
}

/**
 * Draws and sends one frame per interval. A frame that arrives while the previous
 * draw or send is still running is counted as skipped, then the latest image is sent once.
 * sendMs is the time until the SDK hands the message to the websocket, not until the LCD shows it.
 */
export function startFramePump(options: {
	name: string;
	place: string;
	fps: number;
	draw: () => string;
	publish: (image: string) => Promise<void>;
	detail?: () => string;
}): FramePump {
	let fps = options.fps;
	let timer: NodeJS.Timeout | undefined;
	let reportTimer: NodeJS.Timeout | undefined;
	let inFlight = false;
	let pending = false;
	let stats = emptyStats();
	let errorMessage = "";

	const flush = (): void => {
		if (inFlight) {
			pending = true;
			stats.skipped += 1;
			return;
		}
		inFlight = true;
		pending = false;
		const started = performance.now();
		let image: string;
		try {
			image = options.draw();
		} catch (error) {
			inFlight = false;
			stats.errors += 1;
			errorMessage = error instanceof Error ? error.message : "draw failed";
			if (pending) {
				pending = false;
				flush();
			}
			return;
		}
		const rendered = performance.now();
		void options
			.publish(image)
			.then(() => {
				const sentAt = performance.now();
				const renderMs = rendered - started;
				const sendMs = sentAt - rendered;
				stats.sent += 1;
				stats.renderMs += renderMs;
				stats.sendMs += sendMs;
				stats.maxRenderMs = Math.max(stats.maxRenderMs, renderMs);
				stats.maxSendMs = Math.max(stats.maxSendMs, sendMs);
				stats.bytes = image.length;
			})
			.catch((error: unknown) => {
				stats.errors += 1;
				errorMessage = error instanceof Error ? error.message : "send failed";
			})
			.finally(() => {
				inFlight = false;
				if (pending) {
					pending = false;
					flush();
				}
			});
	};

	const arm = (): void => {
		if (timer !== undefined) {
			clearInterval(timer);
		}
		timer = setInterval(() => {
			flush();
		}, Math.round(1000 / fps));
	};

	arm();
	flush();
	reportTimer = setInterval(() => {
		const detail = options.detail?.() ?? "";
		streamDeck.logger.info(
			`${options.name} place=${options.place} fps=${fps} sent=${stats.sent} skipped=${stats.skipped} errors=${stats.errors} renderMs=${Math.round(stats.renderMs)} maxRenderMs=${Math.round(stats.maxRenderMs)} sendMs=${Math.round(stats.sendMs)} maxSendMs=${Math.round(stats.maxSendMs)} bytes=${stats.bytes} rotates=${stats.rotates}${detail}`,
		);
		if (stats.errors > 0 && errorMessage !== "") {
			streamDeck.logger.error(`${options.name} ${errorMessage.slice(0, 200)}`);
		}
		stats = emptyStats();
		errorMessage = "";
	}, 1000);

	return {
		setFps(next) {
			fps = next;
			arm();
		},
		request(reason) {
			if (reason === "rotate") {
				stats.rotates += 1;
			}
			flush();
		},
		stop() {
			if (timer !== undefined) {
				clearInterval(timer);
			}
			if (reportTimer !== undefined) {
				clearInterval(reportTimer);
			}
		},
	};
}
