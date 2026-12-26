// Fallback on a real server, the chat's worker in the test's process on a fake model that fails as told.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	constant,
	BACKGROUND_CONTEXT as context,
	epochNow,
	idOf,
	type PiRoamPrincipal,
	type Reference,
	Request,
	RequestInbox,
	type SessionId,
	ThingsList,
	until,
	uuidv7,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, AgentKind, SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testModelProvider,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxToolCall, ROOT_CONVERSATION_ID } from "@earendil-works/pi-roam/v1/worker";
import { SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { Mains } from "../../core/contract.ts";
import { CoreStore } from "../../core/store.ts";
import { ChatLimits, ChatPreset, NONE, PaidFallback, type Preset, type Presets, PresetsKind } from "../contract.ts";
import { MainPresets, Router } from "../own.ts";
import { choose, home, limitsOf, setEffort } from "../routing.ts";
import { RoutedStore } from "../store.ts";
import { wordsOf } from "../words.ts";

const CORE = fileURLToPath(new URL("../../core", import.meta.url));
const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SUBAGENTS = fileURLToPath(
	new URL("../../../node_modules/@earendil-works/pi-roam/plugins/subagents/", import.meta.url),
);

let t: TestServer;
let h: TestHarness;
let first: ModelChoice;
let fallback: ModelChoice;
let asked: string[];

// Moves time on without waiting. Set before a chat opens, as its worker keeps the clock it opened with.
const realNow = Date.now;
let clockAhead = 0;
Date.now = () => realNow() + clockAhead;

beforeEach(async () => {
	clockAhead = 0;
	asked = [];
	t = await testServer({ plugins: [CORE, ROOT, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [CORE, ROOT, SUBAGENTS], settings: "agent thing" }, context);
	const settings = await until(await h.host.registry(SessionSettings, context), (now) => now?.known === true, context);
	first = (settings as { model: ModelChoice }).model;
	fallback = { ...first, model: ids.model("faux-thinking") };
});
afterEach(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

function server<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return t.host.root(fn, context);
}

/** Puts the chat on a preset of both models. The fake provider signs in with a key, so its fallback needs `paid`. */
async function usePreset({ paid }: { paid: boolean }): Promise<void> {
	await server(async (ctx) => {
		const pi = await (await ctx.get(Things, {})).pi({}, ctx);
		const one = await ctx.get(OneThing, { kind: PresetsKind.name });
		const thing = (await until(one.thing, (id) => id !== "", ctx)) as never;
		const presets = await ctx.get(PresetsKind.contract, { workspace: pi, thing });
		const preset: Preset = { name: "powerful", description: "", main: [first, fallback], threads: [], paid };
		await presets.save!({ preset }, ctx);
		const store = await ctx.get(RoutedStore, {});
		await store.put({ session: h.session, preset: "powerful", chain: "", model: first, effort: "", movedAt: 0 }, ctx);
	});
	await new Promise((done) => setTimeout(done, 300));
}

function reply({ text, error }: { text?: string; error?: string }) {
	return (_context: unknown, _options: unknown, _state: unknown, model: { id: string }) => {
		asked.push(model.id);
		return error === undefined
			? fauxAssistantMessage(text ?? "")
			: fauxAssistantMessage("", { stopReason: "error", errorMessage: error });
	};
}

async function settled({ harness = h }: { harness?: TestHarness } = {}): Promise<void> {
	const { durable } = await harness.harness(context);
	await new Promise((done) => setTimeout(done, 1000));
	await (await durable.conversation(ROOT_CONVERSATION_ID, context))!.waitForIdle(context);
}

it("a used-up subscription: the failed run goes on with the fallback, and the chat stays there", async () => {
	await usePreset({ paid: true });
	h.respond([
		reply({
			error: `429 {"type":"error","error":{"type":"rate_limit_error","message":"This request would exceed your account's rate limit. Please try again later."}}`,
		}),
		reply({ text: "from the fallback" }),
		reply({ text: "again" }),
	]);
	await h.ask("hi", context);
	await settled();
	assert.deepEqual(asked, ["faux-1", "faux-thinking"]);
	await h.ask("more", context);
	assert.deepEqual(asked, ["faux-1", "faux-thinking", "faux-thinking"]);
});

it("a terminal error resumes on a second sign-in for the same model", async () => {
	const by = await machineOwner(t, context);
	const provider = await server(async (ctx) => {
		const workspace = await (await ctx.get(Things, {})).pi({}, ctx);
		return testModelProvider(t, { workspace, by, script: ["ok"] }, ctx);
	});
	fallback = { ...first, provider };
	await usePreset({ paid: true });
	// The test's worker has one fake provider, which answers for both: what counts is that the run goes on. Blaming the
	// second sign-in for the first one's failure would leave no model, and no second request.
	h.respond([reply({ error: "Monthly usage limit reached" }), reply({ text: "goes on" })]);
	assert.equal((await h.ask("hi", context)).status, "unanswered");
	await settled();
	assert.deepEqual(asked, ["faux-1", "faux-1"]);
	const row = await server(async (ctx) => (await ctx.get(RoutedStore, {})).of({ session: h.session }, ctx));
	assert.deepEqual(row?.model, fallback);
});

it("when both models are out, a failed run does not restart on the same account", async () => {
	await usePreset({ paid: true });
	h.respond([
		reply({ error: "Monthly usage limit reached" }),
		reply({ error: "Monthly usage limit reached" }),
		reply({ text: "should not continue" }),
	]);
	assert.equal((await h.ask("hi", context)).status, "unanswered");
	await settled();
	assert.deepEqual(asked, ["faux-1", "faux-thinking"]);
});

it("a reply clears a short outage; 30 seconds without one moves the chat", async () => {
	await usePreset({ paid: true });
	const fail = reply({ error: "Connection error.: TLS alert bad record mac" });
	h.respond([
		fail,
		reply({ text: "still on the first model" }),
		fail,
		(...args: Parameters<typeof fail>) => {
			clockAhead += 30_000;
			return fail(...args);
		},
		reply({ text: "from the fallback" }),
	]);
	assert.equal((await h.ask("hi", context)).status, "done");
	clockAhead += 35_000;
	assert.equal((await h.ask("again", context)).status, "done");
	assert.deepEqual(asked, ["faux-1", "faux-1", "faux-1", "faux-1", "faux-thinking"]);
});

it("a fallback billed per token asks first: Switch once moves the chat and its failed run goes on there", async () => {
	await usePreset({ paid: false });
	h.respond([reply({ error: "Monthly usage limit reached" })]);
	assert.equal((await h.ask("hi", context)).status, "unanswered");
	await settled();
	assert.deepEqual(asked, ["faux-1"]);
	const client = await t.client(await machineOwner(t, context), context);
	await client.root(async (ctx) => {
		const { rows } = await (await ctx.get(RequestInbox, {})).actionablePage({ limit: 5 }, ctx);
		const row = rows.find(({ type }) => type === PaidFallback.name);
		assert.ok(row, JSON.stringify(rows));
		assert.equal(row.description, "faux-1 is out. Go on with faux-thinking, billed per token?");
		// What the form does: the move, then the answer.
		const chat = await ctx.get(ChatPreset, { session: h.session });
		await chat.fallback({ request: row.request, model: fallback, entry: 1, always: false }, ctx);
		await (await ctx.get(Request, { request: row.request })).answer!({ answer: { always: false } }, ctx);
	}, context);
	// The run goes on with a word from the presets; here it reaches the server's own worker of the session, not this
	// test's, so the move is read on the server.
	const control = () => server(async (ctx) => (await ctx.get(SessionControl, { session: h.session })).answer({}, ctx));
	for (let tries = 0; (await control()).answers[0]?.author?.kind !== "plugin"; tries++) {
		assert.ok(tries < 100, "the run went on");
		await new Promise((done) => setTimeout(done, 100));
	}
	assert.deepEqual(
		await server(async (ctx) => (await (await ctx.get(RoutedStore, {})).of({ session: h.session }, ctx))?.model),
		fallback,
	);
	assert.equal((await server(presetsNow)).presets[0]!.paid, false);
	// Always: the preset moves without asking from now on.
	await client.root(async (ctx) => {
		const chat = await ctx.get(ChatPreset, { session: h.session });
		await chat.fallback({ request: "again", model: fallback, entry: 1, always: true }, ctx);
	}, context);
	assert.equal((await server(presetsNow)).presets[0]!.paid, true);
});

it("a chat of no preset, and an error that is no limit, move nothing", async () => {
	h.respond([reply({ error: "Monthly usage limit reached" })]);
	assert.equal((await h.ask("hi", context)).status, "unanswered");
	await usePreset({ paid: true });
	h.respond([reply({ error: "401 invalid x-api-key" })]);
	assert.equal((await h.ask("hi", context)).status, "unanswered");
	await settled();
	assert.deepEqual(asked, ["faux-1", "faux-1"]);
});

const nothingOut = () => ({
	out: new Map(),
	outages: new Map(),
	limits: new Map(),
	offered: new Map(),
	provider: async () => ({ info: undefined }) as never,
});

async function presetsNow(ctx: Ctx<PiRoamPrincipal>): Promise<Presets> {
	const pi = await (await ctx.get(Things, {})).pi({}, ctx);
	const one = await ctx.get(OneThing, { kind: PresetsKind.name });
	const held = await ctx.get(PresetsKind.contract, { workspace: pi, thing: one.thing.value as never });
	return until(held.presets!, () => true, ctx);
}

async function modelNow(): Promise<string | undefined> {
	const settings = await h.host.registry(SessionSettings, context);
	return settings.value?.known === true ? settings.value.model?.model : undefined;
}

it("goes back to the first model once it isn't out, but never undoes a person's pick", async () => {
	await usePreset({ paid: true });
	h.respond([reply({ error: "Monthly usage limit reached" }), reply({ text: "ok" })]);
	await h.ask("hi", context);
	await settled();
	assert.equal(await modelNow(), "faux-thinking");
	const tools = { ...nothingOut(), presets: presetsNow };
	await server((ctx) => home({ session: h.session, tools }, ctx));
	await new Promise((done) => setTimeout(done, 300));
	assert.equal(await modelNow(), "faux-1");
	// A person picks the fallback: the chat isn't on the model we set, so it stays.
	const agent = await server(async (ctx) => {
		const list = await ctx.get(ThingsList, { workspace: h.session, kind: AgentKind.name, from: "" });
		const { rows } = await until(list.list, ({ rows }) => rows.length > 0, ctx);
		return idOf(AgentKind, rows[0]!)!;
	});
	await server(async (ctx) => {
		const held = await ctx.get(AgentKind.contract, { workspace: h.session, thing: agent });
		await held.setModel!({ conversation: "1" as never, model: fallback }, ctx);
	});
	await server((ctx) => home({ session: h.session, tools }, ctx));
	await new Promise((done) => setTimeout(done, 300));
	assert.equal(await modelNow(), "faux-thinking");
});

it("chooses a main's and a thread's model and effort", async () => {
	const [a, b, c] = ["opus", "sonnet", "haiku"].map((id) => ({
		...first,
		model: ids.model(id),
		thinking: "high" as const,
	}));
	const settings: Presets = {
		presets: [
			{ name: "powerful", description: "", main: [a!], threads: [[b!, c!], [a!]], paid: false },
			{ name: "local", description: "private", main: [c!], threads: [], paid: false },
		],
		main: "powerful",
		model: "auto",
		effort: "auto",
	};
	async function chosen(args: { from: SessionId | null; model?: string; effort?: "low" }, now = settings) {
		const tools = { ...nothingOut(), presets: async () => now };
		const all = { parent: a!, model: undefined, effort: undefined, ...args, tools };
		const { model } = await server((ctx) => choose(all, ctx));
		return `${model?.model}:${model?.thinking}`;
	}
	assert.equal(await chosen({ from: null }), "opus:high");
	await assert.rejects(chosen({ from: h.session }), /Auto requires an effort level/);
	assert.equal(await chosen({ from: h.session }, { ...settings, effort: "default" }), "sonnet:high");
	assert.equal(await chosen({ from: h.session, model: "opus", effort: "low" }), "opus:low");
	assert.equal(await chosen({ from: h.session, model: "local", effort: "low" }), "haiku:low");
	assert.equal(await chosen({ from: h.session }, { ...settings, effort: "max" }), "sonnet:max");
	assert.equal(await chosen({ from: h.session, effort: "low" }, { ...settings, effort: "max" }), "sonnet:low");
	assert.equal(await chosen({ from: h.session, effort: "low" }, NONE), "opus:low");
	await assert.rejects(
		chosen({ from: h.session, model: "gpt", effort: "low" }),
		/Choices: powerful, sonnet, opus, local/,
	);
	assert.match(wordsOf({ settings, preset: "powerful" }), /new thread: sonnet \(default\), opus\. Pick/);
	assert.match(
		wordsOf({ settings: { ...settings, model: "default" }, preset: "powerful" }),
		/unless the user names one/,
	);
	assert.match(wordsOf({ settings: NONE, preset: "" }), /Auto: choose a level/);
});

it("a new main and the thread it starts run on the preset's models", async () => {
	const by = await machineOwner(t, context);
	const start = callAnswer("threads", { action: "new", name: "dig", message: "Dig.", effort: "low" });
	const provider = await server(async (ctx) => {
		const pi = await (await ctx.get(Things, {})).pi({}, ctx);
		return testModelProvider(t, { workspace: pi, by, script: [start, "ok"] }, context);
	});
	const main = { provider, model: ids.model("faux-1"), thinking: "off" as const };
	const thread = { provider, model: ids.model("faux-thinking"), thinking: "high" as const };
	const client = await t.client(by, context);
	const session = await client.root(async (ctx) => {
		const pi = await server(async (root) => (await root.get(Things, {})).pi({}, root));
		const thing = await server(async (root) => (await root.get(OneThing, { kind: PresetsKind.name })).thing.value);
		const held = await ctx.get(PresetsKind.contract, { workspace: pi, thing: thing as never });
		await held.save!({ preset: { name: "p", description: "", main: [main], threads: [[thread]], paid: false } }, ctx);
		await held.set!({ main: "p" }, ctx);
		const { session } = await (await ctx.get(Mains, {})).open({ place: pi }, ctx);
		const feed = await ctx.get(AgentConversation, { session: session as SessionId, conversation: "1" as never });
		await withTicks(feed, "send")!.submit({ parts: ["dig"], whenBusy: "steer", requestId: uuidv7() }, ctx);
		return session as SessionId;
	}, context);
	for (let tries = 0; ; tries++) {
		const found = await server(async (ctx) => {
			const chats = await (await ctx.get(CoreStore, {})).chatsOf({ owner: by.person }, ctx);
			const store = await ctx.get(RoutedStore, {});
			return Promise.all(chats.map(async ({ session }) => (await store.of({ session }, ctx))?.model));
		});
		if (found.length === 2 && found[1] != null) {
			assert.deepEqual(found, [main, { ...thread, thinking: "low" }]);
			break;
		}
		assert.ok(tries < 100, JSON.stringify(found));
		await new Promise((done) => setTimeout(done, 100));
	}
	// The person moves main to another preset from its composer.
	await client.root(async (ctx) => {
		const pi = await server(async (root) => (await root.get(Things, {})).pi({}, root));
		const thing = await server(async (root) => (await root.get(OneThing, { kind: PresetsKind.name })).thing.value);
		const held = await ctx.get(PresetsKind.contract, { workspace: pi, thing: thing as never });
		await held.save!({ preset: { name: "q", description: "", main: [thread], threads: [], paid: false } }, ctx);
		const chat = await ctx.get(ChatPreset, { session });
		assert.equal(await until(chat.preset, () => true, ctx), "p");
		await chat.use({ preset: "q" }, ctx);
		assert.equal(await until(chat.preset, (name) => name === "q", ctx), "q");
	}, context);
	const model = await server(async (ctx) => (await (await ctx.get(RoutedStore, {})).of({ session }, ctx))?.model);
	assert.deepEqual(model, thread);
});

it("a new main and thread never start on a fallback billed per token without a yes", async () => {
	// Models that every new chat is offered. A chat finds the first used up, for every chat of the server.
	const by = await machineOwner(t, context);
	const client = await t.client(by, context);
	const start = callAnswer("threads", { action: "new", name: "dig", message: "Dig.", effort: "low" });
	const pi = await server(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	const provider = await testModelProvider(t, { workspace: pi, by, script: [start, "ok"] }, context);
	const starter = { ...first, provider };
	first = { ...first, provider: await testModelProvider(t, { workspace: pi, by, name: "Metered" }, context) };
	fallback = { ...fallback, provider: first.provider };
	await usePreset({ paid: false });
	await client.root(async (ctx) => {
		await (await ctx.get(ChatPreset, { session: h.session })).use({ preset: "powerful" }, ctx);
	}, context);
	const failure = { choice: first, error: "Monthly usage limit reached", ended: true, entry: 1 };
	const answer = await h.host.root(async (ctx) => (await ctx.get(Router, {})).failed(failure, ctx), context);
	assert.deepEqual(answer, { ask: { preset: "powerful", from: first.model, model: fallback } });

	// A new main stays on the first model. Then it moves to a preset whose model starts a thread on the same chain.
	await savePreset({
		preset: { name: "starter", description: "", main: [starter], threads: [[first, fallback]], paid: false },
	});
	const modelOf = (session: SessionId) =>
		server(async (ctx) => (await (await ctx.get(RoutedStore, {})).of({ session }, ctx))?.model);
	const main = await client.root(async (ctx) => {
		const thing = await server(async (root) => (await root.get(OneThing, { kind: PresetsKind.name })).thing.value);
		await (await ctx.get(PresetsKind.contract, { workspace: pi, thing: thing as never })).set!(
			{ main: "powerful" },
			ctx,
		);
		const session = (await (await ctx.get(Mains, {})).open({ place: pi }, ctx)).session as SessionId;
		assert.deepEqual(await modelOf(session), first);
		await (await ctx.get(ChatPreset, { session })).use({ preset: "starter" }, ctx);
		const feed = await ctx.get(AgentConversation, { session, conversation: "1" as never });
		await withTicks(feed, "send")!.submit({ parts: ["dig"], whenBusy: "steer", requestId: uuidv7() }, ctx);
		return session;
	}, context);
	for (let tries = 0; ; tries++) {
		const chats = await server(async (ctx) => (await ctx.get(CoreStore, {})).chatsOf({ owner: by.person }, ctx));
		const thread = chats.find(({ session, role }) => role === "thread" && session !== main);
		const model = thread === undefined ? undefined : await modelOf(thread.session);
		if (model != null) {
			assert.deepEqual(model, { ...first, thinking: "low" });
			break;
		}
		assert.ok(tries < 100, "the thread started");
		await new Promise((done) => setTimeout(done, 100));
	}

	// With the preset's yes the fallback is taken; without it, a later fallback on a subscription is.
	const subscription = { ...first, model: ids.model("subscription") };
	async function chosen({ paid }: { paid: boolean }) {
		const preset = {
			name: "p",
			description: "",
			main: [first, fallback, { ...subscription, provider }],
			threads: [],
			paid,
		};
		const tools = {
			...nothingOut(),
			out: new Map([[`${first.provider}/${first.model}`, epochNow() + 60_000]]),
			presets: async () => ({ ...NONE, presets: [preset], main: "p" }),
			provider: async ({ thing }: { thing: string }) =>
				({ info: constant({ method: thing === provider ? "oauth" : "api_key" }) }) as never,
		};
		const args = { from: null, parent: null, model: undefined, effort: undefined, tools };
		return (await server((ctx) => choose(args, ctx))).model?.model;
	}
	assert.equal(await chosen({ paid: true }), "faux-thinking");
	assert.equal(await chosen({ paid: false }), "subscription");
});

async function savePreset({ preset, was }: { preset: Preset; was?: string }): Promise<void> {
	await server(async (ctx) => {
		const pi = await (await ctx.get(Things, {})).pi({}, ctx);
		const one = await ctx.get(OneThing, { kind: PresetsKind.name });
		const held = await ctx.get(PresetsKind.contract, { workspace: pi, thing: one.thing.value as never });
		await held.save!({ preset, ...(was === undefined ? {} : { was }) }, ctx);
	});
}

it("an edited preset keeps its chats: renamed, reordered, and with an archived one among them", async () => {
	await usePreset({ paid: true });
	const store = <T>(act: (store: Reference<typeof RoutedStore>, ctx: Ctx<PiRoamPrincipal>) => Promise<T>) =>
		server(async (ctx) => act(await ctx.get(RoutedStore, {}), ctx));
	// One that is no session any more, as an archived one answers nothing either.
	const gone = "00000000-0000-7000-8000-000000000000" as SessionId;
	await store((rows, ctx) =>
		rows.put({ session: gone, preset: "powerful", chain: "", model: first, effort: "", movedAt: 0 }, ctx),
	);
	const preset: Preset = {
		name: "strong",
		description: "",
		main: [first, fallback],
		threads: [[first, fallback]],
		paid: true,
	};
	await savePreset({ preset, was: "powerful" });
	assert.equal((await store((rows, ctx) => rows.of({ session: h.session }, ctx)))?.preset, "strong");
	// On a thread choice whose order changes: the chat keeps its model and its chain.
	const key = `${first.provider}/${first.model}`;
	await store((rows, ctx) =>
		rows.put({ session: h.session, preset: "strong", chain: key, model: first, effort: "", movedAt: 0 }, ctx),
	);
	await savePreset({ preset: { ...preset, threads: [[fallback, first]] } });
	const row = await store((rows, ctx) => rows.of({ session: h.session }, ctx));
	assert.deepEqual([row?.chain, row?.model.model], [`${fallback.provider}/${fallback.model}`, "faux-1"]);
});

it("the effort set for a chat goes along to its fallback", async () => {
	await usePreset({ paid: true });
	await server((ctx) => setEffort({ session: h.session, effort: "high" }, ctx));
	h.respond([reply({ error: "Monthly usage limit reached" }), reply({ text: "ok" })]);
	await h.ask("hi", context);
	await settled();
	const row = await server(async (ctx) => (await ctx.get(RoutedStore, {})).of({ session: h.session }, ctx));
	assert.deepEqual([row?.model.model, row?.model.thinking], ["faux-thinking", "high"]);
});

it("reads a subscription's limits, asks its page once for every chat, and keeps them when it fails", async (test) => {
	let asked = 0;
	let status = 200;
	const page = {
		limits: [
			{ kind: "session", percent: 42, resets_at: "2030-01-01T00:00:00Z" },
			{ kind: "weekly_scoped", percent: 60, resets_at: null, scope: { model: { display_name: "Sonnet" } } },
		],
	};
	test.mock.method(globalThis, "fetch", async () => {
		asked++;
		return Response.json(page, { status });
	});
	const tools = {
		...nothingOut(),
		presets: presetsNow,
		provider: async () =>
			({
				info: constant({ method: "oauth", providerType: "anthropic" }),
				authorize: async () => ({ auth: { apiKey: "token" } }),
			}) as never,
	};
	function read({ within }: { within: number }) {
		return server((ctx) => limitsOf({ session: h.session, choice: first, tools, within }, ctx));
	}
	const windows = [
		{ name: "5h", used: 42, resetsAt: Date.parse("2030-01-01") },
		{ name: "Sonnet week", used: 60, resetsAt: null, scope: "Sonnet" },
	];
	const [one, two] = await Promise.all([read({ within: 60_000 }), read({ within: 60_000 })]);
	assert.deepEqual([one?.windows, one?.failed, two?.windows, asked], [windows, false, windows, 1]);
	status = 429;
	const old = await read({ within: 0 });
	assert.deepEqual([old?.windows, old?.failed, old?.checkedAt], [windows, true, one?.checkedAt]);
});

it("only the Codex login reads ChatGPT usage limits", async (test) => {
	const account = Buffer.from(JSON.stringify({ "https://api.openai.com/auth": { chatgpt_account_id: "account" } }));
	const token = `header.${account.toString("base64url")}.signature`;
	const fetch = test.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
		assert.equal(url, "https://chatgpt.com/backend-api/wham/usage");
		const headers = new Headers(init.headers);
		assert.equal(headers.get("authorization"), `Bearer ${token}`);
		assert.equal(headers.get("chatgpt-account-id"), "account");
		return Response.json({
			rate_limit: {
				primary_window: { used_percent: 8, limit_window_seconds: 18_000, reset_at: 1_900_000_000 },
				secondary_window: { used_percent: 12, limit_window_seconds: 604_800, reset_at: 1_900_600_000 },
			},
		});
	});
	async function read({ providerType }: { providerType: string }) {
		const tools = {
			...nothingOut(),
			presets: presetsNow,
			provider: async () =>
				({
					info: constant({ method: "oauth", providerType }),
					authorize: async () => ({ auth: { apiKey: token } }),
				}) as never,
		};
		return server((ctx) => limitsOf({ session: h.session, choice: first, tools, within: 0 }, ctx));
	}
	assert.equal(await read({ providerType: "openai" }), null);
	assert.equal(fetch.mock.callCount(), 0);
	assert.deepEqual((await read({ providerType: "openai-codex" }))?.windows, [
		{ name: "5h", used: 8, resetsAt: 1_900_000_000_000 },
		{ name: "Week", used: 12, resetsAt: 1_900_600_000_000 },
	]);
	assert.equal(fetch.mock.callCount(), 1);
});

it("a chat on a provider billed per token has no limits, for a person who may choose its model", async () => {
	const client = await t.client(await machineOwner(t, context), context);
	const limits = await client.root(
		async (ctx) => until((await ctx.get(ChatLimits, { session: h.session })).limits, () => true, ctx),
		context,
	);
	assert.equal(limits, null);
});

/** Makes the test's session a main or a thread of the machine's owner. */
async function become({ role }: { role: "main" | "thread" }): Promise<void> {
	const { person } = await machineOwner(t, context);
	await server(async (ctx) => {
		const place = await (await ctx.get(Things, {})).pi({}, ctx);
		const rest = { instructions: "", readOnly: false, own: false, stopping: false, stops: 0, madeAt: epochNow() };
		const chat = { session: h.session, role, name: "chat", place, parent: "" as const, owner: person, ...rest };
		await (await ctx.get(CoreStore, {})).add(chat, ctx);
	});
	await new Promise((done) => setTimeout(done, 300));
}

/** Runs a script as the chat's model does, and gives what the model gets back. */
async function script({ code }: { code: string }): Promise<string> {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage("ok"),
	]);
	assert.equal((await h.ask("the presets", context)).status, "done");
	return h.results().at(-1)!.text;
}

