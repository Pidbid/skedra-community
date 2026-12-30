import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type {
	CanvasElement,
	CanvasElementUpdate,
	CanvasMutationPlan,
} from "@skedra/canvas-core";
import { z } from "zod";
import {
	type ValidateBoardLayoutOptions,
	validateBoardLayout,
} from "./layout-analysis.js";
import {
	type AutoLayoutOperation,
	type DuplicateGroupOperation,
	type FitContainerOperation,
	planAlign,
	planAutoLayout,
	planDistribute,
	planDuplicateGroup,
	planFitContainer,
	planMoveGroup,
} from "./layout-ops.js";
import { frameElementIds } from "./render/geometry-utils.js";
import type { CanvasSnapshot } from "./render/types.js";

export type LayoutRead = (
	boardId: string,
	e2eeKey?: string,
) => Promise<CanvasSnapshot>;

export type LayoutMutationResult = {
	changed: number;
	updateId: string;
	encryptionMode: "server" | "e2ee";
};

export type LayoutMutate = (
	boardId: string,
	e2eeKey: string | undefined,
	plan: CanvasMutationPlan,
) => Promise<LayoutMutationResult>;

const writeAnnotations = {
	readOnlyHint: false,
	destructiveHint: true,
	openWorldHint: false,
};
const readAnnotations = {
	readOnlyHint: true,
	destructiveHint: false,
	openWorldHint: false,
};
const boardFields = {
	boardId: z.string().uuid().describe("Board ID from list_boards."),
	e2eeKey: z
		.string()
		.min(20)
		.optional()
		.describe("Only for E2EE boards: the #skedraKey value."),
};
const selectionFields = {
	elementIds: z
		.array(z.string().min(1))
		.min(1)
		.max(10_000)
		.optional()
		.describe("Exact element IDs from get_board_canvas_state."),
	groupId: z
		.string()
		.min(1)
		.optional()
		.describe("Shared groupId of the elements to include."),
	frameId: z
		.string()
		.min(1)
		.optional()
		.describe("Frame ID; includes the frame and all nested contents."),
};
const dryRun = z
	.boolean()
	.default(false)
	.describe("Return the mutation plan without writing to the board.");
const paddingSchema = z.union([
	z.number().nonnegative().max(1_000_000),
	z.strictObject({
		top: z.number().nonnegative().max(1_000_000).optional(),
		right: z.number().nonnegative().max(1_000_000).optional(),
		bottom: z.number().nonnegative().max(1_000_000).optional(),
		left: z.number().nonnegative().max(1_000_000).optional(),
	}),
]);

type Selector = {
	elementIds?: string[];
	groupId?: string;
	frameId?: string;
};

function result(data: Record<string, unknown>) {
	return {
		content: [{ type: "text" as const, text: JSON.stringify(data) }],
		structuredContent: data,
	};
}

function selectElements(
	snapshot: CanvasSnapshot,
	selector: Selector,
): CanvasElement[] {
	const elements = Array.from(snapshot.elements);
	const byId = new Map(
		elements.map((element) => [element.id, element] as const),
	);
	const ids = new Set<string>();
	if (selector.elementIds) {
		for (const id of selector.elementIds) {
			if (!byId.has(id)) {
				throw new Error(
					`Unknown element ID: ${id}. Check get_board_canvas_state.`,
				);
			}
			ids.add(id);
		}
	}
	if (selector.groupId) {
		let found = false;
		for (const element of elements) {
			if (element.groupId === selector.groupId) {
				found = true;
				ids.add(element.id);
			}
		}
		if (!found) throw new Error(`Unknown groupId: ${selector.groupId}.`);
	}
	if (selector.frameId) {
		for (const id of frameElementIds(elements, selector.frameId)) ids.add(id);
	}
	if (ids.size === 0) return elements;
	return elements.filter((element) => ids.has(element.id));
}

function selectedIds(selected: readonly CanvasElement[]): string[] {
	return selected.map((element) => element.id);
}

function toPlan(
	operation: {
		updates: CanvasElementUpdate[];
		created: CanvasElement[];
		deleteIds: string[];
	},
	selected: readonly CanvasElement[],
): CanvasMutationPlan {
	return {
		create: operation.created,
		update: operation.updates,
		deleteIds: operation.deleteIds,
		selectedIds: selectedIds(selected),
	};
}

async function commit(
	mutate: LayoutMutate | undefined,
	boardId: string,
	e2eeKey: string | undefined,
	plan: CanvasMutationPlan,
	issues: readonly string[],
	dry: boolean,
) {
	const changed =
		plan.create.length > 0 ||
		plan.update.length > 0 ||
		plan.deleteIds.length > 0;
	if (dry || !changed) {
		return result({ dryRun: dry, plan, changed: 0, issues });
	}
	if (!mutate) throw new Error("Layout mutation is unavailable.");
	const pushed = await mutate(boardId, e2eeKey, plan);
	return result({ dryRun: false, plan, issues, ...pushed });
}

