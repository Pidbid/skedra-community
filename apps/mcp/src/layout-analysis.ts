import { type BBox, type CanvasElement, getBBox } from "@skedra/canvas-core";

export type LayoutIssueType =
	| "text_overflow"
	| "text_overlap"
	| "frame_bounds"
	| "connector_crossing"
	| "insufficient_spacing"
	| "contrast";

export interface LayoutIssue {
	type: LayoutIssueType;
	severity: "warning" | "error";
	elementIds: string[];
	message: string;
	overflowPx?: number;
	suggestion?: string;
	uncertain?: boolean;
}

export interface ValidateBoardLayoutOptions {
	elementIds?: readonly string[];
	groupId?: string;
	frameId?: string;
	minSpacing?: number;
	minContrast?: number;
}

export interface ValidateBoardLayoutResult {
	valid: boolean;
	issues: LayoutIssue[];
	uncertain: boolean;
}

const EPSILON = 1e-6;

function intersects(a: BBox, b: BBox): boolean {
	return (
		a.x < b.x + b.width - EPSILON &&
		a.x + a.width > b.x + EPSILON &&
		a.y < b.y + b.height - EPSILON &&
		a.y + a.height > b.y + EPSILON
	);
}

function edgeDistance(a: BBox, b: BBox): number {
	const dx = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width), 0);
	const dy = Math.max(b.y - (a.y + a.height), a.y - (b.y + b.height), 0);
	return Math.max(dx, dy);
}

function textExtent(element: CanvasElement): {
	width: number;
	height: number;
	uncertain: boolean;
} {
	const text = element.text ?? "";
	const fontSize = Math.max(1, element.fontSize ?? 16);
	const lineHeight = Math.max(1, element.lineHeight ?? 1.2);
	const lines = text.split(/\r?\n/);
	// This intentionally mirrors the renderer's average glyph metric without requiring a browser.
	const averageGlyph = fontSize * (element.fontWeight === "bold" ? 0.62 : 0.58);
	const width = Math.max(
		0,
		...lines.map((line) => [...line].length * averageGlyph),
	);
	const height = lines.length * fontSize * lineHeight;
	return { width, height, uncertain: true };
}

function parseColor(
	value: string | undefined,
): [number, number, number] | null {
	if (!value || value === "transparent" || value === "none") return null;
	const hex = value.trim().replace(/^#/, "");
	if (/^[0-9a-f]{3}$/i.test(hex))
		return [
			Number.parseInt(hex[0] + hex[0], 16),
			Number.parseInt(hex[1] + hex[1], 16),
			Number.parseInt(hex[2] + hex[2], 16),
		];
	if (/^[0-9a-f]{6}$/i.test(hex))
		return [
			Number.parseInt(hex.slice(0, 2), 16),
			Number.parseInt(hex.slice(2, 4), 16),
			Number.parseInt(hex.slice(4, 6), 16),
		];
	const rgb = value.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
	return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] : null;
}

