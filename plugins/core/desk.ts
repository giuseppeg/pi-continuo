// What the server does for a main or a thread: starts threads, sends, stops, settles requests and hands reports over.
// It acts as the server, which Pi Roam doesn't check, so the desk checks itself: the messaging policy, the limits, and
// that the main's owner may do it at the place.
//
// Settling reads state, never events. "Something ended" only means look again, so a crash loses nothing: the server
// looks at every thread with an open request when it starts.

import { createHash } from "node:crypto";
import {
	type Ctx,
	callerKeyOf,
	epochNow,
	type FolderPath,
	forbidden,
	idOf,
	invalid,
	isChordError,
	type PersonId,
	type PiRoamPrincipal,
	reportError,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { type MachineKeep, reachMachine } from "@earendil-works/pi-roam/v1/server/environments";
import { nearestDefaults } from "@earendil-works/pi-roam/v1/server/sessions";
import { AgentKind, SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import type { ModelChooser } from "./contract.server.ts";
import { type Settings, SettingsKind } from "./contract.ts";
import { gistOf } from "./gist.ts";
import { Asked, type Call, type CallAnswer, Look, Reported, Told } from "./own.ts";
import { corePlugin } from "./plugin.ts";
import { above, below, refusal } from "./policy.ts";
import { type Chat, CoreStore, type Request } from "./store.ts";

type Root = Ctx<PiRoamPrincipal>;

/** What the desk reads of the plugin's registries, at each call. */
export type Tools = { readonly models: () => ModelChooser | undefined; readonly keep: () => MachineKeep };

/** One thing at a time per name: this server is the only one that acts, so a turn keeps two calls from racing. */
const turns = new Map<string, Promise<unknown>>();
function inTurn<T>({ of, act }: { of: string; act: () => Promise<T> }, root: Root): Promise<T> {
	const turn = (turns.get(of) ?? Promise.resolve()).then(() => {
		// Who called may have been stopped while it waited.
		root.abortSignal?.throwIfAborted();
		return act();
	});
	turns.set(
		of,
		turn.catch(() => undefined),
	);
	return turn;
}

// ------------------------------------------------------------------------------------------- reading the world

async function settingsNow(root: Root): Promise<Settings> {
	const things = await root.get(Things, {});
	// Empty until the thing is seeded, a moment after a first start.
	const one = await root.get(OneThing, { kind: SettingsKind.name });
	const thing = await until(one.thing, (id) => id !== "", root);
	const held = await root.get(SettingsKind.contract, { workspace: await things.pi({}, root), thing: thing as never });
	return until(held.settings!, () => true, root);
}

/** Whether a person is an Editor at a place now: what starting work there takes. */
export async function mayWork(
	{ person, place }: { person: PersonId; place: WorkspaceId },
	root: Root,
): Promise<boolean> {
	const things = await root.get(Things, {});
	const answer = await things.answerOf(
		{ workspace: place, thing: place, callerKey: callerKeyOf({ kind: "person", person }) },
		root,
	);
	return answer?.ticks.includes("rename") === true;
}

/** Every project right below Pi, with the folder its sessions start in. */
async function projectsOf(root: Root): Promise<{ place: WorkspaceId; name: string; folder: string }[]> {
	const things = await root.get(Things, {});
	const pi = await root.get(Workspace, { workspace: await things.pi({}, root) });
	const { rows } = await until(pi.children, () => true, root);
	return Promise.all(
		rows
			.filter(({ kind }) => kind === Project.name)
			.map(async ({ workspace, name }) => {
				const { location } = await nearestDefaults(workspace, root);
				return { place: workspace, name, folder: location?.kind === "folder" ? location.location.folder : "" };
			}),
	);
}

/** A session's own agent, and its model now. */
async function agentOf({ session }: { session: SessionId }, root: Root) {
	const list = await root.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const { rows } = await until(list.list, ({ rows }) => rows.length > 0, root);
	return root.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, rows[0]!)! });
}

// ----------------------------------------------------------------------------------------------- making chats

/** A person's main at a place, made the first time. A project's main starts in its folder, the global one in the workspace. */
export function openMain(args: { person: PersonId; place: WorkspaceId; tools: Tools }, root: Root): Promise<SessionId> {
	return inTurn({ of: args.person, act: () => mainAt(args, root) }, root);
}

