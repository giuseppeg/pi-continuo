import { setTimeout as delay } from "node:timers/promises";
import {
	allow,
	constant,
	contribute,
	defineFacet,
	deny,
	forbidden,
	type PersonId,
	reportError,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, serveRequestTypes, serveSelections, thingServer } from "@earendil-works/pi-roam/v1/server";
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { ChatModels, ChatOf, type KnownChat, KnownChats } from "./contract.server.ts";
import {
	Chats,
	DEFAULTS,
	HIDDEN_SKILLS,
	HiddenSkills,
	Jobs,
	Limit,
	MAX_SUBAGENTS,
	Mains,
	Sessions,
	Settings,
	SettingsKind,
	ThisChat,
} from "./contract.ts";
import {
	catchUp,
	changed,
	followingText,
	join,
	makeProject,
	mayWrite,
	openMain,
	settle,
	stopThread,
	sweep,
	threads,
} from "./desk.ts";
import { read, search } from "./memory.ts";
import { Desk, Running } from "./own.ts";
import { corePlugin } from "./plugin.ts";
import { Questions } from "./questions.ts";
import { type Chat, CoreStore, serveStore } from "./store.ts";

const Values = corePlugin.thingValue(SettingsKind, "values", { version: 1, schema: Settings, empty: DEFAULTS });
const Hidden = corePlugin.thingValue(SettingsKind, "hidden-skills", {
	version: 1,
	schema: HiddenSkills,
	empty: HIDDEN_SKILLS,
});
const MaxSubagents = corePlugin.thingValue(SettingsKind, "max-subagents", {
	version: 1,
	schema: Limit,
	empty: MAX_SUBAGENTS,
});

/** How often work asked of an archived thread is looked for. */
const EVERY = 60_000;

/** How many of a person's newest requests a prompt's list of threads is made from. */
const NEWEST = 500;

/** A chat as other plugins know it. */
function knownOf({ session, role, name, owner, stopping, stops }: Chat): KnownChat {
	return { session, role, name, owner, stopping, stops };
}

