import { createBaseCanvasElement } from "@skedra/canvas-core";
import { CanvasElementRenderer } from "@skedra/canvas-react";
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { pointBounds } from "./geometry-utils.js";
import type {
	Bounds,
	ElementMetrics,
	TextMetrics,
	TextOptions,
} from "./types.js";

type NodeMetrics = NonNullable<ElementMetrics["text"]>;
type FontInfo = Pick<TextMetrics, "resolvedFont" | "fontFallback">;

const fontCache = new Map<string, FontInfo>();
let fontProbe: CanvasRenderingContext2D | null = null;
const genericFamily =
	/^(?:serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-(?:serif|sans-serif|monospace|rounded)|math|emoji|fangsong)$/i;

// FontFaceSet.check alone returns true for nonexistent system fonts. A named
// face must also give the same advances with two different fallback families.
function fontInfo(style: CSSStyleDeclaration): FontInfo {
	const prefix = `${style.fontStyle} ${style.fontWeight} 64px `;
	const key = prefix + style.fontFamily;
	const cached = fontCache.get(key);
	if (cached) return cached;
	const info: FontInfo = { resolvedFont: null, fontFallback: false };
	const families =
		style.fontFamily.match(/(?:"(?:\\.|[^"\\])*"|[^,"])+/g) ?? [];
	for (const part of families) {
		const family = part.trim();
		if (genericFamily.test(family)) break;
		let canvas = fontProbe;
		if (!canvas) {
			const context = document.createElement("canvas").getContext("2d");
			if (!context) throw new Error("Unable to create a 2D canvas context");
			fontProbe = context;
			canvas = context;
		}
		const advance = (fallback: string) => {
			canvas.font = `${prefix}${family}, ${fallback}`;
			return canvas.measureText("WiilmM@01239").width;
		};
		if (
			document.fonts.check(prefix + family) &&
			advance("monospace") === advance("serif")
		) {
			info.resolvedFont = family.replace(/^"|"$/g, "");
			break;
		}
		info.fontFallback = true;
	}
	fontCache.set(key, info);
	return info;
}

function overflow(x: number, y: number) {
	// Chromium lays out in fractions of a CSS pixel, including the line leading.
	const tolerance = 1 / 32;
	const overflowX = x > tolerance;
	const overflowY = y > tolerance;
	return {
		overflowX,
		overflowY,
		overflowPx: overflowX || overflowY ? Math.max(x, y) : 0,
	};
}

/** Size a real TextBlock, preserving its whitespace, anonymous flex item and padding. */
export function measureText(options: TextOptions): TextMetrics {
	const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
	svg.style.cssText = "position:fixed;left:0;top:0;visibility:hidden";
	document.body.append(svg);
	const root = createRoot(svg);
	try {
		const element = createBaseCanvasElement(
			{ createId: () => "measure-text", stroke: "black" },
			{
				type: "text",
				text: options.text,
				fontSize: options.fontSize,
				fontFamily: options.fontFamily,
				fontWeight: options.fontWeight,
			},
		);
		flushSync(() =>
			root.render(
				createElement(CanvasElementRenderer, { element, isEditingText: false }),
			),
		);
		const node = svg.querySelector<HTMLElement>("foreignObject > div");
		if (!node) throw new Error("Rendered text node is missing");
		node.style.height = "auto";
		node.style.width = "max-content";
		node.style.maxWidth = "none";
		const naturalRect = node.getBoundingClientRect();
		const naturalWidth = naturalRect.width;
		const naturalHeight = naturalRect.height;
		if (options.maxWidth !== undefined)
			node.style.maxWidth = `${options.maxWidth}px`;
		const { width, height } = node.getBoundingClientRect();
		const style = getComputedStyle(node);
		const lineHeight = Number.parseFloat(style.lineHeight);
		const paddingY =
			Number.parseFloat(style.paddingTop) +
			Number.parseFloat(style.paddingBottom);
		const paddingX =
			Number.parseFloat(style.paddingLeft) +
			Number.parseFloat(style.paddingRight);
		const range = document.createRange();
		range.selectNodeContents(node);
		const requiredWidth = range.getBoundingClientRect().width + paddingX;
		const font = fontInfo(style);
		return {
			width,
			height,
			naturalWidth,
			naturalHeight,
			lineCount: Math.round((height - paddingY) / lineHeight),
			lineHeight,
			...overflow(
				requiredWidth - (options.maxWidth ?? width),
				height - (options.maxHeight ?? height),
			),
			...font,
			fontFallback:
				font.fontFallback || (!!options.fontFamily && !node.style.fontFamily),
		};
	} finally {
		root.unmount();
		svg.remove();
	}
}