async function mainAt(
	{ person, place, tools }: { person: PersonId; place: WorkspaceId; tools: Tools },
	root: Root,
): Promise<SessionId> {
	if (!(await mayWork({ person, place }, root))) {
		throw forbidden("continuo: a main needs Editor at its place");
	}
	const store = await root.get(CoreStore, {});
	const chats = await store.chatsOf({ owner: person }, root);
	for (const chat of chats.filter((chat) => chat.role === "main" && chat.place === place)) {
		if (await isLive({ session: chat.session }, root)) {
			return chat.session;
		}
	}
	const things = await root.get(Things, {});
	const pi = await things.pi({}, root);
	const { workspace } = await settingsNow(root);
	// A project's main goes by the project's name: "main" is the global one. The sweep keeps it so.
	const name = place === pi ? "main" : ((await nameNow({ workspace: place }, root)) ?? "main");
	const chosen = await tools.models()?.choose({ from: null, parent: null, model: undefined, effort: undefined }, root);
	const session = await makeSession(
		{ person, place, name: "main", folder: place === pi ? workspace : null, model: chosen?.model, isPrivate: true },
		root,
	);
	await store.add(
		{
			session,
			role: "main",
			name,
			place,
			parent: "",
			owner: person,
			instructions: "",
			readOnly: false,
			own: false,
			stopping: false,
			stops: 0,
			madeAt: epochNow(),
		},
		root,
	);
	await chosen?.made?.(session, root);
	return session;
}

/**
 * A session the person started themselves becomes their thread: main knows it, may message it and hears back. Only while
 * they have a main for its place, or the global one, so nobody who doesn't use mains sees a change.
 */
export function join({ session, person }: { session: SessionId; person: PersonId }, root: Root): Promise<void> {
	return inTurn({ of: person, act: () => joined({ session, person }, root) }, root);
}

async function joined({ session, person }: { session: SessionId; person: PersonId }, root: Root): Promise<void> {
	const store = await root.get(CoreStore, {});
	if ((await store.chat({ session }, root)) !== null) {
		return;
	}
	const { parent: place, name: live } = await until(
		(await root.get(Workspace, { workspace: session })).info,
		() => true,
		root,
	);
	const pi = await (await root.get(Things, {})).pi({}, root);
	const chats = await store.chatsOf({ owner: person }, root);
	const mains = chats.filter(({ role }) => role === "main");
	const above = [...mains.filter((main) => main.place === place), ...mains.filter((main) => main.place === pi)];
	const alive = await Promise.all(above.map(({ session }) => isLive({ session }, root)));
	const parent = above.find((_main, at) => alive[at]);
	if (parent === undefined || place === null || !(await mayWork({ person, place }, root))) {
		return;
	}
	const project = (await projectsOf(root)).find((project) => project.place === place);
	const wanted = `${project === undefined ? "" : `${project.name}/`}${handle({ live })}`;
	let name = wanted;
	for (let more = 2; name.split("/").at(-1) === "main" || chats.some((chat) => chat.name === name); more++) {
		name = `${wanted} ${more}`;
	}
	await store.add(
		{
			session,
			role: "thread",
			name,
			place,
			parent: parent.session,
			owner: person,
			instructions: "",
			readOnly: false,
			own: true,
			stopping: false,
			stops: 0,
			madeAt: epochNow(),
		},
		root,
	);
}

/** A session's name as chats use it: the slash is what sets a project apart. */
function handle({ live }: { live: string }): string {
	return live.replaceAll("/", "-");
}

/** A session of ours at a place, for a person. No folder, or not Private: the place's Session defaults say. */
async function makeSession(
	{
		person,
		place,
		name,
		folder,
		model,
		isPrivate,
	}: {
		person: PersonId;
		place: WorkspaceId;
		name: string;
		folder: Settings["workspace"];
		model: ModelChoice | null | undefined;
		isPrivate: boolean;
	},
	root: Root,
): Promise<SessionId> {
	const { workspace } = await makeWorkspace(
		await root.get(Things, {}),
		SessionWorkspace,
		{
			workspace: place,
			name,
			input: {
				...(isPrivate ? { shared: false } : {}),
				...(model === undefined || model === null ? {} : { model }),
				...(folder === null ? {} : { location: { kind: "folder", location: folder } }),
			},
			by: { kind: "person", person },
		},
		root,
	);
	return sessionOf(workspace);
}

/** A session's or a project's name now, `null` for one archived or gone. */
async function nameNow({ workspace }: { workspace: WorkspaceId }, root: Root): Promise<string | null> {
	try {
		const held = await root.get(Workspace, { workspace });
		return (await until(held.info, () => true, root)).name;
	} catch (error) {
		if (isChordError(error, "forbidden")) {
			return null;
		}
		throw error;
	}
}

async function isLive({ session }: { session: SessionId }, root: Root): Promise<boolean> {
	try {
		(await root.get(Workspace, { workspace: session })).release();
		return true;
	} catch (error) {
		if (isChordError(error, "forbidden")) {
			return false;
		}
		throw error;
	}
}

// --------------------------------------------------------------------------------------------- the threads tool

