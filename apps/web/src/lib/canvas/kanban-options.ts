import { getCurrentLocale } from "@/stores/locale";
import type { KanbanPriority } from "@skedra/canvas-core";

export function getDefaultKanbanCardTitle(): string {
	const locale = getCurrentLocale();
	return locale === "en"
		? "New card"
		: locale === "zh-CN"
			? "新卡片"
			: "Neue Karte";
}

export function getDefaultKanbanListName(): string {
	const locale = getCurrentLocale();
	return locale === "en"
		? "New list"
		: locale === "zh-CN"
			? "新列表"
			: "Neue Liste";
}

export function getDefaultKanbanBoardLists(): Array<{
	name: string;
	cards: string[];
}> {
	const locale = getCurrentLocale();
	return locale === "en"
		? [
				{ name: "To do", cards: ["Task 1", "Task 2"] },
				{ name: "In progress", cards: ["Task 3"] },
				{ name: "Done", cards: [] },
			]
		: locale === "zh-CN"
			? [
					{ name: "待办", cards: ["任务 1", "任务 2"] },
					{ name: "进行中", cards: ["任务 3"] },
					{ name: "已完成", cards: [] },
				]
			: [
					{ name: "To Do", cards: ["Aufgabe 1", "Aufgabe 2"] },
					{ name: "In Bearbeitung", cards: ["Aufgabe 3"] },
					{ name: "Erledigt", cards: [] },
				];
}

export function getKanbanPriorities(): {
	value: KanbanPriority;
	label: string;
	color: string;
}[] {
	const locale = getCurrentLocale();
	return locale === "en"
		? [
				{ value: "low", label: "Low", color: "#69DB7C" },
				{ value: "medium", label: "Medium", color: "#FFD43B" },
				{ value: "high", label: "High", color: "#FFA94D" },
				{ value: "urgent", label: "Urgent", color: "#FF6B6B" },
			]
		: locale === "zh-CN"
			? [
					{ value: "low", label: "低", color: "#69DB7C" },
					{ value: "medium", label: "中", color: "#FFD43B" },
					{ value: "high", label: "高", color: "#FFA94D" },
					{ value: "urgent", label: "紧急", color: "#FF6B6B" },
				]
			: [
					{ value: "low", label: "Niedrig", color: "#69DB7C" },
					{ value: "medium", label: "Mittel", color: "#FFD43B" },
					{ value: "high", label: "Hoch", color: "#FFA94D" },
					{ value: "urgent", label: "Dringend", color: "#FF6B6B" },
				];
}
