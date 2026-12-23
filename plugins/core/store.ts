// The store: every main and thread, and every request one made of another. It checks no caller, the desk does.

import {
	and,
	arr,
	bool,
	EpochMs,
	epochNow,
	eq,
	evolveTable,
	type FacetHost,
	int,
	method,
	nul,
	obj,
	oneOf,
	PersonId,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { corePlugin } from "./plugin.ts";

/** A main or a thread. `name` is the project's for a project's main. `parent` is empty for a main; `owner` is the person whose rights bound what it does. */
export const Chat = obj({
	session: SessionId,
	role: oneOf("main", "thread"),
	name: str(),
	place: WorkspaceId,
	parent: str<SessionId | "">(),
	owner: PersonId,
	instructions: str(),
	readOnly: bool(),
	/** A thread the person started themselves and talks to, not main or another thread. */
	own: bool(),
	/** Its branch is being stopped: nothing starts, is sent or goes on in it. */
	stopping: bool(),
	/** How many times it was stopped: what was decided before a stop is not done after it. */
	stops: int(),
	madeAt: EpochMs,
});
export type Chat = Static<typeof Chat>;

/**
 * Work one chat asked of another. `open` until it is `done` or `stopped`. A failed run leaves it open with its
 * `failure`, as the run may still go on. `report` waits to be sent until `delivered`.
 */
export const Request = obj({
	id: str(),
	from: SessionId,
	to: SessionId,
	owner: PersonId,
	text: str(),
	next: str(),
	state: oneOf("open", "done", "stopped"),
	failure: str(),
	/** Whether the work stands still until the person answers its question. */
	asking: bool(),
	report: str(),
	delivered: bool(),
	/** Whether it is known to be in the thread's hands: a server that stopped in between sends it again. */
	sent: bool(),
	at: EpochMs,
	endedAt: EpochMs,
});
export type Request = Static<typeof Request>;

/** As first installed: a store of that age becomes the one below when it opens. */
export const ChatsV1 = corePlugin.table("chats", {
	version: 1,
	columns: {
		session: SessionId,
		role: str<Chat["role"]>(),
		name: str(),
		place: WorkspaceId,
		parent: str<SessionId | "">(),
		owner: PersonId,
		instructions: str(),
		readOnly: bool(),
		stopping: bool(),
		stops: int(),
		madeAt: EpochMs,
	},
	key: ["session"],
	indexes: { by_owner: ["owner", "madeAt"] },
});
const ChatsV2 = evolveTable(ChatsV1, (table) => table.add("own", bool({ default: false })));
// `asks` held a chat's open questions for a short while: Pi Roam's own requests hold them.
const ChatsV3 = evolveTable(ChatsV2, (table) => table.add("asks", str({ default: "" })));
export const Chats = evolveTable(ChatsV3, (table) => table.drop("asks"));

const RequestsV1 = corePlugin.table("requests", {
	version: 1,
	columns: {
		id: str(),
		from: SessionId,
		to: SessionId,
		owner: PersonId,
		text: str(),
		next: str(),
		state: str<Request["state"]>(),
		failure: str(),
		report: str(),
		delivered: bool(),
		sent: bool(),
		at: EpochMs,
		endedAt: EpochMs,
	},
	key: ["id"],
	indexes: {
		by_owner: ["owner", "at"],
		by_to: ["to", "at"],
		by_from: ["from", "at"],
		by_state: ["state", "at"],
		by_delivered: ["delivered", "at"],
	},
});
const Requests = evolveTable(RequestsV1, (table) => table.add("asking", bool({ default: false })));

export const CoreStore = corePlugin.local("store", {
	version: 5,
	params: {},
	members: {
		/** The newest first. */
		chats: queries(Chat, { of: obj({ session: SessionId }), ofOwner: obj({ owner: PersonId }) }),
		requests: queries(Request, { ofOwner: obj({ owner: PersonId }) }),
		chat: method(obj({ session: SessionId }), union([Chat, nul()])),
		/** A person's newest chats, the oldest of them first. */
		chatsOf: method(obj({ owner: PersonId }), arr(Chat)),
		mains: method(obj({}), arr(Chat)),
		stopping: method(obj({}), arr(Chat)),
		add: method(Chat),
		rename: method(obj({ session: SessionId, name: str() })),
		mark: method(obj({ sessions: arr(SessionId), stopping: bool() })),
		/** Records a request once: the same id again answers false. */
		ask: method(Request, bool()),
		/** Everything a chat was asked, newest first. */
		askedOf: method(obj({ to: SessionId }), arr(Request)),
		/** The requests a chat has to do, still open. */
		openTo: method(obj({ to: SessionId }), arr(Request)),
		/** The requests a chat waits for: open, or ended with the report not in its hands yet. */
		waitsFor: method(obj({ from: SessionId }), arr(Request)),
		/** Every open request, for a server that starts. */
		open: method(obj({}), arr(Request)),
		/** How open work stands: failed, asking the person, or neither. */
		stands: method(obj({ ids: arr(str()), failure: str(), asking: bool() })),
		/** Ends open requests with their report, in one commit. */
		end: method(obj({ ids: arr(str()), state: oneOf("done", "stopped"), report: str(), delivered: bool() })),
		undelivered: method(obj({}), arr(Request)),
		delivered: method(obj({ ids: arr(str()) })),
		sent: method(obj({ id: str() })),
		/** Drops a session that is gone for good, and says who waited for it. */
		forget: method(obj({ session: SessionId }), arr(SessionId)),
	},
});

/** The most rows one read takes: a person has far fewer chats and open requests. */
const MANY = 1000;

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(CoreStore, (_params, self) => {
		const chats = self.table(Chats);
		const requests = self.table(Requests);
		return {
			chats: self.queries(
				chats,
				{
					map: (row) => row,
					reads: [
						"session",
						"role",
						"name",
						"place",
						"parent",
						"owner",
						"instructions",
						"readOnly",
						"own",
						"stopping",
						"stops",
						"madeAt",
					],
				},
				{
					of: ({ session }: { session: SessionId }) => query(Chats).where((row) => eq(row.session, session)),
					ofOwner: ({ owner }: { owner: PersonId }) =>
						query(Chats)
							.where((row) => eq(row.owner, owner))
							.orderBy((row) => row.madeAt, "desc"),
				},
			),
			requests: self.queries(
				requests,
				{
					map: (row) => row,
					reads: [
						"id",
						"from",
						"to",
						"owner",
						"text",
						"next",
						"state",
						"failure",
						"asking",
						"report",
						"delivered",
						"sent",
						"at",
						"endedAt",
					],
				},
				{
					ofOwner: ({ owner }: { owner: PersonId }) =>
						query(Requests)
							.where((row) => eq(row.owner, owner))
							.orderBy((row) => row.at, "desc"),
				},
			),
			chat: ({ session }, ctx) => self.tx(async (tx) => (await tx.get(chats, { session })) ?? null, ctx),
			chatsOf: ({ owner }, ctx) =>
				self.tx(
					async (tx) =>
						(
							await tx.page(
								chats,
								query(Chats)
									.where((row) => eq(row.owner, owner))
									.orderBy((row) => row.madeAt, "desc"),
								MANY,
							)
						).items.reverse(),
					ctx,
				),
			mains: (_args, ctx) =>
				self.tx(async (tx) => {
					const mains = query(Chats).where((row) => eq(row.role, "main"));
					return (await tx.page(chats, mains, MANY)).items;
				}, ctx),
			stopping: (_args, ctx) =>
				self.tx(
					async (tx) =>
						(
							await tx.page(
								chats,
								query(Chats).where((row) => eq(row.stopping, true)),
								MANY,
							)
						).items,
					ctx,
				),
			add: (chat, ctx) =>
				self.tx(async (tx) => {
					tx.put(chats, chat);
					return null;
				}, ctx),
			rename: ({ session, name }, ctx) =>
				self.tx(async (tx) => {
					tx.update(chats, { session }, { name });
					return null;
				}, ctx),
			mark: ({ sessions, stopping }, ctx) =>
				self.tx(async (tx) => {
					const rows = await Promise.all(sessions.map((session) => tx.get(chats, { session })));
					for (const row of rows) {
						if (row !== undefined) {
							tx.update(chats, { session: row.session }, { stopping, stops: row.stops + (stopping ? 1 : 0) });
						}
					}
					return null;
				}, ctx),
			ask: (request, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(requests, { id: request.id })) !== undefined) {
						return false;
					}
					tx.put(requests, request);
					return true;
				}, ctx),
			askedOf: ({ to }, ctx) =>
				self.tx(async (tx) => {
					const asked = query(Requests)
						.where((row) => eq(row.to, to))
						.orderBy((row) => row.at, "desc");
					return (await tx.page(requests, asked, MANY)).items;
				}, ctx),
			openTo: ({ to }, ctx) =>
				self.tx(async (tx) => {
					const { items } = await tx.page(
						requests,
						query(Requests)
							.where((row) => and(eq(row.to, to), eq(row.state, "open")))
							.orderBy((row) => row.at, "asc"),
						MANY,
					);
					return items;
				}, ctx),
			waitsFor: ({ from }, ctx) =>
				self.tx(async (tx) => {
					const { items } = await tx.page(
						requests,
						query(Requests)
							.where((row) => and(eq(row.from, from), eq(row.delivered, false)))
							.orderBy((row) => row.at, "asc"),
						MANY,
					);
					return items;
				}, ctx),
			open: (_args, ctx) =>
				self.tx(
					async (tx) =>
						(
							await tx.page(
								requests,
								query(Requests)
									.where((row) => eq(row.state, "open"))
									.orderBy((row) => row.at, "asc"),
								MANY,
							)
						).items,
					ctx,
				),
			stands: ({ ids, failure, asking }, ctx) =>
				self.tx(async (tx) => {
					const rows = await Promise.all(ids.map((id) => tx.get(requests, { id })));
					for (const row of rows) {
						if (row?.state === "open" && (row.failure !== failure || row.asking !== asking)) {
							tx.update(requests, { id: row.id }, { failure, asking });
						}
					}
					return null;
				}, ctx),
			end: ({ ids, state, report, delivered }, ctx) =>
				self.tx(async (tx) => {
					const rows = await Promise.all(ids.map((id) => tx.get(requests, { id })));
					for (const row of rows) {
						if (row?.state === "open") {
							tx.update(
								requests,
								{ id: row.id },
								{ state, report, delivered, failure: "", endedAt: epochNow() },
							);
						}
					}
					return null;
				}, ctx),
			undelivered: (_args, ctx) =>
				self.tx(async (tx) => {
					const { items } = await tx.page(
						requests,
						query(Requests)
							.where((row) => eq(row.delivered, false))
							.orderBy((row) => row.at, "asc"),
						MANY,
					);
					return items.filter((row) => row.state !== "open");
				}, ctx),
			delivered: ({ ids }, ctx) =>
				self.tx(async (tx) => {
					for (const id of ids) {
						tx.update(requests, { id }, { delivered: true });
					}
					return null;
				}, ctx),
			sent: ({ id }, ctx) =>
				self.tx(async (tx) => {
					tx.update(requests, { id }, { sent: true });
					return null;
				}, ctx),
			forget: ({ session }, ctx) =>
				self.tx(async (tx) => {
					const asked = query(Requests)
						.where((row) => and(eq(row.to, session), eq(row.state, "open")))
						.orderBy((row) => row.at, "asc");
					const { items } = await tx.page(requests, asked, MANY);
					tx.delete(chats, { session });
					tx.deleteWhere(requests, (row) => eq(row.to, session));
					tx.deleteWhere(requests, (row) => eq(row.from, session));
					return [...new Set(items.map(({ from }) => from))];
				}, ctx),
		};
	});
}
