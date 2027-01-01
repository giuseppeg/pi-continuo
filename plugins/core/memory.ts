// The temporary memory: a search over what was said in other chats, from the index Pi Roam's own search keeps, and over
// the tasks chats gave each other, from our store. Best matches first by BM25. That index is no public API: when an
// update changes it, the search says it can't, and nothing else breaks. Tool work is not searched, only opened.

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
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import { OwnerAccess, RolePersons, SessionAccess, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import type { EntryId, EntryRecord } from "@earendil-works/pi-roam/v1/worker";
import { mayWork } from "./desk.ts";
import { entryText } from "./entry-text.ts";
import { below } from "./policy.ts";
import { type Chat, CoreStore } from "./store.ts";

type Root = Ctx<PiRoamPrincipal>;
type Row = { session: SessionId; entry: number; role: string; messageAt: number; text: string };

/** How many matches a search gives: of what was said, and of the tasks given. */
const SHOWN = 12;
const SHOWN_TASKS = 4;

/**
 * What a search covers: a chat's own conversation. Its subagents' are work of its own, as tool output is, and so is a
 * command's end, which an older version of ours placed as a message.
 */
const IS_SAID = "m.conversation = '1' AND NOT (m.role = 'user' AND m.text GLOB '[[]command [0-9]*')";

/** The sender of a message where only the index is left to ask, as in an archived chat. */
const UNKNOWN = "sender unknown";

/** The most entries one read opens, which is Pi Roam's limit, and the most of one tool call or output among others. */
const READ_ENTRIES = 100;
const TOOL_MAX = 2000;

/** Chinese, Japanese and Korean characters, as Pi Roam 1.12 tells them. */
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u30fc\uff70]/u;
const BREAK = "\u001f";
const GAP = "\ue000gap\ue000";
const BESIDE_CJK = new RegExp(`(?<=${CJK.source})(?=[\\p{L}\\p{N}])|(?<=[\\p{L}\\p{N}\\p{M}])(?=${CJK.source})`, "gu");
const BEFORE_GAP = new RegExp(`(?<=${CJK.source})(?=\\p{M}*[^\\p{L}\\p{N}\\p{M}][^\\p{L}\\p{N}]*${CJK.source})`, "gu");

/** A text as format 2 of the index (Pi Roam 1.12) keeps it, each such character a word: its `splitCjk`, not exported. */
const split = (text: string) => text.replace(BEFORE_GAP, BREAK + GAP).replace(BESIDE_CJK, BREAK);

/** A text of the index as it was written. */
const unsplit = (text: string) => text.replaceAll(GAP, "").replaceAll(BREAK, "");

const formatOf = (db: DatabaseSync) => Number(db.prepare("PRAGMA user_version").get()?.user_version);

function open({ dataDir }: { dataDir: string }): DatabaseSync {
	const path = join(dataDir, "server", "search.sqlite");
	const db = existsSync(path) ? new DatabaseSync(path, { readOnly: true }) : undefined;
	if (db === undefined || ![1, 2].includes(formatOf(db))) {
		db?.close();
		throw invalid("args", "continuo: search is unavailable: Pi Roam's index isn't there, or changed its form");
	}
	return db;
}

/** A chat that may be read. */
type Found = { name: string; archived: boolean };

/** Who asks: its chat, the chats of its family, and the guests who see what it reads. */
type Caller = { from: Chat; family: ReadonlySet<SessionId>; guests: readonly PersonId[] };

/**
 * Whether a chat may read a session: it is in the chat's reach, its owner has it by a role of their own, and so does
 * everyone else who reads the chat, as what the chat reads, they see.
 */
async function readable(
	{ from, family, guests, session }: Caller & { session: SessionId },
	root: Root,
): Promise<Found | undefined> {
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
		return { name: chat?.role === "main" ? chat.name : info.name, archived: false };
	} catch (error) {
		if (isChordError(error, "forbidden")) {
			return archived({ from, family, guests, session }, root);
		}
		throw error;
	}
}

/**
 * An archived chat a chat may read. Pi Roam opens no archived session, not even to say who may read it, so
 * our own record decides: only a main or a thread of the same owner, where they may still work, and never with guests.
 */
