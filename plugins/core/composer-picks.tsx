// What a person picks in a reply's questions stands in the chat's message field, one chip a question, so one send
// carries the picks and what they type, and removing a chip takes a pick back. The chips are the only draft. Pi Roam lets
// a plugin put only mentions there, so ours are its own chip of a pasted text, which sends its text as it is; `composer-tray.tsx` draws them above the words.

import { Composer, type ComposerActions } from "@earendil-works/elanor-react";
import { arr, int, map, type SessionId } from "@earendil-works/pi-roam/v1";
import { plugin, slotOf, useHost } from "@earendil-works/pi-roam/v1/web";
import { useMainConversation } from "@earendil-works/pi-roam/v1/web/sessions";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { corePlugin } from "./plugin.ts";
import { answerText, type Picks, type Question } from "./questions.ts";

type PickChip = { kind: "paste"; id: string; label: string; text: string };

/** A chat's message field on the page: its chips' ids, and whether it holds anything else. */
type Field = { actions: ComposerActions<PickChip>; chips: string[]; typed: boolean };

/** The picks of a request that no field holds: made in the Inbox, or sent, so an answered question still shows them. */
export const Picked = plugin(corePlugin.name).pageSlot("picks", {
	initial: {} as Picks,
	stored: { version: 1, schema: map(arr(int())), evict: "last" },
});

// The fields on the page by session: a reply's form and the field are far apart in Pi Roam's page.
const fields = new Map<SessionId, Field>();
const listeners = new Set<() => void>();

function changed() {
	for (const listener of listeners) {
		listener();
	}
}

function subscribe(listener: () => void) {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
	};
}

/** The message field of a session's chat, none while it isn't on the page. */
export function useField(session: SessionId | undefined): Field | undefined {
	return useSyncExternalStore(subscribe, () => (session === undefined ? undefined : fields.get(session)));
}

/** A chip says in its id what it picks: the request, the question's place and the options' places. */
const CHIP = /^continuo:(.+):(\d+):([\d,]+)$/;

function chipOf({ id }: { id: string }) {
	const [, request, at, picked] = CHIP.exec(id) ?? [];
	return request === undefined ? undefined : { request, at: Number(at), picked: picked!.split(",").map(Number) };
}

/** What the chips pick of a request's questions. */
export function picksIn({ chips, request }: { chips: readonly string[]; request: string }): Picks {
	return Object.fromEntries(
		chips.flatMap((id) => {
			const chip = chipOf({ id });
			return chip?.request === request ? [[chip.at, chip.picked]] : [];
		}),
	);
}

/** Puts a request's picks in the field, before the words there: the caret goes to the end, to type on. */
export function putPicks({
	actions,
	request,
	questions,
	picks,
}: {
	actions: Field["actions"];
	request: string;
	questions: readonly Question[];
	picks: Picks;
}) {
	const chips = questions.flatMap(({ options }, at): PickChip[] => {
		const picked = picks[at] ?? [];
		const label = picked.map((option) => options[option]!.label.replace(/[`*]/g, "").replaceAll("\n", " "));
		return picked.length === 0
			? []
			: [
					{
						kind: "paste",
						id: `continuo:${request}:${at}:${picked.join(",")}`,
						label: label.join(", "),
						text: `${answerText({ questions, picks: { [at]: picked } })}\n`,
					},
				];
	});
	// A blank line between two questions.
	const spaced = chips.map((chip, at) => (at === 0 ? chip : { ...chip, text: `\n${chip.text}` }));
	const value = actions.getValue();
	const end = value.reduce((length, part) => length + (typeof part === "string" ? part.length : 1), 0);
	const others = value.filter((part) => typeof part === "string" || chipOf(part)?.request !== request);
	actions.insert([...spaced, ...others], { at: { start: 0, end } });
}

/** Draws nothing: stands in a chat's message field, so the reply's form can reach it. */
export function PicksPart({ where: { session, conversation } }: ComposerButtonProps) {
	return session === undefined ? null : <PicksField conversation={conversation} session={session} />;
}

function PicksField({
	session,
	conversation,
}: {
	session: SessionId;
	conversation: ComposerButtonProps["where"]["conversation"];
}) {
	const host = useHost();
	// A subagent's field in the same session is another conversation's: its questions are none of ours.
	const main = useMainConversation(session);
	const isMain = main.kind === "ready" && main.main === conversation;
	const actions = Composer.useActions<PickChip>();
	const { empty } = Composer.useStatus();
	const chips = Composer.useValue<PickChip, string>((value) =>
		value.flatMap((part) => (typeof part !== "string" && chipOf(part) !== undefined ? [part.id] : [])).join("\n"),
	);
	const typed = Composer.useValue<PickChip, boolean>((value) =>
		value.some((part) => (typeof part === "string" ? part.trim() !== "" : chipOf(part) === undefined)),
	);
	const requests = useRef(new Set<string>());
	useEffect(() => {
		if (!isMain) {
			return;
		}
		const field = { actions, typed, chips: chips === "" ? [] : chips.split("\n") };
		fields.set(session, field);
		changed();
		// A send empties the field: what it held last is what was sent.
		if (!empty) {
			for (const id of field.chips) {
				requests.current.add(chipOf({ id })!.request);
			}
			for (const request of requests.current) {
				slotOf(host, Picked, request).set(picksIn({ chips: field.chips, request }));
			}
		}
		return () => {
			if (fields.get(session) === field) {
				fields.delete(session);
				changed();
			}
		};
	}, [host, session, isMain, actions, chips, typed, empty]);
	return null;
}
