// A chat's questions on its worker. A finished reply that asks raises one request, before its run ends, so a thread's
// work never looks done in between. The next message of the person, or of the chat that gave the work, closes it.

import { type Context, type SessionId, SessionRequests, SessionRequestWrites } from "@earendil-works/pi-roam/v1";
import { inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import {
	AssistantEntry,
	type ConversationId,
	chord,
	defineExtension,
	type EntryRecord,
	GenerationTask,
	hook,
	raiseAsAgents,
	withRequestInvocation,
} from "@earendil-works/pi-roam/v1/worker";
import { Asked } from "./own.ts";
import { corePlugin } from "./plugin.ts";
import { Questions, questionsOf } from "./questions.ts";

export function questions({
	applies,
	session,
}: {
	applies: (conversation: ConversationId, context: Context) => Promise<boolean>;
	session: SessionId;
}) {
	return defineExtension({
		name: corePlugin.id("questions"),
		hooks: [
			hook(GenerationTask, {
				beforeRequest: async (_request, api, context) => {
					if (!(await applies(api.conversationId, context))) {
						return undefined;
					}
					// Only the first request after a message: from then on the chat's own replies are the newest.
					const { items } = await api.entries({ order: "descending" }, 50, undefined, context);
					const newest = items.find((entry) => AssistantEntry.is(entry) || isAnswer(entry));
					if (newest === undefined || !isAnswer(newest)) {
						return undefined;
					}
					await chord(async (ctx) => {
						const { rows } = await (await ctx.get(SessionRequests, { session })).page(
							{ closed: false, limit: 100 },
							ctx,
						);
						const writes = await ctx.get(SessionRequestWrites, { session });
						for (const { request, type } of rows) {
							if (type === Questions.name) {
								await writes.withdraw({ request }, ctx);
							}
						}
					}, context);
					return undefined;
				},
				afterRun: async ({ answer }, api, context) => {
					if (!(await applies(api.conversationId, context))) {
						return undefined;
					}
					const { items } = await api.entries(
						{ minEntryId: answer, maxEntryId: answer, order: "ascending" },
						1,
						undefined,
						context,
					);
					const reply = items.map(textOf).join("");
					if (questionsOf({ text: reply }).length > 0) {
						// A restart in the middle asks this hook again: the same ids raise no second request.
						const { conversationId, taskId } = api;
						const from = { conversationId, taskId, callId: "questions" };
						await raiseAsAgents(Questions, { input: { reply }, why: "" }, withRequestInvocation(from, context));
					}
					return undefined;
				},
			}),
		],
	});
}

/** Whether an entry is a message that answers: the person's, or the one of the chat that gave the work. */
function isAnswer(entry: EntryRecord): boolean {
	return entry.kind === Asked.kind || inputAuthor(entry)?.kind === "person";
}

/** A final answer's words, one cut at the output limit too, empty for a reply that called tools or failed. */
export function textOf(entry: EntryRecord): string {
	const message = entry.model?.[0];
	return message?.role === "assistant" && (message.stopReason === "stop" || message.stopReason === "length")
		? message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("")
		: "";
}
