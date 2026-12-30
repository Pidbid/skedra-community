/// <reference lib="es2024.promise" />

import { type Browser, type Page, launch } from "puppeteer-core";
import { chromiumPath } from "./browser-path.js";
import { browserSource } from "./browser-source.js";

const MAX_WAITING = 8;
const REQUEST_MS = 30_000;
const LAUNCH_MS = 10_000;
const IDLE_MS = 30_000;
const CLOSE_MS = 1_000;

const documentSource = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
</head><body></body></html>`;

type Render<T> = (page: Page) => Promise<T>;

interface Session {
	browser: Browser;
	stop: AbortController;
}

async function render<T>(
	browser: Browser,
	fn: Render<T>,
	signal: AbortSignal,
): Promise<T> {
	const context = await browser.createBrowserContext({
		downloadBehavior: { policy: "deny" },
	});
	try {
		signal.throwIfAborted();
		const page = await context.newPage();
		page.on("request", (request) => {
			if (
				request.url().startsWith("data:image/") &&
				request.resourceType() === "image"
			) {
				void request.continue().catch(() => undefined);
			} else {
				void request.abort("blockedbyclient").catch(() => undefined);
			}
		});
		await page.setOfflineMode(true);
		await page.setRequestInterception(true);
		await page.setContent(documentSource);
		// Only the trusted, bundled IIFE is evaluated as code. Board data is passed
		// separately, as structured arguments to the installed renderer.
		await page.evaluate(browserSource);
		signal.throwIfAborted();
		return await fn(page);
	} finally {
		await context.close();
	}
}

// Each slot owns its process so a wedged page or a cancellation during launch
// can be terminated without interrupting another request.
class BrowserSlot {
	private session?: Session;
	private idle?: NodeJS.Timeout;
	private closing?: Promise<void>;

	private async start(signal: AbortSignal): Promise<Session> {
		const executablePath = chromiumPath();
		const stop = new AbortController();
		const cancel = () => stop.abort();
		const timeout = setTimeout(cancel, LAUNCH_MS);
		signal.addEventListener("abort", cancel, { once: true });
		try {
			const browser = await launch({
				executablePath,
				signal: stop.signal,
				timeout: LAUNCH_MS,
				protocolTimeout: REQUEST_MS,
				pipe: true,
				headless: true,
				handleSIGHUP: false,
				handleSIGINT: false,
				handleSIGTERM: false,
				env: { LANG: "en_US.UTF-8" },
				ignoreDefaultArgs: [
					"--disable-dev-shm-usage",
					"--disable-popup-blocking",
				],
				args: [
					"--disable-gpu",
					"--disable-gpu-shader-disk-cache",
					"--disable-crashpad-for-testing",
					"--host-resolver-rules=MAP * ~NOTFOUND",
					"--no-pings",
					...(process.env.SKEDRA_CHROMIUM_NO_SANDBOX === "1"
						? ["--no-sandbox"]
						: []),
				],
			});
			return { browser, stop };
		} catch {
			stop.abort();
			signal.throwIfAborted();
			throw new Error(
				"Unable to start Chromium. Check the executable and sandbox configuration.",
			);
		} finally {
			clearTimeout(timeout);
			signal.removeEventListener("abort", cancel);
		}
	}

	async run<T>(fn: Render<T>, signal: AbortSignal): Promise<T> {
		clearTimeout(this.idle);
		if (this.session && !this.session.browser.connected) await this.close();
		else if (this.closing) await this.closing;
		signal.throwIfAborted();
		this.session ??= await this.start(signal);
		const cancelled = Promise.withResolvers<never>();
		const cancel = () => cancelled.reject(signal.reason);
		try {
			signal.throwIfAborted();
			signal.addEventListener("abort", cancel, { once: true });
			const result = await Promise.race([
				render(this.session.browser, fn, signal),
				cancelled.promise,
			]);
			this.idle = setTimeout(() => {
				void this.close();
			}, IDLE_MS).unref();
			return result;
		} catch (error) {
			await this.close();
			throw error;
		} finally {
			signal.removeEventListener("abort", cancel);
		}
	}

	async close(): Promise<void> {
		clearTimeout(this.idle);
		if (!this.session) return this.closing;
		const { browser, stop } = this.session;
		this.session = undefined;
		const kill = setTimeout(() => stop.abort(), CLOSE_MS);
		this.closing = browser
			.close()
			.catch(() => stop.abort())
			.finally(() => clearTimeout(kill));
		return this.closing;
	}
}

const slots = [new BrowserSlot(), new BrowserSlot()];
const available = [...slots];
const waiting = new Set<(slot: BrowserSlot) => void>();
const active = new Set<Promise<unknown>>();
let shutdown = new AbortController();

function enqueue(signal: AbortSignal): Promise<BrowserSlot> {
	if (waiting.size >= MAX_WAITING) throw new Error("Renderer queue is full.");
	const { promise, resolve, reject } = Promise.withResolvers<BrowserSlot>();
	const admit = (slot: BrowserSlot) => {
		signal.removeEventListener("abort", cancel);
		resolve(slot);
	};
	const cancel = () => {
		waiting.delete(admit);
		reject(signal.reason);
	};
	waiting.add(admit);
	signal.addEventListener("abort", cancel, { once: true });
	return promise;
}

export async function withRenderPage<T>(
	fn: Render<T>,
	signal?: AbortSignal,
): Promise<T> {
	const signals = [shutdown.signal, AbortSignal.timeout(REQUEST_MS)];
	if (signal) signals.push(signal);
	const deadline = AbortSignal.any(signals);
	deadline.throwIfAborted();
	const slot = available.pop() ?? (await enqueue(deadline));
	const result = slot.run(fn, deadline);
	active.add(result);
	try {
		return await result;
	} finally {
		active.delete(result);
		const next = waiting.values().next().value;
		if (next) {
			waiting.delete(next);
			next(slot);
		} else {
			available.push(slot);
		}
	}
}

export async function closeRenderer(): Promise<void> {
	const current = shutdown;
	current.abort();
	await Promise.allSettled(active);
	await Promise.all(slots.map((slot) => slot.close()));
	if (current === shutdown) shutdown = new AbortController();
}
