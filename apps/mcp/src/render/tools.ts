import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { frameElementIds, unionBounds } from "./geometry-utils.js";
import { renderer } from "./service.js";
import type { CanvasSnapshot, ScreenshotOptions } from "./types.js";

const annotations = {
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
		.describe(
			"Only for E2EE boards: use the key from Skedra's #skedraKey fragment or create_board.",
		),
};
const elementIds = z
	.array(z.string().min(1))
	.min(1)
	.max(10_000)
	.optional()
	.describe(
		"Exact element IDs from get_board_canvas_state. Use frameId instead to include a frame's contents.",
	);
const frameId = z
	.string()
	.min(1)
	.optional()
	.describe(
		"ID of a frame element, not its label. Includes the frame and its descendants, including nested frames.",
	);
const outputLimit = z.number().int().positive().max(8192).default(1920);
const screenshotSchema = z.strictObject({
	...boardFields,
	region: z
		.enum(["content", "bounds", "elements", "frame"])
		.optional()
		.describe(
			"Defaults to all content, or inferred from exactly one of bounds, elementIds or frameId.",
		),
	bounds: z
		.strictObject({
			x: z.number().describe("Left edge in board px, positive right."),
			y: z.number().describe("Top edge in board px, positive down."),
			width: z.number().positive(),
			height: z.number().positive(),
		})
		.optional()
		.describe(
			"For region=bounds: crop the full board to this rectangle in board px, before padding and scale.",
		),
	elementIds,
	frameId,
	padding: z
		.number()
		.nonnegative()
		.max(10_000)
		.optional()
		.describe(
			"Extra board px on each side. Defaults to 40 for content/elements and 0 for bounds/frame.",
		),
	scale: z
		.number()
		.positive()
		.max(16)
		.default(2)
		.describe(
			"Requested output pixels per board px. Reduced if needed to fit the size and pixel limits.",
		),
	maxWidth: outputLimit.describe(
		"Maximum PNG width in pixels; preserves aspect ratio.",
	),
	maxHeight: outputLimit.describe(
		"Maximum PNG height in pixels; preserves aspect ratio.",
	),
	background: z
		.enum(["board", "white", "transparent"])
		.default("board")
		.describe(
			"Use the board's canvas color, solid white, or retain PNG transparency.",
		),
	format: z.literal("png").default("png"),
});

const measureSchema = z.strictObject({
	...boardFields,
	elementIds,
	groupId: z
		.string()
		.min(1)
		.optional()
		.describe("Shared groupId of the elements to include, not an element ID."),
	frameId,
});

function selectedIds(
	{ elements }: CanvasSnapshot,
	{ elementIds, frameId, groupId }: z.infer<typeof measureSchema>,
) {
	if (!elementIds && !frameId && !groupId) return;
	const ids = frameId ? frameElementIds(elements, frameId) : new Set<string>();
	if (!elementIds && !groupId) return ids;
	const missing = new Set(elementIds);
	let foundGroup = false;
	for (const element of elements) {
		if (missing.delete(element.id)) ids.add(element.id);
		if (groupId && element.groupId === groupId) {
			foundGroup = true;
			ids.add(element.id);
		}
	}
	if (missing.size)
		throw new Error(
			"Unknown element ID in elementIds. Check get_board_canvas_state.",
		);
	if (groupId && !foundGroup)
		throw new Error("Unknown groupId. Check get_board_canvas_state.");
	return ids;
}

function result(data: Record<string, unknown>) {
	return {
		content: [{ type: "text" as const, text: JSON.stringify(data) }],
		structuredContent: data,
	};
}

export function registerRenderTools(
	server: McpServer,
	read: (boardId: string, e2eeKey?: string) => Promise<CanvasSnapshot>,
) {
	server.registerTool(
		"get_board_screenshot",
		{
			annotations,
			title: "Export board PNG",
			description:
				"Inspect a board without editor controls. Capture all content, a bounds crop, only selected elements, or a frame with its contents. Returns JSON with actual board bounds and PNG pixel dimensions, then the image.",
			inputSchema: screenshotSchema,
		},
		async ({ boardId, e2eeKey, ...input }, { signal }) => {
			const region =
				input.region ??
				(input.bounds
					? "bounds"
					: input.frameId
						? "frame"
						: input.elementIds
							? "elements"
							: "content");
			if (
				(region === "bounds") !== !!input.bounds ||
				(region === "frame") !== !!input.frameId ||
				(region === "elements") !== !!input.elementIds
			) {
				throw new Error(
					"Use bounds for region=bounds, frameId for frame, elementIds for elements, and no selector for content.",
				);
			}
			const options: ScreenshotOptions = {
				...input,
				region,
				padding:
					input.padding ?? (region === "bounds" || region === "frame" ? 0 : 40),
			};
			const snapshot = await read(boardId, e2eeKey);
			const { png, bounds, width, height } = await renderer.screenshot(
				snapshot,
				options,
				signal,
			);
			const metadata = {
				region,
				bounds,
				width,
				height,
				format: options.format,
				background: options.background,
			};
			return {
				content: [
					{ type: "text", text: JSON.stringify(metadata) },
					{ type: "image", mimeType: "image/png", data: png },
				],
				structuredContent: metadata,
			};
		},
	);

	server.registerTool(
		"measure_text",
		{
			annotations,
			title: "Measure text before drawing",
			description:
				"Estimate the space for a Skedra text block without reading or changing a board. Returns natural and wrapped sizes in CSS px, line count and height, overflow flags, resolved font and fallback status.",
			inputSchema: z.strictObject({
				text: z
					.string()
					.max(100_000)
					.describe("Plain text to measure. Newlines are preserved."),
				fontFamily: z
					.string()
					.trim()
					.min(1)
					.max(512)
					.optional()
					.describe(
						"CSS font stack, e.g. Noto Sans CJK SC, sans-serif. Check fontFallback for missing fonts.",
					),
				fontSize: z
					.number()
					.positive()
					.max(1024)
					.optional()
					.describe("Font size in CSS px, matching the element's fontSize."),
				fontWeight: z
					.enum(["normal", "bold"])
					.optional()
					.describe("Use bold for heavy labels and headings."),
				maxWidth: z
					.number()
					.positive()
					.max(1_000_000)
					.optional()
					.describe(
						"Available text block width in CSS px for wrapping. Omit for natural width.",
					),
				maxHeight: z
					.number()
					.positive()
					.max(1_000_000)
					.optional()
					.describe(
						"Available text block height in CSS px for detecting vertical overflow.",
					),
			}),
		},
		async (options, { signal }) =>
			result({ ...(await renderer.measureText(options, signal)) }),
	);

	server.registerTool(
		"measure_elements",
		{
			annotations,
			title: "Measure rendered board elements",
			description:
				"Returns union bounds and per-element visible geometry in board px, including rotation, strokes, arrowheads and natural vs clipped text. Omit filters for all elements; combined filters select their union.",
			inputSchema: measureSchema,
		},
		async (input, { signal }) => {
			const snapshot = await read(input.boardId, input.e2eeKey);
			const ids = selectedIds(snapshot, input);
			// Keep the full scene while rendering so bindings to unselected shapes still resolve.
			const metrics = await renderer.measureElements(snapshot, signal);
			if (!ids) return result({ ...metrics });
			const elements = metrics.elements.filter(({ id }) => ids.has(id));
			return result({ bounds: unionBounds(elements), elements });
		},
	);
}
