import assert from "node:assert/strict";
import { it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { Session } from "../../core/contract.web.ts";
import { byRecentWork, groupsOf } from "../groups.ts";

it("sorts threads by status, then the newest first", () => {
	const place = ids.workspace("web");
	const sessions = (["idle", "done", "failed", "needs", "working", "done"] as const).map(
		(status, touchedAt) => ({ status, row: { row: status, parent: place, touchedAt } }) as unknown as Session,
	);
	const [group] = groupsOf({ sessions, places: [{ place, name: "web" }], byActivity: true });
	assert.deepEqual(
		group!.rows.map(({ session }) => `${session.status} ${session.row.touchedAt}`),
		["working 4", "needs 3", "failed 2", "done 5", "done 1", "idle 0"],
	);
});

it("sorts projects by their newest chat, and keeps a held order", () => {
	const [api, docs, web] = [ids.workspace("api"), ids.workspace("docs"), ids.workspace("web")];
	const projects = [api, docs, web].map((place) => ({ place }));
	const sessions = [
		{ row: { parent: web, touchedAt: 3 } },
		{ row: { parent: api, touchedAt: 2 } },
		{ row: { parent: web, touchedAt: 1 } },
	] as unknown as Session[];
	const order = (held?: (typeof api)[]) => byRecentWork({ projects, sessions, held }).map(({ place }) => place);
	assert.deepEqual(order(), [web, api, docs]);
	assert.deepEqual(order([docs, api]), [docs, api, web]);
});