/** One call of the `threads` tool, by the session it came from. */
export async function threads(
	{ session, call, args, tools }: { session: SessionId; call: string; args: Call; tools: Tools },
	root: Root,
): Promise<CallAnswer> {
	const store = await root.get(CoreStore, {});
	const from = await store.chat({ session }, root);
	if (from === null) {
		throw forbidden("continuo: this session is no main and no thread");
	}
	const act = () => acted({ from, id: `${session}:${call}`, args, tools }, root);
	return args.action === "status" ? act() : inTurn({ of: from.owner, act }, root);
}

async function acted(
	{ from: asked, id, args, tools }: { from: Chat; id: string; args: Call; tools: Tools },
	root: Root,
): Promise<CallAnswer> {
	const store = await root.get(CoreStore, {});
	const chats = await renamed({ chats: await store.chatsOf({ owner: asked.owner }, root) }, root);
	// As it is now: its turn may have come after a stop or a rename.
	const from = chats.find(({ session }) => session === asked.session) ?? asked;
	switch (args.action) {
		case "new":
			return start({ from, chats, id, args, tools }, root);
		case "send":
			return send({ from, chats, id, args, tools }, root);
		case "stop":
			return { text: await stop({ from, target: named({ name: args.name, from, chats }), chats }, root) };
		case "status":
			return { text: await status({ from, chats }, root) };
	}
}

/** Takes over the names threads have in the sidebar now, of all or `only` one, but for a name another thread has. */
async function renamed({ chats, only }: { chats: readonly Chat[]; only?: SessionId }, root: Root): Promise<Chat[]> {
	const store = await root.get(CoreStore, {});
	const next: Chat[] = [...chats];
	const names = await Promise.all(
		chats.map(({ role, session }) =>
			role === "main" || (only !== undefined && session !== only) ? null : nameNow({ workspace: session }, root),
		),
	);
	for (const [at, chat] of chats.entries()) {
		const live = handle({ live: names[at] ?? "" });
		const project = chat.name.includes("/") ? `${chat.name.split("/")[0]}/` : "";
		const name = `${project}${live}`;
		if (live !== "" && live !== "main" && name !== chat.name && !next.some((each) => each.name === name)) {
			next[at] = { ...chat, name };
			await store.rename({ session: chat.session, name }, root);
		}
	}
	return next;
}

/**
 * The chat a name means: `main` is the one the caller started from, which its own name means too unless a thread has it.
 * A thread of a project may leave the project out.
 */
function named({ name, from, chats }: { name: string | undefined; from: Chat; chats: readonly Chat[] }): Chat {
	const project = from.name.includes("/") ? from.name.split("/")[0] : undefined;
	const main = above({ chat: from, chats }).at(-1);
	const found =
		name === "main"
			? main
			: (chats.find(
					(chat) => chat.role === "thread" && (chat.name === name || chat.name === `${project}/${name}`),
				) ?? (main?.name === name ? main : undefined));
	if (found === undefined) {
		const names = chats.filter(({ role }) => role === "thread").map((chat) => chat.name);
		throw invalid("args", `continuo: no thread "${name}". Threads: ${names.slice(-30).join(", ") || "none"}`);
	}
	return found;
}

