// What only the plugin's own hosts say to each other: a session's worker asks the desk on the server, and the server
// looks at a session's worker.

import {
	arr,
	bool,
	EpochMs,
	int,
	method,
	nul,
	obj,
	oneOf,
	opt,
	PersonId,
	Server,
	Session,
	SessionId,
	type Static,
	str,
} from "@earendil-works/pi-roam/v1";
import { THINKING_LEVELS } from "@earendil-works/pi-roam/v1/harness";
import { corePlugin } from "./plugin.ts";

/** One call of the `threads` tool. A flat object, as models handle a union at the root badly. */
export const Call = obj({
	action: oneOf("new", "send", "stop", "status"),
	name: opt(str({ min: 1, max: 200 })),
	message: opt(str({ min: 1, max: 200_000 })),
	next: opt(str({ min: 1, max: 20_000 })),
	queue: opt(bool()),
	model: opt(str({ min: 1, max: 300 })),
	// Required for new, checked at the desk; the other actions share this object.
	effort: opt(oneOf(...THINKING_LEVELS, "default")),
	instructions: opt(str({ min: 1, max: 50_000 })),
	readOnly: opt(bool()),
});
export type Call = Static<typeof Call>;

/** What a call of the `threads` tool says to the model, and the chat it started or wrote to. */
export const CallAnswer = obj({ text: str(), session: opt(SessionId) });
export type CallAnswer = Static<typeof CallAnswer>;

/** What a call that started or wrote to a chat keeps for its line on the page. */
export type CallSubject = { action: Call["action"]; name: string; session: SessionId };

/** The desk on the server: the one way a main or a thread acts on others. The caller is its worker, never an input. */
export const Desk = corePlugin.remote("desk", {
	version: 4,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	state: {
		/** The threads the session follows, one line each, for its prompt. It changes only when one changes state. */
		following: str(),
	},
	methods: {
		/** `call` is the tool call's own id: the same call seen twice acts once. */
		threads: method(obj({ call: str(), args: Call }), CallAnswer),
		project: method(obj({ name: str({ min: 1, max: 100 }), folder: str({ min: 1, max: 4000 }) }), str()),
		/** What was said in other chats: the best matches, or all of one between two entries. */
		search: method(obj({ words: str({ min: 1, max: 500 }) }), str()),
		read: method(obj({ chat: SessionId, from: int({ min: 1 }), to: int({ min: 1 }) }), str()),
		/** Why the caller may not write to a file, empty when it may: main leaves a project's files to its threads. */
		mayWrite: method(obj({ path: str() }), str()),
		/** Something ended here: look at this session again. */
		changed: method(obj({}), nul()),
		/** A session that is none of ours yet, and who wrote its first message: it becomes a thread of theirs. */
		join: method(obj({ person: PersonId }), nul()),
	},
});

/** What a look at a session's main conversation finds. */
export const Seen = obj({
	/** A run of it or of a subagent is under way. */
	working: bool(),
	/** Whether a question or an approval of it waits for a person. */
	asking: bool(),
	/** Why its newest run ended without an answer, empty when it did not. */
	failure: str(),
	/** The requests placed in the conversation, of those asked about. */
	placed: arr(str()),
	/** The newest final answer after them, and its entry (0: none). */
	answer: str(),
	entry: int(),
});
export type Seen = Static<typeof Seen>;

/** A session's worker as our server sees it: its state now, never what happened. */
export const Look = corePlugin.remote("look", {
	version: 3,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	methods: {
		look: method(obj({ requests: arr(str()) }), Seen),
		/** Stops the session's commands in the background, which a stop of its chat leaves alone. */
		stopCommands: method(obj({}), nul()),
	},
});

/**
 * A command in the background: its session's worker holds this on the server while it runs, so the holds are the list of
 * them, and one of a worker that is gone goes with it.
 */
export const Running = corePlugin.remote(
	"running",
	{
		version: 1,
		params: { session: SessionId, id: str(), command: str(), description: str(), started: EpochMs },
		hostAddress: () => Server(),
		admission: obj({}),
	},
	{ linger: false },
);

/** A line for the person, not a model input: a command began in or moved to the background. */
export type Launched = { id: string; command: string; description: string; moved: boolean };
export const Launched = corePlugin.entry<Launched>("launched");

/**
 * The entry a background command's end comes back as: how it ended, the last it printed, and what the model noted to do
 * next. The model reads the same as text.
 */
export type Ended = {
	id: string;
	command: string;
	description: string;
	end: string;
	output: string;
	full: string;
	next: string;
};
export const Ended = corePlugin.entry<Ended>("ended");

/** The entry a request is placed as: it names the request, so a look finds the run that took it. */
export type Asked = { request: string; from: string; text: string };
export const Asked = corePlugin.entry<Asked>("asked");

/** The entry a message up to a parent is placed as. It asks for no work, and answers no question of the parent's. */
export type Told = { from: string; text: string };
export const Told = corePlugin.entry<Told>("told");

/** The entry a report comes back as. */
export type Reported = { request: string; from: string; session: SessionId; state: string; text: string };
export const Reported = corePlugin.entry<Reported>("reported");
