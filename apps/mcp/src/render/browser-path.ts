import { constants, accessSync, statSync } from "node:fs";

const systemPaths = [
	"/usr/bin/chromium",
	"/usr/bin/chromium-browser",
	"/usr/bin/google-chrome-stable",
	"/usr/bin/google-chrome",
	"/snap/bin/chromium",
	"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
	"/Applications/Chromium.app/Contents/MacOS/Chromium",
	"C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
	"C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
];

function isExecutable(path: string): boolean {
	try {
		accessSync(path, constants.X_OK);
		return statSync(path).isFile();
	} catch {
		return false;
	}
}

export function chromiumPath(): string {
	const configured = process.env.SKEDRA_CHROMIUM_PATH?.trim();
	const path = configured || systemPaths.find(isExecutable);
	if (!path || (configured && !isExecutable(configured))) {
		throw new Error(
			"Install Chromium or set SKEDRA_CHROMIUM_PATH to its executable.",
		);
	}
	return path;
}
