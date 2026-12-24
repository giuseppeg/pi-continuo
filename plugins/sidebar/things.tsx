// Pi Roam's things in the list: documents, boards, widgets and the like, below the place or the chat they are in. The
// button with the layers, in the sidebar's foot, says which: none, the ones with a view of their own, or all of them.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	KeyboardArrowDownIcon,
	SettingsIcon,
	SubdirectoryArrowRightIcon,
	useManagedThings,
	useMessages,
	usePageSlot,
	VisibilityOffIcon,
} from "@earendil-works/pi-roam/v1/web";
import { type LevelThings, type RailModel, type RailRow, RailRowView } from "@earendil-works/pi-roam/v1/web/coding";
import type { ComponentType, ReactNode } from "react";
import { messages } from "./messages.ts";
import { OpenThings } from "./mode.ts";
import styles from "./sidebar.module.css";
import list from "./thread-list.module.css";

/** Only what is in the chat itself, as every thread shown asks, and what it inherits is long. */
const HERE = { from: "here" } as const;

/** Read the rail's listing the same way for a thread's arrow and for its rows. */
export function useLevelThings({
	model,
	path,
	of,
}: {
	readonly model: RailModel;
	readonly path: readonly WorkspaceId[];
	readonly of: "place" | "session";
}): LevelThings {
	const id = path.at(-1)!;
	const listed = useManagedThings(id, of === "session" ? HERE : undefined);
	const grouping = model.source.useGrouping();
	return of === "place" ? model.things(id, path, listed, grouping) : model.sessionThings(id, path, listed, grouping);
}

/** The things of a place, or of a chat. What a place inherits, and what is disabled there, is folded at the end. */
export function Things({
	model,
	path,
	of,
	depth,
	inMain = false,
}: {
	readonly model: RailModel;
	/** Pi down to it, the same array on every render: the model keeps its answer by it. */
	readonly path: readonly WorkspaceId[];
	readonly of: "place" | "session";
	readonly depth: number;
	/** The main chat's things show with the place, so fold its configuration too. */
	readonly inMain?: boolean;
}) {
	const { t } = useMessages(messages);
	const id = path.at(-1)!;
	const things = useLevelThings({ model, path, of });
	if (things.kind !== "ready") {
		return things.kind === "failed" ? <ErrorLine text={things.error} /> : null;
	}
	const { content, here, above, aboveCount, hidden } = things;
	const all = model.thingsShown === "all";
	const otherCount = all ? here.reduce((count, group) => count + group.rows.length, aboveCount + hidden.length) : 0;
	if (content.length + otherCount === 0) {
		return null;
	}
	// Settings don't drown out threads or content. A thread's own fold already makes that separation.
	const foldOther = of === "place" || inMain;
	const otherDepth = depth + (foldOther ? 1 : 0);
	const other =
		otherCount === 0 ? null : (
			<>
				<Groups depth={otherDepth} groups={here} id={id} model={model} />
				{aboveCount > 0 ? (
					<Fold
						count={aboveCount}
						depth={otherDepth}
						Icon={SubdirectoryArrowRightIcon}
						id={`${id}:inherited`}
						title={t("inherited")}
					>
						<Groups depth={otherDepth + 1} groups={above} id={`${id}:inherited`} model={model} />
					</Fold>
				) : null}
				{hidden.length > 0 ? (
					<Fold
						count={hidden.length}
						depth={otherDepth}
						Icon={VisibilityOffIcon}
						id={`${id}:disabled`}
						title={t("disabled")}
					>
						<Rows depth={otherDepth + 1} model={model} rows={hidden} />
					</Fold>
				) : null}
			</>
		);
	return (
		<ul className={list.lines}>
			<Rows depth={depth} model={model} rows={content} />
			{other !== null && foldOther ? (
				<Fold
					count={otherCount}
					depth={depth}
					Icon={SettingsIcon}
					id={`${id}:other`}
					title={t(inMain ? "mainSettings" : "settings")}
				>
					{other}
				</Fold>
			) : (
				other
			)}
		</ul>
	);
}

/** Things by kind. The only one of its kind is a line of its own. */
function Groups({
	groups,
	id,
	model,
	depth,
}: {
	readonly groups: Extract<LevelThings, { readonly kind: "ready" }>["here"];
	readonly id: string;
	readonly model: RailModel;
	readonly depth: number;
}) {
	return groups.map(({ group: { key, title, icon }, rows }) =>
		rows.length === 1 ? (
			<Rows depth={depth} key={key} model={model} rows={rows} />
		) : (
			<Fold count={rows.length} depth={depth} Icon={icon} id={`${id}:${key}`} key={key} title={title}>
				<Rows depth={depth + 1} model={model} rows={rows} />
			</Fold>
		),
	);
}

/** A line that opens those below it, and stays that way on this device. */
function Fold({
	id,
	title,
	Icon,
	count,
	depth,
	children,
}: {
	readonly id: string;
	readonly title: string;
	readonly Icon: ComponentType;
	readonly count: number;
	readonly depth: number;
	readonly children: ReactNode;
}) {
	const [open, setOpen] = usePageSlot(OpenThings, id);
	return (
		<li>
			<Line depth={depth}>
				<button
					aria-expanded={open}
					className={`${list.chat} ${styles.things}`}
					data-continuo-things={id}
					onClick={() => setOpen(!open)}
					type="button"
				>
					<Icon />
					<span className={list.name}>{title}</span>
					<span className={list.quiet}>{count}</span>
					<KeyboardArrowDownIcon />
				</button>
			</Line>
			{open ? <ul className={list.lines}>{children}</ul> : null}
		</li>
	);
}

/** Each thing is Pi Roam's own row, so it opens, drags and has its ⋯ menu as there. */
function Rows({
	rows,
	model,
	depth,
}: {
	readonly rows: Extract<LevelThings, { readonly kind: "ready" }>["content"];
	readonly model: RailModel;
	readonly depth: number;
}) {
	return rows.map((row) => <Row depth={depth} key={row.thing} model={model} row={row} />);
}

function Row({ row, model, depth }: { readonly row: RailRow; readonly model: RailModel; readonly depth: number }) {
	const current = model.state.useSelected(row);
	return (
		<li>
			<Line current={current} depth={depth}>
				<div className={styles.row}>
					<RailRowView model={model} row={row} />
				</div>
			</Line>
		</li>
	);
}

function Line({
	depth,
	current = false,
	children,
}: {
	readonly depth: number;
	readonly current?: boolean;
	readonly children: ReactNode;
}) {
	return (
		<div
			className={list.line}
			data-continuo-line=""
			data-current={current ? "" : undefined}
			style={{ paddingInlineStart: `${0.5 + depth * 0.75}rem` }}
		>
			{children}
		</div>
	);
}
