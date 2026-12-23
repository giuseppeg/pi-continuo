// Background commands of a main or a thread, as in continuo. The model starts one with bash's `background`, and any
// other call never holds its chat for long: 3 seconds after a message comes in for the chat, or after 2 minutes, the
// running command moves to the background too. Its end comes back as a message. The command itself is never stopped or
// started again by this.

import { BACKGROUND_CONTEXT, type Context, type EpochMs, epochNow, withCancel } from "@earendil-works/pi-roam/v1";
import { inputDraft } from "@earendil-works/pi-roam/v1/harness";
import {
	type ConversationId,
	defineExtension,
	defineTask,
	type Harness,
	InboxDoc,
	type InboxState,
	type ToolExecutionResult,
} from "@earendil-works/pi-roam/v1/worker";
import { Ended, Launched } from "./own.ts";
import { corePlugin } from "./plugin.ts";
import { BACKGROUND } from "./prompts.ts";

const GRACE_MS = 3000;
const MOST_MS = 2 * 60 * 1000;
/** The note of a call that moved aside, since the model was waiting for its result. */
const MOVED = "You were waiting for this when it moved to the background.";
/** How much of the end of its output a command's message carries, in characters. */
const TAIL = 4000;
/** How much of the end of its output a command keeps for the people who watch it, cut back once twice over. */
const KEPT = 64 * 1024;

/**
 * What people see of a running command, in memory only: the newest whole lines it printed, how many were dropped before
 * them, how it ended (empty while it runs), and whom to tell of a change. No chat and no model ever gets it.
 */
export type Live = { text: string; dropped: number; end: string; told: Set<() => void> };

function show({ live, text = "", end = "" }: { live: Live; text?: string; end?: string }): void {
	live.text += text;
	if (live.text.length > 2 * KEPT) {
		const cut = live.text.indexOf("\n", live.text.length - KEPT) + 1 || live.text.length - KEPT;
		live.dropped += live.text.slice(0, cut).split("\n").length - 1;
		live.text = live.text.slice(cut);
	}
	live.end ||= end;
	for (const tell of live.told) {
		tell();
	}
}

/** How a command ended, the last it printed and where all of it is, empty for nowhere. */
type End = { end: string; output: string; full: string };

/** The commands in the background, by their task, until their end is told. A restart loses them, and kills them. */
export const moved = new Map<string, { end: Promise<End>; cancel: () => void; live: Live }>();

/**
 * A command in the background: waits for its end and tells the chat, in the commit that ends the task, so once. A stop
 * of the chat's turn leaves it alone, and the chat counts as working while it runs.
 */
export const Command = defineTask<{ command: string; next: string; description?: string }, { phase: "run" }, null>({
	name: corePlugin.id("command"),
	version: 1,
	initial: () => ({ phase: "run" }),
	phases: {
		run: async (task, runtime, context) => {
			// A command from before an update has no description.
			const { command, next, description = "" } = task.input;
			const id = String(task.id);
			const held = moved.get(id);
			runtime.signal.addEventListener("abort", () => held?.cancel(), { once: true });
			const chat = (await runtime.conversation(runtime.conversationId, context))!;
			// With no model message, the line lands during the tool round. The request id keeps it once on recovery.
			await chat.submit(
				{
					type: "write",
					requestId: `${Launched.kind}:${id}`,
					entry: {
						kind: Launched.kind,
						data: { id, command, description, moved: next === MOVED } satisfies Launched,
					},
				},
				context,
			);
			const ended =
				held === undefined
					? {
							end: "Interrupted by a restart. It may have finished. It is not run again.",
							output: "",
							full: "",
						}
					: await held.end;
			if (runtime.signal.aborted) {
				return;
			}
			await runtime.commit(async (tx) => {
				const said = [ended.end, ended.output, ended.full].filter((part) => part !== "").join("\n\n");
				const author = { kind: "plugin", plugin: corePlugin.name, name: "command" } as const;
				await chat.admit(tx, {
					...inputDraft(
						author,
						`[command ${id}] $ ${command}\n\n${said}${next === "" ? "" : `\n(next: ${next})`}`,
						[],
						{ kind: Ended.kind, data: { id, command, description, next: next === MOVED ? "" : next, ...ended } },
					),
					whenBusy: "followUp",
				});
				return { status: "terminal", outcome: { status: "completed", result: null } };
			}, context);
			moved.delete(id);
		},
	},
	abort: async (task, runtime, context) => {
		moved.get(String(task.id))?.cancel();
		moved.delete(String(task.id));
		await runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context);
	},
});

