import { answersPlugin } from "./plugin.ts";

/** The texts people read. */
export const messages = answersPlugin.messages({
	en: {
		format: (format: string) => `Answer format: ${format}`,
		formatNext: (format: string, next: string) => `Answer format: ${format}. Press for ${next}.`,
		fullAnswer: "full answer",
	},
});
