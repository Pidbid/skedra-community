import { withRenderPage } from "./browser.js";
import { MAX_ELEMENTS, capture } from "./capture.js";
import type {
	BoardMetrics,
	CanvasSnapshot,
	RenderService,
	ScreenshotOptions,
	TextMetrics,
	TextOptions,
} from "./types.js";

function validateSnapshot(snapshot: CanvasSnapshot) {
	if (
		!snapshot ||
		!Array.isArray(snapshot.elements) ||
		snapshot.elements.length > MAX_ELEMENTS
	)
		throw new Error(`Snapshot exceeds ${MAX_ELEMENTS} element limit.`);
}

export const renderer: RenderService = {
	async measureText(
		options: TextOptions,
		signal?: AbortSignal,
	): Promise<TextMetrics> {
		if (
			!options ||
			typeof options.text !== "string" ||
			options.text.length > 1_000_000
		)
			throw new Error(
				"text is required and must be at most 1000000 characters.",
			);
		for (const [name, value] of [
			["fontSize", options.fontSize],
			["maxWidth", options.maxWidth],
			["maxHeight", options.maxHeight],
		] as const) {
			if (value !== undefined && (!Number.isFinite(value) || value < 0))
				throw new Error(`${name} must be finite and non-negative.`);
		}
		return withRenderPage(
			(page) =>
				page.evaluate((input) => SkedraRender.measureText(input), options),
			signal,
		);
	},

	async measureElements(
		snapshot: CanvasSnapshot,
		signal?: AbortSignal,
	): Promise<BoardMetrics> {
		validateSnapshot(snapshot);
		const input: CanvasSnapshot = {
			elements: snapshot.elements,
			canvasBg: snapshot.canvasBg,
		};
		return withRenderPage(async (page) => {
			await page.evaluate((value) => SkedraRender.mount(value), input);
			return page.evaluate(() => SkedraRender.measure());
		}, signal);
	},

	async screenshot(
		snapshot: CanvasSnapshot,
		options: ScreenshotOptions,
		signal?: AbortSignal,
	) {
		validateSnapshot(snapshot);
		return withRenderPage((page) => capture(page, snapshot, options), signal);
	},
};