it("a main reads, saves, removes and uses presets by its tools, and hears what was wrong", async () => {
	await become({ role: "main" });
	// Presets are for every chat, so their models come from a provider of Pi, not of the test's session.
	const by = await machineOwner(t, context);
	const provider = await server(async (ctx) => {
		const pi = await (await ctx.get(Things, {})).pi({}, ctx);
		return testModelProvider(t, { workspace: pi, by, script: ["ok"] }, context);
	});
	const model = { ...fallback, provider };
	const preset: Preset = { name: "mine", description: "", main: [model], threads: [[model]], paid: false };
	const tool = (name: string, args: object) =>
		`await tools.continuo__presets__presets__${name}(${JSON.stringify(args)})`;
	await script({ code: `${tool("save", { preset })}; ${tool("save", { preset: { ...preset, name: "other" } })};` });
	assert.match(await script({ code: `return ${tool("read", {})};` }), /"mine".*"other"/s);
	await script({ code: tool("remove", { name: "other" }) });
	assert.deepEqual(await server(presetsNow), { ...NONE, presets: [preset] });

	const wrongModel = { ...preset, main: [{ ...model, model: "gpt" }] };
	assert.match(await script({ code: tool("save", { preset: wrongModel }) }), /no model "gpt".*faux-1/);
	const wrongProvider = { ...preset, threads: [[{ ...model, provider: "openai" }]] };
	const refused = await script({ code: tool("save", { preset: wrongProvider }) });
	assert.ok(refused.includes('no provider "openai"') && refused.includes(provider), refused);
	assert.match(await script({ code: tool("remove", { name: "other" }) }), /no preset other\. Presets: mine/);
	assert.match(await script({ code: tool("save", { preset, was: "other" }) }), /no preset other\. Presets: mine/);
	assert.deepEqual((await server(presetsNow)).presets, [preset]);

	// It is a main, so it moves too, in the middle of its run.
	await script({ code: tool("set", { main: "mine", effort: "low" }) });
	assert.deepEqual(await server(presetsNow), { presets: [preset], main: "mine", model: "auto", effort: "low" });
	const row = await server(async (ctx) => (await ctx.get(RoutedStore, {})).of({ session: h.session }, ctx));
	assert.deepEqual([row?.preset, row?.model], ["mine", model]);
});

