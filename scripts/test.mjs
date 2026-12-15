import * as esbuild from "esbuild";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const tests = readdirSync(join(root, "src/test"))
	.filter((name) => name.endsWith(".test.ts"))
	.map((name) => `src/test/${name}`);

const dir = mkdtempSync(join(tmpdir(), "hey-sd-test-"));
try {
	writeFileSync(join(dir, "package.json"), '{ "type": "module" }\n');
	symlinkSync(join(root, "node_modules"), join(dir, "node_modules"));
	await esbuild.build({
		absWorkingDir: root,
		entryPoints: tests,
		outdir: dir,
		bundle: true,
		platform: "node",
		format: "esm",
		target: "node20",
		banner: { js: 'import { createRequire as __createRequire } from "node:module"; const require = __createRequire(import.meta.url);' },
		external: ["@resvg/resvg-js", "subset-font"],
		logLevel: "error",
	});
	const files = tests.map((file) => join(dir, file.replace("src/test/", "").replace(/\.ts$/, ".js")));
	const run = spawnSync(process.execPath, ["--test", ...files], { stdio: "inherit" });
	process.exitCode = run.status ?? 1;
} finally {
	rmSync(dir, { recursive: true, force: true });
}
