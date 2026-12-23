// The pictures sent with a message show as squares at the top of its bubble, where Pi Roam draws a chip for each. No
// plugin may draw a message, so they are found on the page by Pi Roam's marks, hidden, and drawn again above the words.
// A picture mentioned with `@` is part of the words and stays a chip.

import { droppedMentions } from "@earendil-works/pi-roam/v1/web/mentions";
import { type CSSProperties, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { type Attached, namedIn, Picture, tintOf, usePainted, wordsBy } from "./composer-tray.tsx";
import styles from "./sent-pictures.module.css";

type Sent = { bubble: Element; place: HTMLElement; pictures: readonly Attached[] };

/** The chip of an uploaded file that a press shows as a picture. */
const CHIP = '[data-transcript-user] [data-mention-look]:has([data-file-chip="place"])';

/** One for the whole page: draws the pictures of every message on it. */
export function SentPictures() {
	const [shown, setShown] = useState<Sent[]>([]);
	useEffect(() => {
		let sent: Sent[] = [];
		function look() {
			const fresh = new Set(
				[...document.querySelectorAll(`${CHIP}:not([data-continuo-sent])`)].map(
					(chip) => chip.closest("[data-transcript-user]")!.firstElementChild!,
				),
			);
			const kept = sent.filter(({ bubble }) => bubble.isConnected);
			if (fresh.size === 0 && kept.length === sent.length) {
				return;
			}
			sent = kept.filter(({ bubble }) => !fresh.has(bubble));
			for (const bubble of fresh) {
				const place = kept.find((each) => each.bubble === bubble)?.place ?? document.createElement("div");
				place.className = styles.pictures!;
				bubble.prepend(place);
				const chips = [...bubble.querySelectorAll(CHIP)];
				const pictures = chips.flatMap((chip) => {
					const attached = attachedOf({ chip });
					// A chip that names no picture we can draw stays as Pi Roam draws it.
					chip.setAttribute("data-continuo-sent", attached.length === 0 ? "" : "drawn");
					return attached;
				});
				sent.push({ bubble, place, pictures });
			}
			setShown(sent);
		}
		look();
		const changes = new MutationObserver(look);
		changes.observe(document.body, { childList: true, subtree: true });
		return () => {
			changes.disconnect();
			for (const { bubble, place } of sent) {
				place.remove();
				for (const chip of bubble.querySelectorAll("[data-continuo-sent]")) {
					chip.removeAttribute("data-continuo-sent");
				}
			}
		};
	}, []);
	return shown.map(({ place, pictures }) => createPortal(<Pictures pictures={pictures} place={place} />, place));
}

/** One message's pictures. One its words name as `@name` has a color, on its border and on the name, as in the field. */
function Pictures({ place, pictures }: { place: HTMLElement; pictures: readonly Attached[] }) {
	const names = pictures.map(({ label }) => label);
	const named = new Set(wordsBy({ place }).flatMap(({ data }) => namedIn({ text: data, names }).map(({ at }) => at)));
	usePainted({ place, names, on: named.size > 0 });
	return pictures.map((picture, at) => (
		<div
			// biome-ignore lint/suspicious/noArrayIndexKey: a sent message's pictures do not change.
			key={at}
			style={named.has(at) ? ({ "--picture-color": tintOf({ at }) } as CSSProperties) : undefined}
		>
			<Picture chip={picture} />
		</div>
	));
}

/** What a chip names. The page shows only its name; the whole is what a drag of it carries, so one is started and read. */
function attachedOf({ chip }: { chip: Element }) {
	const dataTransfer = new DataTransfer();
	// The chip has filled it in by then, and the page's window would take this for a real drag.
	document.addEventListener("dragstart", (event) => event.stopPropagation(), { once: true });
	chip.dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer }));
	return (droppedMentions(dataTransfer)?.mentions ?? []) as readonly Attached[];
}