async function start(
	{ from, chats, id, args, tools }: { from: Chat; chats: readonly Chat[]; id: string; args: Call; tools: Tools },
	root: Root,
): Promise<CallAnswer> {
	if (args.name === undefined || args.message === undefined) {
		throw invalid("args", "continuo: new needs a name and a message");
	}
	if (args.effort === undefined) {
		throw invalid("args", 'continuo: new requires effort. Pass a level in Auto, or "default" otherwise');
	}
	const effort = args.effort === "default" ? undefined : args.effort;
	const store = await root.get(CoreStore, {});
	const pi = await (await root.get(Things, {})).pi({}, root);
	const settings = await settingsNow(root);
	const projects = await projectsOf(root);
	// A thread works where its name says: `project/name` in the project, a bare name where its parent works.
	const parts = args.name.split("/");
	const home = projects.find(({ place }) => place === from.place);
	const project = parts.length === 2 ? projects.find(({ name }) => name === parts[0]) : home;
	if (parts.length > 2 || parts.some((part) => part.trim() === "") || (parts.length === 2 && project === undefined)) {
		const names = projects.map(({ name }) => name).join(", ") || "none";
		throw invalid("args", `continuo: a thread is named "<project>/<name>" or "<name>". Projects: ${names}`);
	}
	const place = project?.place ?? pi;
	const short = parts.at(-1)!;
	const name = project === undefined ? short : `${project.name}/${short}`;
	const known = chats.find((chat) => chat.role === "thread" && chat.name === name);
	if (short === "main") {
		throw invalid("args", 'continuo: "main" is taken by the main chat. Pick another name');
	}
	if (known !== undefined) {
		const [first] = (await store.askedOf({ to: known.session }, root)).slice(-1);
		throw invalid(
			"args",
			`continuo: there is a thread ${name} already, first asked: "${firstLine(first?.text ?? "")}". If this is the same work, send it there. Else pick a name that says what sets this work apart`,
		);
	}
	if (from.place !== place && !(from.role === "main" && from.place === pi)) {
		throw forbidden(
			`continuo: you start threads only where you work${home === undefined ? "" : `, in ${home.name}`}`,
		);
	}
	const depth = above({ chat: from, chats }).length + 1;
	if (settings.maxDepth !== null && depth > settings.maxDepth) {
		throw forbidden("continuo: you may not start threads. Do the work yourself, or tell your parent what is needed");
	}
	await checkRoom({ from, settings }, root);
	await checkGoing({ from }, root);
	if (!(await mayWork({ person: from.owner, place }, root))) {
		throw forbidden("continuo: the person this main belongs to may not start work there");
	}
	const parent = (await agentOf({ session: from.session }, root)).model?.value ?? null;
	const models = tools.models();
	if (models === undefined && args.model !== undefined) {
		throw invalid("args", "continuo: models can't be chosen here. Leave model out");
	}
	const chosen =
		models === undefined
			? { model: parent !== null && effort !== undefined ? { ...parent, thinking: effort } : parent }
			: await models.choose({ from: from.session, parent, model: args.model, effort }, root);
	const session = await makeSession(
		{
			person: from.owner,
			place,
			name: short,
			folder: project === undefined ? settings.workspace : null,
			model: chosen.model,
			isPrivate: project === undefined,
		},
		root,
	);
	const chat: Chat = {
		session,
		role: "thread",
		name,
		place,
		parent: from.session,
		owner: from.owner,
		instructions: args.instructions ?? "",
		// A thread that may change nothing can't have it done by another.
		readOnly: from.readOnly || (args.readOnly ?? false),
		own: false,
		stopping: false,
		stops: 0,
		madeAt: epochNow(),
	};
	await store.add(chat, root);
	await chosen.made?.(session, root);
	await ask({ id, from, to: chat, text: args.message, next: args.next ?? "", queue: false }, root);
	const others = (
		await Promise.all(
			chats
				.filter((chat) => chat.place === place && place !== pi)
				.map(({ session }) => store.openTo({ to: session }, root)),
		)
	).flat();
	const more = others.length === 0 ? "" : " Other threads work in the same folder now.";
	return { text: `Started ${name}.${more}`, session };
}

async function send(
	{ from, chats, id, args, tools }: { from: Chat; chats: readonly Chat[]; id: string; args: Call; tools: Tools },
	root: Root,
): Promise<CallAnswer> {
	if (args.message === undefined) {
		throw invalid("args", "continuo: send needs a message");
	}
	const target = named({ name: args.name, from, chats });
	const settings = await settingsNow(root);
	const pi = await (await root.get(Things, {})).pi({}, root);
	const refused = refusal({ policy: settings.policy, action: "message", from, target, chats, pi });
	if (refused !== undefined) {
		throw forbidden(`continuo: ${refused}`);
	}
	await checkGoing({ from }, root);
	if (!(await mayWork({ person: from.owner, place: target.place }, root))) {
		throw forbidden("continuo: the person this main belongs to may not work there");
	}
	if (target.stopping) {
		throw forbidden(`continuo: ${target.name} is being stopped. Try again in a moment`);
	}
	if (!(await isLive({ session: target.session }, root))) {
		throw forbidden(
			`continuo: ${target.name} is archived. The user can restore it from the sidebar's Archive, then it goes on where it was`,
		);
	}
	// Up to the parent it is only a message: a request upward would have both wait for each other.
	if (above({ chat: from, chats }).some(({ session }) => session === target.session)) {
		const control = await root.get(SessionControl, { session: target.session });
		await control.send(
			{
				text: args.message,
				author: { kind: "agent", session: from.session, name: from.name },
				entry: { kind: Told.kind, data: { from: from.name, text: args.message } },
				requestId: id,
				whenBusy: args.queue ? "followUp" : "steer",
			},
			root,
		);
		return {
			text: `Sent to ${target.name}. No report comes back: end your turn if you need its answer first.`,
			session: target.session,
		};
	}
	if (
		target.parent === from.session &&
		(await (await root.get(CoreStore, {})).openTo({ to: target.session }, root)).length === 0
	) {
		await checkRoom({ from, settings }, root);
	}
	if (args.effort !== undefined && args.effort !== "default") {
		const setEffort = tools.models()?.setEffort ?? effortSet;
		await setEffort({ session: target.session, effort: args.effort }, root);
	}
	await ask({ id, from, to: target, text: args.message, next: args.next ?? "", queue: args.queue ?? false }, root);
	return { text: `Sent to ${target.name}.`, session: target.session };
}

