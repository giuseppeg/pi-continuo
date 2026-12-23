import { tourPlugin } from "./plugin.ts";

/** The texts people read. */
export const messages = tourPlugin.messages({
	en: {
		tour: "How continuo works",
		skip: "Skip",
		back: "Back",
		next: "Next",
		done: "Done",
		at: (step: number, steps: number) => `${step} of ${steps}`,

		mainTitle: "Welcome to continuo",
		mainText:
			"continuo is a set of plugins that enhance Pi Roam. The key one adds infinite main chats: they never fill up, so you never have to start over. This is one.",
		threadsTitle: "Main starts new threads",
		threadsText:
			"It starts one for each job, as many as it takes, so you never create a session by hand. Now ask for something one of them already works on.",
		followTitle: "Or follows up with an existing one",
		followText:
			"Main knows which thread a message is for and passes it on. Its chat never fills up, so keep asking there. You can also open a thread and talk to it.",
		presetsTitle: "Model presets with fallbacks",
		presetsText:
			"A preset is a list of models. When one reaches its limit, the thread goes on with the next. A fallback billed per token asks you first.",
		needsTitle: "See which thread needs your attention",
		needsText:
			"A thread with a question says “needs you”, and the others keep working. You are in release-notes, and login-bug has a question: press it to open it.",
		answerTitle: "Answer right in the chat",
		answerText: "Pick one of the options, or write your own answer. Send it, and the thread goes on from there.",
		digestTitle: "Understand answers fast with digest mode",
		digestText:
			"A digest gives you the short answer first and folds the details below, so you quickly get the point and act on it. Choose it with the sparkles beside Send.",
		commentTitle: "Comment on any part of an answer",
		commentText:
			"Select words and a Comment button shows. Comments wait in the message field, so you can send several at once. Here some words are already selected: press Comment.",
		tryTitle: "Now for real",
		tryText:
			"Pick a first message. It opens your real main with the message written, and nothing is sent until you press Send.",

		sidebar: "Example sidebar",
		chat: "Example chat",
		search: "Find threads",
		message: "Message",
		send: "Send",
		pick: "pick an option",
		picked: "or type a message to send with it",
		preset: "preset",
		hello: "Hi, I'm the main chat of the project",
		each: "Each project has one, and there is a global one too.",
		orchestrator: "Ask me for anything. I'm the orchestrator: I hand the work to threads and tell you how it goes.",
		tryMain: "Press the arrow to send me some work.",
		request: "Fix the login bug and write the release notes.",
		started: "started",
		onIt: "Two threads are on it. I'll tell you when they're done.",
		followRequest: "Add the login fix to the release notes too.",
		messageTo: "to",
		passedOn: "release-notes is already on that, so I passed it on.",
		messageFrom: "from",
		writing: "I'm writing the release notes: 3 of 4 changes are in.",
		limit: "limit reached",
		goesOn: "goes on from here",
		fallback: "fallback",
		question: "People are logged out after an hour. How long should a login last?",
		long: "30 days",
		short: "1 day",
		recommended: "my pick",
		gist: (days: string) => `Logins now last ${days}, and the release notes are ready.`,
		context: "The session cookie expired too early.",
		full: "full answer",
		details: "The cookie was set to one hour. It is fixed and tested.",
		passage: "The release notes list 4 changes.",
		comment: "Comment",
		commentWords: "Put the login fix first.",
		cancel: "Cancel",
		add: "Add to reply",

		working: "working",
		needs: "needs you",
		doneStatus: "done, not read yet",
		failed: "failed",
		idle: "idle",

		tryQuestion: "What do you want to try first?",
		tryThreads: "Watch threads work",
		tryThreadsMessage:
			"Show me how threads work. Start two: one writes a haiku about never running out of space, the other lists five useful things you can do for me here. When both are done, ask me which of the five to start with.",
		tryPresets: "Set up my model presets",
		tryPresetsMessage:
			"Help me set up model presets. Look at the models I can use and suggest one preset, with fallbacks for when a model reaches its limit. Ask me before you save it.",
	},
});