export default defineFacet((host, self) => {
	serveStore(host);
	serveRequestTypes(self, [Questions]);
	host.serve(ChatModels, { compose: (table) => table[0]?.value });
	thingServer(host, SettingsKind, {
		values: [Values, Hidden, MaxSubagents],
		implement: ({ thing, self }) => {
			const values = Values.at(self, thing);
			const hidden = Hidden.at(self, thing);
			const maxSubagents = MaxSubagents.at(self, thing);
			return {
				settings: () => values.value,
				set: async (fields, ctx) => {
					await values.update((now) => ({ ...now, ...fields }), ctx);
					return values.value.value;
				},
				hiddenSkills: () => hidden.value,
				hideSkills: async ({ names }, ctx) => {
					await hidden.update(() => names, ctx);
					return null;
				},
				maxSubagents: () => maxSubagents.value,
				limitSubagents: async ({ max }, ctx) => {
					await maxSubagents.update(() => max, ctx);
					return null;
				},
			};
		},
	});

	// What other plugins read of the chats.
	host.serve(ChatOf, ({ session }, self) => {
		const row = self.liveQuery(self.get(CoreStore, {}).chats.of, { session }, { first: 1 });
		return { chat: self.derive([row], ([{ rows }]) => (rows[0] === undefined ? null : knownOf(rows[0]))) };
	});
	host.serve(KnownChats, (_params, self) => {
		const store = self.get(CoreStore, {});
		return {
			of: async (args, ctx) => {
				const chat = await store.chat(args, ctx);
				return chat === null ? null : knownOf(chat);
			},
			ofOwner: async (args, ctx) => (await store.chatsOf(args, ctx)).map(knownOf),
			mains: async (_args, ctx) => (await store.mains({}, ctx)).map(knownOf),
		};
	});
	host.serve(
		ThisChat,
		(_params, _principal, { session }, self) => {
			const store = self.get(CoreStore, {});
			const own = self.liveQuery(store.chats.of, { session }, { first: 1 });
			// Nobody has the empty id: a chat without a parent has none.
			const above = self.derive([own], ([{ rows }]) => ({ session: rows[0]?.parent || ("" as SessionId) }));
			const parent = self.liveQuery(store.chats.of, above, { first: 1 });
			return {
				me: self.derive([own, parent], ([{ rows }, started]) => {
					const [chat] = rows;
					if (chat === undefined) {
						return null;
					}
					const { role, name, instructions, readOnly, own } = chat;
					return { role, name, parent: started.rows[0]?.name ?? "", instructions, readOnly, own };
				}),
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

	// A session's worker at the desk: what its threads do, and what it asks for.
	host.serve(
		Desk,
		(_params, _principal, { session }, self) => {
			const store = self.get(CoreStore, {});
			const runtime = self.registry(ServerRuntime);
			const models = self.registry(ChatModels);
			const machines = self.registry(MachineConnections);
			const tools = { models: () => models.value, keep: () => machines.value };
			const own = self.liveQuery(store.chats.of, { session }, { first: 1 });
			// Nobody has the empty id: a session that is none of ours follows no one.
			const owner = self.derive([own], ([{ rows }]) => ({ owner: rows[0]?.owner ?? ("" as PersonId) }));
			const chats = self.liveQuery(store.chats.ofOwner, owner, { first: 1000 });
			const requests = self.liveQuery(store.requests.ofOwner, owner, { first: NEWEST });
			return {
				following: self.derive([own, chats, requests], ([{ rows }, all, asked]) =>
					rows[0] === undefined ? "" : followingText({ from: rows[0], chats: all.rows, requests: asked.rows }),
				),
				threads: ({ call, args }, ctx) =>
					runtime.value.host.root((root) => threads({ session, call, args, tools }, root), ctx),
				project: ({ name, folder }, ctx) =>
					runtime.value.host.root((root) => makeProject({ session, name, folder, tools }, root), ctx),
				search: ({ words }, ctx) =>
					runtime.value.host.root((root) => search({ session, words, dataDir: runtime.value.dataDir }, root), ctx),
				read: (args, ctx) =>
					runtime.value.host.root((root) => read({ ...args, session, dataDir: runtime.value.dataDir }, root), ctx),
				mayWrite: ({ path }, ctx) => runtime.value.host.root((root) => mayWrite({ session, path }, root), ctx),
				changed: async (_args, ctx) => {
					await runtime.value.host.root((root) => changed({ session }, root), ctx);
					return null;
				},
				join: async ({ person }, ctx) => {
					await runtime.value.host.root((root) => join({ session, person }, root), ctx);
					return null;
				},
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

	serveSelections(host, [Sessions]);
	host.serve(
		Chats,
		(_params, _principal, { person }, self) => {
			const store = self.get(CoreStore, {});
			const chats = self.liveQuery(store.chats.ofOwner, { owner: person }, { first: 1000 });
			const requests = self.liveQuery(store.requests.ofOwner, { owner: person }, { first: NEWEST });
			return {
				chats: self.derive([chats, requests], ([all, asked]) =>
					// The oldest first.
					all.rows
						.toReversed()
						.map(({ session, role, name, place, parent }) => {
							// Newest first: what the chat was asked last says what it does.
							const newest = asked.rows.find(({ to }) => to === session);
							const work = newest?.state !== "open" ? "none" : newest.failure === "" ? "open" : "failed";
							return {
								session,
								role,
								name,
								place,
								parent,
								work,
								wakes: newest !== undefined && newest.next !== "",
							} as const;
						}),
				),
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "person" ? allow({ person: principal.person }) : deny("continuo: people only")),
		},
	);

	// The commands in the background: what the workers hold now.
	host.serve(Running, () => ({}), {
		admit: ({ session }, principal) =>
			constant(
				principal.kind === "worker" && principal.session === session
					? allow({})
					: deny("continuo: the session's own worker only"),
			),
	});
	host.serve(
		Jobs,
		(_params, _principal, { person }, self) => {
			const chats = self.liveQuery(self.get(CoreStore, {}).chats.ofOwner, { owner: person }, { first: 1000 });
			return {
				jobs: self.derive([chats, host.references(Running)], ([{ rows }, running]) =>
					running
						.flatMap(({ params }) => {
							const chat = rows.find(({ session }) => session === params.session);
							return chat === undefined
								? []
								: [{ ...params, role: chat.role, name: chat.name, place: chat.place }];
						})
						.sort((one, other) => one.started - other.started),
				),
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "person" ? allow({ person: principal.person }) : deny("continuo: people only")),
		},
	);

	host.serve(
		Mains,
		(_params, principal, _admitted, self) => {
			const runtime = self.registry(ServerRuntime);
			const models = self.registry(ChatModels);
			const machines = self.registry(MachineConnections);
			const tools = { models: () => models.value, keep: () => machines.value };
			return {
				open: async ({ place }, ctx) => {
					if (principal.kind !== "person") {
						throw forbidden("continuo: a person opens their main");
					}
					return {
						session: await runtime.value.host.root(
							(root) => openMain({ person: principal.person, place, tools }, root),
							ctx,
						),
					};
				},
				stop: async ({ session }, ctx) => {
					if (principal.kind !== "person") {
						throw forbidden("continuo: a person stops their thread");
					}
					await runtime.value.host.root((root) => stopThread({ person: principal.person, session }, root), ctx);
					return null;
				},
			};
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "person" ? allow({}) : deny("continuo: people only")),
		},
	);

	self.contribute(SessionRemoved, async (session, ctx) => {
		for (const asker of await (await ctx.get(CoreStore, {})).forget({ session }, ctx)) {
			await settle({ session: asker }, ctx);
		}
	});

	// What was cut short while the server was down, or while this plugin was off.
	contribute(host, corePlugin.id("catch-up"), (self) => {
		const runtime = self.registry(ServerRuntime);
		self.onLive(async (ctx) => {
			let caughtUp = false;
			while (ctx.abortSignal?.aborted !== true) {
				try {
					await runtime.value.host.root(sweep, ctx);
					if (!caughtUp) {
						await runtime.value.host.root(catchUp, ctx);
						caughtUp = true;
					}
				} catch (error) {
					reportError("continuo: catching up", error, ctx);
				}
				await delay(EVERY, undefined, { ref: false, ...(ctx.abortSignal && { signal: ctx.abortSignal }) }).catch(
					() => {},
				);
			}
		});
	});
});