/** Sets a chat's effort when no plugin chooses models. */
async function effortSet(
	{ session, effort }: { session: SessionId; effort: ModelChoice["thinking"] },
	root: Root,
): Promise<void> {
	const agent = await agentOf({ session }, root);
	const model = agent.model?.value;
	const main = agent.main?.value;
	if (model !== null && model !== undefined && main !== null && main !== undefined) {
		await agent.setModel!({ conversation: main, model: { ...model, thinking: effort } }, root);
	}
}

/**
 * Records a request, then places it. Seen twice, it is recorded once and placed once, by its id. Once recorded it is
 * asked: one that can't be placed now is placed by a sweep.
 */
async function ask(
	{
		id,
		from,
		to,
		text,
		next,
		queue,
	}: { id: string; from: Chat; to: Chat; text: string; next: string; queue: boolean },
	root: Root,
): Promise<void> {
	const request: Request = {
		id,
		from: from.session,
		to: to.session,
		owner: from.owner,
		text,
		next,
		state: "open",
		failure: "",
		asking: false,
		report: "",
		delivered: false,
		sent: false,
		at: epochNow(),
		endedAt: 0 as never,
	};
	await (await root.get(CoreStore, {})).ask(request, root);
	try {
		await place({ request, name: from.name, queue }, root);
	} catch (error) {
		root.abortSignal?.throwIfAborted();
		reportError("continuo: placing a message, tried again in a minute", error, root);
	}
}

async function place(
	{ request, name, queue }: { request: Request; name: string; queue: boolean },
	root: Root,
): Promise<void> {
	const { id, from, to, text } = request;
	await (await root.get(SessionControl, { session: to })).send(
		{
			text,
			author: { kind: "agent", session: from, name },
			entry: { kind: Asked.kind, data: { request: id, from: name, text } },
			requestId: id,
			whenBusy: queue ? "followUp" : "steer",
		},
		root,
	);
	await (await root.get(CoreStore, {})).sent({ id }, root);
}

/** Refuses work for one more thread once a chat has as many unfinished ones as it may. */
async function checkRoom({ from, settings }: { from: Chat; settings: Settings }, root: Root): Promise<void> {
	const limit = from.role === "main" ? settings.maxMain : settings.maxThreads;
	const open = await (await root.get(CoreStore, {})).waitsFor({ from: from.session }, root);
	const busy = new Set(open.filter(({ state }) => state === "open").map(({ to }) => to));
	if (limit !== null && busy.size >= limit) {
		throw forbidden(
			`continuo: you already have ${busy.size} unfinished threads, the most you may. Wait for one, or stop one`,
		);
	}
}

/** Refuses a chat whose own branch is being stopped. */
async function checkGoing({ from }: { from: Chat }, root: Root): Promise<void> {
	if ((await (await root.get(CoreStore, {})).chat({ session: from.session }, root))?.stopping === true) {
		throw forbidden("continuo: you are being stopped");
	}
}

async function status({ from, chats }: { from: Chat; chats: readonly Chat[] }, root: Root): Promise<string> {
	const store = await root.get(CoreStore, {});
	const seen = followed({ from, chats });
	const requests = (await Promise.all(seen.map(async ({ session }) => store.askedOf({ to: session }, root)))).flat();
	const lines = followingText({ from, chats, requests }) || "No threads.";
	if (from.role !== "main") {
		return lines;
	}
	const projects = (await projectsOf(root)).map(({ name, folder }) => `${name}: ${folder}`).join("\n") || "none";
	return `${lines}\n\nProjects:\n${projects}`;
}

/** The threads a chat follows: a main those of its place, the global one all, a thread its own. */
function followed({ from, chats }: { from: Chat; chats: readonly Chat[] }): Chat[] {
	const mine = below({ chat: from, chats });
	return from.role === "main"
		? chats.filter((chat) => chat.role === "thread" && (chat.place === from.place || mine.includes(chat)))
		: mine;
}

/**
 * The threads a chat follows and what each does, one line each, its newest request deciding: all with work under way,
 * failed or being stopped, and the 10 whose work ended last. The same text while
 * nothing changes state, so a prompt with it stays in the provider's cache.
 */
export function followingText({
	from,
	chats,
	requests,
}: {
	from: Chat;
	chats: readonly Chat[];
	requests: readonly Request[];
}): string {
	const newest = new Map<string, Request>();
	for (const request of requests) {
		if ((newest.get(request.to)?.at ?? 0) < request.at) {
			newest.set(request.to, request);
		}
	}
	const { going = [], ended = [] } = Object.groupBy(followed({ from, chats }), ({ session, stopping }) =>
		stopping || newest.get(session)?.state === "open" ? "going" : "ended",
	);
	// Chats nobody asked anything yet come last, so they show only while there is room.
	ended.sort((a, b) => (newest.get(b.session)?.endedAt ?? 0) - (newest.get(a.session)?.endedAt ?? 0));
	return [...going, ...ended.slice(0, 10)]
		.map(({ name, session, stopping, own }) => {
			const request = newest.get(session);
			if (stopping) {
				return `${name}: being stopped`;
			}
			if (request === undefined) {
				return `${name}: ${own ? "the user's own chat" : "idle"}`;
			}
			if (request.state === "open") {
				if (request.failure !== "") {
					return `${name}: failed (${request.failure.slice(0, 200)}). Send it on or stop it`;
				}
				return `${name}: ${request.asking ? "waits for the user's answer" : "working"}`;
			}
			return `${name}: ${request.state}, "${firstLine(gistOf({ text: request.report }))}"`;
		})
		.sort()
		.join("\n");
}

