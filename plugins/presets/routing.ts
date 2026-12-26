// Which model a chat runs on: the first of its chain that isn't out and that it may be billed for. Which models are out
// is kept in memory, for every chat at once, so when one finds a subscription used up the others move on their own next
// failure without asking again.

import {
	type Ctx,
	epochNow,
	idOf,
	invalid,
	isChordError,
	PI_WORKSPACE,
	type PiRoamPrincipal,
	type SessionId,
	ThingsList,
	until,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import type { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import type { InterfaceHolder } from "@earendil-works/pi-roam/v1/server";
import { AgentKind, SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { type Chosen, KnownChats } from "../core/contract.server.ts";
import type { Chain, Limits, Preset, Presets } from "./contract.ts";
import { failureOf, usedUpUntil, waitOf, windowsOf } from "./failures.ts";
import { presetsPlugin } from "./plugin.ts";
import { type Routed, RoutedStore } from "./store.ts";

type Root = Ctx<PiRoamPrincipal>;

/** What routing reads of the plugin's host, at each call. */
export type Tools = {
	readonly presets: (root: Root) => Promise<Presets>;
	readonly provider: InterfaceHolder<typeof ModelProvider>;
	/** Subscription reset times, and outages that take effect after a grace period. By `provider/model`. */
	readonly out: Map<string, number>;
	readonly outages: Map<string, { readonly from: number; readonly until: number }>;
	/** What each login's usage page said last, `null` for one without, and when it was asked. By provider. */
	readonly limits: Map<string, { readonly asked: number; readonly answer: Promise<Limits | null> }>;
	/** Until when no other chat asks about a saved reset of a login, as one did. By provider. */
	readonly offered: Map<string, number>;
};

export function keyOf({ provider, model }: Pick<ModelChoice, "provider" | "model">): string {
	return `${provider}/${model}`;
}

export function chainOf({ preset, chain }: { preset: Preset; chain: string }): Chain | undefined {
	return chain === "" ? preset.main : preset.threads.find((choice) => keyOf(choice[0]!) === chain);
}

/** A choice with the effort set over it, if any. */
function withEffort({ choice, effort }: { choice: ModelChoice; effort: Routed["effort"] }): ModelChoice {
	return effort === "" ? choice : { ...choice, thinking: effort };
}

/** The effort set over a chat's preset: the one on record, or one a person or its parent set since. */
function effortOf({ row, current }: { row: Routed; current: ModelChoice }): Routed["effort"] {
	return current.thinking === row.model.thinking ? row.effort : current.thinking;
}

function isOut({ choice, tools }: { choice: ModelChoice; tools: Tools }): boolean {
	const key = keyOf(choice);
	const now = epochNow();
	const outage = tools.outages.get(key);
	return (tools.out.get(key) ?? 0) > now || (outage !== undefined && outage.from <= now && now < outage.until);
}

/** A provider's login: a subscription's, or a key's, billed per token. `session`: `null` for a chat not made yet. */
async function login(
	{ session, choice, tools }: { session: SessionId | null; choice: ModelChoice; tools: Tools },
	root: Root,
) {
	const held = await tools.provider({ workspace: session ?? PI_WORKSPACE, thing: choice.provider }, root);
	const info = await until(held.info, () => true, root);
	return { held, info };
}

/**
 * The model of a chain to run on: the first not out. The first of all needs no yes, a fallback billed per token does:
 * without the preset's, the first such is `ask`, for the person, when no other is left. None left: `undefined`.
 */
async function pick(
	{ session, chain, paid, tools }: { session: SessionId | null; chain: Chain; paid: boolean; tools: Tools },
	root: Root,
): Promise<{ next: ModelChoice } | { ask: ModelChoice } | undefined> {
	let ask: ModelChoice | undefined;
	for (const [at, choice] of chain.entries()) {
		if (isOut({ choice, tools })) {
			continue;
		}
		if (at === 0 || paid || (await login({ session, choice, tools }, root)).info.method === "oauth") {
			return { next: choice };
		}
		ask ??= choice;
	}
	return ask === undefined ? undefined : { ask };
}

// ---------------------------------------------------------------------------------------------------- new chats

/** A new main's or thread's model, and its row once it is made. */
export async function choose(
	{
		from,
		parent,
		model,
		effort,
		tools,
	}: {
		from: SessionId | null;
		parent: ModelChoice | null;
		model: string | undefined;
		effort: ModelChoice["thinking"] | undefined;
		tools: Tools;
	},
	root: Root,
): Promise<Chosen> {
	const store = await root.get(RoutedStore, {});
	const settings = await tools.presets(root);
	if (from !== null && settings.effort === "auto" && effort === undefined) {
		throw invalid("args", 'continuo: Auto requires an effort level for a new thread, not "default"');
	}
	const above = from === null ? undefined : ((await store.of({ session: from }, root))?.preset ?? settings.main);
	const level = effort ?? (settings.effort === "auto" || settings.effort === "default" ? undefined : settings.effort);
	const asked = found({ settings, model, preset: above ?? settings.main });
	if (asked === undefined) {
		// No preset: a thread copies its parent, a main takes what the place says.
		return { model: parent === null || level === undefined ? parent : { ...parent, thinking: level } };
	}
	const { preset, chain } = from === null ? { preset: asked.preset, chain: "" } : asked;
	const models = chainOf({ preset, chain })!;
	// Only a fallback billed per token left: the chat starts on its first model, whose failure asks the person.
	const picked = await pick({ session: null, chain: models, paid: preset.paid, tools }, root);
	const first = picked !== undefined && "next" in picked ? picked.next : models[0]!;
	const own = from === null ? "" : (level ?? "");
	const chosen = withEffort({ choice: first, effort: own });
	return {
		model: chosen,
		made: async (session, ctx) => {
			const movedAt = keyOf(first) === keyOf(models[0]!) ? 0 : 1;
			await (await ctx.get(RoutedStore, {})).put(
				{ session, preset: preset.name, chain, model: chosen, effort: own, movedAt },
				ctx,
			);
		},
	};
}

/** Another effort for a chat, asked for by its parent. On a preset it goes along to any model of it. */
export async function setEffort(
	{ session, effort }: { session: SessionId; effort: ModelChoice["thinking"] },
	root: Root,
): Promise<void> {
	const { agent } = await agentOf({ session }, root);
	const current = agent.model?.value ?? null;
	if (current === null) {
		return;
	}
	const store = await root.get(RoutedStore, {});
	const row = await store.of({ session }, root);
	const model = { ...current, thinking: effort };
	// A chat a person moved to another model stays theirs.
	if (row !== null && keyOf(row.model) === keyOf(current)) {
		await store.put({ ...row, model, effort }, root);
	}
	await put({ session, model }, root);
}

/** The preset and chain a thread's `model` means: a preset, one of its choices by the model's id, or nothing asked. */
function found({
	settings,
	model,
	preset: name,
}: {
	settings: Presets;
	model: string | undefined;
	preset: string;
}): { preset: Preset; chain: string } | undefined {
	function first(preset: Preset) {
		return { preset, chain: preset.threads.length === 0 ? "" : keyOf(preset.threads[0]![0]!) };
	}
	const own = settings.presets.find((preset) => preset.name === name);
	if (model === undefined) {
		return own === undefined ? undefined : first(own);
	}
	const other = settings.presets.find((preset) => preset.name === model);
	if (other !== undefined) {
		return first(other);
	}
	for (const preset of [...(own === undefined ? [] : [own]), ...settings.presets]) {
		const choice = preset.threads.find(
			([head]) => head!.model === model || `${preset.name}/${head!.model}` === model,
		);
		if (choice !== undefined) {
			return { preset, chain: keyOf(choice[0]!) };
		}
	}
	const names = settings.presets.flatMap((preset) => [preset.name, ...preset.threads.map(([head]) => head!.model)]);
	throw invalid(
		"args",
		`continuo: no model "${model}" to choose. Choices: ${[...new Set(names)].join(", ") || "none, leave model out"}`,
	);
}

// ----------------------------------------------------------------------------------------------------- failures

export async function agentOf({ session }: { session: SessionId }, root: Root) {
	const list = await root.get(ThingsList, { workspace: session, kind: AgentKind.name, from: "" });
	const { rows } = await until(list.list, ({ rows }) => rows.length > 0, root);
	const agent = await root.get(AgentKind.contract, { workspace: session, thing: idOf(AgentKind, rows[0]!)! });
	return { agent, main: (await until(agent.main, (key) => key !== null, root))! };
}

async function put({ session, model }: { session: SessionId; model: ModelChoice }, root: Root): Promise<void> {
	const { agent, main } = await agentOf({ session }, root);
	await agent.setModel!({ conversation: main, model }, root);
}

/**
 * A model failed in a session. A used-up subscription moves the chat at once, an outage after 30 seconds without an
 * answer or once the run ends on it. Returns the new model or, once the run ends, a paid fallback to ask about.
 */
export async function failed(
	{
		session,
		choice,
		error,
		ended,
		entry,
		tools,
	}: { session: SessionId; choice: ModelChoice; error: string; ended: boolean; entry: number; tools: Tools },
	root: Root,
): Promise<ModelChoice | null | { ask: { preset: string; from: string; model: ModelChoice } }> {
	const store = await root.get(RoutedStore, {});
	const { agent } = await agentOf({ session }, root);
	const current = agent.model?.value ?? null;
	if (current !== null && keyOf(current) !== keyOf(choice)) {
		return current;
	}
	const failure = failureOf({ error });
	const row = await store.of({ session }, root);
	const preset = (await tools.presets(root)).presets.find(({ name }) => name === row?.preset);
	const chain = row === null || preset === undefined ? undefined : chainOf({ preset, chain: row.chain });
	if (
		failure === undefined ||
		row === null ||
		chain === undefined ||
		!chain.some((each) => keyOf(each) === keyOf(choice))
	) {
		return null;
	}
	const now = epochNow();
	const key = keyOf(choice);
	if (failure === "outage") {
		const mark = tools.outages.get(key);
		if (mark === undefined || mark.until <= now) {
			const from = !ended && mark === undefined ? now + 30_000 : now;
			tools.outages.set(key, { from, until: from + waitOf({ error }) });
		} else if (ended && mark.from > now) {
			tools.outages.set(key, { ...mark, from: now });
		}
		if (!isOut({ choice, tools })) {
			return null;
		}
	} else if ((tools.out.get(key) ?? 0) <= now) {
		const until = await limitedUntil({ session, choice, tools, now }, root);
		tools.out.set(key, until ?? now + waitOf({ error }));
	}
	const picked = await pick({ session, chain, paid: preset!.paid, tools }, root);
	const effort = current === null ? row.effort : effortOf({ row, current });
	if (picked === undefined || ("ask" in picked && !ended)) {
		return null;
	}
	if ("ask" in picked) {
		return { ask: { preset: preset!.name, from: choice.model, model: withEffort({ choice: picked.ask, effort }) } };
	}
	const model = withEffort({ choice: picked.next, effort });
	await store.put(
		{ ...row, model, effort, movedAt: keyOf(picked.next) === keyOf(chain[0]!) ? 0 : Math.max(entry, 1) },
		root,
	);
	await put({ session, model }, root);
	return model;
}

/**
 * The person let a chat go on with a fallback billed per token of its chain (`PaidFallback`): it moves there as a failure
 * would move it, and its failed run goes on, told why. `request` makes a second answer place nothing more.
 */
export async function fallback(
	{
		session,
		request,
		model: asked,
		entry,
		tools,
	}: { session: SessionId; request: string; model: ModelChoice; entry: number; tools: Tools },
	root: Root,
): Promise<void> {
	const store = await root.get(RoutedStore, {});
	const row = await store.of({ session }, root);
	const preset = (await tools.presets(root)).presets.find(({ name }) => name === row?.preset);
	const chain = row === null || preset === undefined ? undefined : chainOf({ preset, chain: row.chain });
	const choice = chain?.find((each) => keyOf(each) === keyOf(asked));
	if (row === null || choice === undefined) {
		throw invalid("args", "continuo: this chat no longer runs a preset with that model");
	}
	const { agent } = await agentOf({ session }, root);
	const current = agent.model?.value ?? null;
	const effort = current === null ? row.effort : effortOf({ row, current });
	const model = withEffort({ choice, effort });
	await store.put({ ...row, model, effort, movedAt: Math.max(entry, 1) }, root);
	await put({ session, model }, root);
	await (await root.get(SessionControl, { session })).send(
		{
			text: `The model was out, so the person moved you to ${model.model}, billed per token. Go on where you stopped.`,
			author: { kind: "plugin", plugin: presetsPlugin.name, name: "Presets" },
			requestId: `paid-backup:${request}`,
			whenBusy: "followUp",
		},
		root,
	);
}

/** How often a chat was stopped, by the core's record: a run that failed before a stop isn't started again after it. */
export async function stopsOf({ session }: { session: SessionId }, root: Root): Promise<number> {
	const chat = await (await root.get(KnownChats, {})).of({ session }, root);
	return chat === null ? 0 : chat.stopping ? -1 : chat.stops;
}

/** When a used-up subscription resets, from its usage page asked now. No answer when the page gives none. */
async function limitedUntil(
	{ session, choice, tools, now }: { session: SessionId; choice: ModelChoice; tools: Tools; now: number },
	root: Root,
): Promise<number | undefined> {
	const limits = await limitsOf({ session, choice, tools, within: 0 }, root);
	return limits === null || limits.failed
		? undefined
		: usedUpUntil({ windows: limits.windows, model: choice.model, now });
}

/** The subscription a model runs on and a token for its pages, `null` for one billed per token or without such pages. */
export async function subscriptionOf(
	{ session, choice, tools }: { session: SessionId; choice: ModelChoice; tools: Tools },
	root: Root,
): Promise<{ providerType: "anthropic" | "openai-codex"; token: string } | null> {
	const { held, info } = await login({ session, choice, tools }, root);
	const providerType: string = info.providerType;
	if (info.method !== "oauth" || (providerType !== "anthropic" && providerType !== "openai-codex")) {
		return null;
	}
	const token = (await held.authorize!({}, root)).auth.apiKey;
	return token === undefined ? null : { providerType, token };
}

/**
 * The limits of a model's subscription, `null` when it has none: those asked within `within` ms, else its usage page's,
 * asked once for every chat, as the page is rate-limited. Any trouble keeps the last windows and says `failed`.
 */
export async function limitsOf(
	{ session, choice, tools, within }: { session: SessionId; choice: ModelChoice; tools: Tools; within: number },
	root: Root,
): Promise<Limits | null> {
	const last = tools.limits.get(choice.provider);
	if (last !== undefined && epochNow() - last.asked < within) {
		return last.answer;
	}
	async function ask(): Promise<Limits | null> {
		try {
			const subscription = await subscriptionOf({ session, choice, tools }, root);
			if (subscription === null) {
				return null;
			}
			const windows = await windowsOf({ ...subscription, signal: AbortSignal.timeout(5_000) });
			return { provider: choice.provider, windows, checkedAt: epochNow(), failed: false };
		} catch {
			const before = await last?.answer;
			return {
				provider: choice.provider,
				windows: before?.windows ?? [],
				checkedAt: before?.checkedAt ?? null,
				failed: true,
			};
		}
	}
	const answer = ask();
	tools.limits.set(choice.provider, { asked: epochNow(), answer });
	return answer;
}

/**
 * After a compaction or a used reset: back to the first model of the chain that isn't out, unless a person moved the chat
 * meanwhile. `to`: only when that model is this provider's.
 */
export async function home(
	{ session, tools, to }: { session: SessionId; tools: Tools; to?: string },
	root: Root,
): Promise<void> {
	const store = await root.get(RoutedStore, {});
	const row = await store.of({ session }, root);
	const preset = (await tools.presets(root)).presets.find(({ name }) => name === row?.preset);
	const chain = row === null || preset === undefined ? undefined : chainOf({ preset, chain: row.chain });
	const { agent } = await agentOf({ session }, root);
	const current = agent.model?.value ?? null;
	if (row === null || chain === undefined || current === null || keyOf(current) !== keyOf(row.model)) {
		return;
	}
	const picked = await pick({ session, chain, paid: preset!.paid, tools }, root);
	const next = picked !== undefined && "next" in picked ? picked.next : undefined;
	if (next !== undefined && keyOf(next) !== keyOf(current) && (to === undefined || next.provider === to)) {
		const effort = effortOf({ row, current });
		const model = withEffort({ choice: next, effort });
		await store.put({ ...row, model, effort, movedAt: keyOf(next) === keyOf(chain[0]!) ? 0 : row.movedAt }, root);
		await put({ session, model }, root);
	}
}

/** A person puts a chat on a preset, from its next request. */
export async function use(
	{ session, name, thread, tools }: { session: SessionId; name: string; thread: boolean; tools: Tools },
	root: Root,
): Promise<void> {
	const settings = await tools.presets(root);
	const preset = settings.presets.find((each) => each.name === name);
	if (preset === undefined) {
		throw invalid("args", `continuo: no preset ${name}`);
	}
	const chain = thread && preset.threads.length > 0 ? keyOf(preset.threads[0]![0]!) : "";
	const model = chainOf({ preset, chain })![0]!;
	await (await root.get(RoutedStore, {})).put({ session, preset: name, chain, model, effort: "", movedAt: 0 }, root);
	await put({ session, model }, root);
}

/**
 * After an edit. A preset that got another name (`was`) keeps its chats. A chat whose model left its chain takes the
 * chain's first, and `mains` move when mains use another preset now. A chat a person moved to another model stays, and
 * an archived one is left as it is: it moves on its next failure.
 */
export async function follow(
	{
		settings,
		before,
		mains,
		was,
	}: {
		settings: Presets;
		before: Presets;
		mains: readonly SessionId[];
		was: { from: string; to: string } | undefined;
	},
	root: Root,
): Promise<void> {
	const store = await root.get(RoutedStore, {});
	if (was !== undefined && was.from !== was.to) {
		await store.rename({ was: was.from, name: was.to }, root);
	}
	const renamed = was !== undefined && before.main === was.from && settings.main === was.to;
	const main = settings.presets.find(({ name }) => name === settings.main);
	if (settings.main !== before.main && !renamed && main !== undefined) {
		for (const session of mains) {
			await unlessArchived(async () => {
				const model = main.main[0]!;
				await store.put({ session, preset: main.name, chain: "", model, effort: "", movedAt: 0 }, root);
				await put({ session, model }, root);
			});
		}
	}
	for (const preset of settings.presets) {
		for (const row of await store.on({ preset: preset.name }, root)) {
			await unlessArchived(async () => {
				const { agent } = await agentOf({ session: row.session }, root);
				const current = agent.model?.value ?? null;
				const holds = (chain: Chain | undefined) =>
					chain?.some((choice) => keyOf(choice) === keyOf(row.model)) === true;
				// The chain it was on, or, when that has another first model now, the one that has its model.
				const kept = chainOf({ preset, chain: row.chain });
				const chain = kept ?? preset.threads.find(holds) ?? preset.threads[0] ?? preset.main;
				const key = chain === preset.main ? "" : keyOf(chain[0]!);
				const mine = current !== null && keyOf(current) === keyOf(row.model);
				if (mine && !holds(chain)) {
					const effort = effortOf({ row, current });
					const model = withEffort({ choice: chain[0]!, effort });
					await store.put({ ...row, chain: key, model, effort, movedAt: 0 }, root);
					await put({ session: row.session, model }, root);
				} else if (key !== row.chain) {
					await store.put({ ...row, chain: key }, root);
				}
			});
		}
	}
}

export async function unlessArchived(act: () => Promise<void>): Promise<void> {
	try {
		await act();
	} catch (error) {
		if (!isChordError(error, "forbidden")) {
			throw error;
		}
	}
}
