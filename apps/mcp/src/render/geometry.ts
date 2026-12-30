import {
	arrowHeadLengthForType,
	type CanvasElement,
	getUntransformedBBox,
	transformCanvasElementPoint,
} from "@skedra/canvas-core";
import { convexHull, pointBounds, unionBounds } from "./geometry-utils.js";
import { displayElements } from "./native.js";
import { measureNode } from "./text.js";
import type { BoardMetrics, Bounds, ElementMetrics, Point } from "./types.js";

function corners({ x, y, width, height }: Bounds, padding = 0): Point[] {
	const right = x + width + padding;
	const bottom = y + height + padding;
	return [
		{ x: x - padding, y: y - padding },
		{ x: right, y: y - padding },
		{ x: right, y: bottom },
		{ x: x - padding, y: bottom },
	];
}

// The unscaled root viewport is the canvas coordinate system. Return plain
// objects: browser DOMPoints don't serialize as coordinate pairs over CDP.
function project({ x, y }: Point, matrix: DOMMatrix): Point {
	return {
		x: matrix.a * x + matrix.c * y + matrix.e,
		y: matrix.b * x + matrix.d * y + matrix.f,
	};
}

function samplePath(node: SVGGeometryElement, matrix: DOMMatrix): Point[] {
	const length = node.getTotalLength();
	if (!length) {
		const box = node.getBBox();
		return corners(box).map((point) => project(point, matrix));
	}
	const start = node.getPointAtLength(0);
	const end = node.getPointAtLength(length);
	const points = [project(start, matrix)];
	// The arc and its chord bound the maximum deviation from the chord.
	// Subdivide bends, not straight runs, with a hard cap on native DOM calls.
	function segment(
		a: DOMPoint,
		b: DOMPoint,
		offset: number,
		span: number,
		depth: number,
	) {
		const chord = Math.hypot(a.x - b.x, a.y - b.y);
		if (
			depth < 9 &&
			span - chord > 0.0001 &&
			span * span - chord * chord > 0.25
		) {
			const half = span / 2;
			const middle = node.getPointAtLength(offset + half);
			segment(a, middle, offset, half, depth + 1);
			segment(middle, b, offset + half, half, depth + 1);
		} else {
			points.push(project(b, matrix));
		}
	}
	segment(start, end, 0, length, 0);
	return points;
}

const normals = Array.from({ length: 16 }, (_, i) => {
	const angle = (i * Math.PI) / 8;
	return { x: Math.cos(angle), y: Math.sin(angle) };
});

// Blink's getBBox omits strokes. For round caps and joins, offset the
// outermost point along each normal, including the four axis extrema.
function addStroke(
	outline: Point[],
	points: Point[],
	radius: number,
	matrix: DOMMatrix,
	nonScaling: boolean,
) {
	if (!radius) {
		for (const point of points) outline.push(point);
		return;
	}
	for (const { x, y } of normals) {
		let extreme = points[0];
		for (const point of points) {
			if ((point.x - extreme.x) * x + (point.y - extreme.y) * y > 0)
				extreme = point;
		}
		const scale = nonScaling
			? 1
			: Math.hypot(matrix.a * x + matrix.b * y, matrix.c * x + matrix.d * y);
		outline.push({
			x: extreme.x + radius * scale * x,
			y: extreme.y + radius * scale * y,
		});
	}
}

function painted(color: string, opacity: string) {
	return color !== "none" && !color.endsWith(", 0)") && Number(opacity) > 0;
}

