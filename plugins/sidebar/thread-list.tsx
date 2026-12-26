// Every main and thread to pick from, as in continuo's thread picker: a line per place, main first, then each project,
// the one worked in last on top, with its threads under it. A place's line is its main: its name opens it, its arrow folds the threads. It draws
// wherever it is put, the sidebar or a popup, and only says what was pressed: whoever draws it opens, reads and stops.

import { IconButton, Search } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ArchiveIcon,
	CheckIcon,
	ChevronRightIcon,
	CloseIcon,
	StopCircleIcon,
	TaskAltIcon,
	useMessages,
	usePageSlot,
} from "@earendil-works/pi-roam/v1/web";
import { TimeAgo } from "@earendil-works/pi-roam/v1/web/sessions";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import {
	type ComponentType,
	type Dispatch,
	type KeyboardEvent,
	type ReactNode,
	type SetStateAction,
	useEffect,
	useRef,
	useState,
} from "react";
import type { Session, SessionsHold, Status } from "../core/contract.web.ts";
import { byRecentWork, groupsOf } from "./groups.ts";
import { messages } from "./messages.ts";
import { Folded } from "./mode.ts";
import { matcherOf } from "./search.ts";
import styles from "./thread-list.module.css";

/** The filter buttons, in their order. */
const STATUSES = ["idle", "done", "failed", "needs", "working"] as const satisfies readonly Status[];

/** What the chats that don't show say together: the first of these that one of them has. */
const URGENT = ["needs", "failed", "working", "done"] as const satisfies readonly Status[];

/** An idle thread older than this shows only in a search or behind the last filter button. */
const RECENT = 24 * 60 * 60 * 1000;

/** How many threads a place shows until the person asks for all. */
const FEW = 8;

/** A line of the list: a place's, its main's, or a thread's. */
export type Line = {
	/** The project, or none for the global main and the threads. */
	readonly project: WorkspaceId | undefined;
	/** The main or the thread, none for a place whose main isn't made yet. */
	readonly session: Session | undefined;
	readonly name: string;
	readonly href: string;
	readonly current: boolean;
	readonly filtered: boolean;
	readonly fold: { readonly open: boolean; readonly toggle: () => void } | undefined;
	readonly end: ReactNode;
};

/** What the person looks for: words, and one status or the old threads. */
export type Filter = { readonly query: string; readonly show: Status | "older" | undefined };

export const NO_FILTER: Filter = { query: "", show: undefined };

export type ThreadListProps = Pick<SessionsHold, "sessions" | "projects" | "mains" | "pi" | "more"> & {
	readonly filter: Filter;
	readonly onFilter: Dispatch<SetStateAction<Filter>>;
	/** The chat on the page now. */
	readonly current: string | undefined;
	/** The icon buttons above the search box, beside the list’s own buttons. */
	readonly actions: readonly {
		readonly label: string;
		readonly icon: ComponentType;
		readonly run: () => void;
	}[];
	/** Stands after the icon buttons, in the top right corner. */
	readonly corner?: ReactNode;
	/** Draws a line's arrow, name, `end` and menu in place of the list's own. */
	readonly lineView?: (line: Line) => ReactNode;
	/** What stands below the threads of an open place (`session` is its main), and below a thread. */
	readonly below?: (args: {
		readonly place: WorkspaceId | undefined;
		readonly session: Session | undefined;
		readonly depth: number;
	}) => ReactNode;
	readonly hrefOf: (args: { readonly workspace: WorkspaceId }) => string;
	/** A chat was pressed. Its link opens it by itself. */
	readonly onPick?: () => void;
	/** The main of a place that has none yet was pressed. */
	readonly onMake: (args: { readonly place: WorkspaceId }) => void;
	readonly onRead: (args: { readonly session: Session }) => void;
	/** Stops a thread and every thread below it. */
	readonly onStop: (args: { readonly session: Session }) => void;
};