async function archived(
	{ from, family, guests, session }: Caller & { session: SessionId },
	root: Root,
): Promise<Found | undefined> {
	const chat = await (await root.get(CoreStore, {})).chat({ session }, root);
	if (chat === null || chat.owner !== from.owner || guests.length > 0) {
		return undefined;
	}
	const things = await root.get(Things, {});
	const [line] = await things.archivedOf({ workspaces: [session] }, root);
	const pi = await things.pi({}, root);
	const inReach = from.place === pi ? from.role === "main" || family.has(session) : chat.place === from.place;
	return line?.archived === true && inReach && (await mayWork({ person: from.owner, place: chat.place }, root))
		? { name: chat.name, archived: true }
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
	const terms = words.replaceAll("\0", " ").match(/\S+/g) ?? [];
	if (terms.length === 0) {
		throw invalid("args", "continuo: search for some words");
	}
	const store = await root.get(CoreStore, {});
	const chats = await store.chatsOf({ owner: asking.from.owner }, root);
	const tasks = (await Promise.all(chats.map((chat) => store.askedOf({ to: chat.session }, root)))).flat();
	const db = open({ dataDir });
	const indexed = formatOf(db) === 1 ? (text: string) => text : split;
	const match = terms.map((term) => `"${indexed(term).replaceAll('"', '""')}"`).join(" OR ");
	try {
		// The tasks are searched the same way, in a table that is gone with this connection.
		db.exec("CREATE VIRTUAL TABLE temp.tasks USING fts5(text, session UNINDEXED, at UNINDEXED)");
		const insert = db.prepare("INSERT INTO temp.tasks (text, session, at) VALUES (?, ?, ?)");
		for (const { text, to, at } of tasks) {
			insert.run(indexed(text), to, at);
		}

		// The chats it may read first, so matches elsewhere take no place in what it gets.
		const matching = db
			.prepare(
				`SELECT m.session FROM message_search JOIN messages m ON m.rowid = message_search.rowid
				WHERE message_search MATCH $match AND m.session <> $session AND ${IS_SAID}
				UNION SELECT session FROM temp.tasks WHERE tasks MATCH $match AND session <> $session`,
			)
			.all({ match, session }) as Pick<Row, "session">[];
		const found = new Map<SessionId, Found>();
		for (const { session: chat } of matching) {
			const one = await readable({ ...asking, session: chat }, root);
			if (one !== undefined) {
				found.set(chat, one);
			}
		}

		const sessions = JSON.stringify([...found.keys()]);
		const said = db
			.prepare(
				`SELECT m.session, m.entry, m.role, m.messageAt, snippet(message_search, 0, '', '', '…', 48) AS text
				FROM message_search JOIN messages m ON m.rowid = message_search.rowid
				WHERE message_search MATCH ? AND m.session IN (SELECT value FROM json_each(?)) AND ${IS_SAID}
				ORDER BY rank LIMIT ${SHOWN}`,
			)
			.all(match, sessions) as Row[];
		// We know when a task was given, not its entry: it lies after the last message before, and before the second after.
		const given = db
			.prepare(
				`SELECT session, at AS messageAt, snippet(tasks, 0, '', '', '…', 48) AS text,
					coalesce((SELECT max(entry) FROM messages WHERE session = tasks.session AND conversation = '1' AND messageAt < at), 1) AS first,
					(SELECT entry FROM messages WHERE session = tasks.session AND conversation = '1' AND messageAt >= at
						ORDER BY entry LIMIT 1 OFFSET 1) AS last
				FROM temp.tasks WHERE tasks MATCH ? AND session IN (SELECT value FROM json_each(?))
				ORDER BY rank LIMIT ${SHOWN_TASKS}`,
			)
			.all(match, sessions) as (Omit<Row, "entry" | "role"> & { first: number; last: number | null })[];

		// The index says "user" for whatever reached the agent: other chats and plugins too. The chat itself knows who sent it.
		const senders = await Promise.all(
			said.map(({ session: chat, entry, role }) =>
				role === "assistant"
					? role
					: found.get(chat)!.archived
						? UNKNOWN
						: senderOf({ chat, entry }, root).catch(() => UNKNOWN),
			),
		);
		const lines = [
			...said.map((row, at) => ({ ...row, where: `entry ${row.entry}, ${senders[at]}` })),
			...given.map((row) => ({
				...row,
				where: `entries ${row.first} to ${row.last ?? row.first + READ_ENTRIES}, a task it was given`,
			})),
		].map(({ session: chat, messageAt, text, where }) => {
			const { name, archived } = found.get(chat)!;
			const day = new Date(messageAt).toISOString().slice(0, 16).replace("T", " ");
			return `"${name}${archived ? ", archived" : ""}" (chat ${chat}) ${where}, ${day}: ${unsplit(text).replaceAll(/\s+/g, " ")}`;
		});
		return lines.join("\n") || "Nothing found.";
	} finally {
		db.close();
	}
}

/** Who sent a message, as a sender block names them: a person, another chat's agent, a plugin or a subagent. */
async function senderOf({ chat, entry }: { chat: SessionId; entry: number }, root: Root): Promise<string> {
	const author = inputAuthor((await entriesOf({ chat, first: entry, last: entry }, root)).entries[0]);
	return author === undefined ? UNKNOWN : `${author.kind} "${author.name}"`;
}

/** A chat's own entries between two, from Pi Roam, which starts its worker if it sleeps. */
async function entriesOf({ chat, first, last }: { chat: SessionId; first: number; last: number }, root: Root) {
	const conversation = await root.get(AgentConversation, { session: chat, conversation: "1" as never });
	const { items, more } = await withTicks(conversation, "read")!.entries(
		{ minEntry: first as EntryId, maxEntry: last as EntryId, order: "ascending", limit: READ_ENTRIES },
		root,
	);
	// Cast: Pi Roam's contract types them unknown, they are Durable's entries.
	return { entries: items as EntryRecord[], more };
}

/** Another chat's entries between two, tool work included. Pi Roam opens no archived chat: of one, only what was said. */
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
	const found = await readable({ ...(await caller({ session }, root)), session: chat }, root);
	if (found === undefined) {
		throw forbidden("continuo: you may not read that chat");
	}
	if (!found.archived) {
		const { entries, more } = await entriesOf({ chat, first, last }, root);
		const all = Number.POSITIVE_INFINITY;
		const max = first === last ? all : TOOL_MAX;
		const texts = entries.map((entry) => entryText(entry, entry.model?.[0]?.role === "toolResult" ? max : all, max));
		if (more) {
			texts.push(`(more: read on from ${entries.at(-1)!.id + 1})`);
		}
		return texts.filter((text) => text !== "").join("\n\n") || "Nothing there.";
	}
	const db = open({ dataDir });
	try {
		const rows = db
			.prepare(
				"SELECT entry, role, text FROM messages WHERE session = ? AND conversation = '1' AND entry BETWEEN ? AND ? ORDER BY entry LIMIT 200",
			)
			.all(chat, first, last) as Pick<Row, "entry" | "role" | "text">[];
		return (
			rows
				.map(({ entry, role, text }) => `[${entry}] ${role === "user" ? UNKNOWN : role}: ${unsplit(text)}`)
				.join("\n\n") || "Nothing there."
		);
	} finally {
		db.close();
	}
}
