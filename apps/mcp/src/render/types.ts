import type { CanvasElement } from "@skedra/canvas-core";

export interface CanvasSnapshot {
	readonly elements: readonly CanvasElement[];
	readonly canvasBg?: string | null;
}

export interface Point {
	x: number;
	y: number;
}

export interface Bounds extends Point {
	width: number;
	height: number;
}

export interface ScreenshotOptions {
	region: "content" | "bounds" | "elements" | "frame";
	bounds?: Bounds;
	frameId?: string;
	elementIds?: string[];
	padding: number;
	scale: number;
	maxWidth: number;
	maxHeight: number;
	background: "board" | "white" | "transparent";
	format: "png";
}

export interface TextOptions {
	text: string;
	fontFamily?: string;
	fontSize?: number;
	fontWeight?: "normal" | "bold";
	maxWidth?: number;
	maxHeight?: number;
}

export interface TextMetrics {
	width: number;
	height: number;
	naturalWidth: number;
	naturalHeight: number;
	lineCount: number;
	lineHeight: number;
	overflowX: boolean;
	overflowY: boolean;
	resolvedFont: string | null;
	fontFallback: boolean;
	overflowPx?: number;
}

export interface ElementMetrics {
	id: string;
	bounds: Bounds;
	polygon: Point[];
	text?: TextMetrics & {
		bounds: Bounds;
		polygon: Point[];
		visibleBounds: Bounds;
		visiblePolygon: Point[];
	};
	path?: Point[];
}

export interface BoardMetrics {
	elements: ElementMetrics[];
	bounds: Bounds | null;
}

export interface ScreenshotResult {
	/** Base64-encoded PNG bytes, without a data URL prefix. */
	png: string;
	width: number;
	height: number;
	bounds: Bounds;
}

export interface RenderService {
	measureText(options: TextOptions, signal?: AbortSignal): Promise<TextMetrics>;
	measureElements(
		snapshot: CanvasSnapshot,
		signal?: AbortSignal,
	): Promise<BoardMetrics>;
	screenshot(
		snapshot: CanvasSnapshot,
		options: ScreenshotOptions,
		signal?: AbortSignal,
	): Promise<ScreenshotResult>;
}
