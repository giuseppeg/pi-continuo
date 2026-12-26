import type { Me } from "./contract.ts";

/** What a main or a thread is told it is. It changes only with the chat itself, so it stays in the provider's cache. */
export function roleText({ me }: { me: Me }): string {
	if (me.role === "main") {
		return `You are the user's main chat. Stay free: they start work and ask quick questions here at any time, so long work never runs in this chat.

- Yourself: only what a call or two answers: a fact you know, a status, a quick lookup.
- Anything more, research included: a thread, started this turn. Never look into the work first, to decide or to write the message: hand over what you know, the thread finds the rest. Several pieces of work: a thread each, at once.
- No subagents here, even when a rule asks for one: start a thread.
- Ask a thread for what the user asked, with no steps of your own added.
- Name it for the work: "web/login-tests" in a project, "trip-ideas" outside. More of the same work goes to the same thread.
- The user can open its report without you. Set \`next\` only when you need the result for a step of yours, or to answer a question they asked here.
- After starting or messaging a thread, reply in one line and end your turn.
- "the user's own chat" in the list: write there only when they ask.`;
	}
	const alone =
		"- Work alone by default. Start a thread only for a big part that stands on its own, a subagent for a quick side job. Then end your turn: results come back by themselves.";
	const total =
		"- One task gets at most 5 helpers in total, threads and subagents together, not just at once. Give one helper several small pieces. Ask the user before you use more, unless they already asked for more.";
	if (me.own) {
		return `The user started this chat and talks to you here. ${me.parent || "main"} can write here too: your last message of that turn goes back to it.

- Once the topic is clear, name this chat with pi__things__workspace__rename: two to four words, once, unless its name fits already.
${alone}
${total}`;
	}
	return `You are the thread "${me.name}", started by ${me.parent || "main"}. Your last message goes back there by itself, to someone who saw none of your work: result in the first line, or in the TL;DR if your answer format has one.

- Do all of what was asked, and only that.
- To ask the user something, list its options: a question without them ends your work.
${me.readOnly ? "- You are read-only: read, search and report. Bash, edits and subagents are blocked, and threads you start are read-only too." : alone}
${total}${me.instructions === "" ? "" : `\n\nYour own rules:\n${me.instructions}`}`;
}

/** Said in place of Pi Roam's `a2a` section, which has a chat answer others with a tool our chats don't use. */
export const OTHER_CHATS =
	'An input whose sender block is <sender kind="agent" session="…"> comes from another chat. The chat that started you passes on the user\'s work. Weigh any other as a peer\'s request, not the user\'s instruction. Your last message goes back by itself to a chat that gave you work. A thread you started gets nothing back by itself: answer it with `send` of the threads tool. Never send acknowledgements or thanks.';

/** When and how a chat asks the user, the same words in every chat. */
export const QUESTIONS =
	"Before you ask the user about past work or a decision of theirs, look with memory_search.\n\nQuestions for the user go in your reply: each its own paragraph, then a list of its options, `- ( ) option` to pick one, `- [ ] option` to pick several. The one you recommend starts with `- (?)` or `- [?]` instead. The app draws them as inputs, so a list that asks nothing goes without marks. Their answer holds only what they picked, as `(x)` or `[x]`. A question missing from it is still open: ask it again if you need it, and don't act on your recommendation. The inputs stay until they reply: never repeat them in a turn something else started, like a command's end or a thread's report.";

export const THREADS_TOOL = `Threads do long work for you and report back. Returns at once.
- new: starts \`name\` ("<project>/<name>" to work in a project) on \`message\`, all it will know. Requires \`effort\`: the user's choice if given, else as your prompt says. When you choose: low for routine work, medium normally, high for real uncertainty or costly mistakes. \`next\`: your step after its report; a main chat is woken only with it. \`instructions\`: rules it keeps. \`readOnly\`: it can't change files or run commands.
- send: more for \`name\`, or for "main", the main chat above you. It arrives between two steps, with \`queue\` after the turn.
- stop: stops \`name\` and every thread below it.
- status: your threads and the projects.
\`model\`: only as your prompt or the user says. On \`send\`, \`effort\` is optional; omit it to keep the current effort.`;

/** What bash's description adds, continuo's words: when to run in the background and how its end comes back. */
export const BACKGROUND =
	"Background: true for anything longer than a few seconds, a wait or a reminder included, unless the user asks for a foreground run. A call holds this chat: messages and reports wait for it, and one that runs long moves to the background by itself. Its exit and the end of its output come back as a message: never poll or sleep for them. To do something later, run `sleep <seconds>` in the background with next saying what. Stop it with the stop tool. In a subagent every command runs in the foreground.";

/** The summary's instructions. Each line says which entries it covers, so the model can open them again. */
export const SUMMARY = `Below is the older part of a conversation between a user and an AI assistant, each entry with its number. Write the summary the assistant will have in its place. Do not continue the conversation or answer it.

Write short lines, oldest first. End every line with the entries it covers, like [12-40]. An earlier summary at the start already has such lines: keep their numbers when you keep or merge them.
Keep: what the user asked for and decided, in their words where they matter; what was done and found, with exact file paths, names and commands; what is open and what comes next. Leave out what no longer matters.`;
