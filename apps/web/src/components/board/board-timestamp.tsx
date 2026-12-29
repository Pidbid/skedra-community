import { type Locale, useI18n } from "@/lib/i18n";

function createFormatters(locale: Locale) {
	return {
		monthDay: new Intl.DateTimeFormat(locale, {
			month: "numeric",
			day: "numeric",
		}),
		date: new Intl.DateTimeFormat(locale),
		time: new Intl.DateTimeFormat(locale, {
			hour: "2-digit",
			minute: "2-digit",
			hourCycle: "h23",
		}),
		full: new Intl.DateTimeFormat(locale, {
			dateStyle: "medium",
			timeStyle: "medium",
		}),
	};
}

const formatters: Partial<Record<Locale, ReturnType<typeof createFormatters>>> =
	{};

type BoardTimestampProps = {
	value: Date | string;
	kind: "activity" | "created" | "updated" | "archived";
};

const labelKeys = {
	created: "boardLibrary.createdAt",
	updated: "boardLibrary.updatedAt",
	archived: "project.canvasLibrary.archivedAt",
};

export function BoardTimestamp({ value, kind }: BoardTimestampProps) {
	const { locale, t } = useI18n();
	const date = typeof value === "string" ? new Date(value) : value;
	formatters[locale] ??= createFormatters(locale);
	const fmt = formatters[locale];
	const day =
		date.getFullYear() === new Date().getFullYear() ? fmt.monthDay : fmt.date;
	const full = fmt.full.format(date);
	const label = kind === "activity" ? full : t(labelKeys[kind], { date: full });
	return (
		<time
			className="whitespace-nowrap tabular-nums"
			dateTime={date.toISOString()}
			title={label}
			aria-label={label}
		>
			{day.format(date)}
			{kind === "activity" && ` ${fmt.time.format(date)}`}
		</time>
	);
}
