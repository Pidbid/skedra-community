import type { CanvasElement } from "@skedra/canvas-core";
import type { Page } from "puppeteer-core";
import { frameElementIds, unionBounds } from "./geometry-utils.js";
import type {
	Bounds,
	CanvasSnapshot,
	ScreenshotOptions,
	ScreenshotResult,
} from "./types.js";

const MAX_ELEMENTS = 10_000;
const MAX_DIMENSION = 8192;
const MAX_PIXELS = 16_777_216;

function finite(
	value: number,
	name: string,
	min = Number.NEGATIVE_INFINITY,
): number {
	if (!Number.isFinite(value) || value < min)
		throw new Error(
			`${name} must be finite${min !== Number.NEGATIVE_INFINITY ? ` and >= ${min}` : ""}.`,
		);
	return value;
}
function checkSnapshot(snapshot: CanvasSnapshot) {
	if (!snapshot || !Array.isArray(snapshot.elements))
		throw new Error("Invalid canvas snapshot.");
	if (snapshot.elements.length > MAX_ELEMENTS)
		throw new Error(`Too many elements (maximum ${MAX_ELEMENTS}).`);
	const ids = new Set<string>();
	for (const element of snapshot.elements) {
		if (
			!element ||
			typeof element.id !== "string" ||
			!element.id ||
			ids.has(element.id)
		)
			throw new Error("Canvas elements must have unique IDs.");
		ids.add(element.id);
	}
}
function checkOptions(options: ScreenshotOptions) {
	if (
		!options ||
		!["content", "bounds", "elements", "frame"].includes(options.region)
	)
		throw new Error("Invalid screenshot region.");
	finite(options.padding, "padding", 0);
	finite(options.scale, "scale", Number.MIN_VALUE);
	finite(options.maxWidth, "maxWidth", 1);
	finite(options.maxHeight, "maxHeight", 1);
	if (options.maxWidth > MAX_DIMENSION || options.maxHeight > MAX_DIMENSION)
		throw new Error(`Maximum dimensions are ${MAX_DIMENSION}px.`);
	if (options.region === "bounds") {
		if (!options.bounds)
			throw new Error("bounds is required for region=bounds.");
		for (const key of ["x", "y", "width", "height"] as const)
			finite(
				options.bounds[key],
				`bounds.${key}`,
				key === "width" || key === "height" ? 0 : Number.NEGATIVE_INFINITY,
			);
	}
	if (
		options.region === "elements" &&
		(!options.elementIds?.length || options.elementIds.length > MAX_ELEMENTS)
	)
		throw new Error("elementIds must contain between 1 and 10000 IDs.");
	if (options.region === "frame" && !options.frameId)
		throw new Error("frameId is required for region=frame.");
}

/** Capture a native-rendered snapshot using an already isolated render page. */
export async function capture(
	page: Page,
	snapshot: CanvasSnapshot,
	options: ScreenshotOptions,
): Promise<ScreenshotResult> {
	checkSnapshot(snapshot);
	checkOptions(options);
	const byId = new Map(
		snapshot.elements.map((element) => [element.id, element] as const),
	);
	let selected: readonly CanvasElement[] = snapshot.elements;
	if (options.region === "elements") {
		const ids = options.elementIds;
		if (!ids)
			throw new Error("elementIds must contain between 1 and 10000 IDs.");
		const unique = new Set(ids);
		if (unique.size !== ids.length)
			throw new Error("elementIds must be unique.");
		for (const id of ids)
			if (!byId.has(id)) throw new Error(`Unknown element ID: ${id}`);
		selected = ids.map((id) => {
			const element = byId.get(id);
			if (!element) throw new Error(`Unknown element ID: ${id}`);
			return element;
		});
	} else if (options.region === "frame") {
		const frameId = options.frameId;
		if (!frameId) throw new Error("frameId is required for region=frame.");
		const ids = frameElementIds(snapshot.elements, frameId);
		selected = snapshot.elements.filter((element) => ids.has(element.id));
	}
	if (selected.length > MAX_ELEMENTS)
		throw new Error(`Too many elements (maximum ${MAX_ELEMENTS}).`);
	const renderSnapshot: CanvasSnapshot = {
		elements: selected,
		canvasBg: snapshot.canvasBg,
	};
	await page.evaluate((input) => SkedraRender.mount(input), renderSnapshot);
	const metrics = await page.evaluate(() => SkedraRender.measure());
	let bounds: Bounds | null;
	if (options.region === "bounds") {
		const requestedBounds = options.bounds;
		if (!requestedBounds)
			throw new Error("bounds is required for region=bounds.");
		bounds = { ...requestedBounds };
	} else bounds = unionBounds(metrics.elements);
	if (!bounds) bounds = { x: 0, y: 0, width: 0, height: 0 };
	const padding = options.padding;
	bounds = {
		x: bounds.x - padding,
		y: bounds.y - padding,
		width: bounds.width + padding * 2,
		height: bounds.height + padding * 2,
	};
	for (const key of ["x", "y", "width", "height"] as const)
		if (!Number.isFinite(bounds[key]))
			throw new Error("Screenshot bounds are not finite.");
	const scale = Math.min(
		options.scale,
		options.maxWidth / Math.max(1, bounds.width),
		options.maxHeight / Math.max(1, bounds.height),
		Math.sqrt(
			MAX_PIXELS / (Math.max(1, bounds.width) * Math.max(1, bounds.height)),
		),
	);
	let width = Math.max(
		1,
		Math.min(
			options.maxWidth,
			MAX_DIMENSION,
			Math.ceil(Math.max(0, bounds.width) * scale),
		),
	);
	let height = Math.max(
		1,
		Math.min(
			options.maxHeight,
			MAX_DIMENSION,
			Math.ceil(Math.max(0, bounds.height) * scale),
		),
	);
	if (width * height > MAX_PIXELS) {
		const factor = Math.sqrt(MAX_PIXELS / (width * height));
		width = Math.max(1, Math.floor(width * factor));
		height = Math.max(1, Math.floor(height * factor));
		while (width * height > MAX_PIXELS) height--;
	}
	// Keep the viewport in world coordinates; Chromium performs the final PNG crop.
	const background =
		options.background === "white"
			? "#ffffff"
			: options.background === "transparent"
				? "transparent"
				: snapshot.canvasBg || "#ffffff";
	await page.evaluate(
		(input) =>
			SkedraRender.viewport(
				input.bounds,
				input.width,
				input.height,
				input.background,
			),
		{
			bounds,
			width,
			height,
			background,
		},
	);
	const png = (await page.screenshot({
		type: "png",
		encoding: "base64",
		clip: { x: 0, y: 0, width, height },
		omitBackground: options.background === "transparent",
	})) as string;
	return { png, width, height, bounds };
}

export { MAX_ELEMENTS, MAX_DIMENSION, MAX_PIXELS };
