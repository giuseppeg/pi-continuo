import type { Session } from "../core/contract.web.ts";

export type Sound = "needs" | "error" | "done";

/**
 * continuo's notes, one after the other, each a pitch that glides from `from` to `to` hertz and fades out over
 * `seconds`: needs two bright notes going up, error one low note going down, done one soft short note.
 */
export const SOUNDS: Record<Sound, { from: number; to: number; seconds: number; volume: number }[]> = {
	needs: [
		{ from: 1047, to: 1047, seconds: 0.13, volume: 0.3 },
		{ from: 1568, to: 1568, seconds: 0.13, volume: 0.3 },
	],
	error: [{ from: 392, to: 294, seconds: 0.35, volume: 0.3 }],
	done: [{ from: 1319, to: 1319, seconds: 0.2, volume: 0.12 }],
};

/** The sound of what changed between two looks at the sessions, the most important when several did. */
export function soundOf({ was, now }: { was: readonly Session[]; now: readonly Session[] }): Sound | undefined {
	const before = new Map(was.map(({ row, status }) => [row.row, status]));
	const sounds = now.flatMap(({ row, chat, status }): Sound[] => {
		const last = before.get(row.row);
		if (last === undefined || last === status) {
			return [];
		}
		if (status === "needs") {
			return ["needs"];
		}
		if (status === "failed") {
			return ["error"];
		}
		// A thread that wakes who asked isn't news for the person.
		const followed = chat?.role === "thread" && chat.wakes;
		return last === "working" && status !== "working" && !followed ? ["done"] : [];
	});
	return (["needs", "error", "done"] as const).find((sound) => sounds.includes(sound));
}
