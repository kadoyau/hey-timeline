import { nowKeySvg } from "./render/now-key";
import { TIMELINE_HEIGHT, TIMELINE_WIDTH, timelinePng, timelineSvg } from "./render/timeline";

function pngSize(png: Buffer): { width: number; height: number } {
	if (png.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") {
		throw new Error("timeline image is not a png");
	}
	return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

const still = timelineSvg(0, 0, 10);
if (!still.includes("集中") || !still.includes("打合せ")) {
	throw new Error("timeline svg is missing dummy event titles");
}

const first = timelinePng(0, 0, 10);
const shifted = timelinePng(15, 0, 10);
const pulsed = timelinePng(0, 400, 10);
if (first === shifted) {
	throw new Error("dial offset did not change the timeline");
}
if (first === pulsed) {
	throw new Error("timeline animation did not change the image");
}

const payload = Buffer.from(first.slice("data:image/png;base64,".length), "base64");
const size = pngSize(payload);
if (size.width !== TIMELINE_WIDTH || size.height !== TIMELINE_HEIGHT) {
	throw new Error(`timeline png is ${size.width}x${size.height}`);
}

const keyAtRest = nowKeySvg(0, 10);
const keyMoved = nowKeySvg(700, 30);
if (keyAtRest === keyMoved || !keyAtRest.startsWith("<?xml") || !keyAtRest.includes("<svg")) {
	throw new Error("key svg did not animate");
}

console.log(`ok timeline ${size.width}x${size.height} png=${payload.length} key=${keyAtRest.length}`);