it("a main previews and adopts a direct-model thread on its matching chain, keeping its effort through fallback", async () => {
	await become({ role: "main" });
	const thread = await testHarness(t, { plugins: [CORE, ROOT], settings: "agent thing" }, context);
	try {
		const settings = await until(
			await thread.host.registry(SessionSettings, context),
			(now) => now?.known === true,
			context,
		);
		const selected = (settings as { model: ModelChoice }).model;
		const next = { ...selected, model: fallback.model, thinking: "high" as const };
		await server(async (ctx) => {
			const store = await ctx.get(CoreStore, {});
			const main = (await store.chat({ session: h.session }, ctx))!;
			await store.add({ ...main, role: "thread", session: thread.session, name: "legacy", parent: h.session }, ctx);
		});
		await savePreset({
			preset: { name: "mine", description: "", main: [next], threads: [[next], [selected, next]], paid: true },
		});
		function adopt({ apply }: { apply: boolean }) {
			return script({
				code: `return await tools.continuo__presets__presets__adopt({ preset: "mine", apply: ${apply} });`,
			});
		}
		function route() {
			return server(async (ctx) => (await ctx.get(RoutedStore, {})).of({ session: thread.session }, ctx));
		}
		assert.match(await adopt({ apply: false }), /"status":\s*"ready"/);
		assert.equal(await route(), null);
		assert.match(await adopt({ apply: true }), /"status":\s*"adopted"/);
		assert.deepEqual(await route(), {
			session: thread.session,
			preset: "mine",
			chain: `${selected.provider}/${selected.model}`,
			model: selected,
			effort: selected.thinking,
			movedAt: 0,
		});
		assert.match(await adopt({ apply: true }), /"status":\s*"routed"/);

		thread.respond([reply({ error: "Monthly usage limit reached" }), reply({ text: "continues" })]);
		await thread.ask("carry on", context);
		await settled({ harness: thread });
		assert.deepEqual(asked, [selected.model, next.model]);
		assert.deepEqual((await route())?.model, { ...next, thinking: selected.thinking });
	} finally {
		await thread.close(context);
	}
});

