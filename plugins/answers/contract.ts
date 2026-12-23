import { method, nul, obj, oneOf, Server, SessionId, type Static, union } from "@earendil-works/pi-roam/v1";
import { answersPlugin } from "./plugin.ts";

/** The formats in the order the switch goes through them. A chat starts on the first. */
export const FORMATS = ["auto", "standard", "digest"] as const;
export const Format = oneOf(...FORMATS);
export type Format = Static<typeof Format>;

/** A chat's answer format, `null` for a session that is no main and no thread. For people who may choose its model. */
export const ChatFormat = answersPlugin.remote("chat-format", {
	version: 1,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { format: union([Format, nul()]) },
	methods: { set: method(obj({ format: Format }), nul()) },
});