function firstLine(text: string): string {
	const line = text.split("\n").find((each) => each.trim() !== "") ?? "";
	return line.length > 160 ? `${line.slice(0, 160)}…` : line;
}

// ------------------------------------------------------------------------------------------------------- stop

/** Stops a thread and everything below it, subagents too. Who waited for that work from outside gets it back as stopped. */
async function stop(
	{ from, target, chats }: { from: Chat; target: Chat; chats: readonly Chat[] },
	root: Root,
): Promise<string> {
	const pi = await (await root.get(Things, {})).pi({}, root);
	const { policy } = await settingsNow(root);
	const refused = refusal({ policy, action: "stop", from, target, chats, pi });
	if (refused !== undefined) {
		throw forbidden(`continuo: ${refused}`);
	}
	if (!(await mayWork({ person: from.owner, place: target.place }, root))) {
		throw forbidden("continuo: the person this main belongs to may not stop work there");
	}
	const branch = [target, ...below({ chat: target, chats })];
	await stopBranch({ branch, by: from }, root);
	return `Stopped ${branch.map(({ name }) => name).join(", ")}.`;
}

/** The same for the person, on a thread of theirs. Who asked for its work is told. */
export function stopThread({ person, session }: { person: PersonId; session: SessionId }, root: Root): Promise<void> {
	async function act() {
		const chats = await (await root.get(CoreStore, {})).chatsOf({ owner: person }, root);
		const target = chats.find((chat) => chat.session === session && chat.role === "thread");
		if (target === undefined || !(await mayWork({ person, place: target.place }, root))) {
			throw forbidden("continuo: you may not stop this chat");
		}
		await stopBranch({ branch: [target, ...below({ chat: target, chats })], by: undefined }, root);
	}
	return inTurn({ of: person, act }, root);
}

/** The mark comes first, so nothing starts, is sent or goes on in the branch while it stops. Safe to repeat. */
export async function stopBranch(
	{ branch, by }: { branch: readonly Chat[]; by: Chat | undefined },
	root: Root,
): Promise<void> {
	const store = await root.get(CoreStore, {});
	const sessions = branch.map(({ session }) => session);
	await store.mark({ sessions, stopping: true }, root);
	for (const { session } of branch) {
		if (await isLive({ session }, root)) {
			const control = await root.get(SessionControl, { session });
			const agent = await agentOf({ session }, root);
			const { rows } = await until(agent.subagents!, () => true, root);
			await Promise.all([
				control.stop({}, root),
				...rows.map(({ conversation }) => control.stop({ conversation }, root)),
			]);
			// After its run, which could still move one to the background.
			await (await root.get(Look, { session })).stopCommands({}, root);
		}
	}
	const open = (await Promise.all(sessions.map((to) => store.openTo({ to }, root)))).flat();
	const inside = (request: Request) => request.from === by?.session || sessions.includes(request.from);
	const report = `Stopped by ${by?.name ?? "the person"}.`;
	await store.end({ ids: open.filter(inside).map(({ id }) => id), state: "stopped", report, delivered: true }, root);
	await store.end(
		{
			ids: open.filter((request) => !inside(request)).map(({ id }) => id),
			state: "stopped",
			report,
			delivered: false,
		},
		root,
	);
	await store.mark({ sessions, stopping: false }, root);
	await deliver(root);
}

// -------------------------------------------------------------------------------------------- settling, reports

/** Something began or ended in a session: its thread may have a new name, and its work may be done. */
export async function changed({ session }: { session: SessionId }, root: Root): Promise<void> {
	const store = await root.get(CoreStore, {});
	const chat = await store.chat({ session }, root);
	if (chat?.role === "thread") {
		await renamed({ chats: await store.chatsOf({ owner: chat.owner }, root), only: session }, root);
	}
	await settle({ session }, root);
}

/**
 * Looks at a chat and ends the requests its work has answered. A request is done when it was placed, the chat is idle
 * after it, waits for no work of its own and asks the person nothing. A failed run leaves it open.
 */
