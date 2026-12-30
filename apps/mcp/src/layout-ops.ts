import { randomUUID } from "node:crypto";
import {
	buildCanvasBindingSyncUpdates,
	getAlignmentUpdates,
	getBBox,
	getCombinedBBox,
	getDistributionUpdates,
} from "@skedra/canvas-core";
import type {
	AlignEdge,
	CanvasElement,
	CanvasElementBinding,
	CanvasElementUpdate,
	DistributionAxis,
} from "@skedra/canvas-core";

export interface LayoutOperationResult {
	updates: CanvasElementUpdate[];
	created: CanvasElement[];
	deleteIds: string[];
	issues: string[];
	changed: boolean;
}

export interface AlignOperation {
	elementIds?: string[];
	edge?: AlignEdge;
	alignment?: AlignEdge;
	referenceId?: string;
}

export interface DistributeOperation {
	elementIds?: string[];
	axis?: DistributionAxis;
	gap?: number;
}

export interface FitContainerOperation {
	containerId?: string;
	elementIds?: string[];
	padding?:
		| number
		| { top?: number; right?: number; bottom?: number; left?: number };
}

export interface MoveGroupOperation {
	elementIds?: string[];
	dx?: number;
	dy?: number;
	groupId?: string;
}

export interface DuplicateGroupOperation extends MoveGroupOperation {
	offset?: { x?: number; y?: number };
}

export interface AutoLayoutOperation {
	containerId?: string;
	elementIds?: string[];
	direction?: "horizontal" | "vertical";
	gap?: number;
	padding?:
		| number
		| { top?: number; right?: number; bottom?: number; left?: number };
	align?: "start" | "center" | "end" | "stretch";
	justify?:
		| "start"
		| "center"
		| "end"
		| "space-between"
		| "space-around"
		| "space-evenly";
	sizeMode?: "natural" | "equal" | "equal-width" | "equal-height";
	equalSize?: boolean;
	wrap?: number | boolean;
}

const emptyResult = (): LayoutOperationResult => ({
	updates: [],
	created: [],
	deleteIds: [],
	issues: [],
	changed: false,
});

function result(
	updates: CanvasElementUpdate[],
	created: CanvasElement[] = [],
	issues: string[] = [],
): LayoutOperationResult {
	const merged = new Map<string, Partial<CanvasElement>>();
	for (const update of updates) {
		if (Object.keys(update.changes).length === 0) continue;
		merged.set(update.id, {
			...(merged.get(update.id) ?? {}),
			...update.changes,
		});
	}
	const compact = [...merged.entries()].map(([id, changes]) => ({
		id,
		changes,
	}));
	return {
		updates: compact,
		created,
		deleteIds: [],
		issues,
		changed: compact.length > 0 || created.length > 0,
	};
}

function selectedElements(
	elements: CanvasElement[],
	ids?: string[],
	groupId?: string,
): CanvasElement[] {
	if (groupId) return elements.filter((element) => element.groupId === groupId);
	if (!ids || ids.length === 0) return [...elements];
	const wanted = new Set(ids);
	return elements.filter((element) => wanted.has(element.id));
}

function unlockedUpdates(
	elements: CanvasElement[],
	updates: CanvasElementUpdate[],
): CanvasElementUpdate[] {
	const byId = new Map(elements.map((element) => [element.id, element]));
	return updates
		.filter((update) => !byId.get(update.id)?.locked)
		.map((update) => {
			const current = byId.get(update.id);
			if (!current) return update;
			const changes = Object.fromEntries(
				Object.entries(update.changes).filter(
					([key, value]) =>
						(current as unknown as Record<string, unknown>)[key] !== value,
				),
			) as Partial<CanvasElement>;
			return { id: update.id, changes };
		});
}