/** Stops the session's commands in the background, or the one `id`, and waits until each is gone. No chat is told. */
export async function stopCommands(
	{ durable, id }: { durable: Harness; id?: string },
	context: Context,
): Promise<void> {
	const { tasks } = await durable.inspect(context);
	for (const { record } of tasks) {
		if (record.kind === Command.definition.name && (id === undefined || String(record.id) === id)) {
			await durable.abortTask(record.id, context);
			await durable.waitForTask(record.id, context);
		}
	}
}

/** What bash takes beside its own parameters, in JSON Schema, continuo's words. */
const PARAMETERS = {
	background: { type: "boolean", description: "Run it in the background." },
	description: {
		type: "string",
		minLength: 1,
		description:
			'A few plain words on what it does, like "Check TypeScript and lint". Any command may move to the background, where the user sees them in the list of jobs.',
	},
	next: {
		type: "string",
		description:
			"With background: required when a later step depends on its result. Name that step; omit only when no follow-up action remains. Reporting a result alone is never next. It is shown to you with the end.",
	},
};
type Given = { command: string; background?: boolean; description: string; next?: string };

/**
 * Wraps whichever bash a chat has, also when a script calls it. Bash stays as it is in a session where `isOn` says no,
 * and only runs in the foreground in a conversation where `applies` does: a subagent. `lists` is told of each command in
 * the background, and what it answers is called once the command ended.
 */
