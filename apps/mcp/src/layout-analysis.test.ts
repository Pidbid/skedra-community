import assert from "node:assert/strict";
import test from "node:test";
import { createBaseCanvasElement } from "@skedra/canvas-core";
import { validateBoardLayout } from "./layout-analysis.js";

function element(
	id: string,
	options: Partial<Parameters<typeof createBaseCanvasElement>[1]> = {},
) {
	return createBaseCanvasElement(
		{ createId: () => id, stroke: "#000000" },
		{ type: "rectangle", x: 0, y: 0, width: 100, height: 100, ...options },
	);
}

test("reports heuristic text overflow as uncertain without mutating elements", () => {
	const text = element("text", {
		type: "text",
		text: "A very long label",
		width: 10,
		height: 10,
		fontSize: 16,
	});
	const before = structuredClone(text);
	const result = validateBoardLayout([text]);
	assert.equal(result.valid, false);
	assert.equal(result.uncertain, true);
	assert.equal(result.issues[0]?.type, "text_overflow");
	assert.deepEqual(text, before);
});

test("ignores overlap between text and its container and honors element filtering", () => {
	const shape = element("shape", { x: 0, y: 0, width: 100, height: 100 });
	const text = element("text", {
		type: "text",
		x: 0,
		y: 0,
		width: 80,
		height: 20,
		text: "ok",
		containerId: "shape",
	});
	const other = element("other", { x: 10, y: 10, width: 20, height: 20 });
	assert.equal(
		validateBoardLayout([shape, text]).issues.some(
			(issue) => issue.type === "text_overlap",
		),
		false,
	);
	assert.deepEqual(
		validateBoardLayout([shape, other], { elementIds: ["other"] }).issues,
		[],
	);
});

test("checks frame bounds, spacing, and contrast thresholds", () => {
	const frame = element("frame", {
		type: "frame",
		x: 0,
		y: 0,
		width: 50,
		height: 50,
	});
	const child = element("child", {
		x: 45,
		y: 45,
		width: 20,
		height: 20,
		frameId: "frame",
	});
	const text = element("label", {
		type: "text",
		text: "label",
		x: 100,
		y: 0,
		width: 40,
		height: 20,
		textColor: "#ffffff",
		stroke: "#ffffff",
		containerId: "background",
	});
	const background = element("background", {
		x: 100,
		y: 0,
		width: 40,
		height: 20,
		fill: "#ffffff",
	});
	const spacedA = element("spaced-a", { x: 275, y: 0, width: 20, height: 20 });
	const spacedB = element("spaced-b", { x: 250, y: 0, width: 20, height: 20 });
	const result = validateBoardLayout(
		[frame, child, text, background, spacedA, spacedB],
		{ minSpacing: 10, minContrast: 4.5 },
	);
	assert.equal(
		result.issues.some((issue) => issue.type === "frame_bounds"),
		true,
	);
	assert.equal(
		result.issues.some((issue) => issue.type === "insufficient_spacing"),
		true,
	);
	assert.equal(
		result.issues.some((issue) => issue.type === "contrast"),
		true,
	);
});
