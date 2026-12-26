// The presets: a kind with one thing in Pi, holding every preset and what new chats use.

import {
	arr,
	bool,
	editor,
	evolve,
	int,
	method,
	nul,
	num,
	obj,
	oneOf,
	opt,
	Server,
	SessionId,
	type Static,
	str,
	union,
	viewer,
} from "@earendil-works/pi-roam/v1";
import type { ModelId, ProviderId } from "@earendil-works/pi-roam/v1/providers";
import { messages } from "./messages.ts";
import { presetsPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

/**
 * Pi Roam's `ModelChoice`, copied: the presets are stored with it, and a stored shape may change only with a version of
 * our own. A thinking level Pi Roam adds is one more here, with a migration.
 */
const ModelChoice = obj({
	provider: str<ProviderId>({ max: 200 }),
	model: str<ModelId>({ max: 200 }),
	thinking: oneOf("off", "minimal", "low", "medium", "high", "xhigh", "max"),
});

/** Models in the order they are tried. */
export const Chain = arr(ModelChoice, { min: 1, max: 10 });
export type Chain = Static<typeof Chain>;

/** `threads`: each choice a chain of its own, the first the default; none: main's chain. `paid`: whether a chat may move to a model billed per token. */
export const Preset = obj({
	name: str({ min: 1, max: 40, pattern: "^[a-z0-9][a-z0-9-]*$" }),
	description: str({ max: 300 }),
	main: Chain,
	threads: arr(Chain, { max: 10 }),
	paid: bool(),
});
export type Preset = Static<typeof Preset>;

export const EFFORTS = ["auto", "default", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

/** `main`: the preset of mains, empty for none. `model`, `effort`: who picks a new thread's, main (`auto`) or the preset. */
export const Presets = obj({
	presets: arr(Preset, { max: 50 }),
	main: str({ max: 40 }),
	model: oneOf("auto", "default"),
	effort: oneOf(...EFFORTS),
});
export type Presets = Static<typeof Presets>;

export const NONE: Presets = { presets: [], main: "", model: "auto", effort: "auto" };

/** Writes one preset whole, in the place of `was` when it had another name. */
export const Save = obj({ preset: Preset, was: opt(str({ max: 40 })) });
export const Remove = obj({ name: str({ max: 40 }) });
/** Changes the fields given of what new chats use. Mains move to a new `main` at once. */
export const SetUse = obj({
	main: opt(str({ max: 40 })),
	model: opt(oneOf("auto", "default")),
	effort: opt(oneOf(...EFFORTS)),
});

/** Adopts old individual-model threads without changing their model or effort. Preview first, then apply. */
export const Adopt = obj({ preset: str({ min: 1, max: 40 }), apply: bool() });
export const Adoption = arr(
	obj({
		session: SessionId,
		name: str(),
		model: union([ModelChoice, nul()]),
		status: oneOf("ready", "adopted", "routed", "no-match", "unavailable"),
	}),
);
export type Adoption = Static<typeof Adoption>;

export const PresetsKind = presetsPlugin.thing("presets", {
	version: 1,
	seed: { name: "continuo presets", input: {} },
	input: obj({}),
	state: { presets: Presets },
	methods: {
		save: method(Save, nul()),
		remove: method(Remove, nul()),
		set: method(SetUse, nul()),
	},
	ticks: {
		read: { label: messages.message("tickRead"), for: "people", gives: ["presets"], atLeast: viewer },
		use: { label: messages.message("tickUse"), for: "agents", gives: ["presets"], atLeast: viewer },
		edit: {
			label: messages.message("tickEdit"),
			for: "people",
			gives: ["read", "save", "remove", "set"],
			atLeast: editor,
		},
	},
});

/**
 * The preset a main or a thread runs on, for whoever may choose its model. `ours`: whether it is a main or a thread.
 * `model`: the one we put it on last, so a chat on another model was moved by hand.
 */
const ChatPresetV2 = presetsPlugin.remote("chat-preset", {
	version: 2,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { ours: bool(), preset: str(), model: union([ModelChoice, nul()]) },
	methods: {
		/** Moves the chat to a preset from its next request: a main to its main models, a thread to its first choice. */
		use: method(obj({ preset: str({ min: 1, max: 40 }) }), nul()),
		/**
		 * Moves the chat to the fallback billed per token that `request` asked about and goes on with its failed run.
		 * `always`: the preset moves to such fallbacks without asking from now on.
		 */
		fallback: method(obj({ request: str({ max: 200 }), model: ModelChoice, entry: int(), always: bool() }), nul()),
	},
});

export const ChatPreset = evolve(ChatPresetV2, (edit) =>
	/**
	 * Uses the saved reset `credit` of `model`'s Codex sign-in, for who may manage that sign-in. Every chat that left it
	 * goes back, and this one goes on when it had `stopped`. Asked again, it never uses a second one.
	 */
	edit.addMethod(
		"applyReset",
		obj({ request: str({ max: 200 }), model: ModelChoice, credit: str({ max: 200 }), stopped: bool() }),
		nul(),
	),
);

/** A subscription's window: how much is used in percent, when it resets, and the only models it binds, by a word of their names. */
export const Window = obj({ name: str(), used: num(), resetsAt: union([num(), nul()]), scope: opt(str()) });
export type Window = Static<typeof Window>;

/** What `provider`'s subscription said last, at `checkedAt`. `failed`: the newest try got no answer, so `windows` may be old. */
export const Limits = obj({
	provider: str(),
	windows: arr(Window),
	checkedAt: union([num(), nul()]),
	failed: bool(),
});
export type Limits = Static<typeof Limits>;

/**
 * The limits of the subscription a chat's model runs on, kept fresh while someone holds it. `null`: billed per token, or
 * a provider without a usage page. For people who may choose the chat's model.
 */
export const ChatLimits = presetsPlugin.remote("chat-limits", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { limits: union([Limits, nul()]) },
});

/**
 * A chat's model is out and its next fallback is billed per token: may it go on there? Raised by the chat as its run
 * ends, in its transcript and the Inbox. Its form moves the chat (`ChatPreset.fallback`) before it answers; a decline
 * leaves the chat where it is, and the next failure asks again. Its name says backup, as in the questions already stored.
 */
export const PaidFallback = presetsPlugin.request("paid-backup", {
	version: 1,
	// `entry`: the newest entry of the failed run, after which the chat moved.
	input: obj({ preset: str(), from: str(), model: ModelChoice, entry: int() }),
	answer: obj({ always: bool() }),
	answeredBy: { atLeast: editor },
	raisedBy: "agents",
	workerRaise: true,
	// The move starts the chat again, not the answer.
	notice: false,
	title: "Fallback billed per token",
	describe: ({ from, model }) => `${from} is out. Go on with ${model.model}, billed per token?`,
});

/** A reset of its Codex limits that OpenAI gave a person: its id, when it expires, and when the limit refills without it. */
export const ResetOffer = obj({ credit: str({ max: 200 }), expiresAt: union([num(), nul()]), refillsAt: num() });
export type ResetOffer = Static<typeof ResetOffer>;

/**
 * A chat's Codex model reached its limit and the person has a saved reset: use it? Raised like `PaidFallback`, and in its
 * place when a fallback billed per token (`paid`) is the only one left. One chat asks for all, but each `stopped` one asks
 * for itself. Its form uses the reset (`ChatPreset.applyReset`) before it answers; a decline changes nothing.
 */
export const SavedReset = presetsPlugin.request("saved-reset", {
	version: 1,
	input: obj({
		offer: ResetOffer,
		model: ModelChoice,
		stopped: bool(),
		paid: union([obj({ preset: str(), model: ModelChoice, entry: int() }), nul()]),
	}),
	answer: obj({ use: oneOf("reset", "once", "always") }),
	answeredBy: { atLeast: editor },
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	title: "Free Codex reset",
	describe: ({ model }) => `${model.model} reached its limit. Use a free Codex reset?`,
});
