// A search field over the Settings of Pi, a project and a session. Pi Roam has no place for one there and no list of the
// rows to ask for, so it goes in through the page, by the marks Pi Roam puts on it, and hides the rows that don't match.
// The rows stay Pi Roam's own. Without the marks there is no field.

import { RowNote, SearchField, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { messages } from "./messages.ts";
import styles from "./settings-search.module.css";

const FOLD = "[data-things-kind-group], [data-things-interface-group]";

/** A field in each Settings list on the page: a session's can show beside another. */
export function SettingsSearch() {
	const [faces, setFaces] = useState<HTMLElement[]>([]);
	useEffect(() => {
		function find() {
			const found = [...document.querySelectorAll<HTMLElement>("[data-things-workspace-settings]")];
			setFaces((was) => (was.length === found.length && was.every((face, at) => face === found[at]) ? was : found));
		}
		find();
		const observer = new MutationObserver(find);
		observer.observe(document.body, { childList: true, subtree: true });
		return () => observer.disconnect();
	}, []);
	return faces.map((face) => <Field face={face} key={face.dataset.thingsWorkspaceSettings} />);
}

function Field({ face }: { face: HTMLElement }) {
	const { t } = useMessages(messages);
	const [place] = useState(() => document.createElement("div"));
	const [query, setQuery] = useState("");
	const [found, setFound] = useState(true);
	const searching = query.trim() !== "";

	useEffect(() => {
		face.prepend(place);
		return () => place.remove();
	}, [face, place]);

	// A folded group's rows are not on the page: a search opens the groups, and folds those again when it ends.
	useEffect(() => {
		if (!searching) {
			return;
		}
		const folded = [...face.querySelectorAll<HTMLElement>(FOLD)].filter((each) => each.ariaExpanded === "false");
		for (const each of folded) {
			each.click();
		}
		return () => {
			for (const each of folded) {
				if (each.isConnected && each.ariaExpanded === "true") {
					each.click();
				}
			}
		};
	}, [face, searching]);

	// Again on every change of the rows, as when a group opens.
	useEffect(() => {
		if (!searching) {
			return;
		}
		face.classList.add(styles.searching!);
		const search = () => setFound(filterRows({ face, query }));
		search();
		const observer = new MutationObserver(search);
		observer.observe(face, { childList: true, characterData: true, subtree: true });
		return () => {
			observer.disconnect();
			face.classList.remove(styles.searching!);
			filterRows({ face, query: "" });
		};
	}, [face, query, searching]);

	return createPortal(
		<>
			<SearchField
				autoFocus={false}
				clearLabel={t("clearSearch")}
				data={{ "data-continuo-settings-search": "" }}
				onChange={setQuery}
				placeholder={t("searchSettings")}
				value={query}
			/>
			<output className={styles.none}>{searching && !found ? <RowNote>{t("noSettings")}</RowNote> : null}</output>
		</>,
		place,
	);
}

/**
 * Shows the rows that have every word of the query, and says whether there is one. A heading or a group shows with any
 * of its rows, and with all of them when its own name matches. Share, which has buttons between its rows, is one row.
 */
function filterRows({ face, query }: { face: HTMLElement; query: string }): boolean {
	const words = query.toLowerCase().split(/\s+/);
	const has = (each: Element) => words.every((word) => each.textContent!.toLowerCase().includes(word));
	let any = false;
	let heading: { row: HTMLElement; matches: boolean } | undefined;
	for (const part of face.querySelectorAll<HTMLElement>(":scope > *")) {
		if (part.tagName === "H3") {
			heading = { row: part, matches: has(part) };
			part.hidden = query !== "";
			continue;
		}
		if (part.tagName !== "UL") {
			// Share, which has its own heading; else the title, a note or our field, which stay.
			if (part.querySelector("h3, li") !== null) {
				part.hidden = !has(part);
				any ||= !part.hidden;
				heading = undefined;
			}
			continue;
		}
		let group: { row: HTMLElement; matches: boolean } | undefined;
		let shown = false;
		for (const row of part.querySelectorAll<HTMLElement>(":scope > li")) {
			let matches = heading?.matches || has(row);
			if (row.querySelector("[data-things-kind-item]") === null) {
				group = row.querySelector(FOLD) === null ? undefined : { row, matches };
			} else if (group !== undefined) {
				matches ||= group.matches;
				group.row.hidden &&= !matches;
			}
			row.hidden = !matches;
			shown ||= matches;
		}
		part.hidden = !shown;
		if (heading !== undefined && shown) {
			heading.row.hidden = false;
		}
		any ||= shown;
	}
	return any;
}