function paddingValue(value: FitContainerOperation["padding"]): {
	top: number;
	right: number;
	bottom: number;
	left: number;
} {
	if (typeof value === "number")
		return { top: value, right: value, bottom: value, left: value };
	return {
		top: value?.top ?? 0,
		right: value?.right ?? 0,
		bottom: value?.bottom ?? 0,
		left: value?.left ?? 0,
	};
}

function moveChanges(
	elements: CanvasElement[],
	dx: number,
	dy: number,
): CanvasElementUpdate[] {
	return elements.map((element) => ({
		id: element.id,
		changes: { x: element.x + dx, y: element.y + dy },
	}));
}

export function planAlign(
	elements: CanvasElement[],
	operation: AlignOperation,
): LayoutOperationResult {
	const selected = selectedElements(elements, operation.elementIds);
	const edge = operation.edge ?? operation.alignment;
	if (!edge) return result([], [], ["An alignment edge is required."]);
	if (selected.length < 2) return emptyResult();

	let updates: CanvasElementUpdate[];
	if (operation.referenceId) {
		const reference =
			selected.find((element) => element.id === operation.referenceId) ??
			elements.find((element) => element.id === operation.referenceId);
		if (!reference)
			return result([], [], ["The alignment reference was not found."]);
		const target = getBBox(reference);
		const selectedBoxes = selected.map((element) => ({
			element,
			box: getBBox(element),
		}));
		updates = selectedBoxes.map(({ element, box }) => {
			let dx = 0;
			let dy = 0;
			switch (edge) {
				case "left":
					dx = target.x - box.x;
					break;
				case "right":
					dx = target.x + target.width - box.x - box.width;
					break;
				case "horizontal-center":
					dx = target.x + target.width / 2 - box.x - box.width / 2;
					break;
				case "top":
					dy = target.y - box.y;
					break;
				case "bottom":
					dy = target.y + target.height - box.y - box.height;
					break;
				case "vertical-center":
					dy = target.y + target.height / 2 - box.y - box.height / 2;
					break;
			}
			return {
				id: element.id,
				changes: { x: element.x + dx, y: element.y + dy },
			};
		});
	} else {
		updates = getAlignmentUpdates(selected, edge);
	}
	return result(unlockedUpdates(selected, updates));
}

export function planDistribute(
	elements: CanvasElement[],
	operation: DistributeOperation,
): LayoutOperationResult {
	const selected = selectedElements(elements, operation.elementIds);
	const axis = operation.axis ?? "horizontal";
	if (selected.length < 3) return emptyResult();
	let updates = getDistributionUpdates(selected, axis);
	if (operation.gap !== undefined && Number.isFinite(operation.gap)) {
		const horizontal = axis === "horizontal";
		const ordered = [...selected].sort((a, b) => {
			const aa = getBBox(a);
			const bb = getBBox(b);
			return horizontal
				? aa.x - bb.x || aa.y - bb.y
				: aa.y - bb.y || aa.x - bb.x;
		});
		const cursor = horizontal ? getBBox(ordered[0]).x : getBBox(ordered[0]).y;
		let position = cursor;
		updates = [];
		for (const element of ordered) {
			const box = getBBox(element);
			const current = horizontal ? box.x : box.y;
			const delta = position - current;
			updates.push({
				id: element.id,
				changes: horizontal
					? { x: element.x + delta }
					: { y: element.y + delta },
			});
			position += (horizontal ? box.width : box.height) + operation.gap;
		}
	}
	return result(unlockedUpdates(selected, updates));
}

