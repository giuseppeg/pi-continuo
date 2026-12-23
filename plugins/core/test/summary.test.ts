// Compaction on a real session worker with a fake model.

import assert from "node:assert/strict";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, epochNow, until } from "@earendil-works/pi-roam/v1";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import {
	CompactionEntry,
	type Conversation,
	fauxAssistantMessage,
	fauxToolCall,
	type Harness,
	InboxDoc,
	ROOT_CONVERSATION_ID,
	UsageDoc,
} from "@earendil-works/pi-roam/v1/worker";
import { SettingsKind } from "../contract.ts";
import { CoreStore } from "../store.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let h: TestHarness;
let durable: Harness;
let root: Conversation;

beforeEach(async () => {
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [ROOT], settings: "agent thing" }, context);
	const { person } = await machineOwner(t, context);
	await t.host.root(async (ctx) => {
		const place = await (await ctx.get(Things, {})).pi({}, ctx);
		const one = await ctx.get(OneThing, { kind: SettingsKind.name });
		const thing = (await until(one.thing, (id) => id !== "", within("the settings", ctx))) as never;
		await (await ctx.get(SettingsKind.contract, { workspace: place, thing })).set!({ compactAt: 60_000 }, ctx);
		const chat = { session: h.session, role: "main", name: "main", place, parent: "", owner: person } as const;
		const rest = { instructions: "", readOnly: false, own: false, stopping: false, stops: 0, madeAt: epochNow() };
		await (await ctx.get(CoreStore, {})).add({ ...chat, ...rest }, ctx);
	}, context);
	await new Promise((done) => setTimeout(done, 500));
	durable = (await h.harness(context)).durable;
	root = (await durable.conversation(ROOT_CONVERSATION_ID, context))!;
});
afterEach(async () => {
	await h?.close(context);
	await t?.close(context);
});

// Once it was cut, and a main forgot its past a bit at a time.
it("the first summary reaches the second one whole", { timeout: 60_000 }, async () => {
	const asked: string[] = [];
	async function spent(): Promise<number> {
		const usage = await durable.snapshot(UsageDoc, root.id, context);
		return Object.values(usage?.models ?? {}).reduce((sum, { totalTokens }) => sum + totalTokens, 0);
	}
	async function compacted(summary: string): Promise<void> {
		const long = `${"word ".repeat(9_000)}THE END OF AN ANSWER`;
		h.respond([fauxAssistantMessage(long), fauxAssistantMessage(long), fauxAssistantMessage(long)]);
		for (const text of ["one", "two", "three"]) {
			await h.ask(text, context);
		}
		h.respond([
			(request: unknown) => {
				asked.push(JSON.stringify(request));
				return fauxAssistantMessage(summary);
			},
		]);
		const before = await spent();
		await durable.waitForTask(await root.compact(undefined, context), context);
		await root.waitForIdle(context);
		assert.ok((await spent()) > before, "the summary's cost counts");
	}
	await compacted(`${"old fact [1-2]\n".repeat(600)}THE LAST LINE [3-4]`);
	await compacted("second");
	assert.equal(asked.length, 2);
	assert.match(asked[1]!, /THE LAST LINE/);
	assert.match(asked[0]!, /THE END OF AN ANSWER/);
});

it("compacts once when the summary is ready while the model still answers", { timeout: 60_000 }, async () => {
	const long = "word ".repeat(18_000);
	h.respond([fauxAssistantMessage(long), fauxAssistantMessage(long)]);
	await h.ask("one", context);
	await h.ask("two", context);
	// The third answer passes the size. The summary is ready only once the model writes the next one, which ends only once
	// the summary waits to be placed.
	const answering = Promise.withResolvers<void>();
	let summaries = 0;
	async function next(request: unknown) {
		if (JSON.stringify(request).includes("<conversation>")) {
			summaries++;
			await answering.promise;
			return fauxAssistantMessage("the summary");
		}
		answering.resolve();
		while (((await durable.snapshot(InboxDoc, root.id, context))?.items.length ?? 0) === 0) {
			await new Promise((done) => setTimeout(done, 20));
		}
		return fauxAssistantMessage("done");
	}
	h.respond([
		fauxAssistantMessage([fauxToolCall("nothing", {}), { type: "text", text: long }], { stopReason: "toolUse" }),
		next,
		next,
		next,
	]);
	await h.ask("three", context);
	await root.waitForIdle(context);
	const { items } = await root.entries({ order: "descending" }, 100, undefined, context);
	assert.equal(items.filter(({ kind }) => kind === CompactionEntry.kind).length, 1);
	assert.equal(summaries, 1);
});
