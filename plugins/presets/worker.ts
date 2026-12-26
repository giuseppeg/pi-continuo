// Presets on a session's worker: it reports replies to the server, which keeps track of outages and can pick a
// fallback. It waits until that fallback is here before it lets the run retry or starts the failed run again.

import { agentTool, contribute, defineFacet, obj, until, withAbortSignal, withTicks } from "@earendil-works/pi-roam/v1";
import { conversationKey, type ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import {
	type ConversationId,
	chord,
	defineExtension,
	GenerationTask,
	hook,
	raiseAsAgents,
	type TaskId,
	withRequestInvocation,
} from "@earendil-works/pi-roam/v1/worker";
import {
	againWhen,
	answered,
	defineTool,
	HarnessPlugins,
	SessionHarness,
	SessionSettings,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { ThisChat } from "../core/contract.ts";
import { Adopt, Adoption, PaidFallback, Presets, PresetsKind, Remove, Save, SavedReset, SetUse } from "./contract.ts";
import { failureOf } from "./failures.ts";
import { MainPresets, Router } from "./own.ts";
import { presetsPlugin } from "./plugin.ts";
import { wordsOf } from "./words.ts";

export default defineFacet((host) => {
	contribute(host, presetsPlugin.id("agent"), (self) => {
		const harness = self.registry(SessionHarness);
		const settings = self.registry(SessionSettings);
		const chat = self.get(ThisChat, {});
		const router = self.get(Router, {});
		// The assistant reply names the provider type, not the particular sign-in that made the request.
		let lastFailure: { taskId: TaskId; choice: ModelChoice; error: string } | undefined;

		/** The chat's model now, for its main conversation: a subagent picks its own and has no preset. */
		function modelOf(conversation: ConversationId): ModelChoice | null {
			const now = settings.value;
			return now?.known === true && now.main === conversationKey(conversation) ? now.model : null;
		}

		/**
		 * Tells the server that the chat's model failed. When the chat is on another one now, waits until this worker
		 * has it, and says so; or answers the fallback billed per token to ask the person about.
		 */
		async function moved(
			{ choice, error, ended, entry }: { choice: ModelChoice; error: string; ended: boolean; entry: number },
			context: Parameters<typeof until>[2],
		) {
			const args = { choice, error: error.slice(0, 20_000), ended, entry };
			const next = await chord(async (ctx) => (await ctx.get(Router, {})).failed(args, ctx), context);
			if (next === null) {
				return false;
			}
			if ("ask" in next) {
				return next;
			}
			const here = (now: typeof settings.value) =>
				now?.known === true && now.model?.model === next.model && now.model.provider === next.provider;
			await until(settings, here, withAbortSignal(AbortSignal.timeout(10_000), context));
			await harness.value!.ready(context);
			return true;
		}

		self.contribute(HarnessPlugins, [
			defineExtension({
				name: presetsPlugin.id("fallback"),
				hooks: [
					hook(GenerationTask, {
						// Awaited before a retry is stored, so the retry already runs on the next model.
						afterResponse: async (message, api, context) => {
							const choice = modelOf(api.conversationId);
							if (choice === null || message.model !== choice.model) {
								return;
							}
							if (message.stopReason === "error") {
								const error = message.errorMessage ?? "";
								lastFailure = { taskId: api.taskId, choice, error };
								const { items } = await api.entries({ order: "descending" }, 1, undefined, context);
								const entry = items[0]?.id ?? 0;
								await moved({ choice, error, ended: false, entry }, context);
							} else if (
								message.stopReason === "stop" ||
								message.stopReason === "toolUse" ||
								message.stopReason === "length"
							) {
								lastFailure = undefined;
								await chord(async (ctx) => (await ctx.get(Router, {})).recovered({ choice }, ctx), context);
							}
						},
						onRunEnd: async (end, api, context) => {
							const failure = lastFailure?.taskId === end.taskId ? lastFailure : undefined;
							if (failure !== undefined) {
								lastFailure = undefined;
							}
							const choice = modelOf(api.conversationId);
							const conversation = await harness.value!.durable.conversation(api.conversationId, context);
							if (choice === null || conversation === undefined || router.preset.value === "") {
								return;
							}
							if (end.kind === "unanswered") {
								if (end.reason !== "model_error") {
									return;
								}
								// Settings may already be on the fallback. A compaction failure has no matching response.
								const error = end.detail ?? "";
								const failed = failure !== undefined && failure.error === error ? failure.choice : choice;
								const args = { choice: failed, error, ended: true, entry: end.last ?? 0 };
								const stops = () => chord(async (ctx) => (await ctx.get(Router, {})).stops({}, ctx), context);
								const before = await stops();
								const result = await moved(args, context);
								if (result === true) {
									// A stop meanwhile is the last word: the run stays ended.
									if (before === -1 || (await stops()) !== before) {
										return;
									}
									await conversation.submit(
										{ type: "continue", requestId: `continue:${end.taskId}` },
										context,
									);
								}
								// The chat already goes on where it can, so asking holds up nothing.
								const stopped = result !== true;
								const offer =
									failureOf({ error }) !== "limit"
										? null
										: await chord(
												async (ctx) =>
													(await ctx.get(Router, {})).resetOffer({ choice: failed, stopped }, ctx),
												context,
											);
								const paid = typeof result === "object" ? { ...result.ask, entry: end.last ?? 0 } : null;
								// Asked from the run that failed: a restart in the middle raises no second request.
								const from = (callId: string) =>
									withRequestInvocation(
										{ conversationId: api.conversationId, taskId: end.taskId, callId },
										context,
									);
								if (offer !== null) {
									const input = {
										offer,
										model: failed,
										stopped,
										paid: paid && { preset: paid.preset, model: paid.model, entry: paid.entry },
									};
									await raiseAsAgents(SavedReset, { input, why: "" }, from("saved-reset"));
								} else if (paid !== null) {
									await raiseAsAgents(PaidFallback, { input: paid, why: "" }, from("paid-backup"));
								}
								return;
							}
							const since = router.movedAt.value;
							if (since > 0) {
								const { items } = await conversation.entries({ order: "descending" }, 100, undefined, context);
								if (items.some(({ kind, id }) => kind === "pi.compaction" && id > since)) {
									await chord(async (ctx) => (await ctx.get(Router, {})).home({}, ctx), context);
								}
							}
						},
					}),
				],
			}),
		]);

		// What main and the threads are told of models, for their threads tool.
		thingHarness(self, PresetsKind, (things) => {
			const nearest = things.at(-1);
			const presets = nearest === undefined ? undefined : withTicks(nearest.ref, "use")?.presets;
			const again = againWhen([chat.me], (me) => me === null || me === undefined);
			if (presets === undefined || !chat.me.value) {
				return { again };
			}
			return {
				again,
				...(chat.me.value.role === "main" && {
					description:
						"Model presets: read, save or remove one, set what new chats use, or adopt existing threads. Only when the user asks about presets.",
					tools: presetTools({ now: () => presets.value }),
				}),
				prompt: [
					{
						key: "thread_models",
						render: ({ conversationId }) =>
							modelOf(conversationId) === null
								? undefined
								: wordsOf({ settings: presets.value, preset: router.preset.value || presets.value.main }) ||
									undefined,
					},
				],
			};
		});
	});
});

/** A main's tools, behind code mode as they are rarely needed. The server decides whether the caller may. */
function presetTools({ now }: { now: () => Presets }) {
	const ASKED = "Only when the user asks for this change.";
	return [
		defineTool({
			name: agentTool(PresetsKind.name, "read"),
			description:
				"The model presets, and what new chats use: `main` (the preset of mains, empty for none), `model` and `effort` of new threads (`auto`: main picks, `default`: the preset's or the model's own). In a preset, `main` and each of `threads` list models in the order they are tried; the first of `threads` is the default choice, none means main's models.",
			scope: "main",
			replay: "safe",
			parameters: obj({}),
			structuredOutputSchema: Presets,
			execute: async () => answered(now()),
		}),
		defineTool({
			name: agentTool(PresetsKind.name, "save"),
			description: `Adds a preset, or replaces the one of that name whole: read it first and keep what the user didn't mention. \`was\`: its old name, to rename it. \`provider\` and \`model\` are ids from pi__providers__model_provider__models, never names. \`paid\`: chats may move to fallbacks billed per token, true only if the user says so. Chats on the preset follow the change. Answers the presets. ${ASKED}`,
			scope: "main",
			parameters: Save,
			structuredOutputSchema: Presets,
			execute: async (args, _api, context) =>
				answered(await chord(async (ctx) => (await ctx.get(MainPresets, {})).save(args, ctx), context)),
		}),
		defineTool({
			name: agentTool(PresetsKind.name, "remove"),
			description: `Removes a preset. Chats on it keep their model, without fallbacks. Answers the presets. ${ASKED}`,
			scope: "main",
			parameters: Remove,
			structuredOutputSchema: Presets,
			execute: async (args, _api, context) =>
				answered(await chord(async (ctx) => (await ctx.get(MainPresets, {})).remove(args, ctx), context)),
		}),
		defineTool({
			name: agentTool(PresetsKind.name, "set"),
			description: `Changes the fields given of what new chats use, as \`read\` shows them. A new \`main\` moves every main to that preset at once, you too. Answers the presets. ${ASKED}`,
			scope: "main",
			parameters: SetUse,
			structuredOutputSchema: Presets,
			execute: async (args, _api, context) =>
				answered(await chord(async (ctx) => (await ctx.get(MainPresets, {})).set(args, ctx), context)),
		}),
		defineTool({
			name: agentTool(PresetsKind.name, "adopt"),
			description: `Attaches existing threads to a preset when their current provider and model exactly match a chain's first model. Keeps their model and effort, and leaves already routed and unmatched threads alone. Use apply:false to preview; apply:true to make the change. Does not retry failed work. ${ASKED}`,
			scope: "main",
			parameters: Adopt,
			structuredOutputSchema: Adoption,
			execute: async (args, _api, context) =>
				answered(await chord(async (ctx) => (await ctx.get(MainPresets, {})).adopt(args, ctx), context)),
		}),
	];
}
