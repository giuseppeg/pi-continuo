// Digest answers and the switch of a chat's answer format (see the README). Pi Roam has no way to draw a reply's text,
// so the digest comes with the row under a finished answer (`AnswerFoot`): it puts the
// TL;DR above the text and hides the details in it. The text is found by Pi Roam's own marks on the page,
// `data-transcript-answer` and `data-transcript-markdown`. Without them the answer stays as it is.

import { Markdown } from "@earendil-works/elanor-markdown/react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { ChevronRightIcon, Components, componentOf, useMessages } from "@earendil-works/pi-roam/v1/web";
import { AnswerFoot, type AnswerFootProps, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { listsOf, questionsOf } from "../core/contract.web.ts";
import styles from "./answers.module.css";
import { type Digest, digestOf, LABEL } from "./digest.ts";
import { messages } from "./messages.ts";
import { answersPlugin } from "./plugin.ts";
import { FormatPart } from "./switch.tsx";

export default defineFacet((_host, self) => {
	composerPart(self, { slot: "controls", part: answersPlugin.id("format"), component: FormatPart });
	self.contribute(Components, [componentOf(AnswerFoot, Foot, { replaces: true })]);
	self.contribute(Translations, messages.translations);
});

/** The answers that finished on this page and folded: one drawn again later is folded from its start. */
const folded = new Set<string>();

/** The row under an answer, as Pi Roam draws it, and the digest above one that has a TL;DR, whatever the chat's format. */
function Foot(props: AnswerFootProps) {
	const { key, markdown } = props.answer;
	const digest = useMemo(() => digestOf({ text: markdown }), [markdown]);
	const here = useRef<HTMLSpanElement>(null);
	const [waits, setWaits] = useState(props.arrived && !folded.has(key));

	/*
	 * An answer that finishes while the person is scrolled up stays whole until they are back at the chat's end. Folding
	 * it at once would take away what they read, and leave them at the end with the chat no longer following it.
	 */
	useLayoutEffect(() => {
		if (!waits) {
			return;
		}
		const list = here.current!.closest("[data-transcript-scroller]");
		function look() {
			const below = list?.lastElementChild
				? list.lastElementChild.getBoundingClientRect().bottom - list.getBoundingClientRect().bottom
				: 0;
			if (below < 1) {
				folded.add(key);
				setWaits(false);
			}
		}
		look();
		list?.addEventListener("scroll", look);
		return () => list?.removeEventListener("scroll", look);
	}, [waits, key]);

	return (
		<>
			<span hidden ref={here} />
			{digest === undefined || waits ? null : <Head digest={digest} key={markdown} markdown={markdown} />}
			<props.BuiltIn {...props} />
		</>
	);
}

function Head({ digest: { gist, context }, markdown }: { digest: Digest; markdown: string }) {
	const { t } = useMessages(messages);
	const here = useRef<HTMLSpanElement>(null);
	const toggle = useRef<HTMLButtonElement>(null);
	const [place] = useState(() => document.createElement("div"));
	const [open, setOpen] = useState(false);

	/*
	 * Folds the answer before Pi Roam's list first measures it: a row that shrinks right after it was drawn above the
	 * reader makes the list lose their place. So the digest is drawn from the first render on, in a place put on the page
	 * here, and nothing that changes the row's height waits for another render.
	 *
	 * Marks each block of the answer: the TL;DR and the context, which stand in the digest, and the details. A question
	 * and the paragraph before it stay unmarked, so they show either way, with core's inputs in them.
	 */
	useLayoutEffect(() => {
		const answer = here.current!.closest("[data-transcript-answer]");
		const outer = answer?.querySelector<HTMLElement>("[data-transcript-markdown]");
		const text = outer?.firstElementChild;
		if (!outer || !(text instanceof HTMLElement)) {
			return;
		}
		const blocks = [...text.children].filter(
			(block): block is HTMLElement => block instanceof HTMLElement && block.dataset.continuoPlace === undefined,
		);
		const questions = questionsOf({ text: markdown });
		const lists = questions.length === 0 ? [] : listsOf({ text, questions });
		const asked = new Set<HTMLElement>();
		for (const list of lists ?? []) {
			const at = blocks.findIndex((block) => block.contains(list));
			asked.add(blocks[at]!);
			if (blocks[at] === list && blocks[at - 1]?.matches("p, h1, h2, h3, h4, h5, h6")) {
				asked.add(blocks[at - 1]!);
			}
		}
		const said = new Set<string>();
		for (const block of blocks) {
			const label = LABEL.exec(block.textContent)?.[1]?.toLowerCase();
			if (block.tagName === "P" && label !== undefined && !said.has(label)) {
				said.add(label);
				block.dataset.continuoBlock = "said";
			} else if (!asked.has(block)) {
				block.dataset.continuoBlock = "details";
			}
		}
		const details = blocks.filter((block) => block.dataset.continuoBlock === "details" && block.tagName !== "HR");
		toggle.current!.hidden = details.length === 0;
		// Questions that can't be found among the blocks must not be folded away with them.
		const startsOpen = lists === undefined || isShort({ markdown, details });
		text.dataset.continuoDigest = startsOpen ? "open" : "folded";
		setOpen(startsOpen);
		outer.before(place);
		return () => {
			place.remove();
			delete text.dataset.continuoDigest;
			for (const block of blocks) {
				delete block.dataset.continuoBlock;
			}
		};
	}, [markdown, place]);

	function flip() {
		const text = place.nextElementSibling!.firstElementChild as HTMLElement;
		text.dataset.continuoDigest = open ? "folded" : "open";
		setOpen(!open);
	}

	return (
		<>
			<span hidden ref={here} />
			{createPortal(
				// The mark lets the plugin `continuo.comments` take comments on these words too.
				<div className={styles.head} data-continuo-head="" data-transcript-drawn="">
					<div className={styles.gist}>
						<Markdown breaks text={gist} />
					</div>
					{context === undefined ? null : (
						<div className={styles.context}>
							<Markdown breaks text={context} />
						</div>
					)}
					<button aria-expanded={open} className={styles.toggle} onClick={flip} ref={toggle} type="button">
						<ChevronRightIcon /> {t("fullAnswer")}
					</button>
				</div>,
				place,
			)}
		</>
	);
}

/** Whether details start open, by continuo's measure: at most 150 words and 12 lines, no code, picture or table. */
function isShort({ markdown, details }: { markdown: string; details: readonly HTMLElement[] }): boolean {
	const words = details.flatMap((block) => block.textContent.split(/\s+/).filter(Boolean));
	const lines = details
		.flatMap((block) => [block, ...block.querySelectorAll("*")])
		.filter((part) => part.matches("li, p:not(li p), h1, h2, h3, h4, h5, h6, br"));
	return (
		words.length <= 150 &&
		lines.length <= 12 &&
		!/(?:^ {0,3}(?:`{3,}|~{3,})|!\[|<img\b|^\s*\|?\s*:?-{3,}:?\s*\|)/im.test(markdown)
	);
}
