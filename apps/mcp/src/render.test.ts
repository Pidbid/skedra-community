import assert from "node:assert/strict";
import { after, test } from "node:test";
import {
	type CanvasElement,
	createBaseCanvasElement,
} from "@skedra/canvas-core";
import { closeRenderer, withRenderPage } from "./render/browser.js";
import { renderer } from "./render/service.js";
import type {
	CanvasSnapshot,
	ScreenshotOptions,
	ScreenshotResult,
	TextOptions,
} from "./render/types.js";

const browser = { skip: !process.env.SKEDRA_CHROMIUM_PATH };
after(closeRenderer);

function element(id: string, props: Partial<CanvasElement>) {
	return createBaseCanvasElement(
		{ createId: () => id, stroke: "#000000" },
		{ type: "rectangle", ...props },
	);
}

function near(actual: number, expected: number, field: string) {
	assert.ok(
		Math.abs(actual - expected) <= 1,
		`${field}: ${actual} vs ${expected}`,
	);
}

// Read actual PNG pixels at world coordinates, independently of the renderer DOM.
async function pixels(result: ScreenshotResult, ...points: [number, number][]) {
	const { png, width, height, bounds } = result;
	assert.equal(
		Buffer.from(png.slice(0, 12), "base64").toString("hex", 0, 8),
		"89504e470d0a1a0a",
	);
	const decoded = await withRenderPage((page) =>
		page.evaluate(
			async (src, coordinates, crop) => {
				const image = new Image();
				image.src = `data:image/png;base64,${src}`;
				await image.decode();
				const canvas = document.createElement("canvas");
				canvas.width = image.naturalWidth;
				canvas.height = image.naturalHeight;
				const ctx = canvas.getContext("2d");
				if (!ctx) throw new Error("Canvas unavailable");
				ctx.drawImage(image, 0, 0);
				return {
					width: canvas.width,
					height: canvas.height,
					colors: coordinates.map(([x, y]) =>
						Array.from(
							ctx.getImageData(
								Math.floor(((x - crop.x) * canvas.width) / crop.width),
								Math.floor(((y - crop.y) * canvas.height) / crop.height),
								1,
								1,
							).data,
						),
					),
				};
			},
			png,
			points,
			bounds,
		),
	);
	assert.equal(decoded.width, width);
	assert.equal(decoded.height, height);
	return decoded.colors;
}

test(
	"PNG selection isolates frame descendants and element IDs; bounds and content retain unrelated layers",
	browser,
	async () => {
		const snapshot: CanvasSnapshot = {
			canvasBg: "#123456",
			elements: [
				element("frame", {
					type: "frame",
					frameLabel: "A",
					x: -60,
					y: -30,
					width: 200,
					height: 110,
				}),
				element("red", {
					frameId: "frame",
					x: -40,
					width: 40,
					height: 30,
					fill: "#ff0000",
				}),
				element("inner", {
					type: "frame",
					frameId: "frame",
					frameLabel: "B",
					x: 60,
					y: -10,
					width: 60,
					height: 60,
				}),
				element("green", {
					frameId: "inner",
					x: 80,
					width: 20,
					height: 30,
					fill: "#00ff00",
				}),
				// Within the frame and the red element's padding, but not a member.
				element("blue", { x: 5, width: 10, height: 30, fill: "#0000ff" }),
				element("outside", { x: 200, width: 40, height: 30, fill: "#ffff00" }),
			],
		};
		const original = structuredClone(snapshot);
		const options: ScreenshotOptions = {
			region: "content",
			padding: 0,
			scale: 1,
			maxWidth: 800,
			maxHeight: 600,
			background: "board",
			format: "png",
		};
		const red = [255, 0, 0, 255];
		const blue = [0, 0, 255, 255];
		const board = [18, 52, 86, 255];
		const all = await renderer.screenshot(snapshot, options);
		near(all.bounds.x, -61, "content left");
		near(all.width, 302, "content width");
		assert.deepEqual(await pixels(all, [10, 15], [220, 15], [180, 15]), [
			blue,
			[255, 255, 0, 255],
			board,
		]);

		const frame = await renderer.screenshot(snapshot, {
			...options,
			region: "frame",
			frameId: "frame",
		});
		near(frame.bounds.x, -61, "frame left");
		near(frame.width, 202, "frame width");
		assert.deepEqual(await pixels(frame, [-20, 15], [10, 15], [90, 15]), [
			red,
			board,
			[0, 255, 0, 255],
		]);

		const selected = await renderer.screenshot(snapshot, {
			...options,
			region: "elements",
			elementIds: ["red"],
			padding: 16,
			scale: 2,
			background: "transparent",
		});
		assert.deepEqual(selected.bounds, {
			x: -57,
			y: -17,
			width: 74,
			height: 64,
		});
		assert.equal(selected.width, 148);
		assert.equal(selected.height, 128);
		assert.deepEqual(await pixels(selected, [-20, 15], [10, 15]), [
			red,
			[0, 0, 0, 0],
		]);

		const bounds = { x: -28, y: -5, width: 70, height: 45 };
		const crop = await renderer.screenshot(snapshot, {
			...options,
			region: "bounds",
			bounds,
			background: "white",
		});
		assert.deepEqual(crop.bounds, bounds);
		assert.equal(crop.width, 70);
		assert.equal(crop.height, 45);
		assert.deepEqual(await pixels(crop, [-20, 15], [10, 15], [30, 15]), [
			red,
			blue,
			[255, 255, 255, 255],
		]);
		assert.deepEqual(snapshot, original);
	},
);

