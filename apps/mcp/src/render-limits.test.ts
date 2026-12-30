import assert from "node:assert/strict";
import { after, test } from "node:test";
import {
	type CanvasElement,
	createBaseCanvasElement,
} from "@skedra/canvas-core";
import { closeRenderer } from "./render/browser.js";
import { renderer } from "./render/service.js";
import type { CanvasSnapshot, ScreenshotOptions } from "./render/types.js";

const browser = { skip: !process.env.SKEDRA_CHROMIUM_PATH };
after(closeRenderer);

function rectangle(
	id: string,
	x = 0,
	y = 0,
	width = 10,
	height = 10,
): CanvasElement {
	return createBaseCanvasElement(
		{ createId: () => id, stroke: "#111111" },
		{ type: "rectangle", id, x, y, width, height },
	);
}

function screenshotOptions(
	overrides: Partial<ScreenshotOptions> = {},
): ScreenshotOptions {
	return {
		region: "content",
		padding: 0,
		scale: 1,
		maxWidth: 200,
		maxHeight: 200,
		background: "transparent",
		format: "png",
		...overrides,
	};
}

test(
	"rejects unknown element IDs before rendering content",
	browser,
	async () => {
		const snapshot: CanvasSnapshot = { elements: [rectangle("known")] };
		await assert.rejects(
			renderer.screenshot(
				snapshot,
				screenshotOptions({ region: "elements", elementIds: ["missing"] }),
			),
			/unknown|not found|element/iu,
		);
	},
);

test(
	"rejects malformed region selectors and non-finite dimensions",
	browser,
	async () => {
		const snapshot: CanvasSnapshot = { elements: [rectangle("known")] };
		await assert.rejects(
			renderer.screenshot(snapshot, screenshotOptions({ region: "elements" })),
		);
		await assert.rejects(
			renderer.screenshot(
				snapshot,
				screenshotOptions({ region: "frame", frameId: "missing" }),
			),
		);
		await assert.rejects(
			renderer.screenshot(snapshot, screenshotOptions({ scale: 0 })),
		);
		await assert.rejects(
			renderer.screenshot(snapshot, screenshotOptions({ scale: Number.NaN })),
		);
		await assert.rejects(
			renderer.screenshot(
				snapshot,
				screenshotOptions({ maxWidth: Number.POSITIVE_INFINITY }),
			),
		);
		await assert.rejects(
			renderer.screenshot(snapshot, screenshotOptions({ maxWidth: 8_193 })),
		);
		await assert.rejects(
			renderer.screenshot(snapshot, screenshotOptions({ padding: -1 })),
		);
	},
);

test("large element payloads are rejected without allocating a browser scene", async () => {
	const elements = Array.from({ length: 10_001 }, (_, index) =>
		rectangle(`el-${index}`, index, 0),
	);
	await assert.rejects(
		renderer.screenshot({ elements }, screenshotOptions()),
		/too many|limit|large|maximum/iu,
	);
});

test(
	"large board dimensions are capped to requested pixel limits",
	browser,
	async () => {
		const result = await renderer.screenshot(
			{ elements: [rectangle("huge", -50_000, -50_000, 100_000, 100_000)] },
			screenshotOptions({
				scale: 4,
				maxWidth: 320,
				maxHeight: 180,
				background: "white",
			}),
		);
		assert.ok(result.width <= 320);
		assert.ok(result.height <= 180);
		assert.ok(result.width > 0 && result.height > 0);
		assert.ok(result.width * result.height <= 320 * 180);
		assert.ok(
			Number.isFinite(result.bounds.x) && Number.isFinite(result.bounds.width),
		);
	},
);

test(
	"zero-sized content produces a bounded one-pixel PNG",
	browser,
	async () => {
		const result = await renderer.screenshot(
			{ elements: [] },
			screenshotOptions(),
		);
		assert.equal(result.width, 1);
		assert.equal(result.height, 1);
		assert.deepEqual(result.bounds, { x: 0, y: 0, width: 0, height: 0 });
	},
);

test("caller abort is honored by expensive payload validation", async () => {
	const controller = new AbortController();
	controller.abort(new Error("cancelled"));
	await assert.rejects(
		renderer.screenshot(
			{ elements: [rectangle("abort")] },
			screenshotOptions(),
			controller.signal,
		),
		/reason|cancel|abort/iu,
	);
});
