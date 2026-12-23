// What goes with a message stands above its words, as in continuo: picks and comments as chips, pictures as squares. Pi
// Roam keeps all of it as chips in the message's text, which stays the only draft. So they are gathered at the text's
// start, hidden there, and drawn again above it. A file mentioned with `@` is part of the words and stays in them.

import {
	Chip,
	Composer,
	type ComposerActions,
	type ComposerValue,
	ImageViewer,
	type ImageViewerItem,
} from "@earendil-works/elanor-react";
import { type SessionId, withAbortSignal } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { Files } from "@earendil-works/pi-roam/v1/files";
import {
	CloseIcon,
	DescriptionIcon,
	ImageIcon,
	useAction,
	useHeld,
	useMessages,
	useSheet,
} from "@earendil-works/pi-roam/v1/web";
import type { MentionChip } from "@earendil-works/pi-roam/v1/web/mentions";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { type CSSProperties, type MouseEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import styles from "./composer-tray.module.css";
import { messages } from "./messages.ts";

/** Pi Roam's chips: ours and a long paste, a mention, a file on its way. */
type Part =
	| { kind: "paste"; id: string; label: string; text: string }
	| { kind: "upload"; id: string; label: string }
	| MentionChip;
type Value = ComposerValue<Part>;

const NO_READ = [] as const;
const PICTURE = /\.(png|jpe?g|gif|webp|avif|bmp|ico|svg)$/i;

/** What a chip is to the tray, none for one that belongs to the words. Pi Roam puts attachments in the session's folder. */
function roleOf({ chip, session }: { chip: Part; session: SessionId | undefined }) {
	if (chip.kind === "paste") {
		return chip.id.startsWith("continuo:gap:") ? "gap" : chip.id.startsWith("continuo:") ? "chip" : undefined;
	}
	const attached =
		chip.kind === "upload" ||
		(chip.type === "pi.files.file" && fileOf(chip).path.split(/[/\\]/).at(-2) === (session as string | undefined));
	return attached ? (PICTURE.test(chip.label) ? "picture" : "file") : undefined;
}

/** An attached file, in the field or sent. */
export type Attached = Pick<MentionChip, "label" | "subject">;

function fileOf({ subject }: Attached) {
	return subject as { machine: MachineId; path: string };
}

/**
 * The value with what goes above the words before them, and where in the words the caret belongs, if a chip moved. A chip of a space follows each
 * attachment, so the message reads `@shot.png look` while the field shows no space. Names are made unique, as pasted
 * pictures are all `image.png` and the words may name one.
 */
export function arranged({ value, session }: { value: Value; session: SessionId | undefined }) {
	const above: Part[] = [];
	const words: (string | Part)[] = [];
	const names = new Set<string>();
	let caret: number | undefined;
	let gaps = 0;
	value.forEach((part, at) => {
		if (typeof part === "string") {
			const before = value[at - 1];
			const role =
				before === undefined || typeof before === "string" ? undefined : roleOf({ chip: before, session });
			// Pi Roam puts a space after what it inserts.
			words.push(role === "picture" || role === "file" ? part.replace(/^ /, "") : part);
			return;
		}
		const role = roleOf({ chip: part, session });
		if (role === undefined) {
			words.push(part);
			return;
		}
		const next = value[at + 1];
		const attached = role === "picture" || role === "file";
		const settled = !attached || (typeof next === "object" && roleOf({ chip: next, session }) === "gap");
		if (words.length > 0 || !settled) {
			caret = lengthOf(words);
		}
		if (!attached) {
			if (role === "chip") {
				above.push(part);
			}
			return;
		}
		const dot = part.label.lastIndexOf(".") > 0 ? part.label.lastIndexOf(".") : part.label.length;
		let label = part.label;
		for (let count = 2; part.kind === "mention" && names.has(label); count++) {
			label = `${part.label.slice(0, dot)}-${count}${part.label.slice(dot)}`;
		}
		names.add(label);
		above.push(label === part.label ? part : { ...part, label });
		above.push({ kind: "paste", id: `continuo:gap:${gaps++}`, label: "", text: " " });
	});
	return { above, words, caret };
}

/** Puts an arranged value in the field, when it isn't there already, and keeps the caret where it is in the words. */
function put({
	actions,
	place,
	to: { above, words, caret },
}: {
	actions: ComposerActions<Part>;
	place: HTMLElement;
	to: ReturnType<typeof arranged>;
}) {
	const value = [...above, ...words];
	const now = actions.getValue();
	if (written(now) === written(value)) {
		return;
	}
	let left = caret ?? inWords({ place })?.before.length ?? lengthOf(words);
	actions.insert(value, { at: { start: 0, end: lengthOf(now) } });
	// The caret goes after what an insert put in: the same words again up to there change nothing but it.
	const before: (string | Part)[] = [...above];
	for (const part of words) {
		if (left <= 0) {
			break;
		}
		before.push(typeof part === "string" ? part.slice(0, left) : part);
		left -= lengthOf([part]);
	}
	actions.insert(before, { at: { start: 0, end: lengthOf(before) } });
}

/** Where a text names pictures as `@name`, each with the picture's place among `names`. */
export function namedIn({ text, names }: { text: string; names: readonly string[] }) {
	return names.flatMap((name, at) => {
		const found = [...text.matchAll(new RegExp(`@${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "g"))];
		return found.map(({ index }) => ({ at, start: index, end: index + name.length + 1 }));
	});
}

/** A named picture's color, on its border and its `@name`: as in continuo, the golden angle from the one before. */
export function tintOf({ at }: { at: number }) {
	const hue = Math.round((at * 137.508 + 30) % 360);
	return `light-dark(oklch(0.52 0.18 ${hue}), oklch(0.75 0.15 ${hue}))`;
}

function written(value: Value) {
	return value.map((part) => (typeof part === "string" ? part : `\0${part.id}\0${part.label}\0`)).join("");
}

function lengthOf(value: Value) {
	return value.reduce((length, part) => length + (typeof part === "string" ? part.length : 1), 0);
}

/** Stands in every message field, and draws above its words. */
export function TrayPart({ where: { session } }: ComposerButtonProps) {
	const mark = useRef<HTMLSpanElement>(null);
	const [place, setPlace] = useState<HTMLElement>();
	useLayoutEffect(() => {
		const composer = mark.current!.closest("[data-composer-below]")!.previousElementSibling!;
		const made = document.createElement("div");
		made.className = styles.tray!;
		composer.querySelector("[data-composer-field]")!.prepend(made);
		setPlace(made);
		return () => made.remove();
	}, []);
	// The row under the field shows as soon as something stands in it, so the mark goes once it told where it is.
	return place === undefined ? <span ref={mark} /> : createPortal(<Tray place={place} session={session} />, place);
}

function Tray({ place, session }: { place: HTMLElement; session: SessionId | undefined }) {
	const { t } = useMessages(messages);
	const actions = Composer.useActions<Part>();
	const value = Composer.useValue((value: Value) => value);
	const { above, words } = arranged({ value, session });
	const any = above.length > 0;
	useEffect(() => put({ actions, place, to: arranged({ value, session }) }), [actions, place, value, session]);

	// The keys see only the words: nothing selects or deletes what is hidden before them.
	useEffect(() => {
		if (!any) {
			return;
		}
		function guard(event: KeyboardEvent | InputEvent) {
			const at = inWords({ place });
			if (at === undefined) {
				return;
			}
			const back =
				event instanceof KeyboardEvent
					? event.key === "ArrowLeft" && !event.shiftKey
					: /^delete.*Backward$/.test(event.inputType);
			if (!back || !at.collapsed) {
				return;
			}
			const [target] = event instanceof InputEvent ? event.getTargetRanges() : [];
			if (at.before === "") {
				event.preventDefault();
				event.stopPropagation();
			} else if (target && at.words.comparePoint(target.startContainer, target.startOffset) < 0) {
				// Deleting the whole line or word would take what is hidden before it: only its words go.
				event.preventDefault();
				event.stopPropagation();
				getSelection()!.extend(at.words.startContainer, at.words.startOffset);
				document.execCommand("delete");
			}
		}
		const field = place.parentElement!;
		field.addEventListener("keydown", guard, true);
		field.addEventListener("beforeinput", guard, true);
		return () => {
			field.removeEventListener("keydown", guard, true);
			field.removeEventListener("beforeinput", guard, true);
		};
	}, [place, any]);

	const parts = above.flatMap((chip) => {
		const role = roleOf({ chip, session });
		return role === "gap" ? [] : [{ chip, role }];
	});
	const pictures = parts.filter(({ role }) => role === "picture");
	const chips = parts.filter(({ role }) => role !== "picture");
	const names = pictures.map(({ chip }) => chip.label);
	const named = new Set(
		words.flatMap((part) => (typeof part === "string" ? namedIn({ text: part, names }).map(({ at }) => at) : [])),
	);

	usePainted({ place, names, on: named.size > 0 });

	function remove(id: string) {
		const kept = actions.getValue().filter((part) => typeof part === "string" || part.id !== id);
		put({ actions, place, to: arranged({ value: kept, session }) });
	}

	/** Names an attachment in the words, at the caret. */
	function refer(label: string) {
		actions.focus({ at: "caret" });
		const at = inWords({ place });
		const start = at !== undefined && /\S$/.test(at.before) ? " " : "";
		const end = at !== undefined && /^\s/.test(at.after) ? "" : " ";
		actions.insert(`${start}@${label}${end}`);
	}

	if (parts.length === 0) {
		return null;
	}
	return (
		<>
			{chips.length === 0 ? null : (
				<div className={styles.row}>
					{chips.map(({ chip, role }) => (
						<Chip.Root
							className={styles.chip}
							data-continuo-chip={role}
							data-pending={chip.kind === "upload" ? "" : undefined}
							density="compact"
							key={chip.id}
							onClick={({ altKey }) => altKey && chip.kind === "mention" && refer(chip.label)}
							title={
								chip.kind === "paste" ? chip.text.trim() : chip.kind === "mention" ? t("nameFile") : chip.label
							}
							variant="soft"
						>
							{role === "file" ? (
								<Chip.Icon>
									<DescriptionIcon />
								</Chip.Icon>
							) : null}
							<Chip.Label>{chip.label}</Chip.Label>
							<Chip.Remove
								aria-label={t("remove", chip.label)}
								onClick={(event) => {
									event.stopPropagation();
									remove(chip.id);
								}}
							/>
						</Chip.Root>
					))}
				</div>
			)}
			{pictures.length === 0 ? null : (
				<div className={styles.row}>
					{pictures.map(({ chip }, at) => (
						<div
							className={styles.picture}
							data-continuo-picture={chip.label}
							data-pending={chip.kind === "upload" ? "" : undefined}
							key={chip.id}
							style={named.has(at) ? ({ "--picture-color": tintOf({ at }) } as CSSProperties) : undefined}
						>
							{chip.kind === "mention" && session !== undefined ? (
								<Picture chip={chip} refer={() => refer(chip.label)} />
							) : (
								<span className={styles.square}>
									<ImageIcon />
								</span>
							)}
							<span className={styles.name} title={chip.label}>
								{chip.label}
							</span>
							<button
								aria-label={t("remove", chip.label)}
								className={styles.remove}
								onClick={() => remove(chip.id)}
								type="button"
							>
								<CloseIcon />
							</button>
						</div>
					))}
				</div>
			)}
		</>
	);
}

/** The texts of a message beside its pictures, in the field or sent, without its chips: a hidden one says its name too. */
export function wordsBy({ place }: { place: HTMLElement }) {
	const message = place.parentElement!;
	// The field holds more than its editor.
	const texts = document.createTreeWalker(
		message.querySelector('[contenteditable="true"]') ?? message,
		NodeFilter.SHOW_TEXT,
	);
	const words: Text[] = [];
	while (texts.nextNode()) {
		const text = texts.currentNode as Text;
		if (!place.contains(text) && text.parentElement!.closest("[data-chip-id], [data-chip-kind]") === null) {
			words.push(text);
		}
	}
	return words;
}

/**
 * Paints each `@name` of a picture around `place` in the picture's color. The words are the editor's or Pi Roam's own,
 * so they are painted over, not wrapped.
 */
export function usePainted({ place, names, on }: { place: HTMLElement; names: readonly string[]; on: boolean }) {
	const painted = on ? JSON.stringify(names) : undefined;
	useEffect(() => {
		if (painted === undefined || !("highlights" in CSS)) {
			return;
		}
		const names: string[] = JSON.parse(painted);
		const sheet = new CSSStyleSheet();
		sheet.replaceSync(
			names.map((_, at) => `::highlight(continuo-picture-${at}) { color: ${tintOf({ at })}; }`).join("\n"),
		);
		document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
		let ranges: { key: string; range: Range }[] = [];
		// Other messages on the page paint under the same names: each takes back only its own.
		function clear() {
			for (const { key, range } of ranges) {
				CSS.highlights.get(key)?.delete(range);
			}
		}
		function paint() {
			clear();
			ranges = [];
			for (const text of wordsBy({ place })) {
				for (const { at, start, end } of namedIn({ text: text.data, names })) {
					const key = `continuo-picture-${at}`;
					const range = document.createRange();
					range.setStart(text, start);
					range.setEnd(text, end);
					CSS.highlights.set(key, (CSS.highlights.get(key) ?? new Highlight()).add(range));
					ranges.push({ key, range });
				}
			}
		}
		paint();
		const changes = new MutationObserver(paint);
		changes.observe(place.parentElement!, { characterData: true, childList: true, subtree: true });
		return () => {
			changes.disconnect();
			clear();
			document.adoptedStyleSheets = document.adoptedStyleSheets.filter((each) => each !== sheet);
		};
	}, [place, painted]);
}

/** An attached picture from its machine: a press opens it large, in the field one with Option puts its name in the words. */
export function Picture({ chip, refer }: { chip: Attached; refer?: () => void }) {
	const { t } = useMessages(messages);
	const { machine, path } = fileOf(chip);
	// Attachments stand in a folder of their session's id.
	const workspace = path.split(/[/\\]/).at(-2) as SessionId;
	const hold = useHeld(Files, { workspace, machine }, NO_READ);
	const files = hold.kind === "ready" ? hold.held.plain : undefined;
	const { overlap } = useAction();
	const [shown, setShown] = useState<ImageViewerItem>();
	const [handle] = useState(() => ImageViewer.createHandle<ImageViewerItem>());
	const sheet = useSheet();
	useEffect(() => {
		if (files === undefined) {
			return;
		}
		const gone = new AbortController();
		const image = new Image();
		void overlap(async (ctx) => {
			const { url } = await files.download({ path, lasts: "once" }, withAbortSignal(gone.signal, ctx));
			const answer = await fetch(url, { signal: gone.signal });
			image.src = URL.createObjectURL(await answer.blob());
			await image.decode();
		}).then(({ kind }) => {
			if (gone.signal.aborted) {
				URL.revokeObjectURL(image.src);
			} else if (kind === "done") {
				setShown({ src: image.src, width: image.naturalWidth, height: image.naturalHeight, alt: chip.label });
			}
		});
		return () => {
			gone.abort();
			URL.revokeObjectURL(image.src);
		};
	}, [files, path, overlap, chip.label]);

	// Until it loaded, and for one the browser can't draw, the square holds an icon and still takes Option. Taken on its way down: the viewer's own press comes after.
	function named(event: MouseEvent) {
		if (event.altKey && refer !== undefined) {
			event.stopPropagation();
			refer();
		}
	}
	return shown === undefined ? (
		<button
			className={styles.square}
			onClickCapture={named}
			title={refer === undefined ? chip.label : t("nameFile")}
			type="button"
		>
			<ImageIcon />
		</button>
	) : (
		<>
			<ImageViewer.Trigger
				className={styles.square}
				handle={handle}
				index={0}
				onClickCapture={named}
				pictures={[shown]}
				title={refer === undefined ? chip.label : t("openPicture")}
			>
				<img alt={chip.label} src={shown.src} />
			</ImageViewer.Trigger>
			<ImageViewer.Root
				handle={handle}
				onOpenChange={(open) => (open ? sheet.open("picture") : sheet.close())}
				open={sheet.isOpen("picture")}
			>
				<ImageViewer.Popup>
					<ImageViewer.Picture />
					<ImageViewer.Close />
				</ImageViewer.Popup>
			</ImageViewer.Root>
		</>
	);
}

/**
 * Where the selection is in the words, moved out of what is hidden before them, with the words before and after it, a
 * chip as one character. None while it is elsewhere on the page.
 */
function inWords({ place }: { place: HTMLElement }) {
	const prompt = place.parentElement!.querySelector('[contenteditable="true"]');
	const selection = getSelection();
	if (prompt === null || selection === null || !prompt.contains(selection.anchorNode)) {
		return undefined;
	}
	const words = document.createRange();
	words.selectNodeContents(prompt);
	const hidden = [...prompt.querySelectorAll('[data-chip-id^="continuo:"]')].at(-1);
	if (hidden !== undefined) {
		words.setStartAfter(hidden);
	}
	const range = selection.getRangeAt(0).cloneRange();
	if (range.compareBoundaryPoints(Range.START_TO_START, words) < 0) {
		// Setting the start past the end takes the end along.
		range.setStart(words.startContainer, words.startOffset);
		selection.setBaseAndExtent(range.startContainer, range.startOffset, range.endContainer, range.endOffset);
	}
	const before = words.cloneRange();
	before.setEnd(range.startContainer, range.startOffset);
	const after = words.cloneRange();
	after.setStart(range.endContainer, range.endOffset);
	function text(part: Range) {
		const copy = part.cloneContents();
		for (const chip of copy.querySelectorAll("[data-chip-id]")) {
			chip.replaceWith("\ufffc");
		}
		return copy.textContent.replaceAll("\u200b", "");
	}
	return { words, collapsed: range.collapsed, before: text(before), after: text(after) };
}
