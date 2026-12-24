// The answer format on a real server: what a chat's model is told, who may change it, and in a real browser the digest
// and the switch. The digest relies on Pi Roam's own marks, so an update of it may break it. The browser needs
// PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN.

import assert from "node:assert/strict";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, epochNow, until, uuidv7, withTicks } from "@earendil-works/pi-roam/v1";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import {
	DESKTOP,
	ids,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testHarness,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage } from "@earendil-works/pi-roam/v1/worker";
import { Mains } from "../../core/contract.ts";
import { CoreStore } from "../../core/store.ts";
import { ChatFormat, type Format } from "../contract.ts";
import { digestOf } from "../digest.ts";

const CORE = fileURLToPath(new URL("../../core", import.meta.url));
const ROOT = fileURLToPath(new URL("../", import.meta.url));

it("finds the TL;DR and the context as models write them, none in code or a list", () => {
	assert.deepEqual(digestOf({ text: "- done\n\nContext: The build\nwas slow.\n\n**TL;DR:** It is `fast`.\n\n---" }), {
		gist: "It is `fast`.",
		context: "The build\nwas slow.",
	});
	assert.deepEqual(digestOf({ text: "Context: a\nTL;DR b" }), { gist: "b", context: "a" });
	assert.deepEqual(digestOf({ text: "TL;DR first\n\nTL;DR second" }), { gist: "first", context: undefined });
	assert.equal(digestOf({ text: "```\nTL;DR x\n```\n\n- TL;DR y\n\nContext: z" }), undefined);
});

it("tells a chat its format, a flip from the next request on", async () => {
	const t = await testServer({ plugins: [CORE, ROOT, TEST_MODEL_PROVIDER] }, context);
	const h = await testHarness(t, { plugins: [CORE, ROOT], settings: "agent thing" }, context);
	try {
		const { person } = await owner(t, context);
		const client = await t.client(await owner(t, context), context);
		async function become({ role, own }: { role: "main" | "thread"; own: boolean }) {
			await t.host.root(async (ctx) => {
				const place = await (await ctx.get(Things, {})).pi({}, ctx);
				const rest = { instructions: "", readOnly: false, stopping: false, stops: 0, madeAt: epochNow() };
				const chat = { session: h.session, role, own, name: "chat", place, parent: "" as const, owner: person };
				await (await ctx.get(CoreStore, {})).add({ ...chat, ...rest }, ctx);
			}, context);
			await new Promise((done) => setTimeout(done, 300));
		}
		async function pick({ format }: { format: Format }) {
			await client.root(
				async (ctx) => (await ctx.get(ChatFormat, { session: h.session })).set({ format }, ctx),
				context,
			);
			await new Promise((done) => setTimeout(done, 300));
		}
		/** What the model is told of the format in its next request. */
		async function told() {
			h.respond([fauxAssistantMessage("ok")]);
			await h.ask("hi", context);
			return h
				.sections()
				.get("answer_format")
				?.match(/Answer format for this chat: \w+|The reply template, for/g);
		}
		assert.equal(await told(), undefined, "none of ours");
		await become({ role: "thread", own: false });
		const auto = ["Answer format for this chat: auto", "The reply template, for"];
		assert.deepEqual(await told(), auto, "a thread another chat started, never picked");
		await become({ role: "main", own: false });
		assert.deepEqual(await told(), auto);
		await pick({ format: "digest" });
		assert.deepEqual(await told(), ["Answer format for this chat: digest", "The reply template, for"]);
		await pick({ format: "standard" });
		assert.deepEqual(await told(), ["Answer format for this chat: standard"]);
		await assert.rejects(
			h.host.root(
				async (ctx) => (await ctx.get(ChatFormat, { session: h.session })).set({ format: "auto" }, ctx),
				context,
			),
			/a person picks the answer format/,
		);
	} finally {
		await h.close(context);
		await t.close(context);
	}
});

