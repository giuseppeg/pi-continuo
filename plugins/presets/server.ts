import { setTimeout as delay } from "node:timers/promises";
import {
	allow,
	BACKGROUND_CONTEXT,
	type CallerKey,
	type Ctx,
	callerKeyOf,
	constant,
	contribute,
	defineFacet,
	deny,
	forbidden,
	invalid,
	type PersonId,
	type PiRoamPrincipal,
	type Reference,
	type Self,
	until,
} from "@earendil-works/pi-roam/v1";
import { ModelProvider, SessionModels } from "@earendil-works/pi-roam/v1/providers";
import {
	callerKey,
	OneThing,
	ServerRuntime,
	SessionAccess,
	serveRequestTypes,
	Things,
	thingAs,
	thingServer,
} from "@earendil-works/pi-roam/v1/server";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { AgentKind, ConversationChoice, ROOT_MAIN } from "@earendil-works/pi-roam/v1/sessions";
import { ChatModels, ChatOf, KnownChats } from "../core/contract.server.ts";
import {
	type Adoption,
	ChatLimits,
	ChatPreset,
	type Limits,
	NONE,
	PaidFallback,
	type Preset,
	Presets,
	PresetsKind,
	SavedReset,
} from "./contract.ts";
import { MainPresets, Router } from "./own.ts";
import { presetsPlugin } from "./plugin.ts";
import { applyReset, offerOf } from "./resets.ts";
import {
	choose,
	failed,
	fallback,
	follow,
	home,
	keyOf,
	limitsOf,
	setEffort,
	stopsOf,
	type Tools,
	use,
} from "./routing.ts";
import { RoutedStore, serveStore } from "./store.ts";

const Values = presetsPlugin.thingValue(PresetsKind, "values", { version: 1, schema: Presets, empty: NONE });

/** Which models are out, for every chat of this server. A restart forgets it: the next failure finds out again. */
const out: Tools["out"] = new Map();
const outages: Tools["outages"] = new Map();
const limits: Tools["limits"] = new Map();
const offered: Tools["offered"] = new Map();

/** While a chat is open, its subscription's usage page is asked again when the last answer is this old, looked at every minute. */
const LIMITS_FRESH = 5 * 60_000;
const LIMITS_LOOK = 60_000;

/** What routing needs, from an object's factory. */
function toolsOf({ self }: { self: Pick<Self<PiRoamPrincipal>, "registry" | "get"> }): Tools {
	return { out, outages, limits, offered, provider: thingAs(self, ModelProvider), presets: presetsNow };
}

/** The one presets thing, held as the server. */
async function presetsThing(root: Ctx<PiRoamPrincipal>) {
	const one = await root.get(OneThing, { kind: PresetsKind.name });
	// Empty until the thing is seeded, a moment after a first start.
	const thing = (await until(one.thing, (id) => id !== "", root)) as never;
	const at = { workspace: await (await root.get(Things, {})).pi({}, root), thing };
	return { at, held: await root.get(PresetsKind.contract, at) };
}

async function presetsNow(root: Ctx<PiRoamPrincipal>): Promise<Presets> {
	return until((await presetsThing(root)).held.presets!, () => true, root);
}

/** Refuses a preset with a model that new chats aren't offered, saying what there is, so a main can correct itself. */
async function checkModels({ preset }: { preset: Preset }, root: Ctx<PiRoamPrincipal>): Promise<void> {
	const { at } = await presetsThing(root);
	const offered = await root.get(SessionModels, { workspace: at.workspace, agents: "new" });
	await until(offered.complete, (complete) => complete, root);
	const providers = await offered.list!({}, root);
	for (const { provider, model } of [preset.main, ...preset.threads].flat()) {
		const found = providers.find((each) => each.provider === provider);
		if (found === undefined) {
			const ids = providers.map((each) => `${each.provider} (${each.name})`).join(", ") || "none";
			throw invalid("args", `continuo: no provider "${provider}" for every chat. Provider ids: ${ids}`);
		}
		if (!found.models.some((each) => each.model === model)) {
			const ids = found.models.map((each) => each.model).join(", ") || "none";
			throw invalid("args", `continuo: ${found.name} has no model "${model}". Its models: ${ids}`);
		}
	}
}