export function planFitContainer(
	elements: CanvasElement[],
	operation: FitContainerOperation,
): LayoutOperationResult {
	const container = operation.containerId
		? elements.find((element) => element.id === operation.containerId)
		: selectedElements(elements, operation.elementIds).find(
				(element) => element.type === "frame",
			);
	if (!container) return result([], [], ["The container was not found."]);
	const selected = operation.elementIds
		? selectedElements(elements, operation.elementIds).filter(
				(element) => element.id !== container.id,
			)
		: elements.filter((element) => element.frameId === container.id);
	const children = selected.filter((element) => element.id !== container.id);
	const box = getCombinedBBox(children);
	if (!box) return emptyResult();
	if (container.locked) return result([], [], ["The container is locked."]);
	const pad = paddingValue(operation.padding);
	return result(
		[
			{
				id: container.id,
				changes: {
					x: box.x - pad.left,
					y: box.y - pad.top,
					width: Math.max(0, box.width + pad.left + pad.right),
					height: Math.max(0, box.height + pad.top + pad.bottom),
				},
			},
		],
		[],
		[],
	);
}

export function planMoveGroup(
	elements: CanvasElement[],
	operation: MoveGroupOperation,
): LayoutOperationResult {
	const selected = selectedElements(
		elements,
		operation.elementIds,
		operation.groupId,
	);
	const dx = operation.dx ?? 0;
	const dy = operation.dy ?? 0;
	if ((dx === 0 && dy === 0) || selected.length === 0) return emptyResult();
	return result(unlockedUpdates(selected, moveChanges(selected, dx, dy)));
}

function remapBinding(
	binding: CanvasElementBinding | null | undefined,
	ids: Map<string, string>,
) {
	if (!binding) return binding;
	return {
		...binding,
		elementId: ids.get(binding.elementId) ?? binding.elementId,
	};
}

function remapValue(
	value: unknown,
	ids: Map<string, string>,
	key?: string,
): unknown {
	if (typeof value === "string") {
		if (key === "id" || key?.endsWith("Id") || key?.endsWith("Ids"))
			return ids.get(value) ?? value;
		return value;
	}
	if (Array.isArray(value))
		return value.map((item) => remapValue(item, ids, key));
	if (!value || typeof value !== "object") return value;
	return Object.fromEntries(
		Object.entries(value).map(([childKey, child]) => [
			childKey,
			remapValue(child, ids, childKey),
		]),
	);
}

export function planDuplicateGroup(
	elements: CanvasElement[],
	operation: DuplicateGroupOperation,
): LayoutOperationResult {
	const source = selectedElements(
		elements,
		operation.elementIds,
		operation.groupId,
	);
	if (source.length === 0)
		return result([], [], ["No elements were selected for duplication."]);
	// Duplicating a frame includes its nested frame members, while references to
	// unrelated frames remain references to the original frame.
	const sourceIds = new Set(source.map((element) => element.id));
	for (let index = 0; index < source.length; index += 1) {
		const element = source[index];
		if (element.type !== "frame") continue;
		for (const child of elements) {
			if (child.frameId === element.id && !sourceIds.has(child.id)) {
				source.push(child);
				sourceIds.add(child.id);
			}
		}
	}
	const ids = new Map<string, string>();
	for (const element of source) ids.set(element.id, randomUUID());
	for (const element of source) {
		if (element.groupId && !ids.has(element.groupId))
			ids.set(element.groupId, randomUUID());
	}
	const dx = operation.dx ?? operation.offset?.x ?? 20;
	const dy = operation.dy ?? operation.offset?.y ?? 20;
	const created = source.map((element) => {
		const clone = remapValue(element, ids) as CanvasElement;
		clone.id = ids.get(element.id) as string;
		clone.x += dx;
		clone.y += dy;
		clone.groupId = element.groupId
			? (ids.get(element.groupId) ?? element.groupId)
			: null;
		clone.frameId = element.frameId
			? (ids.get(element.frameId) ?? element.frameId)
			: undefined;
		clone.startBinding = remapBinding(element.startBinding, ids);
		clone.endBinding = remapBinding(element.endBinding, ids);
		clone.containerId = element.containerId
			? (ids.get(element.containerId) ?? element.containerId)
			: element.containerId;
		return clone;
	});
	return result([], created);
}

interface LayoutItem {
	elements: CanvasElement[];
	box: { x: number; y: number; width: number; height: number };
}

