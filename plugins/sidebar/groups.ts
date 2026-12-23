import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { Session } from "../core/contract.web.ts";

/** A place with its threads. */
export type Group = {
	readonly place: WorkspaceId;
	readonly name: string;
	/** When not sorted by activity, a child sits one step below the thread that started it. */
	readonly rows: readonly { readonly session: Session; readonly depth: number }[];
};

/** The order of a place's threads, before the newest first: at work, then what waits for the person, then the rest. */
const ORDER: readonly Session["status"][] = ["working", "needs", "failed", "done", "idle"];

/** Threads by place. The first place also has the threads outside any of the others. */
export function groupsOf({
	sessions,
	places,
	byActivity = false,
}: {
	sessions: readonly Session[];
	byActivity?: boolean;
	places: readonly { readonly place: WorkspaceId; readonly name: string }[];
}): Group[] {
	const threads = sessions.filter(({ chat }) => chat?.role !== "main");
	const known = new Set<string>(places.map(({ place }) => place));
	return places.map(({ place, name }, at) => {
		const all = threads.filter(({ row }) => row.parent === place || (at === 0 && !known.has(row.parent)));
		if (byActivity) {
			all.sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status) || b.row.touchedAt - a.row.touchedAt);
			return { place, name, rows: all.map((session) => ({ session, depth: 0 })) };
		}
		function under({ parent, depth }: { parent: string; depth: number }): Group["rows"] {
			return all
				.filter(({ chat }) => chat?.parent === parent)
				.flatMap((session) => [{ session, depth }, ...under({ parent: session.row.row, depth: depth + 1 })]);
		}
		const rows = all
			.filter(({ chat }) => !all.some(({ row }) => row.row === chat?.parent))
			.flatMap((session) => [{ session, depth: 0 }, ...under({ parent: session.row.row, depth: 1 })]);
		return { place, name, rows };
	});
}
