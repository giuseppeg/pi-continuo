import { formatTime } from "@earendil-works/pi-roam/v1";
import { pickerPlugin } from "./plugin.ts";

const CLOCK: Intl.DateTimeFormatOptions = { hour: "2-digit", minute: "2-digit", hourCycle: "h23" };
const DAY: Intl.DateTimeFormatOptions = { weekday: "short", ...CLOCK };

/** 14:50 today, else with its day: Mon 09:00. */
function clock(at: number): string {
	return formatTime(at, new Date(at).toDateString() === new Date().toDateString() ? CLOCK : DAY);
}

/** The texts people read. */
export const messages = pickerPlugin.messages({
	en: {
		model: "Model",
		presets: "Presets",
		effortGroup: "Effort",
		search: "Search",
		noneFound: "Nothing found",
		noModel: "No model",
		limits: "Usage limits",
		limit: (used: number) => `${Math.round(used)}%`,
		limitUntil: (used: number, at: number) => `${Math.round(used)}% till ${clock(at)}`,
		stale: "(old)",
		used: (used: number) => `${Math.round(used)}% used`,
		resets: (at: number) => (at <= Date.now() ? "has reset since" : `resets ${clock(at)}`),
		resetUnknown: "reset unknown",
		checked: (at: number) => `Checked ${clock(at)}.`,
		checkFailed: "The last check failed.",
	},
});