export async function settle({ session }: { session: SessionId }, root: Root): Promise<void> {
	const store = await root.get(CoreStore, {});
	const chat = await store.chat({ session }, root);
	// One not in the chat's hands yet is on its way there.
	const open = (await store.openTo({ to: session }, root)).filter(({ sent }) => sent);
	if (chat === null || chat.stopping || open.length === 0 || !(await isLive({ session }, root))) {
		return;
	}
	const look = await root.get(Look, { session });
	const seen = await look.look({ requests: open.map(({ id }) => id) }, root);
	const placed = open.filter(({ id }) => seen.placed.includes(id));
	if (seen.working || seen.asking) {
		// Whatever failed before, it goes on.
		const asking = seen.asking && !seen.working;
		await store.stands({ ids: placed.map(({ id }) => id), failure: "", asking }, root);
		return;
	}
	const lost = open.filter(({ id }) => !seen.placed.includes(id)).map(({ id }) => id);
	await store.stands({ ids: lost, failure: "stopped before it was read", asking: false }, root);
	if (seen.failure !== "") {
		await store.stands({ ids: placed.map(({ id }) => id), failure: seen.failure, asking: false }, root);
		return;
	}
	// Two threads that asked each other something don't wait for each other.
	const waits = await store.waitsFor({ from: session }, root);
	const ids = placed.filter(({ from }) => waits.every(({ to }) => to === from)).map(({ id }) => id);
	if (ids.length > 0) {
		const report = seen.answer || "It ended without an answer. Open it to see what it did.";
		await store.end({ ids, state: "done", report, delivered: false }, root);
		await deliver(root);
	}
}

/**
 * Hands every ended request's report to who asked: one report for all that one asked and the same work answered. A
 * thread is always woken, a main only when it left a note of what it does next: else the report is quiet, its line in
 * main's prompt and list says it.
 */
export function deliver(root: Root): Promise<void> {
	return inTurn({ of: "deliver", act: () => handOver(root) }, root);
}

async function handOver(root: Root): Promise<void> {
	const store = await root.get(CoreStore, {});
	const reports = Map.groupBy(await store.undelivered({}, root), ({ from, to, state, report }) =>
		JSON.stringify([from, to, state, report]),
	);
	for (const requests of reports.values()) {
		try {
			await handOne({ requests }, root);
			await store.delivered({ ids: requests.map(({ id }) => id) }, root);
		} catch (error) {
			// One chat that can't be reached holds up no other's report. The next round tries it again.
			reportError("continuo: handing over a report", error, root);
		}
	}
}

async function handOne({ requests }: { requests: readonly Request[] }, root: Root): Promise<void> {
	const store = await root.get(CoreStore, {});
	const [{ from: asker, to, state, report }] = requests as [Request];
	const from = await store.chat({ session: asker }, root);
	const notes = requests.map(({ next }) => next).filter((next) => next !== "");
	if (from === null || from.stopping || (from.role === "main" && notes.length === 0)) {
		return;
	}
	if (!(await isLive({ session: asker }, root))) {
		return;
	}
	const name = (await store.chat({ session: to }, root))?.name ?? "a thread";
	const note = notes.length === 0 ? "" : `\n\nWhat you meant to do next: ${notes.join("\n")}`;
	const ids = requests.map(({ id }) => id).join();
	// Kept through a stop of the chat that gets it, as Pi Roam keeps a plugin's words and not an agent's.
	await (await root.get(SessionControl, { session: asker })).send(
		{
			text: `[thread ${name}, ${state}]\n${report}${note}`,
			author: { kind: "plugin", plugin: corePlugin.name, name },
			entry: { kind: Reported.kind, data: { request: ids, from: name, session: to, state, text: report } },
			// The same report sent twice arrives once.
			requestId: `report:${createHash("sha256").update(ids).digest("hex")}`,
			whenBusy: "followUp",
		},
		root,
	);
}

/** What a server that starts owes beside a sweep: stops cut short, and threads whose work ended unseen. */
export async function catchUp(root: Root): Promise<void> {
	const store = await root.get(CoreStore, {});
	const stopping = await store.stopping({}, root);
	if (stopping.length > 0) {
		await stopBranch({ branch: stopping, by: undefined }, root);
	}
	for (const request of await store.open({}, root)) {
		try {
			await settle({ session: request.to }, root);
		} catch (error) {
			reportError("continuo: catching up with a thread", error, root);
		}
	}
}

/**
 * Now and then: work asked of a thread the person archived ends, so whoever waits for it goes on, and a message that
 * didn't reach its thread is placed again. A project's main takes over the name its project has now.
 */
