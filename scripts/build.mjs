import * as esbuild from "esbuild";
import { spawnSync } from "node:child_process";
import { lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Resvg } from "@resvg/resvg-js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const plugin = join(root, "dev.kadoyau.hey-streamdeck.sdPlugin");

const tsc = spawnSync(process.execPath, [join(root, "node_modules/typescript/bin/tsc"), "--noEmit"], {
	cwd: root,
	stdio: "inherit",
});
if (tsc.status !== 0) {
	process.exit(tsc.status ?? 1);
}

const iconSvg = readFileSync(join(root, "assets/plugin-icon.svg"));
mkdirSync(join(plugin, "imgs/plugin"), { recursive: true });
for (const [name, width] of [
	["marketplace.png", 256],
	["marketplace@2x.png", 512],
]) {
	const png = new Resvg(iconSvg, { fitTo: { mode: "width", value: width } }).render().asPng();
	writeFileSync(join(plugin, "imgs/plugin", name), png);
}

const modulesLink = join(plugin, "node_modules");
try {
	if (!lstatSync(modulesLink).isSymbolicLink()) {
		throw new Error(`refusing to replace ${modulesLink}`);
	}
	unlinkSync(modulesLink);
} catch (error) {
	if (!(error instanceof Error) || !("code" in error) || error.code !== "ENOENT") {
		throw error;
	}
}
symlinkSync(join("..", "node_modules"), modulesLink);

mkdirSync(join(plugin, "bin"), { recursive: true });
// 字体の読み込みが1フレーム数十〜百数十msかかるため、src にある漢字だけを含む小さなフォントを作る。
const sourceText = ["src/render/timeline.ts", "src/render/now-key.ts"].map((file) => readFileSync(join(root, file), "utf8")).join("");
const kanji = [...new Set(sourceText.match(/[\u4e00-\u9fff]/g) ?? [])].join("");
const fontPath = join(plugin, "bin/timeline-font.ttf");
const subset = spawnSync(
	"pyftsubset",
	["/System/Library/Fonts/Supplemental/Arial Unicode.ttf", "--unicodes=U+0020-007E,U+00A0-00FF,U+2010-206F,U+3000-30FF,U+FF00-FFEF", `--text=${kanji}`, `--output-file=${fontPath}`],
	{ stdio: "inherit" },
);
if (subset.status !== 0) {
	console.error("pyftsubset (fonttools) が必要: brew install fonttools");
	process.exit(subset.status ?? 1);
}
writeFileSync(join(plugin, "bin/package.json"), '{ "type": "module" }\n');
await esbuild.build({
	absWorkingDir: root,
	entryPoints: ["src/plugin.ts"],
	outfile: join(plugin, "bin/plugin.js"),
	bundle: true,
	platform: "node",
	format: "esm",
	target: "node20",
	sourcemap: true,
	banner: { js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);' },
	external: ["@resvg/resvg-js"],
});

const checkDir = mkdtempSync(join(tmpdir(), "hey-sd-"));
try {
	writeFileSync(join(checkDir, "package.json"), '{ "type": "module" }\n');
	symlinkSync(join(root, "node_modules"), join(checkDir, "node_modules"));
	await esbuild.build({
		absWorkingDir: root,
		entryPoints: ["src/self-check.ts"],
		outfile: join(checkDir, "self-check.js"),
		bundle: true,
		platform: "node",
		format: "esm",
		target: "node20",
		external: ["@resvg/resvg-js"],
	});
	const check = spawnSync(process.execPath, [join(checkDir, "self-check.js")], { stdio: "inherit", env: { ...process.env, HEY_TIMELINE_FONT: fontPath } });
	if (check.status !== 0) {
		process.exit(check.status ?? 1);
	}
} finally {
	rmSync(checkDir, { recursive: true, force: true });
}