function contrast(a: string | undefined, b: string | undefined): number | null {
	const first = parseColor(a);
	const second = parseColor(b);
	if (!first || !second) return null;
	const luminance = ([r, g, bl]: [number, number, number]) => {
		const channels = [r, g, bl]
			.map((v) => v / 255)
			.map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
		return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
	};
	const l1 = luminance(first);
	const l2 = luminance(second);
	return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function segmentsCross(a: CanvasElement, b: CanvasElement): boolean {
	if (!a.points || a.points.length < 2 || !b.points || b.points.length < 2)
		return false;
	const point = (e: CanvasElement, p: [number, number]) =>
		[e.x + p[0], e.y + p[1]] as const;
	const ccw = (
		p: readonly number[],
		q: readonly number[],
		r: readonly number[],
	) => (r[1] - p[1]) * (q[0] - p[0]) > (q[1] - p[1]) * (r[0] - p[0]);
	for (let i = 1; i < a.points.length; i++) {
		const p1 = point(a, a.points[i - 1]);
		const p2 = point(a, a.points[i]);
		for (let j = 1; j < b.points.length; j++) {
			const q1 = point(b, b.points[j - 1]);
			const q2 = point(b, b.points[j]);
			if (
				ccw(p1, q1, q2) !== ccw(p2, q1, q2) &&
				ccw(p1, p2, q1) !== ccw(p1, p2, q2)
			)
				return true;
		}
	}
	return false;
}

export function validateBoardLayout(
	elements: readonly CanvasElement[],
	options: ValidateBoardLayoutOptions = {},
): ValidateBoardLayoutResult {
	const requested = options.elementIds ? new Set(options.elementIds) : null;
	const selected = elements.filter(
		(element) =>
			(!requested || requested.has(element.id)) &&
			(!options.groupId || element.groupId === options.groupId) &&
			(!options.frameId || element.frameId === options.frameId),
	);
	const issues: LayoutIssue[] = [];
	let uncertain = false;
	const add = (issue: LayoutIssue) => {
		issues.push(issue);
		if (issue.uncertain) uncertain = true;
	};
	const boxes = new Map(selected.map((e) => [e.id, getBBox(e)]));
	const frames = selected.filter((e) => e.type === "frame");

	for (const text of selected.filter(
		(e) => e.type === "text" && typeof e.text === "string",
	)) {
		const extent = textExtent(text);
		const overflowX = Math.max(0, extent.width - text.width);
		const overflowY = Math.max(0, extent.height - text.height);
		if (overflowX > EPSILON || overflowY > EPSILON)
			add({
				type: "text_overflow",
				severity: "warning",
				elementIds: [text.id],
				message: `Text exceeds its bounds by ${Math.ceil(Math.max(overflowX, overflowY))}px`,
				overflowPx: Math.ceil(Math.max(overflowX, overflowY)),
				suggestion: "Increase the text bounds or reduce the font size.",
				uncertain: extent.uncertain,
			});
	}
	for (const frame of frames) {
		const frameBox = boxes.get(frame.id);
		if (!frameBox) continue;
		for (const child of selected.filter((e) => e.frameId === frame.id)) {
			const box = boxes.get(child.id);
			if (!box) continue;
			const overflow = Math.max(
				frameBox.x - box.x,
				frameBox.y - box.y,
				box.x + box.width - (frameBox.x + frameBox.width),
				box.y + box.height - (frameBox.y + frameBox.height),
				0,
			);
			if (overflow > EPSILON)
				add({
					type: "frame_bounds",
					severity: "warning",
					elementIds: [frame.id, child.id],
					message: "Element extends outside its frame bounds.",
					overflowPx: Math.ceil(overflow),
					suggestion: "Move or resize the element so it fits inside the frame.",
				});
		}
	}
	const textElements = selected.filter((e) => e.type === "text");
	for (let i = 0; i < textElements.length; i++)
		for (let j = i + 1; j < textElements.length; j++) {
			const a = textElements[i];
			const b = textElements[j];
			if (
				(a.groupId && a.groupId === b.groupId) ||
				(a.frameId && a.frameId === b.frameId) ||
				a.containerId === b.id ||
				b.containerId === a.id
			)
				continue;
			const aBox = boxes.get(a.id);
			const bBox = boxes.get(b.id);
			if (!aBox || !bBox) continue;
			if (intersects(aBox, bBox))
				add({
					type: "text_overlap",
					severity: "error",
					elementIds: [a.id, b.id],
					message: "Text elements overlap.",
					suggestion: "Move the labels apart or reduce their bounds.",
				});
		}
	const connectors = selected.filter(
		(e) => e.type === "line" || e.type === "arrow" || e.type === "freehand",
	);
	for (let i = 0; i < connectors.length; i++)
		for (let j = i + 1; j < connectors.length; j++)
			if (segmentsCross(connectors[i], connectors[j]))
				add({
					type: "connector_crossing",
					severity: "warning",
					elementIds: [connectors[i].id, connectors[j].id],
					message: "Connectors cross each other.",
					suggestion: "Reroute one connector or add a bend.",
				});
	const minSpacing = options.minSpacing ?? 0;
	if (minSpacing > 0)
		for (let i = 0; i < selected.length; i++)
			for (let j = i + 1; j < selected.length; j++) {
				const a = selected[i];
				const b = selected[j];
				if (
					a.type === "frame" ||
					b.type === "frame" ||
					(a.frameId && a.frameId === b.frameId) ||
					(a.groupId && a.groupId === b.groupId)
				)
					continue;
				const aBox = boxes.get(a.id);
				const bBox = boxes.get(b.id);
				if (!aBox || !bBox) continue;
				const distance = edgeDistance(aBox, bBox);
				if (distance < minSpacing && !intersects(aBox, bBox))
					add({
						type: "insufficient_spacing",
						severity: "warning",
						elementIds: [a.id, b.id],
						message: `Elements are only ${Math.ceil(distance)}px apart.`,
						suggestion: `Increase spacing to at least ${minSpacing}px.`,
					});
			}
	const minContrast = options.minContrast ?? 4.5;
	for (const text of textElements) {
		const textBox = boxes.get(text.id);
		if (!textBox) continue;
		const background =
			selected.find((e) => e.id === text.containerId) ??
			selected
				.filter((e) => {
					if (e.type === "text") return false;
					const elementBox = boxes.get(e.id);
					return elementBox !== undefined && intersects(elementBox, textBox);
				})
				.sort((a, b) => b.width * b.height - a.width * a.height)[0];
		const ratio = contrast(text.textColor ?? text.stroke, background?.fill);
		if (ratio !== null && ratio < minContrast)
			add({
				type: "contrast",
				severity: "warning",
				elementIds: background ? [text.id, background.id] : [text.id],
				message: `Text contrast is ${ratio.toFixed(2)}:1, below ${minContrast}:1.`,
				suggestion: "Use a higher-contrast text or background color.",
			});
	}
	return { valid: issues.length === 0, issues, uncertain };
}