it("a thread has no presets tools, and the server refuses its worker", async () => {
	await become({ role: "thread" });
	const names = await script({ code: "return Object.keys(tools).join();" });
	assert.ok(!names.includes("continuo__presets"), names);
	const preset: Preset = { name: "mine", description: "", main: [first], threads: [], paid: true };
	const calls = [
		(ctx: Ctx<PiRoamPrincipal>) => ctx.get(MainPresets, {}).then((presets) => presets.save({ preset }, ctx)),
		(ctx: Ctx<PiRoamPrincipal>) => ctx.get(MainPresets, {}).then((presets) => presets.set({ effort: "low" }, ctx)),
		(ctx: Ctx<PiRoamPrincipal>) => ctx.get(MainPresets, {}).then((presets) => presets.remove({ name: "x" }, ctx)),
		(ctx: Ctx<PiRoamPrincipal>) =>
			ctx.get(MainPresets, {}).then((presets) => presets.adopt({ preset: "mine", apply: true }, ctx)),
	];
	for (const call of calls) {
		await assert.rejects(h.host.root<object>(call, context), /only a main changes the presets/);
	}
	assert.deepEqual(await server(presetsNow), NONE);
});

it("a main's subagent may not change the presets", async () => {
	await become({ role: "main" });
	const spawn = 'await tools.pi__subagents__tools__spawn({ name: "helper", task: "Help." });';
	const change = 'await tools.continuo__presets__presets__set({ effort: "low" });';
	let heard = "";
	// The main and its helper share one model: whoever hasn't run its script yet runs it, the helper by its task.
	const answer = (request: { messages: unknown }) => {
		const said = JSON.stringify(request.messages);
		const helper = !said.includes("Get help.");
		if (helper && said.includes("toolResult")) {
			heard = said;
		}
		return said.includes("toolResult")
			? fauxAssistantMessage("ok")
			: fauxAssistantMessage([fauxToolCall("codemode", { code: helper ? change : spawn })], {
					stopReason: "toolUse",
				});
	};
	h.respond(Array.from({ length: 6 }, () => answer) as never);
	await h.ask("Get help.", context);
	for (let tries = 0; heard === "" && tries < 50; tries++) {
		await new Promise((done) => setTimeout(done, 100));
	}
	assert.match(heard, /continuo__presets__presets__set does not exist/);
	assert.deepEqual(await server(presetsNow), NONE);
});
