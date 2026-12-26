import { corePlugin } from "./plugin.ts";

/** The texts people read. */
export const messages = corePlugin.messages({
	en: {
		settings: "continuo",
		tickRead: "See continuo's settings",
		tickUse: "Be a main or a thread",
		tickEdit: "Change continuo's settings",
		openMain: "Open main",
		recommended: "my pick",
		pickOrType: "pick an option, or type a message",
		orType: "or type a message to send with it",
		picksAndMessage: "with your message",
		yourMessage: "your message",
		send: "Send",
		remove: (what: string) => `Remove ${what}`,
		openPicture: "Open the picture · Option/Alt+click to name it in the message",
		nameFile: "Option/Alt+click to name it in the message",
		main: "Main",
		jobs: (count: number) => `${count} ${count === 1 ? "job" : "jobs"}`,
		jobsTitle: "Background commands of every chat",
		jobLaunched: (id: string) => `Background job #${id} launched`,
		jobMoved: (id: string) => `Moved to the background as job #${id}`,
		stopJob: (id: string) => `Stop job #${id}`,
		jobGone: "Its output is gone: it ended.",
		jobSilent: "Nothing printed yet.",
		jobDropped: (lines: number) => `… ${lines} lines above`,
		exited: (code: string) => `exit ${code}`,
		notFinished: "didn't finish",
		commandNext: (next: string) => `Next: ${next}`,
		elapsed: (seconds: number) =>
			seconds < 60
				? `${seconds}s`
				: seconds < 3600
					? `${Math.floor(seconds / 60)}m ${seconds % 60}s`
					: `${Math.floor(seconds / 3600)}h ${Math.floor(seconds / 60) % 60}m`,
		openChat: (name: string) => `Open ${name}`,
		messageFrom: "from",
		messageTo: "to",
		threadStarted: "started",
		subagentDone: "done",
		failed: "failed",
		stopped: "stopped",
		wholeMessage: (name: string) => `Whole message from ${name}`,
		agent: "Agent",
		someone: "Someone",
		messageCut: "Open the chat to read the message: the script it was sent from kept only its start.",
		threadsCall: (action: string, name: string) =>
			action === "new"
				? `Start ${name}`
				: action === "send"
					? `Message ${name}`
					: action === "stop"
						? `Stop ${name}`
						: "Look at the threads",
		workspace: "Workspace folder",
		workspaceDefault: "As Session defaults say",
		workspaceNote:
			"Where main works, and threads outside a project. Keep projects out of it: they would follow its AGENTS.md.",
		compactAt: "Compact a chat past, in tokens",
		maxDepth: "How deep threads may start threads",
		maxThreads: "Unfinished threads one thread may have",
		maxMain: "Unfinished threads main may have",
		maxSubagents: "Subagents one chat may have at work at once",
		limitNote: "Leave a limit empty for none.",
		hiddenSkills: "Hide skills in folders named",
		hiddenSkillsNote:
			"Separate names with commas. Agents aren't told of these skills, you can still name one with @. Claude's apps put theirs in “synced”.",
		policy: "Who may message whom",
		family: "Parent and children",
		project: "Same project",
		open: "Everyone",
	},
});
