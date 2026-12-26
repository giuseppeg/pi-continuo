// What the core shares with every host: its settings, a kind with one thing in Pi, and what a page asks of it.

import {
	arr,
	bool,
	EpochMs,
	editor,
	type FolderPath,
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
	union,
	viewer,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { messages } from "./messages.ts";
import { corePlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

/**
 * Pi Roam's `Location`, copied: the settings are stored with it, and a stored shape may change only with a version of our
 * own. The pattern is a full path as POSIX or Windows spells one.
 */
const Location = obj({
	machine: str<MachineId>({ min: 1, max: 200 }),
	folder: str<FolderPath>({
		min: 1,
		max: 4096,
		pattern:
			"^(?:/|(?:/(?!\\.\\.?(?:/|$))[^/\\x00]+)+)$|^(?:[A-Za-z]:|\\\\\\\\(?!(?:\\.\\.?|\\?)\\\\)[^\\\\/\\x00]+\\\\(?!\\.\\.?\\\\)[^\\\\/\\x00]+)\\\\(?:(?!\\.\\.?(?:\\\\|$))[^\\\\/\\x00]+(?:\\\\(?!\\.\\.?(?:\\\\|$))[^\\\\/\\x00]+)*)?$",
	}),
});

/** A folder on a machine, or none. Never a bare path: a thread may work on another machine or in a sandbox. */
export const LocationOrNull = union([Location, nul()]);

/** A limit on threads: a number, or `null` for none. */
export const Limit = union([int({ min: 0, max: 1000 }), nul()]);

/**
 * Who may message whom.
 * - `family`: main reaches every thread, a thread its parent and its own children.
 * - `project`: the above, and any thread of the same project.
 * - `open`: anyone reaches anyone.
 */
export const Policy = oneOf("family", "project", "open");
export type Policy = Static<typeof Policy>;

/**
 * The settings.
 * - `workspace`: where the global main works, and threads outside a project. `null`: Pi's own Session defaults say.
 * - `compactAt`: the tokens a chat's context may hold before its older part is summarized. The newest 20,000 or so always
 *   stay, so it can't be close to that.
 * - `maxDepth`: how deep threads may start threads. Main is 0, so 2 lets main's threads start threads, which start none.
 * - `maxThreads`, `maxMain`: the unfinished threads a thread, or main, may have at once.
 */
export const Settings = obj({
	workspace: LocationOrNull,
	compactAt: int({ min: 60_000, max: 2_000_000 }),
	maxDepth: Limit,
	maxThreads: Limit,
	maxMain: Limit,
	policy: Policy,
});
export type Settings = Static<typeof Settings>;

export const DEFAULTS: Settings = {
	workspace: null,
	compactAt: 200_000,
	maxDepth: 2,
	maxThreads: 2,
	maxMain: null,
	policy: "family",
};

/** The subagents one chat may have at work at once, unless the settings say otherwise. */
export const MAX_SUBAGENTS = 5;

/** The names of skill folders our chats aren't told of. */
export const HiddenSkills = arr(str({ min: 1, max: 200 }), { max: 200 });

/** `synced` is where Claude's apps keep the skills they sync into the shared folder, and put back when deleted. */
export const HIDDEN_SKILLS = ["synced"];

/** The settings' one thing, seeded in Pi. The agents' tick is what gives a main or a thread its tools. */
const SettingsKindV1 = corePlugin.thing("settings", {
	version: 1,
	seed: { name: "continuo", input: {} },
	input: obj({}),
	state: { settings: Settings },
	methods: {
		/** Changes the fields given, keeps the others. */
		set: method(
			obj({
				workspace: opt(LocationOrNull),
				compactAt: opt(int({ min: 60_000, max: 2_000_000 })),
				maxDepth: opt(Limit),
				maxThreads: opt(Limit),
				maxMain: opt(Limit),
				policy: opt(Policy),
			}),
			Settings,
		),
	},
	ticks: {
		read: { label: messages.message("tickRead"), for: "people", gives: ["settings"], atLeast: viewer },
		use: { label: messages.message("tickUse"), for: "agents", gives: ["settings"], atLeast: viewer },
		edit: { label: messages.message("tickEdit"), for: "people", gives: ["read", "set"], atLeast: editor },
	},
});
/** Version 2 adds the hidden skills. */
const SettingsKindV2 = SettingsKindV1.evolve((edit) =>
	edit
		.addState("hiddenSkills", HiddenSkills)
		.addMethod("hideSkills", obj({ names: HiddenSkills }), nul())
		.changeTick("read", { gives: ["settings", "hiddenSkills"] })
		.changeTick("use", { gives: ["settings", "hiddenSkills"] })
		.changeTick("edit", { gives: ["read", "set", "hideSkills"] }),
);
/** Version 3 adds how many subagents one chat may have at work at once. */
export const SettingsKind = SettingsKindV2.evolve((edit) =>
	edit
		.addState("maxSubagents", Limit)
		.addMethod("limitSubagents", obj({ max: Limit }), nul())
		.changeTick("read", { gives: ["settings", "hiddenSkills", "maxSubagents"] })
		.changeTick("use", { gives: ["settings", "hiddenSkills", "maxSubagents"] })
		.changeTick("edit", { gives: ["read", "set", "hideSkills", "limitSubagents"] }),
);

/** What a session is to us: a main or a thread. Any other session is `null` and gets nothing of ours. */
export const Me = obj({
	role: oneOf("main", "thread"),
	name: str(),
	/** The name of the chat that started it, empty for a main. */
	parent: str(),
	/** The thread's own rules, empty for none. */
	instructions: str(),
	readOnly: bool(),
	/** Whether the person started it themselves. */
	own: bool(),
});
export type Me = Static<typeof Me>;

/** What a session's worker is to us, live, for every plugin on it. The caller is the worker, never an input. */
export const ThisChat = corePlugin.remote("this-chat", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	state: { me: union([Me, nul()]) },
});

/** What a person's page asks: their main at a place, made the first time, and a stop of a thread and all below it. */
export const Mains = corePlugin.remote("mains", {
	version: 2,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		open: method(obj({ place: WorkspaceId }), obj({ session: WorkspaceId })),
		stop: method(obj({ session: SessionId }), nul()),
	},
});

