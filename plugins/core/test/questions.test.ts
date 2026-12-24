// What counts as a question in a reply, and the message its answer becomes. In a real browser, the inputs stand in the
// reply and the picks in the message field: that relies on Pi Roam's own marks and chips, so an update of it may break
// it. The browser needs PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN.

import assert from "node:assert/strict";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until, uuidv7, withTicks } from "@earendil-works/pi-roam/v1";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import {
	DESKTOP,
	ids,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { Mains } from "../contract.ts";
import { gistOf } from "../gist.ts";
import { answerText, questionsOf } from "../questions.ts";

const REPLY = `Two things to settle.

Which color?

- (?) Red, \`#f00\`
- ( ) Blue

Which rooms?

- [?] Hall
- [ ] Bath
- [ ] Attic

An example, no question:

\`\`\`md
- ( ) nothing
\`\`\`

- a plain list

Done so far:

- [x] tests
- [ ] docs

That is all.`;

it("reads a reply's questions, none in a code block, and answers with only what was picked", () => {
	const questions = questionsOf({ text: REPLY });
	assert.deepEqual(questions, [
		{
			text: "Which color?",
			many: false,
			options: [
				{ label: "Red, `#f00`", recommended: true },
				{ label: "Blue", recommended: false },
			],
		},
		{
			text: "Which rooms?",
			many: true,
			options: [
				{ label: "Hall", recommended: true },
				{ label: "Bath", recommended: false },
				{ label: "Attic", recommended: false },
			],
		},
	]);
	assert.equal(answerText({ questions, picks: {} }), "");
	assert.equal(answerText({ questions, picks: { 1: [2, 0] } }), "Which rooms?\n\n- [x] Hall\n- [x] Attic");
});

it("reads options and a TL;DR as models write them, and no checklist or code", () => {
	const [rooms, ...more] = questionsOf({
		text: "1. Which rooms?\n\n    - [ ] Hall\n      the big one\n\n    - [?] Bath\n\nDone:\n\n- [x] tests\n- [ ] docs",
	});
	assert.deepEqual(more, []);
	assert.deepEqual(rooms!.options, [
		{ label: "Hall\nthe big one", recommended: false },
		{ label: "Bath", recommended: true },
	]);
	assert.deepEqual(questionsOf({ text: "Sure?\n\n- ( ) Yes (?)  \n- ( ) (?) No\n- ( ) Why (not)?" })[0]!.options, [
		{ label: "Yes", recommended: true },
		{ label: "No", recommended: true },
		{ label: "Why (not)?", recommended: false },
	]);
	assert.equal(
		gistOf({ text: "Fix it:\n\n```\nTL;DR old\n```\n\n**TL;DR: it is **so** new**\n" }),
		"it is **so** new",
	);
	assert.equal(gistOf({ text: "Fix it:\n\n```\nTL;DR old" }), "Fix it:");
	assert.equal(gistOf({ text: "- a\n\n**TL;DR** it **works**" }), "it **works**");
	assert.equal(questionsOf({ text: "Which?\n\n1. ( ) One\n2. ( ) Two" })[0]!.options.length, 2);
});

const NO_BROWSER = process.env.PI_ROAM_BROWSER_TESTS !== "1" || process.env.CHROMIUM_BIN === undefined;

it("draws the questions in the reply, keeps unsent picks, and sends one message", { skip: NO_BROWSER }, async () => {
	const plugins = [fileURLToPath(new URL("../", import.meta.url)), TEST_MODEL_PROVIDER];
	const page = await openPage(
		{ plugins, as: owner, viewport: DESKTOP, allowWarnings: "Pi Roam's own page warns" },
		context,
	);
	try {
		const { server, browser, as } = page;
		const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		// The second reply mixes a plain item into its list, so it can't be matched.
		const script = [REPLY, "Sure?\n\n- ( ) Yes\n- ( ) No\n- plain", "Third."];
		const provider = await testModelProvider(server, { workspace: pi, by: as, script }, context);
		await server.host.root(async (ctx) => {
			const one = await ctx.get(OneThing, { kind: SessionDefaultsKind.name });
			const thing = (await until(one.thing, (id) => id !== "", within("the defaults", ctx))) as never;
			const defaults = await ctx.get(SessionDefaultsKind.contract, { workspace: pi, thing });
			await defaults.setFields!({ model: { provider, model: ids.model("faux-1"), thinking: "off" } }, ctx);
		}, context);
		const client = await server.client(as, context);
		const session = await client.root(async (ctx) => {
			const main = (await (await ctx.get(Mains, {})).open({ place: pi }, ctx)).session as never;
			const chat = await ctx.get(AgentConversation, { session: main, conversation: "1" as never });
			await withTicks(chat, "send")!.submit({ parts: ["Hi"], whenBusy: "steer", requestId: uuidv7() }, ctx);
			return main as string;
		}, context);
		const picked = `document.querySelectorAll('[data-continuo-options] :checked').length`;
		await page.open(`/w/${pi}/${session}`);
		await browser.wait(`document.querySelector('[data-continuo-questions="reply"]') !== null`);

		// What shows of the reply, top to bottom: the lists gave their places, Pi Roam's card is gone, nothing is picked.
		const shown =
			await browser.evaluate(`[...document.querySelectorAll('[data-transcript-answer="final"] :is(p, ul, pre, [data-continuo-options], [data-continuo-send]), [data-reveal-border]')]
			.filter((part) => part.checkVisibility() && part.parentElement.closest('[data-continuo-options]') === null)
			.sort((one, other) => one.getBoundingClientRect().top - other.getBoundingClientRect().top)
			.map((part) => part.dataset.continuoOptions ?? part.tagName)`);
		assert.deepEqual(shown, ["P", "P", "one", "P", "many", "P", "PRE", "UL", "P", "UL", "P", "BUTTON"]);
		assert.equal(await browser.evaluate(picked), 0);

		// Each question's picks are one chip above the message's words: its × removes it, and it is there after a reload.
		const chips = `[...document.querySelectorAll('[data-continuo-chip]')].map((label) => label.textContent).join("; ")`;
		const check = (at: number) =>
			browser.evaluate(`document.querySelectorAll('[data-continuo-options] input')[${at}].click()`);
		assert.equal(await browser.evaluate(`document.querySelector('[data-continuo-send]').disabled`), true);
		await check(2);
		await browser.wait(`${chips} === "Hall"`);
		await check(4);
		await browser.wait(`${chips} === "Hall, Attic"`);
		await check(1);
		await browser.wait(`${chips} === "Blue; Hall, Attic"`);
		await check(0);
		await browser.wait(`${chips} === "Red, #f00; Hall, Attic" && ${picked} === 3`);
		await browser.click("[data-continuo-chip] button");
		await browser.wait(`${chips} === "Hall, Attic" && ${picked} === 2`);
		await check(1);
		await browser.wait(`${chips} === "Blue; Hall, Attic"`);
		await browser.evaluate(
			`document.documentElement.style.setProperty("--continuo-chat-color", "light-dark(oklch(0.5 0.12 60), oklch(0.75 0.12 60))")`,
		);
		await page.open(`/w/${pi}/${session}`);
		await browser.wait(`${picked} === 3 && ${chips} === "Blue; Hall, Attic"`);
		await browser.wait(`document.querySelector('[data-continuo-send]:enabled') !== null`);
		await browser.type("[data-composer-field] [contenteditable]", "Soon.");
		await browser.wait(`document.querySelector('[data-continuo-send] + *').textContent === "with your message"`);
		await browser.click("[data-continuo-send]");

		// The answer closed the first form; the second reply's form is in the card under it.
		await browser.wait(`document.querySelector('[data-continuo-questions="card"] [data-continuo-send]') !== null`);
		assert.equal(await browser.evaluate(`document.querySelectorAll('[data-continuo-send]').length`), 1);
		assert.equal(await browser.evaluate(chips), "", "sent with the message");
		assert.equal(await browser.evaluate(picked), 3, "an answered question shows what was picked");
		const text = (await browser.evaluate("document.body.innerText")) as string;
		assert.equal(text.includes("Third."), false, "one message, one turn");
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});
