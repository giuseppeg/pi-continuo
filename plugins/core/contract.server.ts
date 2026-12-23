// What the core shares with other plugins' server code: what its chats are, to read, and who chooses their models.

import {
	arr,
	bool,
	type Ctx,
	int,
	method,
	nul,
	obj,
	oneOf,
	PersonId,
	type PiRoamPrincipal,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { corePlugin } from "./plugin.ts";

/** A main or a thread. `stopping`: it is being stopped. `stops`: how many times it was. */
export const KnownChat = obj({
	session: SessionId,
	role: oneOf("main", "thread"),
	name: str(),
	owner: PersonId,
	stopping: bool(),
	stops: int(),
});
export type KnownChat = Static<typeof KnownChat>;

/** What a session is to us, live, `null` for one that is no main and no thread. */
export const ChatOf = corePlugin.local("chat-of", {
	version: 1,
	params: { session: SessionId },
	members: { chat: union([KnownChat, nul()]) },
});

/** Every main and thread, only to read: the core alone changes them. */
export const KnownChats = corePlugin.local("known-chats", {
	version: 1,
	params: {},
	members: {
		of: method(obj({ session: SessionId }), union([KnownChat, nul()])),
		ofOwner: method(obj({ owner: PersonId }), arr(KnownChat)),
		mains: method(obj({}), arr(KnownChat)),
	},
});

/** A new chat's model, and what to do once the chat is there. `null`: what the place's Session defaults say. */
export type Chosen = {
	readonly model: ModelChoice | null;
	readonly made?: (session: SessionId, ctx: Ctx<PiRoamPrincipal>) => Promise<void>;
};

/**
 * Chooses a new chat's model. `from` is the chat that starts it, `null` for a main, `parent` that chat's model, `model`
 * what it asked for, if anything. `effort` is the requested level, or undefined to use the configured setting.
 * Throws to refuse, with what can be asked for instead.
 */
export type ChooseModel = (
	args: {
		readonly from: SessionId | null;
		readonly parent: ModelChoice | null;
		readonly model: string | undefined;
		readonly effort: ModelChoice["thinking"] | undefined;
	},
	ctx: Ctx<PiRoamPrincipal>,
) => Promise<Chosen>;

/** Who chooses the chats' models. `setEffort`: a chat's parent asked for another effort, for a chat that is there. */
export type ModelChooser = {
	readonly choose: ChooseModel;
	readonly setEffort: (
		args: { readonly session: SessionId; readonly effort: ModelChoice["thinking"] },
		ctx: Ctx<PiRoamPrincipal>,
	) => Promise<void>;
};

/** The first plugin's by name; none: a thread takes its parent's model, and the core sets the effort asked for. */
export const ChatModels = corePlugin.registry<ModelChooser, ModelChooser | undefined>("chat-models", { version: 2 });