const cases: TextOptions[] = [
	{
		text: "Herdr 多机器操作指南 — 工作站",
		fontFamily: "sans-serif",
		fontSize: 20,
		maxWidth: 135,
	},
	{
		text: "pnpm --filter @skedra/mcp test",
		fontFamily: "monospace",
		fontSize: 16,
		maxWidth: 148,
		maxHeight: 32,
	},
	{
		text: "Bold WWW vs iii",
		fontFamily: "serif",
		fontWeight: "bold",
		fontSize: 23,
	},
	{
		text: "One\n\n第二行\nThree",
		fontFamily: "sans-serif",
		fontSize: 17,
		maxHeight: 100,
	},
];

for (const options of cases) {
	test(
		`text layout agrees with browser CSS: ${JSON.stringify(options.text)}`,
		browser,
		async () => {
			const expected = await withRenderPage((page) =>
				page.evaluate((input) => {
					const block = document.createElement("div");
					block.style.cssText =
						"display:flex; flex-direction:column; width:max-content; box-sizing:border-box; white-space:pre-wrap; word-break:break-word; line-height:1.4; padding:2px 4px";
					block.style.fontSize = `${input.fontSize}px`;
					block.style.fontFamily = input.fontFamily ?? "";
					block.style.fontWeight = input.fontWeight ?? "normal";
					block.textContent = input.text;
					document.body.append(block);
					const natural = block.getBoundingClientRect();
					if (input.maxWidth) block.style.maxWidth = `${input.maxWidth}px`;
					const { width, height } = block.getBoundingClientRect();
					const lineHeight = Number.parseFloat(
						getComputedStyle(block).lineHeight,
					);
					return {
						width,
						height,
						naturalWidth: natural.width,
						naturalHeight: natural.height,
						lineHeight,
						lineCount: Math.round((height - 4) / lineHeight),
					};
				}, options),
			);
			const measured = await renderer.measureText(options);
			for (const key of [
				"width",
				"height",
				"naturalWidth",
				"naturalHeight",
				"lineHeight",
			] as const) {
				near(measured[key], expected[key], key);
			}
			assert.equal(measured.lineCount, expected.lineCount);
			assert.equal(
				measured.overflowY,
				expected.height > (options.maxHeight ?? Number.POSITIVE_INFINITY),
			);
		},
	);
}

