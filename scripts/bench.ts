import { mkdtemp, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { FontManager } from "../src/calendar/font";
import { MINUTE_MS } from "../src/calendar/time";
import { startFramePump } from "../src/frame-pump";
import { STATIC_TEXT } from "../src/render/text";
import { timelinePng, timelineSvg } from "../src/render/timeline";

const FRAMES = Number(process.env.BENCH_FRAMES ?? 300);
const BASE_MS = Date.UTC(2026, 11, 15, 3, 0, 0);
const WORDS = [
	"定例",
	"打合せ",
	"レビュー",
	"1on1",
	"四半期の全社振り返りと来期計画の合同ミーティング",
	"昼休み",
	"移動",
	"夕会",
	"作業時間",
	"顧客確認",
	"週次の進捗確認と来週の予定調整",
	"設計レビュー",
	"プロジェクトの月次報告会",
	"資料づくり",
];

function benchEvents() {
	const events = [];
	let seed = 42;
	const random = () => {
		seed = (seed * 1103515245 + 12345) & 0x7fffffff;
		return seed / 0x80000000;
	};
	for (let i = 0; i < 178; i += 1) {
		const day = Math.floor(random() * 3);
		const minute = Math.floor(random() * 24 * 60);
		const startMs = Math.floor((BASE_MS + day * 24 * 60 * MINUTE_MS + minute * MINUTE_MS) / (15 * MINUTE_MS)) * 15 * MINUTE_MS;
		const minutes = [15, 30, 45, 60, 90, 120][Math.floor(random() * 6)];
		const allDay = i < 4;
		const title = WORDS[Math.floor(random() * WORDS.length)];
		events.push({ id: `${i}@${startMs}`, title, startMs, endMs: startMs + (allDay ? 24 * 60 : minutes) * MINUTE_MS, allDay });
	}
	return events.sort((a, b) => a.startMs - b.startMs);
}

function percentile(sorted, p) {
	return sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))];
}

const events = benchEvents();
const dir = await mkdtemp(join(tmpdir(), "hey-bench-"));
try {
	const fonts = new FontManager({ cacheDir: dir, log: () => undefined });
	await fonts.ensure(STATIC_TEXT + events.map((event) => event.title).join(""));
	const base = { events, status: "ok", fontFile: fonts.path };
	const fontBytes = (await stat(fonts.path)).size;

	for (let i = 0; i < 20; i += 1) {
		timelinePng({ ...base, nowMs: BASE_MS + i * 100, offsetMin: 0 });
	}

	const renderTimes = [];
	const svgTimes = [];
	let lastImage = "";
	const cpuStart = process.cpuUsage();
	const wallStart = performance.now();
	for (let i = 0; i < FRAMES; i += 1) {
		const nowMs = BASE_MS + i * 100;
		const offsetMin = i >= FRAMES / 2 ? Math.floor((i - FRAMES / 2) / 10) * 30 : 0;
		const svgStart = performance.now();
		timelineSvg({ ...base, nowMs, offsetMin });
		svgTimes.push(performance.now() - svgStart);
		const start = performance.now();
		lastImage = timelinePng({ ...base, nowMs, offsetMin });
		renderTimes.push(performance.now() - start);
	}
	const wallMs = performance.now() - wallStart;
	const cpu = process.cpuUsage(cpuStart);
	const cpuPercent = ((cpu.user + cpu.system) / 1000 / wallMs) * 100;
	const sorted = [...renderTimes].sort((a, b) => a - b);
	const svgSorted = [...svgTimes].sort((a, b) => a - b);

	const rotateLatencies = [];
	let offsetMin = 0;
	let pendingStart;
	let rotateDrawn = false;
	const pumpStarted = performance.now();
	await new Promise((resolve) => {
		const pump = startFramePump({
			name: "bench",
			place: "0,0",
			fps: 10,
			draw: () => {
				const nowMs = BASE_MS + (performance.now() - pumpStarted);
				if (pendingStart !== undefined) {
					rotateDrawn = true;
				}
				return timelinePng({ ...base, nowMs, offsetMin, bandSinceMs: nowMs });
			},
			publish: async () => {
				const now = performance.now();
				if (pendingStart !== undefined && rotateDrawn) {
					rotateLatencies.push(now - pendingStart);
					pendingStart = undefined;
					rotateDrawn = false;
				}
			},
		});
		let count = 0;
		const rotateTimer = setInterval(() => {
			offsetMin += 30;
			pendingStart = performance.now();
			pump.request("rotate");
			count += 1;
			if (count >= 12) {
				clearInterval(rotateTimer);
				setTimeout(() => {
					pump.stop();
					resolve();
				}, 150);
			}
		}, 120);
	});
	const rotateSorted = [...rotateLatencies].sort((a, b) => a - b);

	console.log(
		JSON.stringify(
			{
				frames: FRAMES,
				renderAvgMs: Number((renderTimes.reduce((a, b) => a + b, 0) / renderTimes.length).toFixed(2)),
				renderP95Ms: Number(percentile(sorted, 0.95).toFixed(2)),
				renderMaxMs: Number(sorted[sorted.length - 1].toFixed(2)),
				effectiveFps: Number((FRAMES / (wallMs / 1000)).toFixed(2)),
				svgAvgMs: Number((svgTimes.reduce((a, b) => a + b, 0) / svgTimes.length).toFixed(3)),
				svgMaxMs: Number(svgSorted[svgSorted.length - 1].toFixed(3)),
				cpuPercent: Number(cpuPercent.toFixed(1)),
				rotateToPublishAvgMs: Number((rotateLatencies.reduce((a, b) => a + b, 0) / rotateLatencies.length).toFixed(2)),
				rotateToPublishMaxMs: Number(rotateSorted[rotateSorted.length - 1].toFixed(2)),
				rotateToPublishSamples: rotateLatencies.length,
				imageBytes: lastImage.length,
				fontBytes,
			},
			null,
			2,
		),
	);
	await fonts.dispose();
} finally {
	await rm(dir, { recursive: true, force: true });
}
