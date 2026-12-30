import assert from "node:assert/strict";
import test from "node:test";
import {
	type CanvasElement,
	createBaseCanvasElement,
} from "@skedra/canvas-core";
import {
	planAlign,
	planAutoLayout,
	planDuplicateGroup,
	planFitContainer,
	planMoveGroup,
} from "./layout-ops.js";

function element(
	id: string,
	x: number,
	y: number,
	extra: Partial<CanvasElement> = {},
): CanvasElement {
	return createBaseCanvasElement(
		{ createId: () => id, stroke: "#111111" },
		{ type: "rectangle", x, y, width: 20, height: 10, ...extra },
	);
}

test("align respects locked elements", () => {
	const elements = [
		element("a", 0, 0),
		element("b", 40, 20, { locked: true }),
		element("c", 80, 30),
	];
	const plan = planAlign(elements, {
		elementIds: ["a", "b", "c"],
		edge: "top",
	});
	assert.equal(plan.changed, true);
	assert.equal(
		plan.updates.some((update) => update.id === "b"),
		false,
	);
	assert.equal(plan.updates.find((update) => update.id === "c")?.changes.y, 0);
});

test("move group only changes selected group members", () => {
	const elements = [
		element("a", 0, 0, { groupId: "g" }),
		element("b", 20, 0, { groupId: "g" }),
		element("outside", 100, 0),
	];
	const plan = planMoveGroup(elements, { elementIds: ["a"], dx: 5, dy: 7 });
	assert.deepEqual(plan.updates.map((update) => update.id).sort(), ["a"]);
	assert.equal(
		plan.updates.some((update) => update.id === "outside"),
		false,
	);
});

test("duplicate regenerates nested frame descendants and relationship IDs", () => {
	const source = [
		element("frame", 0, 0, { type: "frame" }),
		element("nested-frame", 10, 10, {
			type: "frame",
			frameId: "frame",
		}),
		element("shape", 20, 20, {
			frameId: "nested-frame",
			groupId: "group",
			startBinding: { elementId: "nested-frame" },
		}),
	];
	const plan = planDuplicateGroup(source, {
		elementIds: ["frame"],
		dx: 10,
		dy: 10,
	});
	assert.equal(plan.created.length, 3);
	assert.equal(new Set(plan.created.map((item) => item.id)).size, 3);
	const copiedShape = plan.created.find(
		(item) => item.type === "rectangle" && item.frameId,
	);
	assert.ok(copiedShape);
	const copiedRootFrame = plan.created.find(
		(item) => item.type === "frame" && !item.frameId,
	);
	const copiedNestedFrame = plan.created.find(
		(item) => item.type === "frame" && item.frameId,
	);
	assert.ok(copiedRootFrame);
	assert.ok(copiedNestedFrame);
	assert.equal(copiedNestedFrame.frameId, copiedRootFrame.id);
	assert.equal(copiedShape.frameId, copiedNestedFrame.id);
	assert.notEqual(copiedShape.frameId, "nested-frame");
	assert.notEqual(copiedShape.groupId, "group");
	assert.equal(copiedShape.startBinding?.elementId, copiedNestedFrame.id);
});

test("fit container uses direct frame children and padding", () => {
	const elements = [
		element("frame", 0, 0, { type: "frame", width: 1, height: 1 }),
		element("child", 10, 20, { frameId: "frame", width: 30, height: 40 }),
	];
	const plan = planFitContainer(elements, { containerId: "frame", padding: 5 });
	assert.deepEqual(plan.updates[0]?.changes, {
		x: 5,
		y: 15,
		width: 40,
		height: 50,
	});
});

test("auto layout places items with the requested gap", () => {
	const elements = [element("a", 100, 0), element("b", 0, 0)];
	const plan = planAutoLayout(elements, {
		elementIds: ["a", "b"],
		direction: "horizontal",
		gap: 10,
	});
	const finalPositions = new Map(
		elements.map((item) => [item.id, { x: item.x, y: item.y }]),
	);
	for (const update of plan.updates) {
		const current = finalPositions.get(update.id);
		if (!current) continue;
		finalPositions.set(update.id, {
			x: update.changes.x ?? current.x,
			y: update.changes.y ?? current.y,
		});
	}
	assert.equal(finalPositions.get("b")?.x, 0);
	assert.equal(finalPositions.get("a")?.x, 30);
});

test("auto layout synchronizes bound arrow endpoints", () => {
	const elements = [
		element("target", 100, 0),
		element("other", 0, 0),
		element("arrow", 120, 5, {
			type: "arrow",
			width: 20,
			height: 0,
			points: [
				[0, 0],
				[20, 0],
			],
			startBinding: { elementId: "target", fixedPoint: [1, 0.5] },
		}),
	];
	const plan = planAutoLayout(elements, {
		elementIds: ["target", "other"],
		direction: "horizontal",
		gap: 10,
	});

	assert.equal(
		plan.updates.find((update) => update.id === "target")?.changes.x,
		30,
	);
	const arrowUpdate = plan.updates.find((update) => update.id === "arrow");
	assert.deepEqual(arrowUpdate?.changes, {
		x: 50,
		width: 90,
		points: [
			[0, 0],
			[90, 0],
		],
	});
});
