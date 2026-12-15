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
	external: ["@resvg/resvg-js", "subset-font"],
});

const test = spawnSync(process.execPath, [join(root, "scripts/test.mjs")], { stdio: "inherit" });
if (test.status !== 0) {
	process.exit(test.status ?? 1);
}
console.log("ok build");
