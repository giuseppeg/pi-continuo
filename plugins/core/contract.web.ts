// What the plugins of this suite share on the page: every session the person has, each with what it needs of them, and
// where a drawn reply holds its questions.

import {
	BACKGROUND_CONTEXT,
	PI_WORKSPACE,
	RequestInbox,
	type SelectionRow,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ReadAt } from "@earendil-works/pi-roam/v1/sessions";
import { useAction, useHeld, useSelection, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { markOf } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useMemo, useState } from "react";
import { type ChatRow, Chats, Sessions } from "./contract.ts";
import { corePlugin } from "./plugin.ts";
import type { Question } from "./questions.ts";

export { questionsOf } from "./questions.ts";

/**
 * What a session needs of the person, the most pressing first. `needs`: a question or an approval of it waits for them.
 * `failed`: its run failed. `working`: it works, or waits for its own threads. `done`: an answer they haven't read.
 */
export type Status = "needs" | "failed" | "working" | "done" | "idle";

export type Session = {
	readonly row: SelectionRow<WorkspaceId>;
	/** What it is to us, none for a session that is no main and no thread. */
	readonly chat: ChatRow | undefined;
	readonly status: Status;
};

export type SessionsHold = {
	/** Whether every part has answered: before, a status may still change without anything having happened. */
	readonly ready: boolean;
	readonly sessions: readonly Session[];
	/** Pi's own place, where the global main lives. */
	readonly pi: WorkspaceId | undefined;
	/** The main of each place that has one. */
	readonly mains: ReadonlyMap<string, WorkspaceId>;
	/** Every project right below Pi, by name. */
	readonly projects: readonly { readonly place: WorkspaceId; readonly name: string }[];
	/** Loads older sessions, none when all are here. */
	readonly more: (() => void) | undefined;
};

const CHATS = ["chats"] as const;
const PLACES = ["children", "info"] as const;
const REVISION = ["revision"] as const;

export function useSessions(): SessionsHold {
	const list = useSelection(Sessions, { workspace: PI_WORKSPACE, screen: corePlugin.id("sessions") });
	const chats = useHeld(Chats, {}, CHATS);
	const pi = useWorkspace(PI_WORKSPACE, PLACES);
	const asking = useAsking();
	return useMemo(() => {
		const mine = chats.kind === "ready" ? chats.held.data.chats : [];
		const rows = list.kind === "ready" ? list.rows : [];
		const byId = new Map<string, ChatRow>(mine.map((chat) => [chat.session, chat]));
		return {
			ready: list.kind === "ready" && chats.kind === "ready" && asking !== undefined,
			// The newest last, as an archived main is followed by a new one.
			mains: new Map(
				mine.flatMap(({ role, place, session }) => (role === "main" ? [[place, session] as const] : [])),
			),
			sessions: rows.map((row) => {
				const chat = byId.get(row.row);
				return { row, chat, status: statusOf({ row, chat, asks: asking?.has(row.row) === true }) };
			}),
			pi: pi.kind === "ready" ? pi.held.data.info.workspace : undefined,
			projects: (pi.kind === "ready" ? pi.held.data.children.rows : [])
				.filter(({ kind }) => kind === Project.name)
				.map(({ workspace, name }) => ({ place: workspace, name }))
				.sort((a, b) => a.name.localeCompare(b.name)),
			more: list.kind === "ready" && list.moreAfter ? () => void list.more(BACKGROUND_CONTEXT) : undefined,
		};
	}, [list, chats, pi, asking]);
}

function statusOf({
	row,
	chat,
	asks,
}: {
	row: SelectionRow<WorkspaceId>;
	chat: ChatRow | undefined;
	asks: boolean;
}): Status {
	const mark = markOf(row);
	if (asks) {
		return "needs";
	}
	if (mark === "working") {
		return "working";
	}
	if (mark === "failed" || chat?.work === "failed") {
		return "failed";
	}
	if (chat?.work === "open") {
		return "working";
	}
	// Pi Roam calls only an opened session's answer unread. A thread never opened has one too, unless it woke who asked.
	const unseen =
		chat?.role === "thread" &&
		!chat.wakes &&
		row.marks[ReadAt.name] === undefined &&
		typeof row.summary?.answeredAt === "number";
	return mark === "unread" || unseen ? "done" : "idle";
}

/** The sessions with a request that waits for the person, read again whenever the Inbox changes. */
function useAsking(): ReadonlySet<string> | undefined {
	const hold = useHeld(RequestInbox, {}, REVISION);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const revision = held?.data.revision;
	const { overlap } = useAction(held);
	const [asking, setAsking] = useState<ReadonlySet<string>>();
	// biome-ignore lint/correctness/useExhaustiveDependencies: the revision is what says there is something new to read.
	useEffect(() => {
		if (held === undefined) {
			return;
		}
		let current = true;
		void overlap((ctx) => held.plain.actionablePage({ limit: 100 }, ctx)).then((reply) => {
			if (current && reply.kind === "done") {
				setAsking(new Set(reply.value.rows.map(({ workspace }) => workspace)));
			}
		});
		return () => {
			current = false;
		};
	}, [held, revision, overlap]);
	return asking;
}

/** The lists of a reply that hold its questions, in order: none when they don't match one for one. */
export function listsOf({
	text,
	questions,
}: {
	text: HTMLElement;
	questions: readonly Question[];
}): HTMLElement[] | undefined {
	const lists = [...text.querySelectorAll<HTMLElement>("ul, ol")].filter((list) => {
		// Pi Roam draws `[ ]` and `[x]` as a checkbox, and leaves the other marks as text.
		const marks = [...list.children].map((item) => {
			const box = item.querySelector('[role="checkbox"]');
			return box?.closest("li") === item
				? box.getAttribute("aria-checked") === "true"
					? "x"
					: " "
				: /^\s*(?:\(([ ?x])\)|\[(\?)\])\s/i.exec(item.textContent)?.slice(1).join("").toLowerCase();
		});
		return marks.some((mark) => mark !== undefined) && !marks.includes("x");
	});
	const match =
		lists.length === questions.length &&
		lists.every((list, at) => list.children.length === questions[at]!.options.length);
	return match ? lists : undefined;
}
