// Comments on a passage of a chat, as in continuo (see the README). A part that draws nothing in each chat's message
// field: it follows the selection in that chat's transcript, offers the comment box at its end, and puts the comment in
// the field as a chip, so the field's draft is the only place comments are kept.

import { Button, Composer, type ComposerValue, Popover, TextArea } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ComposerButtonProps, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./comments.module.css";
import { messages } from "./messages.ts";
import { commentsPlugin } from "./plugin.ts";

export default defineFacet((_host, self) => {
	composerPart(self, { slot: "below", part: commentsPlugin.id("comments"), component: CommentsPart });
	self.contribute(Translations, messages.translations);
});

/** Pi Roam's chip of a pasted text: it sends its text as it is. */
type Chip = { kind: "paste"; id: string; label: string; text: string };

/** The passage selected: offered with a button, or its comment box open. */
type Passage =
	| { status: "none" }
	| {
			status: "offered" | "open";
			text: string;
			transcript: Element;
			anchor: { contextElement: Element; getBoundingClientRect: () => DOMRect };
	  };

const NONE = { status: "none" } as const;

/** What takes comments: an answer's text, and a report or a message from another chat. */
const PASSAGES = "[data-transcript-markdown], [data-transcript-drawn]";

/** What Pi Roam puts around one chat, its transcript and its message field. A subagent's stands beside the main one. */
const CHAT = "[data-attach-drop]";

function CommentsPart({ where }: ComposerButtonProps) {
	const [chat, setChat] = useState<Element | null>();
	if (where.session === undefined || chat === null) {
		return null;
	}
	// The row under the field shows as soon as something stands in it, so this goes once it told where it is.
	return chat === undefined ? (
		<span ref={(mark) => setChat((known) => mark?.closest(CHAT) ?? known ?? null)} />
	) : (
		<Comments chat={chat} />
	);
}

function Comments({ chat }: { chat: Element }) {
	const { t } = useMessages(messages);
	const field = Composer.useActions<Chip>();
	const [passage, setPassage] = useState<Passage>(NONE);
	const words = useRef<HTMLTextAreaElement>(null);

	/*
	 * The selection is offered once it rests: a moment after it last changed, or after a mouse or finger lets go, or a
	 * phone's long press hands it to its handles. While one is down it still grows.
	 */
	const rested = useEffectEvent(() => {
		const selection = getSelection();
		const from = selection?.anchorNode?.parentElement?.closest(PASSAGES);
		const text = selection?.toString().trim() ?? "";
		// An open box stays with its passage: some browsers keep the selection while the person writes in it.
		if (passage.status === "open") {
			return;
		}
		if (!selection || !from || text === "" || from.closest(CHAT) !== chat) {
			setPassage(NONE);
			return;
		}
		const range = selection.getRangeAt(0).cloneRange();
		setPassage({
			status: "offered",
			text,
			transcript: from.closest("[data-transcript]") ?? chat,
			// The end of its last line: the offer lies over its lower corner, where the mouse is.
			anchor: {
				contextElement: from,
				getBoundingClientRect: () => {
					const { right, top, height } =
						[...range.getClientRects()].findLast(({ width }) => width > 0) ?? range.getBoundingClientRect();
					return new DOMRect(right, top, 0, height);
				},
			},
		});
	});
	useEffect(() => {
		let down = false;
		let rest: ReturnType<typeof setTimeout> | undefined;
		function changed() {
			clearTimeout(rest);
			rest = down ? undefined : setTimeout(rested, 400);
		}
		function pressed() {
			down = true;
		}
		function released() {
			down = false;
			changed();
		}
		document.addEventListener("selectionchange", changed);
		window.addEventListener("pointerdown", pressed, true);
		window.addEventListener("pointerup", released, true);
		window.addEventListener("pointercancel", released, true);
		return () => {
			clearTimeout(rest);
			document.removeEventListener("selectionchange", changed);
			window.removeEventListener("pointerdown", pressed, true);
			window.removeEventListener("pointerup", released, true);
			window.removeEventListener("pointercancel", released, true);
		};
	}, []);

	if (passage.status === "none") {
		return null;
	}

	/** Puts the comment in the field, after the chips that lead it and before the words typed. */
	function add() {
		const comment = words.current!.value.trim();
		if (passage.status === "none" || comment === "") {
			return;
		}
		const value: ComposerValue<Chip> = field.getValue();
		const typed = value.findIndex((part) => typeof part === "string");
		const at = typed === -1 ? value.length : typed;
		const quoted = passage.text.replace(/^/gm, "> ");
		const start = `${passage.text.slice(0, 24)}${passage.text.length > 24 ? "…" : ""}`;
		field.insert(
			{
				kind: "paste",
				// Core dresses the chips whose id starts so, and a press on one removes it.
				id: `continuo:comment:${crypto.randomUUID()}`,
				label: `“${start}” ${comment}`.replace(/\s+/g, " "),
				text: `\n${quoted}\n\n${comment}\n\n`,
			},
			{ at: { start: at, end: at } },
		);
		getSelection()?.removeAllRanges();
		setPassage(NONE);
		// Ready to type on or send, but on a phone, where it would raise the keyboard.
		if (!matchMedia("(pointer: coarse)").matches) {
			field.focus({ at: "end" });
		}
	}

	// On the page itself: the popover leaves marks for the focus where it stands, and any would open the row under the field.
	return createPortal(
		<Popover.Root
			onOpenChange={(open, { reason }) => {
				// A press elsewhere drops the offer or an empty box, never words not added yet.
				if (!open && (reason === "escape-key" || !words.current?.value.trim())) {
					setPassage(NONE);
				}
			}}
			open
		>
			<Popover.Portal>
				<Popover.Positioner
					align="start"
					alignOffset={-16}
					anchor={passage.anchor}
					collisionBoundary={passage.transcript}
					collisionPadding={8}
					positionMethod="fixed"
					side="bottom"
					sideOffset={-8}
					sticky
				>
					<Popover.Popup
						aria-label={t("box")}
						className={passage.status === "open" ? styles.box : styles.offer}
						data-continuo-comment={passage.status}
						finalFocus={false}
						initialFocus={false}
					>
						{passage.status === "offered" ? (
							<Button
								className={styles.comment}
								density="compact"
								hierarchy="tertiary"
								onClick={() => setPassage({ ...passage, status: "open" })}
							>
								{t("offer")}
							</Button>
						) : (
							<form
								className={styles.form}
								onSubmit={(event) => {
									event.preventDefault();
									add();
								}}
							>
								<blockquote className={styles.quote}>{passage.text}</blockquote>
								<TextArea
									aria-label={t("box")}
									autoFocus
									onKeyDown={(event) => {
										if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
											event.preventDefault();
											add();
										}
									}}
									placeholder={t("placeholder")}
									ref={words}
								/>
								<div className={styles.actions}>
									<Button hierarchy="tertiary" onClick={() => setPassage(NONE)} type="button">
										{t("cancel")}
									</Button>
									<Button type="submit">{t("add")}</Button>
								</div>
							</form>
						)}
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>,
		document.body,
	);
}
