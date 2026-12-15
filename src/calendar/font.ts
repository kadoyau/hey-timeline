import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import subsetFont from "subset-font";

export const SOURCE_FONT = "/System/Library/Fonts/Supplemental/Arial Unicode.ttf";
export const FAMILY = "Arial Unicode MS";
const BASE_RANGES: readonly (readonly [number, number])[] = [
	[0x20, 0x7e],
	[0xa0, 0xff],
	[0x2010, 0x206f],
	[0x3000, 0x30ff],
	[0xff00, 0xffef],
];
const MAX_CHARS = 3000;

function baseChars(): Set<string> {
	const chars = new Set<string>();
	for (const [from, to] of BASE_RANGES) {
		for (let code = from; code <= to; code += 1) {
			chars.add(String.fromCodePoint(code));
		}
	}
	return chars;
}

// 描画に使う字だけのフォントを、実行時に作る。
// resvg は1回ごとにフォントを読み直すので、フォントが小さいほど描画が速い。
export class FontManager {
	private current: string | undefined;
	private chars = baseChars();
	private built = false;
	private serial = 0;
	private queue: Promise<unknown> = Promise.resolve();

	constructor(
		private readonly options: { sourcePath?: string; cacheDir: string; log: (message: string) => void },
	) {}

	get path(): string | undefined {
		return this.current;
	}

	ensure(text: string): Promise<boolean> {
		const run = this.queue.then(() => this.build(text));
		this.queue = run.catch(() => undefined);
		return run;
	}

	private async build(text: string): Promise<boolean> {
		const missing = [...text].filter((char) => !this.chars.has(char) && char.codePointAt(0)! > 0x1f);
		if (this.built && missing.length === 0) {
			return false;
		}
		const started = performance.now();
		const next = this.chars.size + missing.length > MAX_CHARS ? baseChars() : new Set(this.chars);
		for (const char of missing) {
			next.add(char);
		}
		try {
			const source = await readFile(this.options.sourcePath ?? SOURCE_FONT);
			const subset = await subsetFont(source, [...next].join(""), { targetFormat: "truetype" });
			await mkdir(this.options.cacheDir, { recursive: true });
			this.serial += 1;
			const file = join(this.options.cacheDir, `font-${process.pid}-${this.serial}.ttf`);
			await writeFile(file, subset);
			const previous = this.current;
			this.current = file;
			this.chars = next;
			this.built = true;
			if (previous !== undefined) {
				await rm(previous, { force: true });
			}
			this.options.log(`font subset chars=${next.size} bytes=${subset.length} ms=${Math.round(performance.now() - started)}`);
			return true;
		} catch (error) {
			this.options.log(`font subset failed ${error instanceof Error ? error.name : "error"}`);
			return false;
		}
	}

	async dispose(): Promise<void> {
		if (this.current !== undefined) {
			await rm(this.current, { force: true });
			this.current = undefined;
		}
	}
}
