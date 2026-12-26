// The core on a session's worker. A session that is no main and no thread gets nothing of this but an answer to the
// server's look, so the plugin changes only chats of its own.

import {
	agentKind,
	agentTool,
	allow,
	BACKGROUND_CONTEXT,
	constant,
	contribute,
	defineFacet,
	deny,
	int,
	obj,
	opt,
	reportError,
	SessionId,
	SessionRequests,
	str,
	until,
	Workspace,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { MessagesKind } from "@earendil-works/pi-roam/v1/agent-to-agent";
import { conversationId, conversationKey, INPUT_ENTRY, inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { SubagentToolsKind } from "@earendil-works/pi-roam/v1/subagents";
import {
	AssistantEntry,
	admitBySessionAccess,
	CompactionEntry,
	CompactionTask,
	type ConversationId,
	chord,
	defineExtension,
	type EntryId,
	type EntryRecord,
	GenerationTask,
	type Harness,
	hook,
	InboxDoc,
	LiveDoc,
	recordUsage,
	ToolTask,
	WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import {
	againWhen,
	defineTool,
	HarnessPlugins,
	SessionHarness,
	SessionSettings,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { Command, commands, moved, stopCommands } from "./commands.ts";
import { Job, type Me, SettingsKind, ThisChat } from "./contract.ts";
import { entryText } from "./entry-text.ts";
import { Asked, Call, type CallSubject, Desk, Ended, Look, Reported, Running, Told } from "./own.ts";
import { corePlugin } from "./plugin.ts";
import { OTHER_CHATS, QUESTIONS, roleText, SUMMARY, THREADS_TOOL } from "./prompts.ts";
import { questions, textOf } from "./questions-agent.ts";

/** Pi Roam's tools that our chats do without. */
const MESSAGES = `${agentKind(MessagesKind.name)}__`;
const SPAWN = `${agentKind(SubagentToolsKind.name)}__spawn`;
const SEND = `${agentKind(SubagentToolsKind.name)}__send`;
const ASK = agentTool(Workspace.name, "ask");
const RENAME = agentTool(Workspace.name, "rename");

/** What a read-only thread may call: whatever only reads, or hands work on. */
const READS =
	/^(read|codemode|threads|memory_read|memory_search|web_fetch|web_search|mcp__.+__tools_web(Fetch|Search)_run|pi__context__tools__(search|read)|pi__docs__tools__(list|read))$/;

export default defineFacet((host) => {
	// The server's look: the main conversation as it is now, read in one commit.
	host.serve(
		Look,
		(_params, _principal, _admitted, self) => {
			const { session } = self.registry(WorkerRuntime).value;
			const harness = self.registry(SessionHarness);
			const settings = self.registry(SessionSettings);
			return {
				look: async ({ requests }, ctx) => {
					const open = (await until(harness, (value) => value !== undefined, ctx))!;
					const known = await until(settings, (value) => value?.known === true, ctx);
					const id = conversationId(known!.known ? known!.main : (undefined as never));
					const conversation = (await open.durable.conversation(id, ctx))!;
					const { rows } = await (await ctx.get(SessionRequests, { session })).page(
						{ closed: false, limit: 1 },
						ctx,
					);
					const seen = await conversation.commit(async (tx) => {
						const live = await tx.doc(LiveDoc, id);
						const placed: string[] = [];
						let answer = "";
						let entry = 0;
						// Back from the newest entry until every request asked about was met.
						let cursor: Parameters<typeof tx.scanEntries>[2];
						do {
							const page = await tx.scanEntries({ conversationId: id, order: "descending" }, 100, cursor);
							for (const record of page.items) {
								if (entry === 0 && placed.length === 0 && AssistantEntry.is(record)) {
									answer = textOf(record);
									entry = answer === "" ? 0 : record.id;
								}
								const request = requestOf(record);
								if (request !== undefined && requests.includes(request)) {
									placed.push(request);
								}
							}
							cursor = page.next;
						} while (cursor !== undefined && placed.length < requests.length);
						const failure =
							live.run === undefined && live.runFailure !== undefined
								? `${live.runFailure.reason}${live.runFailure.detail === undefined ? "" : `: ${live.runFailure.detail}`}`
								: "";
						// A subagent or a command in the background, or its answer on the way, keeps the chat at work.
						return { working: live.run !== undefined || open.active.value, failure, placed, answer, entry };
					}, ctx);
					return { ...seen, asking: rows.length > 0 };
				},
				stopCommands: async (_args, ctx) => {
					const { durable } = (await until(harness, (value) => value !== undefined, ctx))!;
					await stopCommands({ durable }, ctx);
					return null;
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "server" ? allow({}) : deny("continuo: the server only")),
		},
	);

	// A command in the background, for the people who watch it: at most ten changes a second.
	host.serve(
		Job,
		({ id }, _principal, _admitted, self) => {
			const harness = self.registry(SessionHarness);
			const printed = self.follow(async (observer, context) => {
				const live = moved.get(id)?.live;
				if (live === undefined) {
					return { value: null, detach: () => {} };
				}
				const now = () => ({ text: live.text, dropped: live.dropped, end: live.end });
				let timer: NodeJS.Timeout | undefined;
				function tell() {
					timer ??= setTimeout(() => {
						timer = undefined;
						const value = now();
						observer.advance({ kind: "value", value, ops: [["r", value]], retired: false }, context);
					}, 100);
				}
				live.told.add(tell);
				return {
					value: now(),
					detach: () => {
						clearTimeout(timer);
						live.told.delete(tell);
					},
				};
			});
			// Through a derive, as Chord sends the difference of its values: mostly what was added at the end.
			const output = self.derive([printed], ([value]) => value);
			return {
				output: () => output,
				abort: async (_args, ctx) => {
					const { durable } = (await until(harness, (value) => value !== undefined, ctx))!;
					await stopCommands({ durable, id }, ctx);
					return null;
				},
			};
		},
		{ admit: admitBySessionAccess(Job) },
	);

	contribute(host, corePlugin.id("agent"), (self) => {
		const worker = self.registry(WorkerRuntime).value;
		const harness = self.registry(SessionHarness);
		const settings = self.registry(SessionSettings);
		const desk = self.get(Desk, {});
		const chat = self.get(ThisChat, {});
		/** The folders of skills to hide, from the settings this session holds. */
		let hiddenSkills: () => readonly string[] = () => [];
		/** The subagents being started or messaged now: their names, by the call that does it. */
		const starting = new Map<string, string>();

		function isMain(conversation: ConversationId): boolean {
			return settings.value?.known === true && settings.value.main === conversationKey(conversation);
		}
		function isOurs(conversation: ConversationId): boolean {
			return (chat.me.value ?? null) !== null && isMain(conversation);
		}

		self.contribute(HarnessPlugins, [
			commands({
				isOn: () => (chat.me.value ?? null) !== null,
				applies: isOurs,
				lists: (job) => {
					const hold = worker.host.hold(Running, { session: worker.session, ...job }, BACKGROUND_CONTEXT);
					return () => hold.release();
				},
			}),
			questions({
				// Right after a restart the desk has not said yet whether this chat is ours.
				applies: async (conversation, context) => {
					await chord((ctx) => until(chat.me, (now) => now !== undefined, ctx), context);
					return isOurs(conversation);
				},
				session: worker.session,
			}),
			// What Pi Roam tells every agent and our chats do without. A section that changed its form shows as it is.
			defineExtension({
				name: corePlugin.id("sections"),
				wraps: [
					{
						kind: "section",
						section: "a2a",
						wrap: (section) => ({
							...section,
							render: async (input, context) => {
								const text = await section.render(input, context);
								await chord((ctx) => until(chat.me, (now) => now !== undefined, ctx), context);
								return isOurs(input.conversationId) ? undefined : text;
							},
						}),
					},
					{
						kind: "section",
						section: "skills",
						wrap: (section) => ({
							...section,
							render: async (input, context) => {
								const text = await section.render(input, context);
								const me = await chord((ctx) => until(chat.me, (now) => now !== undefined, ctx), context);
								if (text === undefined || me === null) {
									return text;
								}
								const hidden = hiddenSkills();
								const shown = text.replace(/ *<skill>.*?<\/skill>\n/gs, (skill) => {
									const path = /<location>(.*)<\/location>/.exec(skill)?.[1] ?? "";
									// Only what is below the skills folder: a project may live in a folder of the same name.
									const [, ...below] = path.split(/[\\/]skills[\\/]/);
									return below
										.join("/")
										.split(/[\\/]/)
										.some((part) => hidden.includes(part))
										? ""
										: skill;
								});
								return shown === text || shown.includes("<skill>") ? shown : undefined;
							},
						}),
					},
				],
			}),
		]);

		// Whenever work starts or ends here, subagents included, the server looks: at the start too, for whatever ended while
		// nobody listened.
		self.onLive(async (ctx) => {
			const open = (await until(harness, (value) => value !== undefined, ctx))!;
			const active = await open.active.watch(ctx);
			async function look(): Promise<void> {
				await desk.changed({}, ctx);
				if ((await until(chat.me, (now) => now !== undefined, ctx)) !== null) {
					return;
				}
				// None of ours yet: whoever wrote its first message has it as a thread from now on.
				const known = await until(settings, (now) => now?.known === true, ctx);
				const main = conversationId(known!.known ? known!.main : (undefined as never));
				const { items } = await (await open.durable.conversation(main, ctx))!.entries(
					{ order: "ascending" },
					20,
					undefined,
					ctx,
				);
				const author = items.map((entry) => inputAuthor(entry)).find((each) => each !== undefined);
				if (author?.kind === "person") {
					await desk.join({ person: author.person }, ctx);
				}
			}
			active.start(async (now) => {
				if (now.kind === "value") {
					await look();
				}
			});
			await look();
		});

		thingHarness(self, SettingsKind, (things) => {
			const nearest = things.at(-1);
			const limits = nearest === undefined ? undefined : withTicks(nearest.ref, "use");
			hiddenSkills = () => limits?.hiddenSkills.value ?? [];
			const me = chat.me.value ?? null;
			const again = againWhen([chat.me], (now) => JSON.stringify(now ?? null));
			if (limits === undefined || me === null) {
				return { again };
			}
			return {
				again,
				tools: [
					threadsTool(),
					...(me.role === "main" ? [projectTool()] : []),
					stopTool(),
					readTool(),
					searchTool(),
				],
				prompt: [
					// For the chat itself: a subagent of it is no main and no thread.
					{
						key: "continuo",
						render: ({ conversationId }) =>
							isMain(conversationId) ? `${roleText({ me })}\n\n${OTHER_CHATS}\n\n${QUESTIONS}` : undefined,
					},
					{
						key: "threads",
						render: ({ conversationId }) => (isMain(conversationId) && desk.following.value) || undefined,
					},
				],
				hooks: [guard(me), subagents(), runs(), summaries({ durable: () => harness.value!.durable })],
			};

			/**
			 * Keeps the subagents at work within the limit. A call counts from here until it ends, by the name of the
			 * subagent it starts or wakes, so the many calls of one script count each other too.
			 */
			function subagents() {
				return hook(ToolTask, {
					beforeTool: async (call, api, context) => {
						const max = limits!.maxSubagents.value;
						const name = String(call.name === SPAWN ? call.arguments.name : call.arguments.to);
						if ((call.name !== SPAWN && call.name !== SEND) || name === "main" || max === null) {
							return undefined;
						}
						const busy = new Set(starting.values());
						starting.set(call.id, name);
						const known = settings.value?.known === true ? settings.value.conversations : [];
						for (const [key, agent] of known) {
							if (agent.name !== undefined && agent.archived !== true) {
								const live = await api.snapshot(LiveDoc, conversationId(key), context);
								if (live?.run !== undefined) {
									busy.add(agent.name);
								}
							}
						}
						if (busy.has(name) || busy.size < max) {
							return undefined;
						}
						starting.delete(call.id);
						return {
							block: `continuo: this chat may have ${max} subagents at work at once, and has ${busy.size}. Do the work yourself or wait for one to finish. Don't work around it.`,
						};
					},
					afterTool: async (call) => {
						starting.delete(call.id);
						return undefined;
					},
				});
			}

			function stopTool() {
				return defineTool({
					name: "stop",
					description: "Stops a background command of this chat by id, with every process it started.",
					direct: true,
					scope: "main",
					parameters: obj({ id: int() }),
					structuredOutputSchema: str(),
					execute: async ({ id }, _api, context) => {
						const { durable } = harness.value!;
						const { tasks } = await durable.inspect(context);
						const running = tasks
							.map(({ record }) => record)
							.filter(({ kind }) => kind === Command.definition.name);
						if (!running.some((task) => Number(task.id) === id)) {
							// Cast: a task of our kind has our input.
							const ids = running.map((task) => `${task.id}: ${(task.input as { command: string }).command}`);
							throw new Error(
								`No background command ${id} runs in this chat. Running: ${ids.join(", ") || "none"}.`,
							);
						}
						await stopCommands({ durable, id: String(id) }, context);
						return answerOf({ text: `Stopped command ${id}.`, more: false });
					},
				});
			}

			/** Main looks after its threads by hand of the desk, compacts past the size set, and says when a run ended. */
			function runs() {
				return hook(GenerationTask, {
					afterResponse: async (message, api, context) => {
						const { input, output, cacheRead, cacheWrite } = message.usage;
						if (input + output + cacheRead + cacheWrite <= limits!.settings.value.compactAt) {
							return;
						}
						const live = await api.snapshot(LiveDoc, api.conversationId, context);
						// A summary made while the model answers waits in the inbox until the answer is placed. Read second: a
						// compaction leaves the live list in the commit that puts its summary there.
						const inbox = await api.snapshot(InboxDoc, api.conversationId, context);
						const waits = inbox?.items.some(
							(item) => item.mode === "write" && item.entry.kind === CompactionEntry.kind,
						);
						if ((live?.compactions?.length ?? 0) === 0 && !waits) {
							const conversation = await harness.value!.durable.conversation(api.conversationId, context);
							await conversation!.compact(undefined, context);
						}
					},
					onRunEnd: async (_end, _api, context) => {
						await chord(async (ctx) => (await ctx.get(Desk, {})).changed({}, ctx), context);
					},
				});
			}
		});

		/** What a call may not do here, whatever tool or script makes it. */
		function guard(me: Me) {
			return hook(ToolTask, {
				beforeTool: async (call, api, context) => {
					if (call.name.startsWith(MESSAGES)) {
						return { block: "Use the threads tool to reach other chats." };
					}
					if (call.name === ASK) {
						return { block: "Write the question in your reply, with a list of its options." };
					}
					const { workspace, thing } = call.arguments;
					if (!me.own && call.name === RENAME && workspace === undefined && thing === undefined) {
						return { block: "Your name is how other chats reach you. Only the user changes it." };
					}
					if (me.readOnly && !READS.test(call.name)) {
						return { block: "You are a read-only thread: you read and report, and change nothing." };
					}
					if (me.role === "main" && (call.name === "edit" || call.name === "write")) {
						const open = harness.value!;
						const location = await open.location(conversationKey(api.conversationId), context);
						const env = location === undefined ? undefined : await open.env(location, context);
						const path = await env?.absolutePath(String(call.arguments.path), context);
						const refused = path?.ok
							? await chord(
									async (ctx) => (await ctx.get(Desk, {})).mayWrite({ path: path.value }, ctx),
									context,
								)
							: "";
						return refused === "" ? undefined : { block: refused };
					}
					return undefined;
				},
			});
		}
	});
});

function threadsTool() {
	return defineTool({
		name: "threads",
		description: THREADS_TOOL,
		direct: true,
		scope: "main",
		parameters: Call,
		structuredOutputSchema: str(),
		execute: async (args, api, context) => {
			const { text, session } = await chord(
				async (ctx) => (await ctx.get(Desk, {})).threads({ call: String(api.taskId), args }, ctx),
				context,
			);
			const details: CallSubject | Record<never, never> =
				session === undefined ? {} : { action: args.action, name: args.name!, session };
			return { output: [{ type: "text", text }], structuredOutput: text, details };
		},
		// A script keeps this of its calls, and no details. Cast: they are ours, from above.
		subject: (_args, outcome) => (outcome?.details ?? {}) as Partial<CallSubject>,
	});
}

function projectTool() {
	return defineTool({
		name: "project",
		description:
			"Makes a new, empty project folder, <folder>/<name>, that threads can work in. `folder`: where the other projects are (threads status); ask the user if unclear. Only the user adds an existing folder, with New project.",
		direct: true,
		scope: "main",
		parameters: obj({ name: str({ min: 1, max: 100 }), folder: str({ min: 1, max: 4000 }) }),
		structuredOutputSchema: str(),
		execute: async (args, _api, context) => {
			const text = await chord(async (ctx) => (await ctx.get(Desk, {})).project(args, ctx), context);
			return { output: [{ type: "text", text }], structuredOutput: text };
		},
	});
}

/** The most text one read of old entries gives back. */
const READ_MAX = 60_000;

function readTool() {
	return defineTool({
		name: "memory_read",
		description:
			"Opens older entries of this chat in full. A summary line ends with the entries it covers: [12-40] is from 12, to 40. With `chat`, from memory_search: another chat's entries, its tool work cut, unless you open one entry alone.",
		direct: true,
		replay: "safe",
		parameters: obj({ from: int({ min: 1 }), to: int({ min: 1 }), chat: opt(SessionId) }),
		structuredOutputSchema: str(),
		execute: async ({ from, to, chat }, api, context) => {
			if (chat !== undefined) {
				const said = await chord(async (ctx) => (await ctx.get(Desk, {})).read({ chat, from, to }, ctx), context);
				return answerOf({ text: said, more: false });
			}
			const { items, next } = await api.commit(
				(tx) =>
					tx.scanEntries(
						{
							conversationId: api.conversationId,
							minEntryId: from as EntryId,
							maxEntryId: to as EntryId,
							order: "ascending",
						},
						200,
					),
				context,
			);
			const text = items.map((entry) => entryText(entry, READ_MAX)).join("\n\n") || "Nothing there.";
			return answerOf({ text, more: next !== undefined });
		},
	});
}

function searchTool() {
	return defineTool({
		name: "memory_search",
		description:
			"Searches other chats you may read, archived ones too, best matches first. memory_read opens a match. For this chat's past, use the context tools.",
		direct: true,
		replay: "safe",
		parameters: obj({ words: str({ min: 1, max: 500 }) }),
		structuredOutputSchema: str(),
		execute: async ({ words }, _api, context) =>
			answerOf({
				text: await chord(async (ctx) => (await ctx.get(Desk, {})).search({ words }, ctx), context),
				more: false,
			}),
	});
}

/** A text as a tool's answer, cut past the most one read gives. */
function answerOf({ text, more }: { text: string; more: boolean }) {
	const cut = more || text.length > READ_MAX ? `${text.slice(0, READ_MAX)}\n\n(cut: ask for fewer entries)` : text;
	return { output: [{ type: "text" as const, text: cut }], structuredOutput: cut };
}

/**
 * Our own summary when a chat is compacted: lines that name the entries they cover. When it can't be made, nothing is
 * answered and Pi Roam writes its own.
 */
function summaries({ durable }: { durable: () => Harness }) {
	return hook(CompactionTask, {
		beforeCompact: async ({ entries, instructions }, api, context) => {
			try {
				const agent = await api.agent(context);
				const model =
					agent.model === undefined ? undefined : api.models.getModel(agent.model.provider, agent.model.modelId);
				if (model === undefined) {
					return undefined;
				}
				// What was said and an earlier summary stay whole, as nothing else keeps them. Tool calls and output are cut.
				const whole = [
					CompactionEntry.kind,
					INPUT_ENTRY,
					AssistantEntry.kind,
					Asked.kind,
					Told.kind,
					Reported.kind,
					Ended.kind,
				];
				const said = entries
					.map((entry) => entryText(entry, whole.includes(entry.kind) ? 50_000 : 2000, 2000))
					.join("\n\n");
				const content = `${SUMMARY}${instructions === undefined ? "" : `\nThe user adds: ${instructions}`}\n\n<conversation>\n${said}\n</conversation>`;
				const answer = await api.models.completeSimple(
					model,
					{ messages: [{ role: "user", content, timestamp: api.now() }] },
					{ signal: context.abortSignal },
				);
				// No entry holds this answer, so its cost is added to the chat's by hand.
				const chat = await durable().conversation(api.conversationId, context);
				await chat!.commit(
					(tx) =>
						recordUsage(tx, api.conversationId, "models", `${answer.provider}/${answer.model}`, answer.usage),
					context,
				);
				const text = answer.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
				if (answer.stopReason !== "stop") {
					throw new Error(`the summary ended with ${answer.stopReason}: ${answer.errorMessage ?? ""}`);
				}
				return text !== ""
					? { kind: "summary", summary: `${text}\n\n(memory_read opens the entries a line covers.)` }
					: undefined;
			} catch (error) {
				if (context.abortSignal?.aborted === true) {
					throw error;
				}
				reportError("continuo: the summary", error, context);
				return undefined;
			}
		},
	});
}

// ------------------------------------------------------------------------------------------------ entries as text

/** The request an entry placed, if it is one of ours. */
function requestOf(entry: EntryRecord): string | undefined {
	// Cast: an entry of our kind holds our data, under the harness's `drawn`.
	return entry.kind === Asked.kind ? (entry.data as { drawn: { request: string } }).drawn.request : undefined;
}
