import { webFetchPlugin } from "./plugin.ts";

/** The texts people read. */
export const messages = webFetchPlugin.messages({
	en: {
		settings: "continuo web fetch",
		tickRead: "See the web fetch setting",
		tickUse: "Follow the web fetch setting",
		tickEdit: "Change the web fetch setting",
		useRadius: "Use Radius's web search and fetch",
		useRadiusNote:
			"Off: agents can't call these two Radius tools, and always have continuo's web fetch. Radius's other tools stay.",
	},
});