export default defineFacet((host, self) => {
	serveStore(host);
	serveRequestTypes(self, [PaidFallback, SavedReset]);
	thingServer(host, PresetsKind, {
		values: [Values],
		implement: ({ thing, self }) => {
			const values = Values.at(self, thing);
			const runtime = self.registry(ServerRuntime);

			/** Writes a change, then moves the chats it touches. */
			async function change(
				edit: (now: Presets) => Presets,
				ctx: Ctx<PiRoamPrincipal>,
				was?: { from: string; to: string },
			): Promise<null> {
				const before = values.value.value;
				await values.update(edit, ctx);
				// Read back: what an update is handed is a draft, which ends with it.
				const settings = values.value.value;
				await runtime.value.host.root(async (root) => {
					const mains = (await (await root.get(KnownChats, {})).mains({}, root)).map(({ session }) => session);
					await follow({ settings, before, mains, was }, root);
				}, ctx);
				return null;
			}

			return {
				presets: () => values.value,
				save: ({ preset, was }, ctx) =>
					change(
						(now) => {
							const at = now.presets.findIndex(({ name }) => name === (was ?? preset.name));
							if (now.presets.some(({ name }, index) => name === preset.name && index !== at)) {
								throw invalid("args", `continuo: there is a preset ${preset.name} already`);
							}
							const presets = at === -1 ? [...now.presets, preset] : now.presets.with(at, preset);
							return { ...now, presets, main: now.main === was ? preset.name : now.main };
						},
						ctx,
						was === undefined ? undefined : { from: was, to: preset.name },
					),
				remove: ({ name }, ctx) =>
					change((now) => {
						const presets = now.presets.filter((preset) => preset.name !== name);
						return { ...now, presets, main: now.main === name ? "" : now.main };
					}, ctx),
				set: (fields, ctx) =>
					change((now) => {
						if (fields.main && !now.presets.some(({ name }) => name === fields.main)) {
							throw invalid("args", `continuo: no preset ${fields.main}`);
						}
						return { ...now, ...fields };
					}, ctx),
			};
		},
	});

	contribute(host, presetsPlugin.id("chat-models"), (self) => {
		const tools = toolsOf({ self });
		self.contribute(ChatModels, { choose: (args, ctx) => choose({ ...args, tools }, ctx), setEffort });
	});

	host.serve(
		Router,
		(_params, _principal, { session }, self) => {
			const tools = toolsOf({ self });
			const runtime = self.registry(ServerRuntime);
			const row = self.liveQuery(self.get(RoutedStore, {}).routed.of, { session }, { first: 1 });
			return {
				preset: self.derive([row], ([{ rows }]) => rows[0]?.preset ?? ""),
				movedAt: self.derive([row], ([{ rows }]) => rows[0]?.movedAt ?? 0),
				failed: (args, ctx) => runtime.value.host.root((root) => failed({ ...args, session, tools }, root), ctx),
				recovered: async ({ choice }) => {
					tools.outages.delete(keyOf(choice));
					return null;
				},
				resetOffer: (args, ctx) =>
					runtime.value.host.root((root) => offerOf({ ...args, session, tools }, root), ctx),
				stops: (_args, ctx) => runtime.value.host.root((root) => stopsOf({ session }, root), ctx),
				home: async (_args, ctx) => {
					await runtime.value.host.root((root) => home({ session, tools }, root), ctx);
					return null;
				},
			};
		},
		{
			accepts: { 1: {} },
			admit: (_params, principal) =>
				constant(
					principal.kind === "worker"
						? allow({ session: principal.session })
						: deny("continuo: a session's worker only"),
				),
		},
	);

	// The presets tools of mains. Pi Roam gives a session's agents no right to change presets and we add none: the server
	// makes the change, for a main only, while the person it belongs to may make it themselves.
	host.serve(
		MainPresets,
		(_params, _principal, { session }, self) => {
			const runtime = self.registry(ServerRuntime);
			function forMain<T>(
				act: (args: {
					presets: Reference<typeof PresetsKind.contract>;
					now: Presets;
					owner: PersonId;
					callerKey: CallerKey;
					root: Ctx<PiRoamPrincipal>;
				}) => Promise<T>,
				ctx: Ctx<PiRoamPrincipal>,
			): Promise<T> {
				return runtime.value.host.root(async (root) => {
					const chat = await (await root.get(KnownChats, {})).of({ session }, root);
					if (chat?.role !== "main") {
						throw forbidden("continuo: only a main changes the presets");
					}
					const { at, held } = await presetsThing(root);
					const callerKey = callerKeyOf({ kind: "person", person: chat.owner });
					const answer = await (await root.get(Things, {})).answerOf({ ...at, callerKey }, root);
					if (answer?.ticks.includes("edit") !== true) {
						throw forbidden("continuo: the person this main belongs to may not change the presets");
					}
					return act({ presets: held, now: await presetsNow(root), owner: chat.owner, callerKey, root });
				}, ctx);
			}
			function known({ name, now }: { name: string; now: Presets }): Preset {
				const found = now.presets.find((preset) => preset.name === name);
				if (found === undefined) {
					const names = now.presets.map((preset) => preset.name).join(", ") || "none";
					throw invalid("args", `continuo: no preset ${name}. Presets: ${names}`);
				}
				return found;
			}
			return {
				save: (args, ctx) =>
					forMain(async ({ presets, now, root }) => {
						if (args.was !== undefined) {
							known({ name: args.was, now });
						}
						await checkModels(args, root);
						await presets.save!(args, root);
						return presetsNow(root);
					}, ctx),
				remove: (args, ctx) =>
					forMain(async ({ presets, now, root }) => {
						known({ name: args.name, now });
						await presets.remove!(args, root);
						return presetsNow(root);
					}, ctx),
				set: (args, ctx) =>
					forMain(async ({ presets, root }) => {
						await presets.set!(args, root);
						return presetsNow(root);
					}, ctx),
				adopt: ({ preset: name, apply }, ctx) =>
					forMain(async ({ owner, callerKey, now, root }) => {
						const preset = known({ name, now });
						const chains = preset.threads.length === 0 ? [preset.main] : preset.threads;
						const threads = (await (await root.get(KnownChats, {})).ofOwner({ owner }, root)).filter(
							({ role, stopping }) => role === "thread" && !stopping,
						);
						const store = await root.get(RoutedStore, {});
						const results: Adoption = [];
						for (const { session, name } of threads) {
							const access = await root.get(SessionAccess, { session, callerKey });
							const answer = await until(access.answer, (value) => value !== undefined, root);
							if (answer === null || !answer.ticks.includes("configure")) {
								results.push({ session, name, model: null, status: "unavailable" });
								continue;
							}
							const agent = await root.get(AgentKind.contract, { workspace: session, thing: answer.agentThing });
							const model = await until(agent.model!, () => true, root);
							if ((await store.of({ session }, root)) !== null) {
								results.push({ session, name, model, status: "routed" });
								continue;
							}
							const matches = model === null ? [] : chains.filter(([head]) => keyOf(head!) === keyOf(model));
							if (model === null || matches.length !== 1) {
								results.push({ session, name, model, status: "no-match" });
								continue;
							}
							const chain = matches[0] === preset.main ? "" : keyOf(model);
							const adopted =
								apply &&
								(await store.adopt(
									{ session, preset: preset.name, chain, model, effort: model.thinking, movedAt: 0 },
									root,
								));
							results.push({ session, name, model, status: apply ? (adopted ? "adopted" : "routed") : "ready" });
						}
						return results;
					}, ctx),
			};
		},
		{
			admit: (_params, principal) =>
				constant(
					principal.kind === "worker"
						? allow({ session: principal.session })
						: deny("continuo: a session's worker only"),
				),
		},
	);

	host.serve(
		ChatPreset,
		({ session }, principal, _admitted, self) => {
			const tools = toolsOf({ self });
			const runtime = self.registry(ServerRuntime);
			const row = self.liveQuery(self.get(RoutedStore, {}).routed.of, { session }, { first: 1 });
			const { chat } = self.get(ChatOf, { session });
			/** Refuses a person who may not choose this chat's model. */
			async function mayConfigure(root: Ctx<PiRoamPrincipal>): Promise<void> {
				const access = await root.get(SessionAccess, { session, callerKey: callerKey(principal) });
				const answer = await until(access.answer, (now) => now !== undefined, root);
				if (answer?.ticks.includes("configure") !== true) {
					throw forbidden("continuo: you may not choose this chat's model");
				}
			}
			return {
				ours: self.derive([chat], ([now]) => now !== null),
				preset: self.derive([row], ([{ rows }]) => rows[0]?.preset ?? ""),
				model: self.derive([row], ([{ rows }]) => rows[0]?.model ?? null),
				use: async ({ preset }, ctx) => {
					const thread = chat.value?.role === "thread";
					await runtime.value.host.root(async (root) => {
						await mayConfigure(root);
						await use({ session, name: preset, thread, tools }, root);
					}, ctx);
					return null;
				},
				fallback: async ({ request, model, entry, always }, ctx) => {
					await runtime.value.host.root(async (root) => {
						await mayConfigure(root);
						if (always) {
							// Saved as the person would save it on the settings page, so only one who may edit the presets.
							const { at, held } = await presetsThing(root);
							const answer = await (await root.get(Things, {})).answerOf(
								{ ...at, callerKey: callerKey(principal) },
								root,
							);
							if (answer?.ticks.includes("edit") !== true) {
								throw forbidden("continuo: you may not change the presets");
							}
							const name = (await (await root.get(RoutedStore, {})).of({ session }, root))?.preset;
							const preset = (await presetsNow(root)).presets.find((each) => each.name === name);
							if (preset !== undefined) {
								await held.save!({ preset: { ...preset, paid: true }, was: preset.name }, root);
							}
						}
						await fallback({ session, request, model, entry, tools }, root);
					}, ctx);
					return null;
				},
				applyReset: async (args, ctx) => {
					await runtime.value.host.root(async (root) => {
						await mayConfigure(root);
						// The reset is the account's, so only who may sign it in again, not everyone who may edit the chat.
						const answer = await (await root.get(Things, {})).answerOf(
							{ workspace: session, thing: args.model.provider, callerKey: callerKey(principal) },
							root,
						);
						if (answer?.ticks.includes("manage") !== true) {
							throw forbidden("continuo: only who manages this Codex sign-in may use its reset");
						}
						await applyReset({ ...args, session, tools }, root);
					}, ctx);
					return null;
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "person" ? allow({}) : deny("continuo: people only")),
		},
	);

	host.serve(
		ChatLimits,
		({ session }, _principal, _admitted, self) => {
			const tools = toolsOf({ self });
			const runtime = self.registry(ServerRuntime);
			const { model } = self.get(ConversationChoice, { session, conversation: ROOT_MAIN });
			const shown = self.writable<Limits | null>(null);
			async function look(): Promise<void> {
				const choice = model.value;
				const now =
					choice === null
						? null
						: await runtime.value.host.root(
								(root) => limitsOf({ session, choice, tools, within: LIMITS_FRESH }, root),
								// Every chat gets the answer, so this one closing doesn't end the ask.
								BACKGROUND_CONTEXT,
							);
				// The chat may have moved to another provider meanwhile, whose own look shows that one's.
				if (model.value?.provider === choice?.provider) {
					shown.set(now);
				}
			}
			self.on(model, look);
			self.onLive(async (ctx) => {
				const signal = ctx.abortSignal!;
				while (!signal.aborted) {
					await delay(LIMITS_LOOK, undefined, { ref: false, signal }).catch(() => {});
					if (!signal.aborted) {
						await look();
					}
				}
			});
			return { limits: self.derive([shown], ([now]) => now) };
		},
		{
			admit: ({ session }, principal, self) =>
				principal.kind === "person"
					? self.derive(
							[self.get(SessionAccess, { session, callerKey: callerKey(principal) }).answer],
							([answer]) =>
								answer?.ticks.includes("configure") === true
									? allow({})
									: deny("continuo: you may not choose this chat's model"),
						)
					: constant(deny("continuo: people only")),
		},
	);

	self.contribute(SessionRemoved, async (session, ctx) => {
		await (await ctx.get(RoutedStore, {})).forget({ session }, ctx);
	});
});