function layoutItems(elements: CanvasElement[]): LayoutItem[] {
	const grouped = new Map<string, CanvasElement[]>();
	for (const element of elements) {
		const key = element.groupId
			? `group:${element.groupId}`
			: `element:${element.id}`;
		let group = grouped.get(key);
		if (!group) {
			group = [];
			grouped.set(key, group);
		}
		group.push(element);
	}
	const items: LayoutItem[] = [];
	for (const group of grouped.values()) {
		const box = getCombinedBBox(group);
		if (!box) continue;
		items.push({ elements: group, box });
	}
	return items;
}

function moveItem(
	item: LayoutItem,
	x: number,
	y: number,
): CanvasElementUpdate[] {
	const dx = x - item.box.x;
	const dy = y - item.box.y;
	return item.elements.map((element) => ({
		id: element.id,
		changes: { x: element.x + dx, y: element.y + dy },
	}));
}

export function planAutoLayout(
	elements: CanvasElement[],
	operation: AutoLayoutOperation,
): LayoutOperationResult {
	const originalElements = new Map(
		elements.map((element) => [element.id, element]),
	);
	const container = operation.containerId
		? elements.find((element) => element.id === operation.containerId)
		: undefined;
	const chosen = operation.elementIds
		? selectedElements(elements, operation.elementIds)
		: container
			? elements.filter((element) => element.frameId === container.id)
			: elements;
	const items = layoutItems(
		chosen.filter((element) => element.id !== container?.id),
	);
	if (items.length === 0) return emptyResult();
	const horizontal = (operation.direction ?? "horizontal") === "horizontal";
	items.sort((left, right) => {
		const primary = horizontal
			? left.box.x - right.box.x
			: left.box.y - right.box.y;
		const secondary = horizontal
			? left.box.y - right.box.y
			: left.box.x - right.box.x;
		return primary || secondary;
	});
	const gap = Number.isFinite(operation.gap)
		? Math.max(0, operation.gap as number)
		: 0;
	const pad = paddingValue(operation.padding);
	const box = getCombinedBBox(items.flatMap((item) => item.elements));
	if (!box) return emptyResult();
	const originX = container ? container.x + pad.left : box.x + pad.left;
	const originY = container ? container.y + pad.top : box.y + pad.top;
	const availableW = container
		? Math.max(0, container.width - pad.left - pad.right)
		: Number.POSITIVE_INFINITY;
	const availableH = container
		? Math.max(0, container.height - pad.top - pad.bottom)
		: Number.POSITIVE_INFINITY;
	const equal =
		operation.equalSize ||
		operation.sizeMode === "equal" ||
		operation.sizeMode === "equal-width" ||
		operation.sizeMode === "equal-height";
	const equalW =
		equal || operation.sizeMode === "equal-width"
			? Math.max(...items.map((item) => item.box.width))
			: undefined;
	const equalH =
		equal || operation.sizeMode === "equal-height"
			? Math.max(...items.map((item) => item.box.height))
			: undefined;
	const wrapCount =
		typeof operation.wrap === "number" && operation.wrap > 0
			? Math.floor(operation.wrap)
			: undefined;
	const rows: LayoutItem[][] = [];
	let current: LayoutItem[] = [];
	let currentSize = 0;
	const limit = horizontal ? availableW : availableH;
	for (const item of items) {
		const size = horizontal
			? (equalW ?? item.box.width)
			: (equalH ?? item.box.height);
		const wouldWrap =
			current.length > 0 &&
			((wrapCount !== undefined && current.length >= wrapCount) ||
				(operation.wrap === true &&
					Number.isFinite(limit) &&
					currentSize + gap + size > limit));
		if (wouldWrap) {
			rows.push(current);
			current = [];
			currentSize = 0;
		}
		current.push(item);
		currentSize += (current.length > 1 ? gap : 0) + size;
	}
	if (current.length) rows.push(current);
	const updates: CanvasElementUpdate[] = [];
	let cross = horizontal ? originY : originX;
	for (const row of rows) {
		const sizes = row.map((item) =>
			horizontal ? (equalW ?? item.box.width) : (equalH ?? item.box.height),
		);
		const crossSize = Math.max(
			...row.map((item) =>
				horizontal ? (equalH ?? item.box.height) : (equalW ?? item.box.width),
			),
		);
		const naturalMain =
			sizes.reduce((sum, size) => sum + size, 0) +
			gap * Math.max(0, row.length - 1);
		const mainAvailable = horizontal ? availableW : availableH;
		let main = horizontal ? originX : originY;
		let rowGap = gap;
		if (Number.isFinite(mainAvailable)) {
			const free = Math.max(0, mainAvailable - naturalMain);
			if (operation.justify === "center") main += free / 2;
			else if (operation.justify === "end") main += free;
			else if (operation.justify === "space-between" && row.length > 1)
				rowGap += free / (row.length - 1);
			else if (operation.justify === "space-around" && row.length) {
				rowGap += free / row.length;
				main += rowGap / 2;
			} else if (operation.justify === "space-evenly" && row.length) {
				rowGap += free / (row.length + 1);
				main += rowGap;
			}
		}
		for (let index = 0; index < row.length; index += 1) {
			const item = row[index];
			const mainSize = sizes[index];
			const itemCross = horizontal
				? (equalH ?? item.box.height)
				: (equalW ?? item.box.width);
			let crossPosition = cross;
			if (operation.align === "center")
				crossPosition += (crossSize - itemCross) / 2;
			else if (operation.align === "end")
				crossPosition += crossSize - itemCross;
			else if (
				operation.align === "stretch" &&
				item.elements.length === 1 &&
				!item.elements[0].locked
			) {
				const changes = horizontal
					? { height: crossSize }
					: { width: crossSize };
				updates.push({ id: item.elements[0].id, changes });
			}
			const targetX = horizontal ? main : crossPosition;
			const targetY = horizontal ? crossPosition : main;
			if (item.elements.length === 1 && !item.elements[0].locked) {
				const sizeChanges: Partial<CanvasElement> = {};
				if (equalW !== undefined && item.elements[0].width !== equalW)
					sizeChanges.width = equalW;
				if (equalH !== undefined && item.elements[0].height !== equalH)
					sizeChanges.height = equalH;
				if (Object.keys(sizeChanges).length > 0)
					updates.push({ id: item.elements[0].id, changes: sizeChanges });
			}
			updates.push(...moveItem(item, targetX, targetY));
			main += mainSize + rowGap;
		}
		cross += crossSize + gap;
	}
	const directUpdates = unlockedUpdates(elements, updates);
	const bindingUpdates = buildCanvasBindingSyncUpdates(
		originalElements,
		directUpdates,
	);
	return result(
		unlockedUpdates(elements, [...directUpdates, ...bindingUpdates]),
	);
}

export type LayoutOperation =
	| { operation: "align"; options: AlignOperation }
	| { operation: "distribute"; options: DistributeOperation }
	| { operation: "fit-container"; options: FitContainerOperation }
	| { operation: "move-group"; options: MoveGroupOperation }
	| { operation: "duplicate-group"; options: DuplicateGroupOperation }
	| { operation: "auto-layout"; options: AutoLayoutOperation };

export function planLayoutOperation(
	elements: CanvasElement[],
	operation: LayoutOperation,
): LayoutOperationResult {
	switch (operation.operation) {
		case "align":
			return planAlign(elements, operation.options);
		case "distribute":
			return planDistribute(elements, operation.options);
		case "fit-container":
			return planFitContainer(elements, operation.options);
		case "move-group":
			return planMoveGroup(elements, operation.options);
		case "duplicate-group":
			return planDuplicateGroup(elements, operation.options);
		case "auto-layout":
			return planAutoLayout(elements, operation.options);
	}
}
