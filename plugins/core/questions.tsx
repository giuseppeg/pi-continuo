// A reply's questions as inputs, drawn in the reply where it lists them. Pi Roam has no way to draw a reply's text,
// so the lists are found by its own marks on the page, `data-transcript-answer` and
// `data-transcript-markdown`, and hidden. Where they can't be matched one for one, the form stands in the request's card
// under the reply, as it does in the Inbox.

import { Markdown } from "@earendil-works/elanor-markdown/react";
import { Button, Text } from "@earendil-works/elanor-react";
import { type SessionId, uuidv7 } from "@earendil-works/pi-roam/v1";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { type RequestFormProps, useAction, useHeld, useMessages, usePageSlot } from "@earendil-works/pi-roam/v1/web";
import { useMainConversation } from "@earendil-works/pi-roam/v1/web/sessions";
import { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Picked, picksIn, putPicks, useField } from "./composer-picks.tsx";
import { listsOf } from "./contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./questions.module.css";
import { answerText, type Question, questionsOf } from "./questions.ts";

const NO_READ = [] as const;

export function QuestionsForm({
	request,
	input: { reply },
	session,
	compact,
	canAnswer,
	refreshing,
}: RequestFormProps<{ reply: string }, unknown>) {
	const { t } = useMessages(messages);
	// While Pi Roam reads the request again the form stays as it is.
	const open = canAnswer || refreshing;
	const questions = useMemo(() => questionsOf({ text: reply }), [reply]);
	// In a chat the picks are the chips in its message field; the Inbox has no field, so there the page keeps them.
	const field = useField(session);
	const [kept, keep] = usePageSlot(Picked, request);
	const picks = open && field !== undefined ? picksIn({ chips: field.chips, request }) : kept;
	const form = useRef<HTMLDivElement>(null);
	const [places] = useState(() => ({
		lists: questions.map(() => {
			const place = document.createElement("div");
			place.dataset.continuoPlace = "";
			return place;
		}),
		end: document.createElement("div"),
	}));
	const [inReply, setInReply] = useState(compact);

	/*
	 * In the chat each list gives its place to its inputs, and Send goes below the reply's text. The form is drawn for
	 * the reply from its first render: a card that goes right after would shrink the chat, and Pi Roam's list, drawing
	 * it above the reader, would lose their place. The card comes only once the lists can't be found.
	 */
	useLayoutEffect(() => {
		const text = compact ? textAbove({ form: form.current! }) : undefined;
		const lists = text === undefined ? undefined : listsOf({ text, questions });
		setInReply(lists !== undefined);
		if (text === undefined || lists === undefined) {
			return;
		}
		for (const [at, list] of lists.entries()) {
			list.before(places.lists[at]!);
			list.style.display = "none";
		}
		text.after(places.end);
		return () => {
			for (const place of [...places.lists, places.end]) {
				place.remove();
			}
			for (const list of lists) {
				list.style.display = "";
			}
		};
	}, [compact, questions, places]);

	const inputs = questions.map((question, at) => (
		<Options
			// biome-ignore lint/suspicious/noArrayIndexKey: a reply's questions never change.
			key={at}
			question={question}
			picked={picks[at] ?? []}
			disabled={!open}
			pick={(picked) => {
				const next = { ...picks, [at]: picked };
				if (field === undefined) {
					keep(next);
				} else {
					putPicks({ actions: field.actions, request, questions, picks: next });
				}
			}}
		/>
	));
	const some = Object.values(picks).some((picked) => picked.length > 0);
	const send =
		!open || session === undefined ? null : field === undefined ? (
			<Send session={session} text={answerText({ questions, picks })} />
		) : (
			<div className={styles.send}>
				<Button
					data-continuo-send=""
					disabled={!some && !field.typed}
					onClick={({ nativeEvent }) => field.actions.submit(nativeEvent)}
				>
					{t("send")}
				</Button>
				<span className={styles.hint}>
					{t(field.typed ? (some ? "picksAndMessage" : "yourMessage") : some ? "orType" : "pickOrType")}
				</span>
			</div>
		);
	return (
		<div data-continuo-questions={inReply ? "reply" : "card"} ref={form}>
			{inReply ? (
				<>
					{inputs.map((each, at) => createPortal(each, places.lists[at]!))}
					{createPortal(send, places.end)}
				</>
			) : (
				<div className={styles.card}>
					{questions.map(({ text }, at) => (
						// biome-ignore lint/suspicious/noArrayIndexKey: a reply's questions never change.
						<div key={at}>
							<div className={styles.question}>
								<Markdown text={text} />
							</div>
							{inputs[at]}
						</div>
					))}
					{send}
				</div>
			)}
		</div>
	);
}

/** A question's options, nothing picked before the person does: a recommendation is only said. */
function Options({
	question: { text, many, options },
	picked,
	disabled,
	pick,
}: {
	question: Question;
	picked: readonly number[];
	disabled: boolean;
	pick: (picked: number[]) => void;
}) {
	const { t } = useMessages(messages);
	const name = useId();
	return (
		<fieldset
			aria-label={text}
			className={styles.options}
			data-continuo-options={many ? "many" : "one"}
			disabled={disabled}
		>
			{options.map(({ label, recommended }, at) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: a question's options never change.
				<label className={styles.option} data-recommended={recommended ? "" : undefined} key={at}>
					<input
						checked={picked.includes(at)}
						name={name}
						onChange={() =>
							pick(
								!many
									? [at]
									: picked.includes(at)
										? picked.filter((each) => each !== at)
										: [...picked, at].sort(),
							)
						}
						type={many ? "checkbox" : "radio"}
					/>
					<span className={styles.label}>
						<Markdown text={label} />
					</span>
					{recommended ? <span className={styles.hint}>{t("recommended")}</span> : null}
				</label>
			))}
		</fieldset>
	);
}

/** Sends the picks from where the chat isn't open. Once: it stays off until the chat took them and closed the request. */
function Send({ session, text }: { session: SessionId; text: string }) {
	const { t } = useMessages(messages);
	const main = useMainConversation(session);
	const chat = useHeld(
		AgentConversation,
		main.kind === "ready" ? { session, conversation: main.main } : undefined,
		NO_READ,
	);
	const sender = chat.kind === "ready" ? chat.held.can.send : undefined;
	const { run, pending, error } = useAction(sender);
	const [sent, setSent] = useState(false);
	async function send() {
		const answer = await run((ctx) => sender!.submit({ parts: [text], whenBusy: "steer", requestId: uuidv7() }, ctx));
		setSent(answer.kind === "done");
	}
	return (
		<div className={styles.send}>
			<Button
				data-continuo-send=""
				disabled={text === "" || sent || sender === undefined}
				onClick={send}
				pending={pending}
			>
				{t("send")}
			</Button>
			{error === undefined ? null : <Text>{error}</Text>}
		</div>
	);
}

/** The text of the reply right above the form. */
function textAbove({ form }: { form: HTMLElement }): HTMLElement | undefined {
	return [
		...document.querySelectorAll<HTMLElement>('[data-transcript-answer="final"] [data-transcript-markdown]'),
	].findLast((text) => (text.compareDocumentPosition(form) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0);
}