export function commands({
	isOn,
	applies,
	lists,
}: {
	isOn: () => boolean;
	applies: (conversation: ConversationId) => boolean;
	lists: (job: { id: string; command: string; description: string; started: EpochMs }) => () => void;
}) {
	return defineExtension({
		name: corePlugin.id("commands"),
		tasks: [Command],
		wraps: [
			{
				kind: "tool",
				tool: "bash",
				wrap: (bash) => {
					if (!isOn()) {
						return bash;
					}
					// Plain JSON Schema, so bash's properties and ours merge.
					const schema = bash.parameters as { properties?: object; required?: string[] };
					return {
						...bash,
						description: `${bash.description} ${BACKGROUND}`,
						parameters: {
							...schema,
							properties: { ...schema.properties, ...PARAMETERS },
							required: [...(schema.required ?? []), "description"],
						},
						execute: async (given, api, context) => {
							// Cast: the schema above checked them.
							const { background, description, next = "", ...args } = given as Given;
							if (!applies(api.conversationId)) {
								return bash.execute(args, api, context);
							}
							// The call's context and output end with the call, so the command gets its own. A stop still reaches it.
							const own = withCancel(BACKGROUND_CONTEXT);
							function cancel() {
								show({ live, end: "Stopped." });
								own.cancel();
							}
							context.abortSignal?.addEventListener("abort", cancel, { once: true });
							const started = epochNow();
							const live: Live = { text: "", dropped: 0, end: "", told: new Set() };
							const decoder = new TextDecoder();
							// Set once it moved: where what it prints goes then, and where all of it is.
							let aside: { write: (text: string) => void; full: string } | undefined;
							const running = bash.execute(
								args,
								{
									...api,
									output: (chunk, skipped) => {
										const printed =
											typeof chunk === "string" ? chunk : decoder.decode(chunk, { stream: true });
										const text = skipped === undefined ? printed : `\n(some output left out)\n${printed}`;
										show({ live, text });
										if (aside === undefined) {
											api.output(chunk, skipped);
										} else {
											aside.write(text);
										}
									},
									diagnostic: (diagnostic) => {
										if (aside === undefined) {
											api.diagnostic(diagnostic);
										} else if (diagnostic.code === "full_output") {
											aside.full = diagnostic.message;
										}
									},
									retainedOutput: () =>
										aside === undefined ? api.retainedOutput() : { text: live.text, truncated: false },
								},
								own.context,
							) as Promise<ToolExecutionResult>; // Cast: only a tool that waits for something outside parks.

							const ended = running.then(
								() => false,
								() => false,
							);

							// It goes to the background at once if asked, else on whichever comes first: its end, a message that waits
							// for this chat, or the most a call may take.
							const inbox =
								background === true ? undefined : await api.watchDoc(InboxDoc, api.conversationId, context);
							const timers: NodeJS.Timeout[] = [];
							const isAside =
								background === true ||
								(await Promise.race([
									ended,
									new Promise<true>((resolve) => {
										timers.push(setTimeout(resolve, MOST_MS, true));
										function check(value: Readonly<InboxState> | null) {
											if (timers.length === 1 && value?.items.some(({ mode }) => mode === "steer")) {
												timers.push(setTimeout(resolve, GRACE_MS, true));
											}
										}
										check(inbox?.value ?? null);
										inbox?.start(async (now) => check(now.kind === "value" ? now.value : null));
									}),
								]));
							for (const timer of timers) {
								clearTimeout(timer);
							}
							void inbox?.stop();
							if (!isAside) {
								return running;
							}

							// It moves: what it printed so far and what follows goes to a file the model can read meanwhile.
							const env = api.env!;
							const made = await env.createTempFile({ prefix: "command-", suffix: ".log" }, context);
							const file = made.ok ? made.value : undefined;
							let written: Promise<unknown> =
								file === undefined ? Promise.resolve() : env.writeFile(file, live.text, own.context);
							const state = {
								full: file === undefined ? "" : `Full output: ${file}`,
								write: (text: string) => {
									if (file !== undefined) {
										written = written.then(() => env.appendFile(file, text, own.context));
									}
								},
							};
							aside = state;
							const { command } = args;
							// Bash answers a nonzero exit with a diagnostic that says so, and throws for anything else.
							const end = running
								.then(
									({ diagnostics = [] }) =>
										diagnostics.map(({ message }) => message).join(" ") || "Command exited with code 0",
									(error: Error) => error.message,
								)
								.then(async (how) => {
									await written;
									show({ live, end: how });
									return { end: how, output: live.text.slice(-TAIL), full: state.full };
								});
							const line = description.replace(/\s+/g, " ").trim();
							const id = await api.commit(async (tx) => {
								const task = await tx.createTask(
									Command,
									{ command, next: background === true ? next : MOVED, description: line },
									{
										ownership: { kind: "conversation" },
										conversationId: api.conversationId,
										background: true,
									},
								);
								moved.set(String(task), { end, cancel, live });
								return task;
							}, context);
							context.abortSignal?.removeEventListener("abort", cancel);
							void end.then(lists({ id: String(id), command, description: line, started }));
							const where = file === undefined ? "" : ` Its output goes to ${file} while it runs.`;
							const text =
								background === true
									? `Started command ${id} in the background.${where} Its end will wake you.`
									: `Still running, as command ${id}: it moved to the background, since it ran long or a message came in.${where} Its end will wake you. Don't run it again. If the message changes your plan, stop it.`;
							// A script gets bash's own shape, with an exit code no command has.
							return {
								output: [{ type: "text", text }],
								structuredOutput: { output: text, truncated: false, exitCode: -1 },
							};
						},
					};
				},
			},
		],
	});
}
