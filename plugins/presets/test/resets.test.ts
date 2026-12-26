// A saved Codex reset on a real server: the fake provider says it is a Codex sign-in, and ChatGPT's pages are faked.

import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, it, mock } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	editor,
	obj,
	type PiRoamPrincipal,
	plugin,
	Request,
	RequestInbox,
	type Static,
	until,
} from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { ModelProvider } from "@earendil-works/pi-roam/v1/providers";
import { makeThing, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, ROOT_CONVERSATION_ID } from "@earendil-works/pi-roam/v1/worker";
import { SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { ChatPreset, PresetsKind, SavedReset } from "../contract.ts";
import { Router } from "../own.ts";
import { RoutedStore } from "../store.ts";

const CORE = fileURLToPath(new URL("../../core", import.meta.url));
const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The kind of the changed copy of the fake provider, as its contract names it. */
const Codex = plugin("test.codex").thing("faux", {
	implements: ModelProvider,
	version: 1,
	make: { atLeast: editor, for: "people" },
	ticks: {},
	input: obj({}),
});

let codex: string;
let t: TestServer;
let h: TestHarness;
let first: ModelChoice;
let fallback: ModelChoice;

/** ChatGPT's side: how much is used, whether its pages answer, and what was asked of the reset. */
let used: number;
let usageStatus: number;
let consume: () => Promise<Response>;
let spent: { redeem_request_id: string; credit_id: string }[];

before(async () => {
	codex = await mkdtemp(join(tmpdir(), "continuo-codex-"));
	await cp(TEST_MODEL_PROVIDER, codex, { recursive: true });
	const claims = Buffer.from(JSON.stringify({ "https://api.openai.com/auth": { chatgpt_account_id: "account" } }));
	for (const [file, from, to] of [
		["plugin.json", '"pi.test-model-provider"', '"test.codex", "version": "1.0.0"'],
		["contract.ts", "pi.test-model-provider", "test.codex"],
		["server.ts", "providerType: FAUX_PROVIDER", 'providerType: "openai-codex" as never'],
		["server.ts", '"api_key" as const', '"oauth" as const'],
		["server.ts", 'apiKey: "test"', `apiKey: "header.${claims.toString("base64url")}.signature"`],
	] as const) {
		const code = await readFile(join(codex, file), "utf8");
		assert.ok(code.includes(from), from);
		await writeFile(join(codex, file), code.replace(from, to));
	}
});
after(() => rm(codex, { recursive: true }));

beforeEach(async () => {
	used = 100;
	usageStatus = 200;
	spent = [];
	consume = async () => {
		used = 0;
		return Response.json({ code: spent.length === 1 ? "reset" : "already_redeemed", windows_reset: 1 });
	};
	const real = globalThis.fetch;
	mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
		const page = `${url}`.split("https://chatgpt.com/backend-api/wham/")[1];
		if (page === undefined) {
			return real(url, init);
		}
		assert.equal(new Headers(init.headers).get("chatgpt-account-id"), "account");
		if (page === "usage") {
			const week = { used_percent: used, limit_window_seconds: 604_800, reset_at: 1_900_000_000 };
			return Response.json(
				{ rate_limit: { primary_window: week, secondary_window: null } },
				{ status: usageStatus },
			);
		}
		if (page === "rate-limit-reset-credits") {
			const credit = { reset_type: "codex_rate_limits", status: "available", expires_at: "2099-02-01T00:00:00Z" };
			return Response.json({
				available_count: 2,
				credits: [
					{ ...credit, id: "used", status: "redeemed", expires_at: "2098-01-01T00:00:00Z" },
					{ ...credit, id: "later" },
					{ ...credit, id: "sooner", expires_at: "2099-01-01T00:00:00Z" },
				],
			});
		}
		assert.equal(page, "rate-limit-reset-credits/consume");
		spent.push(JSON.parse(init.body as string));
		return consume();
	});
	t = await testServer({ plugins: [CORE, ROOT, codex, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [CORE, ROOT, codex], settings: "agent thing" }, context);
	const settings = await until(await h.host.registry(SessionSettings, context), (now) => now?.known === true, context);
	const by = await machineOwner(t, context);
	const pi = await server(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
	await server(async (ctx) => {
		const make = { workspace: pi, name: "Codex", input: {}, by: { kind: "person" as const, person: by.person } };
		const { thing } = await makeThing(await ctx.get(Things, {}), Codex, make, ctx);
		first = { ...(settings as { model: ModelChoice }).model, provider: thing as never };
		fallback = { ...first, model: ids.model("faux-thinking") };
		const one = await ctx.get(OneThing, { kind: PresetsKind.name });
		const presets = (await until(one.thing, (id) => id !== "", ctx)) as never;
		const preset = { name: "powerful", description: "", main: [first, fallback], threads: [], paid: false };
		await (await ctx.get(PresetsKind.contract, { workspace: pi, thing: presets })).save!({ preset }, ctx);
	});
	await (await t.client(by, context)).root(async (ctx) => {
		await (await ctx.get(ChatPreset, { session: h.session })).use({ preset: "powerful" }, ctx);
	}, context);
	await new Promise((done) => setTimeout(done, 300));
});
afterEach(async () => {
	mock.restoreAll();
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

function server<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return t.host.root(fn, context);
}

const limit = () =>
	fauxAssistantMessage("", {
		stopReason: "error",
		errorMessage: "You have hit your ChatGPT usage limit (plus plan).",
	});

async function ask(): Promise<void> {
	await h.ask("hi", context);
	const { durable } = await h.harness(context);
	await new Promise((done) => setTimeout(done, 1000));
	await (await durable.conversation(ROOT_CONVERSATION_ID, context))!.waitForIdle(context);
	await new Promise((done) => setTimeout(done, 300));
}

/** The open questions about a reset, and what their form does on "Use the free reset". */
async function questions() {
	const client = await t.client(await machineOwner(t, context), context);
	const rows = await client.root(async (ctx) => {
		const page = await (await ctx.get(RequestInbox, {})).actionablePage({ limit: 10 }, ctx);
		return Promise.all(
			page.rows
				.filter(({ type }) => type === SavedReset.name)
				.map(async ({ request }) => {
					const read = await (await ctx.get(Request, { request })).read!({}, ctx);
					return { request, input: read.input as Static<typeof SavedReset.input> };
				}),
		);
	}, context);
	return rows.map(({ request, input }) => ({
		input,
		use: () =>
			client.root(async (ctx) => {
				const { model, offer, stopped } = input;
				const chat = await ctx.get(ChatPreset, { session: h.session });
				await chat.applyReset({ request, model, credit: offer.credit, stopped }, ctx);
			}, context),
	}));
}

function route() {
	return server(async (ctx) => (await ctx.get(RoutedStore, {})).of({ session: h.session }, ctx));
}

it("goes on on the fallback and asks once; a yes uses the reset once and brings the chat back", async () => {
	h.respond([limit(), fauxAssistantMessage("from the fallback")]);
	await ask();
	assert.equal((await route())?.model.model, "faux-thinking");
	const [question, ...more] = await questions();
	assert.equal(more.length, 0);
	assert.deepEqual(question!.input, {
		offer: { credit: "sooner", expiresAt: Date.parse("2099-01-01"), refillsAt: 1_900_000_000_000 },
		model: first,
		stopped: false,
		paid: null,
	});
	// Another chat on the same login stays quiet, unless it has nothing to go on with.
	const offered = (stopped: boolean) =>
		h.host.root(async (ctx) => (await ctx.get(Router, {})).resetOffer({ choice: first, stopped }, ctx), context);
	assert.equal(await offered(false), null);
	assert.equal((await offered(true))?.credit, "sooner");

	// Nothing is used while the page doesn't answer, and an answer that got lost is asked again with the same key.
	usageStatus = 500;
	await assert.rejects(question!.use(), /reset wasn't used/);
	assert.equal(spent.length, 0);
	usageStatus = 200;
	const works = consume;
	consume = async () => Response.json({ code: "unheard_of" });
	await assert.rejects(question!.use(), /didn't apply the reset \(unheard_of\)/);
	assert.equal((await route())?.model.model, "faux-thinking");
	consume = works;
	await Promise.all([question!.use(), question!.use()]);
	assert.ok(spent.length >= 2);
	assert.equal(new Set(spent.map((body) => JSON.stringify(body))).size, 1);
	assert.equal(spent[0]!.credit_id, "sooner");
	assert.match(spent[0]!.redeem_request_id, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
	assert.deepEqual([(await route())?.model.model, (await route())?.movedAt], ["faux-1", 0]);
});

it("a stopped chat goes on after a yes, and a limit that refilled by itself uses no reset", async () => {
	h.respond([limit(), limit()]);
	await ask();
	const stopped = (await questions()).find(({ input }) => input.stopped);
	assert.ok(stopped);
	used = 0;
	await stopped.use();
	assert.equal(spent.length, 0);
	assert.equal((await route())?.model.model, "faux-1");
	const control = () => server(async (ctx) => (await ctx.get(SessionControl, { session: h.session })).answer({}, ctx));
	for (let tries = 0; (await control()).answers[0]?.author?.kind !== "plugin"; tries++) {
		assert.ok(tries < 100, "the run went on");
		await new Promise((done) => setTimeout(done, 100));
	}
});