test(
	"unavailable fonts are reported rather than presented as the actual font",
	browser,
	async () => {
		const fontFamily = "SkedraMissingFont-509ab42f";
		const result = await renderer.measureText({
			text: "Fallback 字体",
			fontFamily,
		});
		assert.equal(result.fontFallback, true);
		assert.notEqual(result.resolvedFont, fontFamily);
		assert.ok(result.naturalWidth > 8);
	},
);

test(
	"visible geometry includes rotated strokes, connector endpoints and arrowheads",
	browser,
	async () => {
		const result = await renderer.measureElements({
			elements: [
				element("box", {
					x: 10,
					y: 10,
					width: 80,
					height: 20,
					rotation: 90,
					strokeWidth: 6,
				}),
				element("arrow", {
					type: "arrow",
					x: 130,
					y: 100,
					width: 80,
					height: 1,
					points: [
						[0, 0],
						[80, 0],
					],
					arrowHeadEnd: "dot",
					arrowHeadScale: 2.5,
				}),
			],
		});
		const box = result.elements.find(({ id }) => id === "box");
		const arrow = result.elements.find(({ id }) => id === "arrow");
		assert.ok(box && arrow?.path && result.bounds);
		near(box.bounds.x, 37, "box left");
		near(box.bounds.y, -23, "box top");
		near(box.bounds.width, 26, "box width");
		near(box.bounds.height, 86, "box height");
		assert.deepEqual(arrow.path[0], { x: 130, y: 100 });
		assert.deepEqual(arrow.path.at(-1), { x: 210, y: 100 });
		near(arrow.bounds.y, 86, "arrowhead top");
		near(arrow.bounds.height, 28, "arrowhead diameter");
		near(result.bounds.x + result.bounds.width, 224, "union right");
		near(result.bounds.y, -23, "union top");
	},
);

test(
	"text measurement distinguishes full lines from clipped visible bounds",
	browser,
	async () => {
		const { elements } = await renderer.measureElements({
			elements: [
				element("text", {
					type: "text",
					width: 150,
					height: 30,
					fontSize: 16,
					text: "first\nsecond\nthird",
				}),
			],
		});
		const text = elements[0].text;
		assert.ok(text);
		assert.equal(text.lineCount, 3);
		assert.equal(text.overflowY, true);
		assert.ok(text.naturalHeight > 60);
		assert.ok(text.visibleBounds.height > 0 && text.visibleBounds.height <= 30);
	},
);

test(
	"remote image requests are rejected without contacting the network",
	browser,
	async () => {
		const snapshot: CanvasSnapshot = {
			elements: [
				element("remote", {
					type: "image",
					x: 0,
					y: 0,
					width: 40,
					height: 40,
					customData: { imageSrc: "https://example.invalid/secret.png" },
				}),
			],
		};
		await assert.rejects(
			renderer.screenshot(snapshot, {
				region: "content",
				padding: 0,
				scale: 1,
				maxWidth: 100,
				maxHeight: 100,
				background: "transparent",
				format: "png",
			}),
			/inline data:image URLs/u,
		);
	},
);

test(
	"aborts and empty captures recover the browser slot",
	browser,
	async () => {
		const controller = new AbortController();
		controller.abort(new Error("caller cancelled"));
		await assert.rejects(
			renderer.measureText({ text: "cancelled" }, controller.signal),
			/reason|cancel|Abort/u,
		);
		const measured = await renderer.measureText({ text: "recovered" });
		assert.ok(measured.width > 0 && measured.height > 0);
		const bounded = await renderer.screenshot(
			{ elements: [] },
			{
				region: "bounds",
				bounds: { x: 0, y: 0, width: 0, height: 0 },
				padding: 0,
				scale: 1,
				maxWidth: 100,
				maxHeight: 100,
				background: "white",
				format: "png",
			},
		);
		assert.equal(bounded.width, 1);
		assert.equal(bounded.height, 1);
		assert.deepEqual(bounded.bounds, { x: 0, y: 0, width: 0, height: 0 });
		const recoveredAgain = await renderer.measureText({
			text: "recovered again",
		});
		assert.ok(recoveredAgain.width > measured.width);
	},
);
