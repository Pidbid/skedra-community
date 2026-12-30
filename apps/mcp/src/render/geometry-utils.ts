import type { CanvasElement } from "@skedra/canvas-core";
import type { Bounds, ElementMetrics, Point } from "./types.js";

export function unionBounds(
	elements: readonly ElementMetrics[],
): Bounds | null {
	if (!elements.length) return null;
	let left = Number.POSITIVE_INFINITY;
	let top = Number.POSITIVE_INFINITY;
	let right = Number.NEGATIVE_INFINITY;
	let bottom = Number.NEGATIVE_INFINITY;
	for (const { bounds } of elements) {
		left = Math.min(left, bounds.x);
		top = Math.min(top, bounds.y);
		right = Math.max(right, bounds.x + bounds.width);
		bottom = Math.max(bottom, bounds.y + bounds.height);
	}
	return { x: left, y: top, width: right - left, height: bottom - top };
}

/** Return a frame and every descendant frame/content element. */
export function frameElementIds(
	elements: readonly CanvasElement[],
	frameId: string,
): Set<string> {
	const byId = new Map(
		elements.map((element) => [element.id, element] as const),
	);
	const frame = byId.get(frameId);
	if (!frame)
		throw new Error("Unknown frame ID. Check get_board_canvas_state.");
	if (frame.type !== "frame")
		throw new Error("The requested ID is not a frame.");

	const selected = new Set<string>([frameId]);
	for (const element of elements) {
		const seen = new Set<string>();
		let parentId = element.frameId;
		while (parentId && !seen.has(parentId)) {
			if (parentId === frameId) {
				selected.add(element.id);
				break;
			}
			seen.add(parentId);
			parentId = byId.get(parentId)?.frameId;
		}
	}
	return selected;
}

export function pointBounds(points: readonly Point[]): Bounds {
	let left = Number.POSITIVE_INFINITY;
	let top = Number.POSITIVE_INFINITY;
	let right = Number.NEGATIVE_INFINITY;
	let bottom = Number.NEGATIVE_INFINITY;
	for (const { x, y } of points) {
		left = Math.min(left, x);
		top = Math.min(top, y);
		right = Math.max(right, x);
		bottom = Math.max(bottom, y);
	}
	return { x: left, y: top, width: right - left, height: bottom - top };
}

function turn(a: Point, b: Point, c: Point) {
	return (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
}

/** Outer envelope of a shape, its stroke, heads and any protruding labels. */
export function convexHull(points: Point[]): Point[] {
	if (points.length < 3) return points;
	points.sort((a, b) => a.x - b.x || a.y - b.y);
	const hull: Point[] = [];
	function append(point: Point, start: number) {
		while (
			hull.length >= start + 2 &&
			turn(hull[hull.length - 2], hull[hull.length - 1], point) <= 0
		) {
			hull.pop();
		}
		hull.push(point);
	}
	for (const point of points) append(point, 0);
	const upper = hull.length - 1;
	for (let i = points.length - 2; i >= 0; i--) append(points[i], upper);
	hull.pop();
	return hull;
}
