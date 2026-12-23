// The temporary memory: a search over what was said in other chats, from the index Pi Roam's own search keeps, best
// matches first by BM25. That file is no public API: when an update changes it, the search says it can't, and nothing
// else breaks. It holds what people and agents said, no tool output.

import { existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
	type Ctx,
	callerKeyOf,
	forbidden,
	Group,
	invalid,
	isChordError,
	type PersonId,
	type PiRoamPrincipal,
	type SessionId,
	ShareList,
	type ThingId,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { OwnerAccess, RolePersons, SessionAccess, Things } from "@earendil-works/pi-roam/v1/server";
import { mayWork } from "./desk.ts";
import { below } from "./policy.ts";
import { type Chat, CoreStore } from "./store.ts";

type Root = Ctx<PiRoamPrincipal>;
type Row = { session: SessionId; entry: number; role: string; messageAt: number; text: string };

/** How many matches a search gives. */
const SHOWN = 12;

function open({ dataDir }: { dataDir: string }): DatabaseSync {
	const path = join(dataDir, "server", "search.sqlite");
	const db = existsSync(path) ? new DatabaseSync(path, { readOnly: true }) : undefined;
	if (db?.prepare("PRAGMA user_version").get()?.user_version !== 1) {
		db?.close();
		throw invalid("args", "continuo: search is unavailable: Pi Roam's index isn't there, or changed its form");
	}
	return db;
}

/** Who asks: its chat, the chats of its family, and the guests who see what it reads. */
type Caller = { from: Chat; family: ReadonlySet<SessionId>; guests: readonly PersonId[] };

/**
 * Whether a chat may read a session: it is in the chat's reach, its owner has it by a role of their own, and so does
 * everyone else who reads the chat, as what the chat reads, they see. Answers the session's name.
 */
async function readable(
	{ from, family, guests, session }: Caller & { session: SessionId },
	root: Root,
): Promise<string | undefined> {
	try {
		const place = await root.get(Workspace, { workspace: session });
		const info = await until(place.info, () => true, root);
		const pi = await (await root.get(Things, {})).pi({}, root);
		// The global main reaches every session, a chat of a project that project's, any other thread its own family's.
		const inReach = from.place === pi ? from.role === "main" || family.has(session) : info.parent === from.place;
		if (!inReach || !(await invited({ person: from.owner, place: session }, root))) {
			return undefined;
		}
		for (const person of [from.owner, ...guests]) {
			if (!(await mayRead({ person, session }, root))) {
				return undefined;
			}
		}
		const chat = await (await root.get(CoreStore, {})).chat({ session }, root);
		return chat?.role === "main" ? chat.name : info.name;
	} catch (error) {
		if (isChordError(error, "forbidden")) {
			return archived({ from, family, guests, session }, root);
		}
		throw error;
	}
}

/**
 * The name of an archived chat a chat may read. Pi Roam opens no archived session, not even to say who may read it, so
 * our own record decides: only a main or a thread of the same owner, where they may still work, and never with guests.
 */
async function archived(
	{ from, family, guests, session }: Caller & { session: SessionId },
	root: Root,
): Promise<string | undefined> {
	const chat = await (await root.get(CoreStore, {})).chat({ session }, root);
	if (chat === null || chat.owner !== from.owner || guests.length > 0) {
		return undefined;
	}
	const things = await root.get(Things, {});
	const [line] = await things.archivedOf({ workspaces: [session] }, root);
	const pi = await things.pi({}, root);
	const inReach = from.place === pi ? from.role === "main" || family.has(session) : chat.place === from.place;
	return line?.archived === true && inReach && (await mayWork({ person: from.owner, place: chat.place }, root))
		? `${chat.name}, archived`
		: undefined;
}

/**
 * Whether a person has a place by a role that reaches it: theirs or their group's, up to the nearest Private place. An
 * owner of Pi or an Admin above may open every Private chat, but their agents read only those shared with them.
 */
async function invited({ person, place }: { person: PersonId; place: WorkspaceId }, root: Root): Promise<boolean> {
	const { info } = await root.get(Workspace, { workspace: place });
	const { list } = await root.get(ShareList, { workspace: place, thing: "" as ThingId });
	for (const { party, rowHere } of (await until(list, () => true, root)).rows) {
		if (!rowHere) {
			continue;
		}
		if (party.kind === "person" && party.person === person) {
			return true;
		}
		if (party.kind === "group") {
			const { members } = await root.get(Group, { group: party.group });
			if ((await until(members, () => true, root)).rows.some((member) => member.person === person)) {
				return true;
			}
		}
	}
	const now = await until(info, () => true, root);
	if (!now.present || now.private) {
		return false;
	}
	return now.parent === null || invited({ person, place: now.parent }, root);
}

async function mayRead({ person, session }: { person: PersonId; session: SessionId }, root: Root): Promise<boolean> {
	const access = await root.get(SessionAccess, { session, callerKey: callerKeyOf({ kind: "person", person }) });
	return (await until(access.answer, (answer) => answer !== undefined, root))?.ticks.includes("read") === true;
}

async function caller({ session }: { session: SessionId }, root: Root): Promise<Caller> {
	const store = await root.get(CoreStore, {});
	const from = await store.chat({ session }, root);
	if (from === null) {
		throw forbidden("continuo: this session is no main and no thread");
	}
	const chats = await store.chatsOf({ owner: from.owner }, root);
	const parent = chats.filter((chat) => chat.session === from.parent);
	const family = new Set([from, ...parent, ...below({ chat: from, chats })].map((chat) => chat.session));
	// Pi's owners read every chat anyway, so they are no guests.
	const pi = await (await root.get(Things, {})).pi({}, root);
	const { persons } = await root.get(RolePersons, { workspace: pi });
	const guests: PersonId[] = [];
	for (const person of await until(persons, () => true, root)) {
		const { owner } = await root.get(OwnerAccess, { callerKey: callerKeyOf({ kind: "person", person }) });
		if (
			person !== from.owner &&
			!(await until(owner, () => true, root)) &&
			(await mayRead({ person, session }, root))
		) {
			guests.push(person);
		}
	}
	return { from, family, guests };
}

/** The best matches for any of the words in the other chats a chat may read. */
export async function search(
	{ session, words, dataDir }: { session: SessionId; words: string; dataDir: string },
	root: Root,
): Promise<string> {
	const asking = await caller({ session }, root);
	const terms = (words.replaceAll("\0", " ").match(/\S+/g) ?? []).map((term) => `"${term.replaceAll('"', '""')}"`);
	if (terms.length === 0) {
		throw invalid("args", "continuo: search for some words");
	}
	const match = terms.join(" OR ");
	const db = open({ dataDir });
	try {
		// The chats it may read first, so matches elsewhere take no place in what it gets.
		const matching = db
			.prepare(
				`SELECT DISTINCT m.session FROM message_search JOIN messages m ON m.rowid = message_search.rowid
				WHERE message_search MATCH ? AND m.session <> ?`,
			)
			.all(match, session) as Pick<Row, "session">[];
		const names = new Map<SessionId, string>();
		for (const { session: chat } of matching) {
			const name = await readable({ ...asking, session: chat }, root);
			if (name !== undefined) {
				names.set(chat, name);
			}
		}
		const rows = db
			.prepare(
				`SELECT m.session, m.entry, m.role, m.messageAt, snippet(message_search, 0, '', '', '…', 48) AS text
				FROM message_search JOIN messages m ON m.rowid = message_search.rowid
				WHERE message_search MATCH ? AND m.session IN (SELECT value FROM json_each(?)) ORDER BY rank LIMIT ${SHOWN}`,
			)
			.all(match, JSON.stringify([...names.keys()])) as Row[];
		return (
			rows
				.map(({ session: chat, entry, role, messageAt, text }) => {
					const day = new Date(messageAt).toISOString().slice(0, 16).replace("T", " ");
					return `"${names.get(chat)}" (chat ${chat}) entry ${entry}, ${role}, ${day}: ${text.replaceAll(/\s+/g, " ")}`;
				})
				.join("\n") || "Nothing found."
		);
	} finally {
		db.close();
	}
}

/** What was said in another chat between two entries, whole. */
export async function read(
	{
		session,
		chat,
		from: first,
		to: last,
		dataDir,
	}: { session: SessionId; chat: SessionId; from: number; to: number; dataDir: string },
	root: Root,
): Promise<string> {
	if ((await readable({ ...(await caller({ session }, root)), session: chat }, root)) === undefined) {
		throw forbidden("continuo: you may not read that chat");
	}
	const db = open({ dataDir });
	try {
		const rows = db
			.prepare(
				"SELECT entry, role, text FROM messages WHERE session = ? AND entry BETWEEN ? AND ? ORDER BY entry LIMIT 200",
			)
			.all(chat, first, last) as Pick<Row, "entry" | "role" | "text">[];
		return rows.map(({ entry, role, text }) => `[${entry}] ${role}: ${text}`).join("\n\n") || "Nothing there.";
	} finally {
		db.close();
	}
}
