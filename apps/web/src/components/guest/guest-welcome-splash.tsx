import { BrandLogo } from "@/components/brand/brand-logo";
import { useCanvasStore } from "@/hooks/use-canvas-store";
import { DISCORD_URL } from "@/lib/community-links";
import { useI18n } from "@/lib/i18n";
import { localizePublicPath } from "@/lib/public-path";
import {
	ArrowRight,
	Cloud,
	FolderOpen,
	HelpCircle,
	PenLine,
	StickyNote,
	Users,
} from "lucide-react";
import { Link } from "react-router";
import "./guest-welcome.css";

interface GuestWelcomeSplashProps {
	visible: boolean;
	onSave: () => void;
	onOpenHelp: () => void;
	onOpenLiveCollaboration: () => void;
	onOpenFile: () => void;
	isLoggedIn: boolean;
}

export function GuestWelcomeSplash({
	visible,
	onSave,
	onOpenHelp,
	onOpenLiveCollaboration,
	onOpenFile,
	isLoggedIn,
}: GuestWelcomeSplashProps) {
	const { t, locale } = useI18n();
	const setActiveTool = useCanvasStore((state) => state.setActiveTool);
	const setActivePanel = useCanvasStore((state) => state.setActivePanel);
	const publicPath = (path: string) => localizePublicPath(path, locale);
	if (!visible) return null;

	return (
		<div className="pointer-events-none absolute inset-0 z-30">
			<div className="studio-welcome-scroll">
				<section
					className="studio-welcome"
					aria-label={
						locale === "de"
							? "Willkommen bei Skedra"
							: locale === "zh-CN"
								? "欢迎使用 Skedra"
								: "Welcome to Skedra"
					}
				>
					<BrandLogo markClassName="h-10 w-10" wordmarkClassName="text-2xl" />
					<p className="studio-welcome-kicker">
						{locale === "de"
							? "GROSSE IDEEN FANGEN KLEIN AN."
							: locale === "zh-CN"
								? "伟大的想法始于细节。"
								: "BIG IDEAS START SMALL."}
					</p>
					<h1>
						{locale === "de"
							? "Was geht dir"
							: locale === "zh-CN"
								? "你在想"
								: "What's on"}
						<br />
						<span>
							{locale === "de"
								? "durch den Kopf?"
								: locale === "zh-CN"
									? "什么？"
									: "your mind?"}
						</span>
					</h1>
					<p className="studio-welcome-description">
						{locale === "de"
							? "Eine Idee, ein Plan, ein erster Strich. Hier ist Platz dafür."
							: locale === "zh-CN"
								? "一个想法、一份计划、第一笔草图，这里都能容纳。"
								: "An idea, a plan, a first sketch. There's room for it here."}
					</p>
					<div className="studio-start-actions">
						<button type="button" onClick={() => setActiveTool("freehand")}>
							<PenLine />
							<strong>
								{locale === "de"
									? "Loszeichnen"
									: locale === "zh-CN"
										? "开始绘图"
										: "Start drawing"}
							</strong>
							<span>
								{locale === "de"
									? "Einfach anfangen"
									: locale === "zh-CN"
										? "留下你的第一笔"
										: "Make your first mark"}
							</span>
							<ArrowRight />
						</button>
						<button type="button" onClick={() => setActivePanel("sticky")}>
							<StickyNote />
							<strong>
								{locale === "de"
									? "Ideen sammeln"
									: locale === "zh-CN"
										? "收集想法"
										: "Collect ideas"}
							</strong>
							<span>
								{locale === "de"
									? "Mit Sticky Notes"
									: locale === "zh-CN"
										? "使用便签"
										: "With sticky notes"}
							</span>
							<ArrowRight />
						</button>
						<button type="button" onClick={onOpenFile}>
							<FolderOpen />
							<strong>
								{locale === "de"
									? "Board öffnen"
									: locale === "zh-CN"
										? "打开画布"
										: "Open a board"}
							</strong>
							<span>
								{locale === "de"
									? "Datei importieren"
									: locale === "zh-CN"
										? "导入文件"
										: "Import a file"}
							</span>
							<ArrowRight />
						</button>
					</div>
					<div className="studio-welcome-cloud">
						<div>
							<Cloud />
							<span>
								{locale === "de"
									? "Gemeinsam wird mehr daraus."
									: locale === "zh-CN"
										? "一起让想法变得更好。"
										: "Better ideas, together."}
							</span>
						</div>
						<button type="button" onClick={onOpenLiveCollaboration}>
							{locale === "de"
								? "Zusammenarbeiten"
								: locale === "zh-CN"
									? "开始协作"
									: "Collaborate"}
							<ArrowRight />
						</button>
					</div>
					<p className="studio-storage-note">
						{t("guestCanvas.storageWarning")}
					</p>
					<nav
						className="studio-welcome-links"
						aria-label={
							locale === "de"
								? "Mehr über Skedra"
								: locale === "zh-CN"
									? "了解更多 Skedra 信息"
									: "More about Skedra"
						}
					>
						<Link to={publicPath("/whiteboard")}>
							{locale === "de"
								? "Skedra entdecken"
								: locale === "zh-CN"
									? "探索 Skedra"
									: "Discover Skedra"}
						</Link>
						<button type="button" onClick={onOpenHelp}>
							<HelpCircle />
							{t("guestCanvas.help")}
						</button>
						<button type="button" onClick={onSave}>
							{t("guestCanvas.saveToCloud")}
						</button>
						<a href={DISCORD_URL} target="_blank" rel="noreferrer">
							<Users />
							{locale === "zh-CN" ? "社区" : "Community"}
						</a>
						{!isLoggedIn && (
							<Link
								to={`/login?redirect=${encodeURIComponent(publicPath("/"))}`}
							>
								{t("guestCanvas.signIn")}
							</Link>
						)}
						{!isLoggedIn && (
							<Link to="/register">{t("guestCanvas.signUp")}</Link>
						)}
					</nav>
					<a
						className="studio-selfhost"
						href="https://skedra.xyz/docs/self-host/"
					>
						{t("guestCanvas.selfHost.title")}
						<ArrowRight />
					</a>
				</section>
			</div>
		</div>
	);
}