export function ThreadList({
	sessions,
	projects,
	mains,
	pi,
	more,
	filter,
	onFilter,
	current,
	actions,
	corner,
	lineView,
	below,
	hrefOf,
	onPick,
	onMake,
	onRead,
	onStop,
}: ThreadListProps) {
	const { t } = useMessages(messages);
	const { query } = filter;
	const box = useRef<HTMLInputElement>(null);
	const [folded, setFolded] = usePageSlot(Folded);
	const [whole, setWhole] = useState<readonly WorkspaceId[]>([]);
	// The projects' order while the pointer is over them, so none moves away from a press.
	const [held, setHeld] = useState<readonly WorkspaceId[]>();
	const ordered = byRecentWork({ projects, sessions, held });

	// What shows: the recent chats, or those the words and the filter button leave.
	const searching = query.trim() !== "";
	const names = new Map<string, string>(projects.map(({ place, name }) => [place, name]));
	const pathOf = ({ row }: Session) => [names.get(row.parent), row.name].filter(Boolean).join("/");
	const isOlder = ({ row, chat, status }: Session) =>
		status === "idle" && chat?.role !== "main" && row.row !== current && row.touchedAt < Date.now() - RECENT;
	const recent = sessions.filter((session) => !isOlder(session));
	const older = sessions.length - recent.length;
	// The filters with a chat to show. Old threads may still be on the server.
	const filters = (["older", ...STATUSES] as const)
		.map((each) => ({
			each,
			count: each === "older" ? older : recent.filter(({ status }) => status === each).length,
		}))
		.filter(({ each, count }) => count > 0 || (each === "older" && more !== undefined));
	// The last chat of the filter went, as a done one does once read: back to all of them.
	const show = filters.find(({ each }) => each === filter.show)?.each;
	const isOver = filter.show !== show;
	useEffect(() => {
		if (isOver) {
			onFilter((now) => (now.show === filter.show ? { ...now, show: undefined } : now));
		}
	}, [isOver, filter.show, onFilter]);
	const filtered = searching || show !== undefined;
	const kept = sessions.filter((session) =>
		show === undefined
			? searching || !isOlder(session)
			: show === "older"
				? isOlder(session)
				: session.status === show && !isOlder(session),
	);
	const isFound = matcherOf({ query, texts: [...kept.map(pathOf), ...(show === undefined ? names.values() : [])] });
	const listed = kept.filter((session) => isFound(pathOf(session)));

	// Old threads come a page at a time: a search, and the list of them, load the rest.
	const deep = searching || show === "older";
	useEffect(() => {
		if (deep) {
			more?.();
		}
	}, [deep, more]);

	function clear() {
		onFilter((now) => ({ ...now, query: "" }));
		box.current?.focus();
	}

	/** The arrows walk the box and the lines. Enter in the box opens the first chat. */
	function walk(event: KeyboardEvent<HTMLElement>) {
		const lines = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-continuo-line]")];
		const at = lines.findIndex((line) => line.contains(event.target as Node));
		if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			event.preventDefault();
			lines[at + (event.key === "ArrowDown" ? 1 : -1)]
				?.querySelector<HTMLElement>("a, input, [data-continuo-all], [data-continuo-things]")
				?.focus();
		} else if (event.key === "Enter" && event.target instanceof HTMLInputElement && !event.nativeEvent.isComposing) {
			event.currentTarget.querySelector<HTMLElement>("[data-continuo-chat]:not([data-continuo-heading]) a")?.click();
		}
	}

	/** A line: what `lineView` draws, or its like without a menu, then the chat's marks and buttons beside it. */
	function lineOf({
		place,
		status,
		depth,
		heading,
		...line
	}: Omit<Line, "href" | "current" | "project" | "filtered"> & {
		/** The place whose line it is, none for a thread's. */
		readonly place?: WorkspaceId;
		readonly status: Status | undefined;
		readonly depth: number;
		/** The person filters, and what they look for is below it. */
		readonly heading?: boolean;
	}) {
		const { session, name, fold, end } = line;
		const workspace = session?.row.row ?? place;
		if (workspace === undefined) {
			return null;
		}
		const isCurrent = workspace === current;
		const project = place === pi ? undefined : place;
		const href = hrefOf({ workspace });
		return (
			<div
				className={styles.line}
				data-continuo-chat={status ?? ""}
				data-continuo-group={place}
				data-continuo-heading={heading ? "" : undefined}
				data-continuo-line=""
				data-current={isCurrent ? "" : undefined}
				onClickCapture={(event) => {
					// A menu's links are not in the line, though React says they are.
					const link = (event.target as Element).closest("a");
					if (link === null || !event.currentTarget.contains(link)) {
						return;
					}
					if (session === undefined && place !== undefined) {
						event.preventDefault();
						onMake({ place });
					} else {
						onPick?.();
					}
				}}
				style={{ paddingInlineStart: `${0.5 + depth * 0.75}rem` }}
			>
				{lineView?.({ ...line, project, href, current: isCurrent, filtered }) ?? (
					<>
						{fold === undefined ? null : (
							<button
								aria-expanded={fold.open}
								aria-label={t("fold", name)}
								className={`${styles.act} ${styles.fold}`}
								data-continuo-fold=""
								onClick={fold.toggle}
								type="button"
							>
								<ChevronRightIcon />
							</button>
						)}
						<a aria-current={isCurrent ? "page" : undefined} className={styles.chat} href={href}>
							<span className={styles.name} data-continuo-project={project}>
								{name}
							</span>
							<span className={styles.quiet}>{end}</span>
						</a>
					</>
				)}
				{status === "working" && session?.chat?.role === "thread" ? (
					<button
						aria-label={t("stop", name)}
						className={styles.act}
						data-continuo-stop=""
						onClick={() => onStop({ session })}
						title={t("stop", name)}
						type="button"
					>
						<StopCircleIcon />
					</button>
				) : null}
				{status === "done" && session?.status === "done" ? (
					<button
						aria-label={t("read")}
						className={`${styles.act} ${styles.read}`}
						data-continuo-read=""
						onClick={() => onRead({ session })}
						title={t("read")}
						type="button"
					>
						<Mark status={status} />
						<CheckIcon />
					</button>
				) : status === undefined ? null : (
					<Mark status={status} />
				)}
			</div>
		);
	}

	const places = pi === undefined ? [] : [{ place: pi, name: t("main") }, ...ordered];
	const groups = groupsOf({ sessions: listed, places, byActivity: !filtered }).flatMap(({ place, name, rows }) => {
		const main = sessions.find(({ row }) => row.row === mains.get(place));
		const found = !filtered || (main === undefined ? show === undefined && isFound(name) : listed.includes(main));
		if (!found && rows.length === 0) {
			return [];
		}
		// While the person filters, every place is open and whole, so nothing they look for hides.
		const open = filtered || !folded.includes(place);
		const all = filtered || whole.includes(place);
		const shown = !open ? [] : all ? rows : rows.slice(0, FEW);
		const hidden = rows.slice(shown.length).map(({ session }) => session);
		const rest = urgentOf({ sessions: hidden });
		const inMain = main === undefined ? [] : [main];
		return (
			<li key={place}>
				{lineOf({
					place,
					session: main,
					name,
					status: open ? main?.status : (urgentOf({ sessions: [...inMain, ...hidden] }) ?? main?.status),
					depth: 0,
					heading: !found,
					fold: {
						open,
						toggle: () => setFolded(open ? [...folded, place] : folded.filter((each) => each !== place)),
					},
					end: rows.length === 0 ? null : rows.length,
				})}
				{shown.length === 0 ? null : (
					<ul className={styles.lines}>
						{shown.map(({ session, depth }) => (
							<li key={session.row.row}>
								{lineOf({
									session,
									name: session.row.name,
									status: session.status,
									depth: depth + 3,
									fold: undefined,
									end: session.status === "working" ? null : <TimeAgo at={session.row.touchedAt} />,
								})}
								{filtered ? null : below?.({ place: undefined, session, depth: depth + 4 })}
							</li>
						))}
					</ul>
				)}
				{!open || filtered || rows.length <= FEW ? null : (
					<div className={styles.line} data-continuo-line="" style={{ paddingInlineStart: "2.75rem" }}>
						<button
							className={styles.chat}
							data-continuo-all={place}
							onClick={() => setWhole(all ? whole.filter((each) => each !== place) : [...whole, place])}
							type="button"
						>
							<span className={styles.quiet}>{all ? t("showLess") : t("showAll", rows.length)}</span>
						</button>
						{rest === undefined ? null : <Mark status={rest} />}
					</div>
				)}
				{!open || filtered ? null : below?.({ place, session: main, depth: 3 })}
			</li>
		);
	});

	return (
		// biome-ignore lint/a11y/noStaticElementInteractions: it only moves the focus between the controls in it.
		<div className={styles.root} data-continuo-threads="" onKeyDown={walk}>
			<div className={styles.actions}>
				{actions.map(({ label, icon: Icon, run }) => (
					<IconButton
						aria-label={label}
						density="compact"
						hierarchy="tertiary"
						key={label}
						onClick={run}
						title={label}
					>
						<Icon />
					</IconButton>
				))}
				{show === "done" && listed.length > 1 ? (
					<IconButton
						aria-label={t("readAll", listed.length)}
						data-continuo-read-all=""
						data-end=""
						density="compact"
						hierarchy="tertiary"
						onClick={() => {
							for (const session of listed) {
								onRead({ session });
							}
						}}
						title={t("readAll", listed.length)}
					>
						<TaskAltIcon />
					</IconButton>
				) : null}
				{corner}
			</div>
			<div data-continuo-line="">
				<Search
					aria-label={t("search")}
					endAdornment={
						query === "" ? undefined : (
							<IconButton
								aria-label={t("clearSearch")}
								data-continuo-clear=""
								density="compact"
								hierarchy="tertiary"
								onClick={clear}
								title={t("clearSearch")}
							>
								<CloseIcon />
							</IconButton>
						)
					}
					onChange={(event) => {
						const query = event.target.value;
						onFilter((now) => ({ ...now, query }));
					}}
					onKeyDown={(event) => {
						// Escape clears first. In a popup, the next one closes it.
						if (event.key === "Escape" && query !== "" && !event.nativeEvent.isComposing) {
							event.preventDefault();
							event.stopPropagation();
							clear();
						}
					}}
					placeholder={t("search")}
					ref={box}
					rootClassName={styles.search}
					value={query}
				/>
			</div>
			<div className={styles.filters}>
				{filters.map(({ each, count }) => (
					<button
						aria-label={`${t(each)}, ${count}`}
						aria-pressed={show === each}
						className={styles.filter}
						data-continuo-filter={each}
						key={each}
						onClick={() => onFilter((now) => ({ ...now, show: now.show === each ? undefined : each }))}
						title={show === each ? t("clear") : t("only", t(each))}
						type="button"
					>
						{count}
						{each === "older" && more !== undefined ? "+" : ""}
						{each === "older" ? <ArchiveIcon /> : <Mark status={each} />}
					</button>
				))}
			</div>
			{pi !== undefined && groups.length === 0 ? <p className={styles.none}>{t("none")}</p> : null}
			<ul
				className={`${styles.lines} ${styles.groups}`}
				onPointerEnter={() => setHeld(ordered.map(({ place }) => place))}
				onPointerLeave={() => setHeld(undefined)}
			>
				{groups}
			</ul>
		</div>
	);
}

function urgentOf({ sessions }: { readonly sessions: readonly Session[] }): Status | undefined {
	return URGENT.find((each) => sessions.some(({ status }) => status === each));
}

/** A chat's status, on its line and filter button: the chat’s working spinner, “needs you”, or a single dot. */
function Mark({ status }: { readonly status: Status }) {
	const { t } = useMessages(messages);
	return status === "needs" ? (
		<span className={styles.needs}>{t("needs")}</span>
	) : (
		<span aria-label={t(status)} className={styles.mark} role="img" title={t(status)}>
			{status === "working" ? <WorkingMark working /> : <span className={styles.dot} data-status={status} />}
		</span>
	);
}
