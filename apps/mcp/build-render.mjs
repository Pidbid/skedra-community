import { mkdir, writeFile } from "node:fs/promises";
import { build } from "esbuild";

const { outputFiles } = await build({
	absWorkingDir: import.meta.dirname,
	entryPoints: ["src/render/native.tsx"],
	bundle: true,
	platform: "browser",
	format: "iife",
	globalName: "SkedraRender",
	target: "es2022",
	define: { "process.env.NODE_ENV": '"production"' },
	minify: true,
	write: false,
});

// A static module keeps the browser code inside both the stdio and API bundles.
const dist = new URL("./dist/", import.meta.url);
await mkdir(dist, { recursive: true });
await Promise.all([
	writeFile(
		new URL("native-source.mjs", dist),
		`export const browserSource = ${JSON.stringify(outputFiles[0].text)};\n`,
	),
	writeFile(
		new URL("native-source.d.mts", dist),
		"export declare const browserSource: string;\n",
	),
]);