function measureElement(
	element: CanvasElement,
	host?: SVGGElement,
): ElementMetrics {
	const outline: Point[] = [];
	let text: ElementMetrics["text"];
	let label: SVGTextElement | undefined;
	let path: Point[] | undefined;
	const connector =
		element.type === "line" ||
		element.type === "arrow" ||
		element.type === "freehand";
	const nodes = host?.querySelectorAll<SVGGraphicsElement>(
		"rect, circle, ellipse, polygon, path, line, image, text, foreignObject",
	);
	for (const node of nodes ?? []) {
		// Clip definitions, pattern fills under their outline and UI hit targets
		// must not enlarge the visible footprint of the element.
		if (node.closest("defs, g[clip-path], [data-ui-only], foreignObject *"))
			continue;
		const matrix = node.getCTM();
		if (!matrix) continue;
		// Cross-realm SVG nodes may not satisfy the constructor checks.
		const tag = node.tagName.toLowerCase();
		const isForeignObject =
			node instanceof SVGForeignObjectElement || tag === "foreignobject";
		const isPath = node instanceof SVGPathElement || tag === "path";
		const isLine = node instanceof SVGLineElement || tag === "line";
		const isPolygon = node instanceof SVGPolygonElement || tag === "polygon";
		const isCircle = node instanceof SVGCircleElement || tag === "circle";
		const isEllipse = node instanceof SVGEllipseElement || tag === "ellipse";
		const isRect = node instanceof SVGRectElement || tag === "rect";
		if (isForeignObject) {
			const content = node.firstElementChild;
			if (content instanceof HTMLElement && content.textContent) {
				const measured = measureNode(content);
				text ??= measured;
				outline.push(...measured.visiblePolygon);
			}
			if (!node.querySelector("img")) continue;
		}
		const style = getComputedStyle(node);
		if (Number(style.opacity) === 0) continue;
		const strokeWidth = Number.parseFloat(style.strokeWidth);
		const stroke = painted(style.stroke, style.strokeOpacity)
			? (Number.isFinite(strokeWidth) ? strokeWidth : element.strokeWidth) / 2
			: 0;
		if (
			(node instanceof SVGGeometryElement ||
				isPath ||
				isLine ||
				isPolygon ||
				isCircle ||
				isEllipse ||
				isRect) &&
			!stroke &&
			!painted(style.fill, style.fillOpacity)
		)
			continue;
		if (node instanceof SVGTextElement) label ??= node;

		if (isPolygon) {
			const points = Array.from((node as SVGPolygonElement).points, (p) =>
				project(p, matrix),
			);
			if (points.length) addStroke(outline, points, stroke, matrix, false);
		} else if (
			isPath ||
			isLine ||
			isEllipse ||
			isCircle ||
			(isRect &&
				matrix.b !== 0 &&
				((node as SVGRectElement).rx.baseVal.value > 0 ||
					(node as SVGRectElement).ry.baseVal.value > 0))
		) {
			const points = samplePath(node as SVGGeometryElement, matrix);
			// The first path is the shaft; arrowheads belong only to the outline.
			if (tag === "path" || (connector && isLine)) path ??= points;
			addStroke(
				outline,
				points,
				stroke,
				matrix,
				style.vectorEffect === "non-scaling-stroke",
			);
		} else {
			// A cropped image's native image box includes pixels outside its clip.
			const box =
				node instanceof SVGImageElement && node.hasAttribute("clip-path")
					? element
					: node.getBBox();
			if (isRect) {
				// Expand in rendered space so rotated rectangles include their
				// visible stroke instead of relying on local-axis padding.
				addStroke(
					outline,
					corners(box),
					stroke,
					matrix,
					style.vectorEffect === "non-scaling-stroke",
				);
			} else {
				for (const point of corners(box, stroke))
					outline.push(project(point, matrix));
			}
		}
	}
	if (
		element.type === "rectangle" &&
		element.stroke !== "transparent" &&
		element.stroke !== "none"
	) {
		const stroke = Number.isFinite(element.strokeWidth)
			? element.strokeWidth / 2
			: 0;
		outline.push(
			...corners(getUntransformedBBox(element), stroke).map((point) =>
				transformCanvasElementPoint(element, point),
			),
		);
	}

	const points = element.points ?? [];
	if (element.type === "arrow" && points.length >= 2) {
		// Dot heads are circles, but browser geometry can omit their painted
		// bounds in the host subtree. Add exact cardinal points as a fallback.
		const filled = element.arrowHeadFilled ?? true;
		const heads = [
			[element.arrowHeadStart, points[0]],
			[element.arrowHeadEnd, points[points.length - 1]],
		] as const;
		for (const [type, [x, y]] of heads) {
			if (type !== "dot") continue;
			const radius =
				arrowHeadLengthForType(type, element.arrowHeadScale) / 2.5 +
				(filled ? 0 : (element.strokeWidth ?? 0) / 2);
			const center = transformCanvasElementPoint(element, {
				x: element.x + x,
				y: element.y + y,
			});
			outline.push(
				{ x: center.x - radius, y: center.y },
				{ x: center.x + radius, y: center.y },
				{ x: center.x, y: center.y - radius },
				{ x: center.x, y: center.y + radius },
			);
		}
	}
	if (!text && label) text = measureNode(label);
	// The renderer can emit an empty host (empty text), or no host at all
	// (e.g. an unfinished line). Keep the element addressable in both cases.
	const polygon = outline.length
		? convexHull(outline)
		: corners(getUntransformedBBox(element)).map((p) =>
				transformCanvasElementPoint(element, p),
			);
	if (!path && connector && element.points && element.points.length >= 2) {
		path = element.points.map(([x, y]) =>
			transformCanvasElementPoint(element, {
				x: element.x + x,
				y: element.y + y,
			}),
		);
	}
	return { id: element.id, bounds: pointBounds(polygon), polygon, text, path };
}

export function measure(): BoardMetrics {
	const hosts = new Map<string, SVGGElement>();
	for (const node of document.querySelectorAll<SVGGElement>(
		"svg#skedra-render [data-element-id]",
	)) {
		const elementId = node.dataset.elementId;
		if (elementId) hosts.set(elementId, node);
	}
	// Native frames and their descendants are siblings in display order.
	const elements = displayElements().map((element) =>
		measureElement(element, hosts.get(element.id)),
	);
	return { elements, bounds: unionBounds(elements) };
}