const LONG = `## What I did

\`\`\`sh
npm test
\`\`\`

Two leftovers.

Context: The build was slow.

TL;DR It is \`fast\` now.

---

Ship it?

- (?) Yes
- ( ) No`;
const SHORT = "- one thing\n\nTL;DR Done.";

const NO_BROWSER = process.env.PI_ROAM_BROWSER_TESTS !== "1" || process.env.CHROMIUM_BIN === undefined;

it("draws a digest with its question, unfolds it, and flips the format", { skip: NO_BROWSER }, async () => {
	const page = await openPage(
		{
			plugins: [CORE, ROOT, TEST_MODEL_PROVIDER],
			as: owner,
			viewport: DESKTOP,
			allowWarnings: "Pi Roam's own page warns",
		},
		context,
	);
	try {
		const { server, browser, as } = page;
		const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		const script = [LONG, SHORT, "Plain."];
		const provider = await testModelProvider(server, { workspace: pi, by: as, script }, context);
		await server.host.root(async (ctx) => {
			const one = await ctx.get(OneThing, { kind: SessionDefaultsKind.name });
			const thing = (await until(one.thing, (id) => id !== "", within("the defaults", ctx))) as never;
			const defaults = await ctx.get(SessionDefaultsKind.contract, { workspace: pi, thing });
			await defaults.setFields!({ model: { provider, model: ids.model("faux-1"), thinking: "off" } }, ctx);
		}, context);
		const client = await server.client(as, context);
		const main = await client.root(
			async (ctx) => (await (await ctx.get(Mains, {})).open({ place: pi }, ctx)).session as never,
			context,
		);
		const say = () =>
			client.root(async (ctx) => {
				const chat = await ctx.get(AgentConversation, { session: main, conversation: "1" as never });
				await withTicks(chat, "send")!.submit({ parts: ["Hi"], whenBusy: "steer", requestId: uuidv7() }, ctx);
			}, context);
		/** What shows of an answer, top to bottom. */
		const shown = (at: number) =>
			browser.evaluate(`[...document.querySelectorAll('[data-transcript-answer="final"]')][${at}].innerText
				.split("\\n").map((line) => line.trim()).filter((line) => line !== "").join(" | ")`) as Promise<string>;
		await say();
		await page.open(`/w/${pi}/${main}`);
		await browser.wait(`document.querySelector('[data-continuo-head]') !== null`);
		await browser.wait(`document.querySelector('[data-continuo-options]') !== null`);
		const folded = await shown(0);
		assert.match(
			folded,
			/^It is fast now\. \| The build was slow\. \| full answer \| Ship it\? \| Yes \| my pick \| No/,
		);
		assert.doesNotMatch(folded, /What I did|npm test|leftovers|TL;DR/);

		await browser.click("[data-continuo-head] button");
		await browser.wait(`document.querySelector('[data-continuo-digest="open"]') !== null`);
		const whole = await shown(0);
		assert.match(whole, /full answer \| What I did \| .*npm test.* \| Two leftovers\. \| Ship it\?/);
		assert.doesNotMatch(whole, /TL;DR|Context:/);

		// Short details start open.
		await say();
		await browser.wait(`document.querySelectorAll('[data-continuo-head]').length === 2`);
		assert.match(await shown(1), /^Done\. \| full answer \| one thing/);
		// Without a TL;DR an answer stays as it is.
		await say();
		await browser.wait(
			`document.querySelectorAll('[data-transcript-answer="final"]')[2]?.innerText.trim().startsWith("Plain.")`,
		);
		assert.equal(await browser.evaluate(`document.querySelectorAll('[data-continuo-head]').length`), 2);

		for (const format of ["standard", "digest", "auto"]) {
			await browser.click("[data-continuo-format]");
			await browser.wait(`document.querySelector('[data-continuo-format="${format}"]:enabled') !== null`);
		}
		await browser.click("[data-continuo-format]");
		await browser.wait(`document.querySelector('[data-continuo-format="standard"]') !== null`);
		await page.open(`/w/${pi}/${main}`);
		await browser.wait(`document.querySelector('[data-continuo-format="standard"]') !== null`);
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});
