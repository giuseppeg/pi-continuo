// The list in the sidebar, in the stock sections' place. A line there is Pi Roam's own row, so it keeps its ⋯ menu, its
// right click and what they open: share, settings, rename, archive. Collapsed, the sidebar has the list's buttons.

import { IconButton, Menu } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ChevronRightIcon,
	DockToRightIcon,
	KeyboardArrowDownIcon,
	ReplyIcon,
	SearchIcon,
	useMessages,
	usePageSlot,
} from "@earendil-works/pi-roam/v1/web";
import { type RailModel, type RailRow, RailRowView } from "@earendil-works/pi-roam/v1/web/coding";
import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { type Session, useSessions } from "../core/contract.web.ts";
import { messages } from "./messages.ts";
import { Mode } from "./mode.ts";
import { ThreadsPopup } from "./popup.tsx";
import styles from "./sidebar.module.css";
import { Things, useLevelThings } from "./things.tsx";
import { type Line, NO_FILTER, type ThreadListProps } from "./thread-list.tsx";
import { Threads, useThreadActions } from "./threads.tsx";

type SectionProps = { readonly root: WorkspaceId; readonly model: RailModel };

/** Pi Roam's own button that collapses and expands the sidebar, in its foot. */
const STOCK_TOGGLE = "[data-coding-rail-collapse]";

export function Section(props: SectionProps) {
	const [mode] = usePageSlot(Mode);
	return mode === "stock" ? null : <Ours {...props} />;
}

/**
 * The list, and its buttons at the top of the collapsed sidebar. No plugin may draw there, so its place is found by Pi
 * Roam's mark, and the styles hide Pi Roam's own buttons only beside ours.
 */
function Ours(props: SectionProps) {
	const mark = useRef<HTMLSpanElement>(null);
	const [sidebar, setSidebar] = useState<Element | null>(null);
	const [top, setTop] = useState<Element | null>(null);
	const [filter, onFilter] = useState(NO_FILTER);
	useEffect(() => {
		// None in a phone's drawer, which never collapses.
		const sidebar = mark.current!.closest("[data-coding-sidebar]");
		if (sidebar === null) {
			return;
		}
		const look = () => {
			setSidebar(sidebar.querySelector(STOCK_TOGGLE) && sidebar);
			setTop(sidebar.querySelector("[data-coding-compact-top]"));
		};
		look();
		const changes = new MutationObserver(look);
		changes.observe(sidebar, { attributeFilter: ["data-collapsed"], childList: true });
		return () => changes.disconnect();
	}, []);
	return (
		<>
			<span hidden ref={mark} />
			{top !== null &&
				createPortal(
					<Collapsed
						onNeeds={
							sidebar === null
								? undefined
								: () => {
										onFilter({ query: "", show: "needs" });
										toggle({ sidebar });
									}
						}
						toggle={sidebar && <Toggle collapsed sidebar={sidebar} />}
					/>,
					top,
				)}
			<List
				{...props}
				corner={sidebar !== null && top === null && <Toggle sidebar={sidebar} />}
				filter={filter}
				onFilter={onFilter}
			/>
		</>
	);
}

/** Presses Pi Roam's own button, as it keeps the state to itself. The focus moves to our button in the other form. */
function toggle({ sidebar }: { sidebar: Element }) {
	sidebar.querySelector<HTMLElement>(STOCK_TOGGLE)?.click();
	requestAnimationFrame(() => sidebar.querySelector<HTMLElement>("[data-continuo-toggle]")?.focus());
}

/** Collapses or expands the sidebar, from its top. */
function Toggle({ sidebar, collapsed = false }: { sidebar: Element; collapsed?: boolean }) {
	const { t } = useMessages(messages);
	const label = t(collapsed ? "expand" : "collapse");
	return (
		<IconButton
			aria-expanded={!collapsed}
			aria-label={label}
			data-continuo-toggle=""
			data-end=""
			density="compact"
			hierarchy="tertiary"
			onClick={() => toggle({ sidebar })}
			title={label}
		>
			<DockToRightIcon />
		</IconButton>
	);
}

/**
 * The ⎇ switches to any main, and has the color the look plugin gives the open chat's project. No "mark all read" here: what it marks doesn't show. What needs the person does, and opens in the list.
 */