export async function sweep(root: Root): Promise<void> {
	const store = await root.get(CoreStore, {});
	const pi = await (await root.get(Things, {})).pi({}, root);
	for (const main of await store.mains({}, root)) {
		const name = main.place === pi ? null : await nameNow({ workspace: main.place }, root);
		if (name !== null && name !== main.name) {
			await store.rename({ session: main.session, name }, root);
		}
	}
	const askers = new Set<SessionId>();
	const unsent: Request[] = [];
	for (const request of await store.open({}, root)) {
		const { id, from, to, sent } = request;
		if (!(await isLive({ session: to }, root))) {
			await store.end({ ids: [id], state: "stopped", report: "The user archived it.", delivered: false }, root);
			askers.add(from);
		} else if (!sent) {
			unsent.push(request);
		}
	}
	await deliver(root);
	for (const session of askers) {
		await settle({ session }, root);
	}
	for (const { id, from, to, owner } of unsent) {
		async function again() {
			// As it is now: its turn may have come after a stop, or after the call that was still placing it.
			const request = (await store.openTo({ to }, root)).find((each) => each.id === id && !each.sent);
			const chat = await store.chat({ session: to }, root);
			if (request !== undefined && chat?.stopping === false) {
				const name = (await store.chat({ session: from }, root))?.name ?? "main";
				await place({ request, name, queue: true }, root);
			}
		}
		try {
			await inTurn({ of: owner, act: again }, root);
		} catch (error) {
			reportError("continuo: placing a message again", error, root);
		}
	}
}

// --------------------------------------------------------------------------------------------------- projects

/**
 * Makes an empty folder `<folder>/<name>` and registers it as a project. Only for a new folder: an existing one may hold
 * rules to trust, which is the person's call. Never inside the workspace or another project, whose AGENTS.md it would
 * follow.
 */
export async function makeProject(
	{ session, name, folder, tools }: { session: SessionId; name: string; folder: string; tools: Tools },
	root: Root,
): Promise<string> {
	const store = await root.get(CoreStore, {});
	const from = await store.chat({ session }, root);
	const things = await root.get(Things, {});
	const pi = await things.pi({}, root);
	if (from?.role !== "main" || from.place !== pi) {
		throw forbidden("continuo: only the global main makes projects");
	}
	if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name)) {
		throw invalid("args", "continuo: a project's name is letters, digits, dots, dashes and underscores");
	}
	if (!(await mayWork({ person: from.owner, place: pi }, root))) {
		throw forbidden("continuo: the person this main belongs to may not make projects");
	}
	const { workspace } = await settingsNow(root);
	const defaults = (await nearestDefaults(pi, root)).location;
	const home = workspace ?? (defaults?.kind === "folder" ? defaults.location : null);
	const machine = home?.machine ?? ((await root.get(OneThing, { kind: ThisDevice.name })).thing.value as MachineId);
	const host = await reachMachine(things, tools.keep(), pi, machine, root);
	if (host === undefined) {
		throw invalid("args", "continuo: the machine can't be reached");
	}
	const parent = await host.env.canonicalPath(folder, root);
	if (!parent.ok) {
		throw invalid("args", `continuo: ${folder} is no folder there`);
	}
	const path = `${parent.value.replace(/\/$/, "")}/${name}`;
	const projects = await projectsOf(root);
	if (projects.some((project) => project.name === name)) {
		throw invalid("args", `continuo: there is a project ${name} already`);
	}
	for (const other of [...(home === null ? [] : [{ name: "the workspace", folder: home.folder }]), ...projects]) {
		if (
			other.folder !== "" &&
			(`${path}/`.startsWith(`${other.folder}/`) || `${other.folder}/`.startsWith(`${path}/`))
		) {
			throw invalid(
				"args",
				`continuo: ${path} and ${other.name} (${other.folder}) would be one inside the other, and share their rules. Pick another folder, or ask the person to register it`,
			);
		}
	}
	const made = await host.env.createDir(path, { recursive: false }, root);
	if (!made.ok) {
		throw invalid(
			"args",
			`continuo: ${path} can't be made: ${made.error.message}. The person registers a folder that exists`,
		);
	}
	await makeWorkspace(
		things,
		Project,
		{
			workspace: pi,
			name,
			input: { folder: path as FolderPath, machine, private: true },
			by: { kind: "person", person: from.owner },
		},
		root,
	);
	return `Made the project ${name} in ${path}. Start its first thread as ${name}/<what it does>.`;
}

/** Main reads a project's files but leaves writing them to a thread of it, which follows the project's rules. */
export async function mayWrite({ session, path }: { session: SessionId; path: string }, root: Root): Promise<string> {
	const from = await (await root.get(CoreStore, {})).chat({ session }, root);
	const pi = await (await root.get(Things, {})).pi({}, root);
	if (from?.role !== "main" || from.place !== pi) {
		return "";
	}
	const project = (await projectsOf(root)).find(({ folder }) => folder !== "" && path.startsWith(`${folder}/`));
	return project === undefined
		? ""
		: `That file is in the project ${project.name}. Start a thread ${project.name}/<what it does> for it`;
}
