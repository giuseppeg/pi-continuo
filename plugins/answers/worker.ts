// The answer format on a chat's worker: a section of its prompt. Pi Roam sends a changed section as an addition to the
// conversation, so a flip of the switch counts from the next request and the provider's cache holds.

import { contribute, defineFacet, until } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { chord, defineExtension, section, WorkerRuntime } from "@earendil-works/pi-roam/v1/worker";
import { HarnessPlugins, SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { ThisChat } from "../core/contract.ts";
import { ChatFormat } from "./contract.ts";
import { answersPlugin } from "./plugin.ts";
import { wordsOf } from "./words.ts";

export default defineFacet((host) => {
	contribute(host, answersPlugin.id("agent"), (self) => {
		const settings = self.registry(SessionSettings);
		const core = self.get(ThisChat, {});
		const chat = self.get(ChatFormat, { session: self.registry(WorkerRuntime).value.session });
		self.contribute(HarnessPlugins, [
			defineExtension({
				name: answersPlugin.id("format"),
				sections: [
					section("answer_format", async ({ conversationId }, context) => {
						const known = settings.value;
						// A subagent answers its chat, not the person.
						if (known?.known !== true || known.main !== conversationKey(conversationId)) {
							return undefined;
						}
						// Right after a start neither has been heard of yet.
						const { me, format } = await chord(
							async (ctx) => ({
								me: await until(core.me, (now) => now !== undefined, ctx),
								format: await until(chat.format, (now) => now !== undefined, ctx),
							}),
							context,
						);
						// On auto, a thread another chat started reports as its role says, to that chat.
						if (!me || !format || (me.role === "thread" && !me.own && format === "auto")) {
							return undefined;
						}
						return wordsOf({ format });
					}),
				],
			}),
		]);
	});
});