function polygon({ x, y, width, height }: Bounds, matrix: DOMMatrix) {
	function project(u: number, v: number) {
		return {
			x: matrix.a * u + matrix.c * v + matrix.e,
			y: matrix.b * u + matrix.d * v + matrix.f,
		};
	}
	return [
		project(x, y),
		project(x + width, y),
		project(x + width, y + height),
		project(x, y + height),
	];
}
function projectRect(rect: DOMRectReadOnly, screenToWorld: DOMMatrix) {
	return polygon(
		{ x: rect.left, y: rect.top, width: rect.width, height: rect.height },
		screenToWorld,
	);
}

function measureSvg(node: SVGTextElement): NodeMetrics {
	const box = node.getBBox();
	const matrix = node.getCTM();
	if (!matrix) throw new Error("Text node transform is unavailable");
	const points = polygon(box, matrix);
	const bounds = pointBounds(points);
	const spans = node.getElementsByTagName("tspan");
	const lineCount = spans.length || 1;
	const lineHeight =
		spans.length > 1
			? Math.abs(
					spans[1].y.baseVal.getItem(0).value -
						spans[0].y.baseVal.getItem(0).value,
				)
			: box.height;
	return {
		width: box.width,
		height: box.height,
		naturalWidth: box.width,
		naturalHeight: box.height,
		lineCount,
		lineHeight,
		...overflow(0, 0),
		...fontInfo(getComputedStyle(node)),
		bounds,
		polygon: points,
		visibleBounds: bounds,
		visiblePolygon: points,
	};
}

function include(box: DOMRect, rect: DOMRectReadOnly) {
	const right = Math.max(box.right, rect.right);
	const bottom = Math.max(box.bottom, rect.bottom);
	box.x = Math.min(box.x, rect.left);
	box.y = Math.min(box.y, rect.top);
	box.width = right - box.x;
	box.height = bottom - box.y;
}

function intersect(a: DOMRectReadOnly, b: DOMRectReadOnly) {
	const x = Math.max(a.left, b.left);
	const y = Math.max(a.top, b.top);
	return new DOMRect(
		x,
		y,
		Math.max(0, Math.min(a.right, b.right) - x),
		Math.max(0, Math.min(a.bottom, b.bottom) - y),
	);
}

