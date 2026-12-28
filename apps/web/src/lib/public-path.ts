import type { Locale } from "@/lib/i18n";

const deToEnPath = new Map([
	["/", "/en"],
	["/whiteboard", "/en/whiteboard"],
	["/mcp", "/en/mcp"],
	["/pricing", "/en/pricing"],
	["/about", "/en/about"],
	["/guides", "/en/guides"],
	["/online-whiteboard-ohne-anmeldung", "/en/online-whiteboard-without-signup"],
	["/verschluesseltes-online-whiteboard", "/en/encrypted-online-whiteboard"],
	[
		"/open-source-whiteboard-self-hosted",
		"/en/open-source-whiteboard-self-hosted",
	],
	["/infinite-canvas", "/en/infinite-canvas"],
	["/skedra-vs-excalidraw", "/en/skedra-vs-excalidraw"],
]);

const enToDePath = new Map(
	Array.from(deToEnPath, ([dePath, enPath]) => [enPath, dePath]),
);
const enToZhPath = new Map(
	Array.from(deToEnPath, ([, enPath]) => [
		enPath,
		`/zh-CN${enPath === "/en" ? "" : enPath.slice("/en".length)}`,
	]),
);
const zhToEnPath = new Map(
	Array.from(enToZhPath, ([enPath, zhPath]) => [zhPath, enPath]),
);

function normalizePublicPath(pathname: string) {
	return pathname.length > 1 && pathname.endsWith("/")
		? pathname.slice(0, -1)
		: pathname;
}

/** Returns the locale encoded in an indexable public URL. */
export function getPublicPathLocale(pathname: string): Locale | null {
	const normalizedPathname = normalizePublicPath(pathname);
	if (enToDePath.has(normalizedPathname)) return "en";
	if (zhToEnPath.has(normalizedPathname)) return "zh-CN";
	return deToEnPath.has(normalizedPathname) ? "de" : null;
}

/** Keeps public navigation inside the selected language URL namespace. */
export function localizePublicPath(pathname: string, locale: Locale) {
	const normalizedPathname = normalizePublicPath(pathname);
	const enPath =
		zhToEnPath.get(normalizedPathname) ??
		deToEnPath.get(normalizedPathname) ??
		(normalizedPathname === "/" ? "/en" : normalizedPathname);
	const dePath = enToDePath.get(enPath) ?? enPath;
	if (!deToEnPath.has(dePath)) return pathname;
	if (locale === "de") return dePath;
	if (locale === "zh-CN") return enToZhPath.get(enPath) ?? pathname;
	return enPath;
}