/** Every session below a place, the newest activity first, with what its row says: at work, failed, not read yet. */
export const Sessions = corePlugin.selection("sessions", {
	kinds: [SessionWorkspace],
	depth: "below",
	sort: [{ by: "touchedAt", dir: "desc" }],
});

/**
 * One of a person's mains and threads. `work`: what it was asked last is `open`, `failed` with the work still open, or
 * `none` is. `wakes`: that work's report wakes who asked, so nobody else needs to be told.
 */
export const ChatRow = obj({
	session: SessionId,
	role: oneOf("main", "thread"),
	name: str(),
	place: WorkspaceId,
	parent: str<SessionId | "">(),
	work: oneOf("open", "failed", "none"),
	wakes: bool(),
});
export type ChatRow = Static<typeof ChatRow>;

/** A person's own mains and threads, live. */
export const Chats = corePlugin.remote("chats", {
	version: 3,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ person: PersonId }),
	state: { chats: arr(ChatRow) },
});

/**
 * A command running in the background of a main or a thread, by its task, with the model's few words on what it does,
 * empty without any, and which chat that is.
 */
export const JobRow = obj({
	session: SessionId,
	id: str(),
	command: str(),
	description: str(),
	started: EpochMs,
	role: oneOf("main", "thread"),
	name: str(),
	place: WorkspaceId,
});
export type JobRow = Static<typeof JobRow>;

/** The commands in the background of all of a person's chats, the oldest first, live. */
export const Jobs = corePlugin.remote("jobs", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ person: PersonId }),
	state: { jobs: arr(JobRow) },
});

/**
 * One of them, on its session's worker: the newest lines it printed, live, how many were dropped before them, and how it
 * ended, empty while it runs. `null` when it isn't there any more. Its ticks are the session's own.
 */
export const Job = corePlugin.remote("job", {
	version: 1,
	params: { session: SessionId, id: str() },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: { output: union([obj({ text: str(), dropped: int({ min: 0 }), end: str() }), nul()]) },
	methods: { abort: method(obj({}), nul()) },
	ticks: { read: { gives: ["output"] }, stop: { gives: ["abort"] } },
});
