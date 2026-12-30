import { type CanvasElement, CanvasScene } from "@skedra/canvas-core";
import { CanvasRenderer } from "@skedra/canvas-react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import type { Bounds, CanvasSnapshot } from "./types.js";

export { measure } from "./geometry.js";
export { measureText } from "./text.js";

// The web app's light canvas tokens and preflight, without its remote font imports.
const style = document.createElement("style");
style.textContent = `
	* { box-sizing: border-box; }
	body {
		margin: 0;
		overflow: hidden;
		font: 16px/1.5 "Aptos", "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif;
		background: radial-gradient(circle at top left, rgba(20, 184, 166, 0.08), transparent 26%), radial-gradient(circle at bottom right, rgba(245, 158, 11, 0.08), transparent 22%), var(--background);
		color: var(--foreground);
		--foreground: #18201c;
		--background: #f4f4ef;
		--card: #fffef9;
		--primary: #0f766e;
		--kanban-list-bg: #f1f3f5;
		--kanban-list-border: #dee2e6;
		--kanban-list-header-bg: #e9ecef;
		--kanban-list-header-text: #212529;
		--kanban-card-bg: #fff;
		--kanban-card-border: #dee2e6;
		--kanban-card-text: #1a1d20;
		--kanban-card-muted: #6c757d;
		--kanban-card-shadow: rgba(0, 0, 0, 0.08);
		--kanban-priority-low: #51cf66;
		--kanban-priority-medium: #fab005;
		--kanban-priority-high: #fd7e14;
		--kanban-priority-urgent: #fa5252;
		--kanban-priority-none: #adb5bd;
		--kanban-due-default-bg: #eef2f6;
		--kanban-due-default-text: #495057;
		--kanban-due-soon-bg: #fff3bf;
		--kanban-due-soon-text: #8f5b00;
		--kanban-due-overdue-bg: #ffe3e3;
		--kanban-due-overdue-text: #c92a2a;
		--kanban-due-overdue-long-bg: #ffd8e1;
		--kanban-due-overdue-long-text: #a61e4d;
		--kanban-due-complete-bg: #d3f9d8;
		--kanban-due-complete-text: #2b8a3e;
	}
	button { font: inherit; }
	[data-ui-only], [data-skedra-ui] { display: none !important; }
	#skedra-render { position: fixed; top: 0; left: 0; pointer-events: none; }
`;
document.head.append(style);

const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
svg.id = "skedra-render";
svg.setAttribute("x", "0");
svg.setAttribute("y", "0");
svg.setAttribute("preserveAspectRatio", "none");
document.body.append(svg);

const externalImage = new Error(
	"Offline rendering requires inline data:image URLs.",
);
function resolveAssetUrl(src: string): string {
	if (!/^data:image\/[a-z0-9.+-]+[;,]/i.test(src)) throw externalImage;
	return src;
}

let renderError: Error | null = null;
const root = createRoot(svg, {
	// React 19 reports render errors here instead of rethrowing from flushSync.
	onUncaughtError(error) {
		renderError =
			error === externalImage
				? externalImage
				: new Error("Canvas rendering failed.");
	},
});
const selectedIds = new Set<string>();
let elements: readonly CanvasElement[] = [];

export function displayElements(): readonly CanvasElement[] {
	return elements;
}

export async function mount(snapshot: CanvasSnapshot): Promise<void> {
	const scene = CanvasScene.from(snapshot.elements);
	// Measure before cropping: one CSS pixel per world unit, even outside the page.
	svg.removeAttribute("viewBox");
	svg.setAttribute("width", "100%");
	svg.setAttribute("height", "100%");
	svg.style.overflow = "visible";
	svg.style.backgroundColor = "transparent";
	renderError = null;
	flushSync(() => {
		root.render(
			<CanvasRenderer
				scene={scene}
				selectedIds={selectedIds}
				config={{ interactive: false }}
				resolveAssetUrl={resolveAssetUrl}
			/>,
		);
	});
	if (renderError) throw renderError;
	const ready: Promise<unknown>[] = [document.fonts.ready];
	for (const image of svg.querySelectorAll("image, img")) {
		if (image instanceof HTMLImageElement) {
			ready.push(image.decode());
			continue;
		}
		const { promise, resolve, reject } = Promise.withResolvers<void>();
		image.addEventListener("load", () => resolve(), { once: true });
		image.addEventListener(
			"error",
			() => reject(new Error("Canvas image failed to decode.")),
			{ once: true },
		);
		ready.push(promise);
	}
	await Promise.all(ready);
	elements = scene.getDisplayElements();
}

export function viewport(
	bounds: Bounds,
	width: number,
	height: number,
	background: string,
): void {
	svg.setAttribute("width", String(width));
	svg.setAttribute("height", String(height));
	svg.setAttribute(
		"viewBox",
		`${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`,
	);
	svg.style.overflow = "hidden";
	if (background === "transparent") {
		// The page stylesheet paints a radial background behind the SVG. Clear it
		// for alpha captures, and remove any SVG background from a prior viewport.
		document.body.style.background = "transparent";
		svg.style.background = "none";
		svg.style.backgroundColor = "transparent";
	} else {
		document.body.style.background = "";
		svg.style.background = "";
		svg.style.backgroundColor = background;
	}
}
