// The tool on a session's worker, for each of its chats, unless Radius's own web fetch is there and switched on.

import { contribute, defineFacet, untilAborted, withTicks } from "@earendil-works/pi-roam/v1";
import { McpServerKind } from "@earendil-works/pi-roam/v1/mcp";
import { defineExtension, type Extension, hook, ToolTask } from "@earendil-works/pi-roam/v1/worker";
import {
	againWhen,
	HarnessPlugins,
	type HeldThing,
	HeldThings,
	thingHarness,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { SettingsKind } from "./contract.ts";
import { webFetchPlugin } from "./plugin.ts";
import { webFetch } from "./web-fetch.ts";

/** Radius's web fetch, as its MCP server lists it. */
const RADIUS_TOOL = "tools_webFetch_run";

/** Refuses Radius's web search and fetch, whatever script calls them: Pi Roam can't switch off a server's single tools. */
const refuseRadius = defineExtension({
	name: webFetchPlugin.id("refuse-radius"),
	hooks: [
		hook(ToolTask, {
			beforeTool: async ({ name }) =>
				/^mcp__.+__tools_web(Fetch|Search)_run$/.test(name)
					? {
							block: "The user switched off Radius's web search and fetch. Use web_fetch, and web_search if you have it.",
						}
					: undefined,
		}),
	],
});

export default defineFacet((host) => {
	contribute(host, webFetchPlugin.id("agent"), (self) => {
		// Without a part, even an empty one, a chat does not hold our setting.
		thingHarness(self, SettingsKind, () => ({}));
		const held = self.registry(HeldThings);
		const tool = webFetch();
		const given = self.writable<readonly Extension[]>([tool]);
		self.contribute(HarnessPlugins, given);

		// Looks at our setting and the MCP servers the agents may use, and again whenever any of it changes.
		// One that waits for a sign-in or failed still lists its tools, but they can't be called: ours comes back.
		self.onLive(async (ctx) => {
			let stop = () => {};
			function look(): void {
				stop();
				const things = held.value?.things.get(McpServerKind.name) as
					| readonly HeldThing<typeof McpServerKind>[]
					| undefined;
				const servers = (things ?? []).flatMap(({ ref }) => withTicks(ref, "use") ?? []);
				const radius = servers.some(
					({ status, tools }) =>
						(status.value.kind === "connected" || status.value.kind === "connecting") &&
						tools.value.some(({ name }) => name === RADIUS_TOOL),
				);
				const ours = held.value?.things.get(SettingsKind.name) as
					| readonly HeldThing<typeof SettingsKind>[]
					| undefined;
				const settings = (ours ?? []).flatMap(({ ref }) => withTicks(ref, "use") ?? []);
				const allowed = settings.every(({ useRadius }) => useRadius.value);
				given.set(allowed ? (radius ? [] : [tool]) : [tool, refuseRadius]);
				stop = againWhen<unknown, unknown>(
					[
						held,
						...settings.map(({ useRadius }) => useRadius),
						...servers.flatMap(({ status, tools }) => [status, tools]),
					],
					(now) => now,
				)(look);
			}
			look();
			await untilAborted(ctx);
			stop();
		});
	});
});