function measureHtml(node: HTMLElement, matrix: DOMMatrix): NodeMetrics {
	const host = node.getBoundingClientRect();
	const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
	const range = document.createRange();
	let full: DOMRect | undefined;
	let visible: DOMRect | undefined;
	let font: FontInfo | undefined;
	let lineCount = 0;
	let lineHeight = 0;
	let lastCenter = Number.NEGATIVE_INFINITY;
	let clippedX = 0;
	let clippedY = 0;
	// Use only text fragments: selecting a composite sticky/card as one range
	// would also return the boxes of its non-text children and flex wrappers.
	for (let text = walker.nextNode(); text; text = walker.nextNode()) {
		const parent = text.parentElement;
		if (!parent) throw new Error("Text node has no parent element");
		if (parent.closest("[data-ui-only]")) continue;
		const style = getComputedStyle(parent);
		let clip = host;
		let ancestor: HTMLElement | null = parent;
		while (ancestor && ancestor !== node) {
			if (getComputedStyle(ancestor).overflow !== "visible")
				clip = intersect(clip, ancestor.getBoundingClientRect());
			ancestor = ancestor.parentElement;
		}
		if (!ancestor) throw new Error("Text node is detached from its host");
		range.selectNodeContents(text);
		for (const fragment of range.getClientRects()) {
			const leading = Number.parseFloat(style.lineHeight) || fragment.height;
			const center = fragment.y + fragment.height / 2;
			// A wrapped line may have several runs (bidi, fallback fonts, or a newline).
			if (Math.abs(center - lastCenter) > leading / 2) {
				lineCount++;
				lastCenter = center;
			}
			lineHeight ||= leading;
			font ??= fontInfo(style);
			// The fragment is the browser's text box, not necessarily centered in
			// its CSS line. Synthesizing a box from leading would invent clipping.
			const part = intersect(fragment, clip);
			if (full) include(full, fragment);
			else full = fragment;
			if (part.height > 0 && part.width > 0) {
				if (visible) include(visible, part);
				else visible = part;
			}
			clippedX = Math.max(clippedX, fragment.width - part.width);
			clippedY = Math.max(clippedY, fragment.height - part.height);
		}
	}
	full ??= new DOMRect(host.x, host.y);
	visible ??= new DOMRect(host.x, host.y);
	const points = projectRect(full, matrix);
	const visiblePoints = projectRect(visible, matrix);
	let naturalWidth = full.width;
	if (lineCount > 1) {
		const width = node.style.width;
		try {
			node.style.width = "max-content";
			const style = getComputedStyle(node);
			naturalWidth =
				node.getBoundingClientRect().width -
				Number.parseFloat(style.paddingLeft) -
				Number.parseFloat(style.paddingRight);
		} finally {
			node.style.width = width;
		}
	}
	return {
		width: visible.width,
		height: visible.height,
		naturalWidth,
		naturalHeight: full.height,
		lineCount,
		lineHeight,
		...overflow(
			Math.max(clippedX, full.width - host.width),
			Math.max(clippedY, full.height - host.height),
		),
		...(font ?? fontInfo(getComputedStyle(node))),
		bounds: pointBounds(points),
		polygon: points,
		visibleBounds: pointBounds(visiblePoints),
		visiblePolygon: visiblePoints,
	};
}

export function measureNode(node: HTMLElement | SVGTextElement): NodeMetrics {
	if (node instanceof SVGTextElement) return measureSvg(node);
	const foreign = node.closest<SVGForeignObjectElement>("foreignObject");
	if (!foreign) {
		const box = node.getBoundingClientRect();
		const points = polygon(
			{ x: box.left, y: box.top, width: box.width, height: box.height },
			new DOMMatrix(),
		);
		const bounds = pointBounds(points);
		return {
			width: box.width,
			height: box.height,
			naturalWidth: box.width,
			naturalHeight: box.height,
			lineCount: 1,
			lineHeight: box.height,
			...overflow(0, 0),
			...fontInfo(getComputedStyle(node)),
			bounds,
			polygon: points,
			visibleBounds: bounds,
			visiblePolygon: points,
		};
	}
	const screenMatrix = foreign.getScreenCTM();
	const worldMatrix = foreign.getCTM();
	if (!screenMatrix || !worldMatrix) {
		const box = node.getBoundingClientRect();
		const points = polygon(
			{ x: box.left, y: box.top, width: box.width, height: box.height },
			new DOMMatrix(),
		);
		const bounds = pointBounds(points);
		return {
			width: box.width,
			height: box.height,
			naturalWidth: box.width,
			naturalHeight: box.height,
			lineCount: 1,
			lineHeight: box.height,
			...overflow(0, 0),
			...fontInfo(getComputedStyle(node)),
			bounds,
			polygon: points,
			visibleBounds: bounds,
			visiblePolygon: points,
		};
	}
	// Range rectangles are viewport (screen) coordinates. Convert them through
	// the SVG viewport so callers receive the canvas's unscaled world space.
	return measureHtml(node, worldMatrix.multiply(screenMatrix.inverse()));
}
