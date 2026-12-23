import type { Policy } from "./contract.ts";
import type { Chat } from "./store.ts";

/** The chats above one, its parent first. */
export function above({ chat, chats }: { chat: Chat; chats: readonly Chat[] }): Chat[] {
	const parent = chats.find(({ session }) => session === chat.parent);
	return parent === undefined ? [] : [parent, ...above({ chat: parent, chats })];
}

/** The chats below one, at any depth. */
export function below({ chat, chats }: { chat: Chat; chats: readonly Chat[] }): Chat[] {
	return chats
		.filter(({ parent }) => parent === chat.session)
		.flatMap((child) => [child, ...below({ chat: child, chats })]);
}

/**
 * Why `from` may not do `action` to `target`, or undefined when it may. The one place that decides. A person's own
 * policy will be a fourth of these three.
 *
 * True under every policy: nobody messages or stops itself, and only a main, or a thread above it, stops a thread.
 */
export function refusal({
	policy,
	action,
	from,
	target,
	chats,
	pi,
}: {
	policy: Policy;
	action: "message" | "stop";
	from: Chat;
	target: Chat;
	chats: readonly Chat[];
	/** Pi's own workspace, where the global main lives. */
	pi: string;
}): string | undefined {
	if (target.session === from.session) {
		return "that is you";
	}
	const mine = below({ chat: from, chats }).some(({ session }) => session === target.session);
	// The global main reaches every thread, a project's main every thread of its project.
	const mains = from.role === "main" && target.role === "thread" && (from.place === pi || from.place === target.place);
	if (mine || mains) {
		return undefined;
	}
	if (action === "stop") {
		return "you stop only threads below you";
	}
	if (target.session === from.parent || policy === "open") {
		return undefined;
	}
	if (policy === "project" && from.place !== pi && target.place === from.place) {
		return undefined;
	}
	return policy === "project"
		? "you message only your parent, your own threads and the threads of your project"
		: "you message only your parent and your own threads";
}