function requireSelection(selector: Selector) {
	if (!selector.elementIds && !selector.groupId && !selector.frameId) {
		throw new Error("Provide elementIds, groupId or frameId.");
	}
}

export function registerLayoutTools(
	server: McpServer,
	read: LayoutRead,
	mutate?: LayoutMutate,
) {
	server.registerTool(
		"validate_board_layout",
		{
			annotations: readAnnotations,
			title: "Validate board layout",
			description:
				"Inspect text overflow, overlaps, frame bounds, connector crossings, spacing and contrast without changing the board.",
			inputSchema: z.strictObject({
				...boardFields,
				...selectionFields,
				minSpacing: z
					.number()
					.nonnegative()
					.optional()
					.describe("Minimum gap between unrelated elements."),
				minContrast: z
					.number()
					.positive()
					.optional()
					.describe("Minimum WCAG contrast ratio for text."),
			}),
		},
		async ({ boardId, e2eeKey, ...options }) => {
			const snapshot = await read(boardId, e2eeKey);
			const selected = selectElements(snapshot, options);
			const validationOptions: ValidateBoardLayoutOptions = {
				elementIds: selectedIds(selected),
				minSpacing: options.minSpacing,
				minContrast: options.minContrast,
			};
			return result({
				...validateBoardLayout(
					Array.from(snapshot.elements),
					validationOptions,
				),
				elementCount: selected.length,
			});
		},
	);

	server.registerTool(
		"align_elements",
		{
			annotations: writeAnnotations,
			title: "Align elements",
			description:
				"Align selected elements or groups to their combined bounds or an optional reference element. Locked elements are never changed.",
			inputSchema: z.strictObject({
				...boardFields,
				...selectionFields,
				edge: z
					.enum([
						"top",
						"bottom",
						"left",
						"right",
						"horizontal-center",
						"vertical-center",
					])
					.describe("Edge or center line to align to."),
				referenceId: z
					.string()
					.min(1)
					.optional()
					.describe("Existing element ID to align against."),
				dryRun,
			}),
		},
		async ({
			boardId,
			e2eeKey,
			edge,
			referenceId,
			dryRun: dry,
			...selector
		}) => {
			requireSelection(selector);
			const snapshot = await read(boardId, e2eeKey);
			const selected = selectElements(snapshot, selector);
			const operation = planAlign(Array.from(snapshot.elements), {
				elementIds: selectedIds(selected),
				edge,
				referenceId,
			});
			return commit(
				mutate,
				boardId,
				e2eeKey,
				toPlan(operation, selected),
				operation.issues,
				dry,
			);
		},
	);

	server.registerTool(
		"distribute_elements",
		{
			annotations: writeAnnotations,
			title: "Distribute elements",
			description:
				"Distribute three or more selected elements or groups with equal gaps horizontally or vertically. Locked elements are never changed.",
			inputSchema: z.strictObject({
				...boardFields,
				...selectionFields,
				axis: z
					.enum(["horizontal", "vertical"])
					.default("horizontal")
					.describe("Distribution axis."),
				gap: z
					.number()
					.nonnegative()
					.optional()
					.describe("Optional exact gap between items."),
				dryRun,
			}),
		},
		async ({ boardId, e2eeKey, axis, gap, dryRun: dry, ...selector }) => {
			requireSelection(selector);
			const snapshot = await read(boardId, e2eeKey);
			const selected = selectElements(snapshot, selector);
			const operation = planDistribute(Array.from(snapshot.elements), {
				elementIds: selectedIds(selected),
				axis,
				gap,
			});
			return commit(
				mutate,
				boardId,
				e2eeKey,
				toPlan(operation, selected),
				operation.issues,
				dry,
			);
		},
	);

	server.registerTool(
		"fit_container",
		{
			annotations: writeAnnotations,
			title: "Fit frame to contents",
			description:
				"Resize a frame around its contents with optional per-side padding. The frame and locked elements are never changed.",
			inputSchema: z.strictObject({
				...boardFields,
				containerId: z
					.string()
					.min(1)
					.optional()
					.describe("Frame ID to fit around its contents."),
				frameId: z
					.string()
					.min(1)
					.optional()
					.describe("Alias for containerId."),
				elementIds: selectionFields.elementIds,
				padding: paddingSchema.optional(),
				dryRun,
			}),
		},
		async ({
			boardId,
			e2eeKey,
			containerId,
			frameId,
			elementIds,
			padding,
			dryRun: dry,
		}) => {
			const targetId = containerId ?? frameId;
			if (!targetId) throw new Error("Provide containerId or frameId.");
			const snapshot = await read(boardId, e2eeKey);
			const selected = selectElements(snapshot, {
				elementIds: elementIds ?? [targetId],
			});
			const operation = planFitContainer(Array.from(snapshot.elements), {
				containerId: targetId,
				elementIds: elementIds,
				padding,
			} satisfies FitContainerOperation);
			return commit(
				mutate,
				boardId,
				e2eeKey,
				toPlan(operation, selected),
				operation.issues,
				dry,
			);
		},
	);

	server.registerTool(
		"move_group",
		{
			annotations: writeAnnotations,
			title: "Move a group",
			description:
				"Move selected elements, a shared group, or a frame selection by a delta. Locked elements are never changed.",
			inputSchema: z.strictObject({
				...boardFields,
				...selectionFields,
				dx: z.number().describe("Horizontal delta in board pixels."),
				dy: z.number().describe("Vertical delta in board pixels."),
				dryRun,
			}),
		},
		async ({ boardId, e2eeKey, dx, dy, dryRun: dry, ...selector }) => {
			requireSelection(selector);
			const snapshot = await read(boardId, e2eeKey);
			const selected = selectElements(snapshot, selector);
			const operation = planMoveGroup(Array.from(snapshot.elements), {
				elementIds: selectedIds(selected),
				groupId: selector.groupId,
				dx,
				dy,
			});
			return commit(
				mutate,
				boardId,
				e2eeKey,
				toPlan(operation, selected),
				operation.issues,
				dry,
			);
		},
	);

	server.registerTool(
		"duplicate_group",
		{
			annotations: writeAnnotations,
			title: "Duplicate a group",
			description:
				"Duplicate selected elements or a shared group with fresh IDs and an optional offset. Original elements are never changed.",
			inputSchema: z.strictObject({
				...boardFields,
				...selectionFields,
				dx: z
					.number()
					.optional()
					.describe("Horizontal offset in board pixels."),
				dy: z.number().optional().describe("Vertical offset in board pixels."),
				offset: z
					.strictObject({ x: z.number().optional(), y: z.number().optional() })
					.optional(),
				dryRun,
			}),
		},
		async ({ boardId, e2eeKey, dx, dy, offset, dryRun: dry, ...selector }) => {
			requireSelection(selector);
			const snapshot = await read(boardId, e2eeKey);
			const selected = selectElements(snapshot, selector);
			const operation = planDuplicateGroup(Array.from(snapshot.elements), {
				elementIds: selectedIds(selected),
				groupId: selector.groupId,
				dx,
				dy,
				offset,
			} satisfies DuplicateGroupOperation);
			const duplicatePlan = toPlan(operation, selected);
			duplicatePlan.selectedIds = operation.created.map(
				(element) => element.id,
			);
			return commit(
				mutate,
				boardId,
				e2eeKey,
				duplicatePlan,
				operation.issues,
				dry,
			);
		},
	);

	server.registerTool(
		"auto_layout",
		{
			annotations: writeAnnotations,
			title: "Auto layout elements",
			description:
				"Arrange selected elements, groups, or a frame's contents deterministically with direction, spacing, wrapping and alignment options. Locked elements are never changed.",
			inputSchema: z.strictObject({
				...boardFields,
				...selectionFields,
				containerId: z
					.string()
					.min(1)
					.optional()
					.describe("Frame used as the layout container."),
				direction: z.enum(["horizontal", "vertical"]).default("horizontal"),
				gap: z.number().nonnegative().optional(),
				padding: paddingSchema.optional(),
				align: z.enum(["start", "center", "end", "stretch"]).optional(),
				justify: z
					.enum([
						"start",
						"center",
						"end",
						"space-between",
						"space-around",
						"space-evenly",
					])
					.optional(),
				sizeMode: z
					.enum(["natural", "equal", "equal-width", "equal-height"])
					.optional(),
				equalSize: z.boolean().optional(),
				wrap: z.union([z.boolean(), z.number().positive()]).optional(),
				dryRun,
			}),
		},
		async ({
			boardId,
			e2eeKey,
			containerId,
			direction,
			gap,
			padding,
			align,
			justify,
			sizeMode,
			equalSize,
			wrap,
			dryRun: dry,
			...selector
		}) => {
			if (!containerId) requireSelection(selector);
			const snapshot = await read(boardId, e2eeKey);
			const selected = containerId
				? selectElements(snapshot, {
						...selector,
						frameId: selector.frameId ?? containerId,
					})
				: selectElements(snapshot, selector);
			const operation = planAutoLayout(Array.from(snapshot.elements), {
				containerId,
				elementIds: selectedIds(selected),
				direction,
				gap,
				padding,
				align,
				justify,
				sizeMode,
				equalSize,
				wrap,
			} satisfies AutoLayoutOperation);
			return commit(
				mutate,
				boardId,
				e2eeKey,
				toPlan(operation, selected),
				operation.issues,
				dry,
			);
		},
	);
}
