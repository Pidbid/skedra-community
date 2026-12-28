/** Kurze relative Zeitangabe für Kommentare (z. B. „vor 2 Std.“). */
export function formatRelativeTime(locale: string, value: Date | string) {
	const date = value instanceof Date ? value : new Date(value);
	const diffMs = Date.now() - date.getTime();
	const diffMinutes = Math.floor(diffMs / 60_000);

	if (diffMinutes < 1) {
		return locale.startsWith("de")
			? "gerade eben"
			: locale.startsWith("zh")
				? "刚刚"
				: "just now";
	}
	if (diffMinutes < 60) {
		return locale.startsWith("de")
			? `vor ${diffMinutes} Min.`
			: locale.startsWith("zh")
				? `${diffMinutes} 分钟前`
				: `${diffMinutes}m ago`;
	}

	const diffHours = Math.floor(diffMinutes / 60);
	if (diffHours < 24) {
		return locale.startsWith("de")
			? `vor ${diffHours} Std.`
			: locale.startsWith("zh")
				? `${diffHours} 小时前`
				: `${diffHours}h ago`;
	}

	const diffDays = Math.floor(diffHours / 24);
	if (diffDays < 7) {
		return locale.startsWith("de")
			? `vor ${diffDays} T.`
			: locale.startsWith("zh")
				? `${diffDays} 天前`
				: `${diffDays}d ago`;
	}

	return date.toLocaleDateString(locale, { day: "numeric", month: "short" });
}
