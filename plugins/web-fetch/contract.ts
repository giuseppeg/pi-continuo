// The plugin's one setting, a kind with one thing in Pi.

import { bool, editor, method, nul, obj, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { webFetchPlugin } from "./plugin.ts";

export { messages } from "./messages.ts";

export const SettingsKind = webFetchPlugin.thing("settings", {
	version: 1,
	seed: { name: "continuo web fetch", input: {} },
	input: obj({}),
	/** Whether agents may call Radius's web search and fetch. Our web fetch then hides while Radius's is there. */
	state: { useRadius: bool() },
	methods: { setUseRadius: method(obj({ on: bool() }), nul()) },
	ticks: {
		read: { label: messages.message("tickRead"), for: "people", gives: ["useRadius"], atLeast: viewer },
		use: { label: messages.message("tickUse"), for: "agents", gives: ["useRadius"], atLeast: viewer },
		edit: { label: messages.message("tickEdit"), for: "people", gives: ["read", "setUseRadius"], atLeast: editor },
	},
});
