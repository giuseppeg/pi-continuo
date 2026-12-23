import { commentsPlugin } from "./plugin.ts";

/** The texts people read. */
export const messages = commentsPlugin.messages({
	en: {
		box: "Comment on the selected passage",
		offer: "Comment",
		placeholder: "Your comment on it",
		cancel: "Cancel",
		add: "Add to reply",
	},
});
