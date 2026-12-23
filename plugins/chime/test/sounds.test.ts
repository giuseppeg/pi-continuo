import assert from "node:assert/strict";
import { it } from "node:test";
import type { Session, Status } from "../../core/contract.web.ts";
import { soundOf } from "../sounds.ts";

function session(id: string, status: Status, chat?: { role: "main" | "thread"; wakes: boolean }): Session {
	return { row: { row: id }, chat, status } as unknown as Session;
}

it("plays what changed, the most important first", () => {
	const main = { role: "main", wakes: false } as const;
	const quiet = { role: "thread", wakes: false } as const;
	const followed = { role: "thread", wakes: true } as const;
	const was = [session("main", "working", main), session("a", "working", quiet), session("b", "working", followed)];
	assert.equal(soundOf({ was, now: was }), undefined);
	assert.equal(soundOf({ was, now: [was[0]!, session("a", "done", quiet), was[2]!] }), "done");
	assert.equal(
		soundOf({ was, now: [was[0]!, was[1]!, session("b", "done", followed)] }),
		undefined,
		"main goes on with it",
	);
	assert.equal(soundOf({ was, now: [session("main", "idle", main), session("a", "failed", quiet)] }), "error");
	assert.equal(soundOf({ was, now: [session("main", "needs", main), session("a", "failed", quiet)] }), "needs");
	assert.equal(soundOf({ was: [], now: [session("new", "needs")] }), undefined, "a session first seen is silent");
	assert.equal(soundOf({ was: [session("a", "done", quiet)], now: [session("a", "idle", quiet)] }), undefined, "read");
});
