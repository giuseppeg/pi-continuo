import { uiPlugin } from "./plugin.ts";

/** The texts people read. */
export const messages = uiPlugin.messages({
	en: {
		main: "main",
		searchSettings: "Search settings",
		clearSearch: "Clear search",
		stop: "Stop",
		apply: "Apply",
		applying: "Applying…",
		noSettings: "No setting here matches.",
	},
});