function Collapsed({ toggle, onNeeds }: { toggle: ReactNode; onNeeds: (() => void) | undefined }) {
	const { t } = useMessages(messages);
	const all = useSessions();
	const { actions, project, openMain } = useThreadActions({ all });
	const needs = all.sessions.filter(({ status }) => status === "needs").length;
	const shown = [
		...actions,
		...(needs === 0 || onNeeds === undefined ? [] : [{ label: t("needsYou", needs), icon: ReplyIcon, run: onNeeds }]),
	];
	return (
		<div className={styles.collapsed} data-continuo-collapsed="">
			{toggle}
			{all.pi === undefined ? null : (
				<Menu.Root>
					<Menu.Trigger
						render={
							<IconButton
								aria-label={t("switchMain")}
								data-continuo-switch=""
								density="compact"
								hierarchy="tertiary"
								title={t("switchMain")}
							/>
						}
					>
						<span aria-hidden className={styles.branch} data-continuo-project={project?.place}>
							⎇
						</span>
					</Menu.Trigger>
					<Menu.Portal>
						<Menu.Positioner align="start" side="inline-end">
							<Menu.Popup>
								{[{ place: all.pi, name: t("main") }, ...all.projects].map(({ place, name }) => (
									<Menu.Item key={place} onClick={() => void openMain({ place })}>
										<span data-continuo-project={place === all.pi ? undefined : place}>{name}</span>
									</Menu.Item>
								))}
							</Menu.Popup>
						</Menu.Positioner>
					</Menu.Portal>
				</Menu.Root>
			)}
			{shown.map(({ label, icon: Icon, run }) => (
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
			<ThreadsPopup icon={SearchIcon} side="inline-end" />
		</div>
	);
}

/** A project's line has the project's menu, any other its chat's. The things of both stand below. */
function List({ root, model, ...list }: SectionProps & Pick<ThreadListProps, "corner" | "filter" | "onFilter">) {
	const { t } = useMessages(messages);
	const level = model.source.useLevel(root, model.rootPath);
	const places = level.kind === "ready" ? model.level(level.value).places : [];
	return (
		<Threads
			{...list}
			below={({ place, session, depth }) => {
				if (model.thingsShown === "none") {
					return null;
				}
				if (place === undefined) {
					return session && <ThreadThings depth={depth} model={model} session={session} />;
				}
				const path = place === root ? model.rootPath : places.find(({ workspace }) => workspace === place)?.path;
				return (
					<div className={styles.thingSection}>
						<div className={styles.thingLabel}>{t("things")}</div>
						{session && <SessionThings depth={depth} inMain model={model} session={session} />}
						{path && <Things depth={depth} model={model} of="place" path={path} />}
					</div>
				);
			}}
			lineView={(line) => {
				const row =
					line.project !== undefined
						? places.find(({ workspace }) => workspace === line.project)
						: line.session && railRowOf({ session: line.session, name: line.name });
				if (row === undefined) {
					return undefined;
				}
				return !line.filtered && line.fold === undefined && model.thingsShown !== "none" ? (
					<ThreadRow line={line} model={model} row={row} />
				) : (
					<Row line={line} model={model} row={row} />
				);
			}}
		/>
	);
}

/** A thread's things, once its arrow opened them. */
function ThreadThings(props: { readonly model: RailModel; readonly session: Session; readonly depth: number }) {
	const opening = props.model.state.useOpening(props.session.row.row);
	return opening === "folded" ? null : <SessionThings {...props} />;
}

function SessionThings({
	session: {
		row: { parent, row },
	},
	...props
}: {
	readonly model: RailModel;
	readonly session: Session;
	readonly depth: number;
	readonly inMain?: boolean;
}) {
	const path = useMemo(() => [parent, row], [parent, row]);
	return <Things {...props} of="session" path={path} />;
}

/** A session's row, as Pi Roam makes one for a session it lists outside its place. */
function railRowOf({ session: { row }, name }: { session: Session; name: string }): RailRow {
	const { touchedAt, attention, summary, marks } = row;
	return {
		kind: "workspace",
		workspace: row.row,
		workspaceKind: row.kind,
		name,
		path: [row.parent, row.row],
		presence: { kind: "present", touchedAt, attention, summary, marks },
		access: undefined,
	};
}

/** Give a thread an arrow only when there is something the current mode can show under it. */
function ThreadRow({ line, model, row }: { readonly line: Line; readonly model: RailModel; readonly row: RailRow }) {
	const parent = row.path.at(-2)!;
	const path = useMemo(() => [parent, row.workspace], [parent, row.workspace]);
	const things = useLevelThings({ model, path, of: "session" });
	const opens =
		things.kind === "ready" &&
		(things.content.length > 0 ||
			(model.thingsShown === "all" && things.here.length + things.aboveCount + things.hidden.length > 0));
	return <Row line={line} model={model} opens={opens} row={row} />;
}

/** What a line says at its end. */
const End = createContext<ReactNode>(null);

function LineEnd() {
	return useContext(End);
}

function Row({
	row,
	model,
	opens = false,
	line: { href, current, fold, end },
}: {
	readonly row: RailRow;
	readonly model: RailModel;
	readonly line: Line;
	readonly opens?: boolean;
}) {
	const open = fold?.open;
	const toggle = fold?.toggle;
	const ours = useMemo(
		(): RailModel => ({
			...model,
			look: () => ({
				lead: open !== undefined ? "fold" : opens ? "disclosure" : "none",
				icon: { kind: "kind", component: open ? KeyboardArrowDownIcon : ChevronRightIcon },
				line: LineEnd,
				mark: undefined,
			}),
			linkOf: () => href,
			state: {
				useOpening: open === undefined ? model.state.useOpening : () => (open ? "person" : "folded"),
				useSelected: () => current,
			},
			toggle: toggle ?? model.toggle,
		}),
		[model, open, toggle, opens, href, current],
	);
	return (
		<div className={styles.row} data-opens={opens ? "" : undefined}>
			<End value={end}>
				<RailRowView model={ours} row={row} />
			</End>
		</div>
	);
}
