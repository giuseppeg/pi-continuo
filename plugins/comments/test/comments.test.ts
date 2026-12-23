// Commenting in a real browser: it relies on Pi Roam's own marks, chips and selection, so an update of it may break it.
// The browser needs PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN.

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
import { Mains } from "../../core/contract.ts";

const REPLY = "The first passage is about tests.\n\nThe second one:\n\n- alpha\n- beta";

const NO_BROWSER = process.env.PI_ROAM_BROWSER_TESTS !== "1" || process.env.CHROMIUM_BIN === undefined;

it("comments on selected passages and sends them with the words typed", { skip: NO_BROWSER }, async () => {
	const plugins = ["../", "../../core/"].map((path) => fileURLToPath(new URL(path, import.meta.url)));
	const page = await openPage(
		{
			plugins: [...plugins, TEST_MODEL_PROVIDER],
			as: owner,
			viewport: DESKTOP,
			allowWarnings: "Pi Roam's own page warns",
		},
		context,
	);
	try {
		const { server, browser, as } = page;
		const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		const provider = await testModelProvider(server, { workspace: pi, by: as, script: [REPLY, "Done."] }, context);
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
			await withTicks(chat, "send")!.submit({ parts: ["Hello there"], whenBusy: "steer", requestId: uuidv7() }, ctx);
			return main as string;
		}, context);
		await page.open(`/w/${pi}/${session}`);
		await browser.wait(`document.querySelector('[data-transcript-answer="final"]') !== null`);

		const box = `document.querySelector("[data-continuo-comment]")?.dataset.continuoComment`;
		const chips = `[...document.querySelectorAll('[data-continuo-chip]')].map((label) => label.textContent).join("; ")`;
		const select = (what: string) =>
			browser.evaluate(`getSelection().selectAllChildren(document.querySelector('${what}'))`);

		// The offer and the box move nothing: the field stays where it was.
		const field = await browser.box("[data-composer-field]");
		// With the mouse, from the blank right of the words to their start: the offer lies over the passage's end, once the button is let go, not before.
		const { x, y, height } = await browser.box("[data-transcript-markdown] p");
		await browser.drag("[data-transcript-markdown] p", x + 1, y + height / 2, async () => {
			await new Promise((resolve) => setTimeout(resolve, 600));
			assert.equal(await browser.evaluate(box), undefined);
		});
		await browser.wait(`${box} === "offered"`);
		const offer = await browser.box("[data-continuo-comment]");
		const end = await browser.evaluate<number>(
			"[...getSelection().getRangeAt(0).getClientRects()].findLast(({ width }) => width > 0).right",
		);
		assert.ok(offer.x < end && end < offer.x + offer.width, `${offer.x} is not over ${end}`);
		assert.ok(y < offer.y && offer.y < y + height, `${offer.y} is not over the last line`);

		assert.deepEqual(await browser.box("[data-composer-field]"), field);

		// An empty box closes at a press elsewhere, one with words in it stays.
		await browser.click("[data-continuo-comment] button");
		await browser.wait(`${box} === "open" && document.activeElement.tagName === "TEXTAREA"`);
		assert.deepEqual(await browser.box("[data-composer-field]"), field);
		await browser.click("[data-composer-field]");
		await browser.wait(`${box} === undefined`);
		await select("[data-transcript-markdown] p");
		await browser.wait(`${box} === "offered"`);
		await browser.click("[data-continuo-comment] button");
		await browser.type("[data-continuo-comment] textarea", "Which tests?");
		await browser.click("[data-composer-field]");
		await new Promise((resolve) => setTimeout(resolve, 600));
		assert.equal(await browser.evaluate(box), "open");
		await browser.click('[data-continuo-comment] [type="submit"]');
		await browser.wait(`${chips} === "“The first passage is abo…” Which tests?" && ${box} === undefined`);

		// The words typed stay behind the comments, and Enter adds one.
		await browser.type("[data-composer-field] [contenteditable]", "Thanks.");
		for (const comment of ["Drop this", "Keep both"]) {
			await select("[data-transcript-markdown] ul");
			await browser.wait(`${box} === "offered"`);
			await browser.click("[data-continuo-comment] button");
			await browser.type("[data-continuo-comment] textarea", comment);
			await browser.enter();
			await browser.wait(`${chips}.endsWith("“alpha beta” ${comment}")`);
		}
		await browser.click("[data-continuo-chip]:nth-child(2) button");
		await browser.wait(`${chips} === "“The first passage is abo…” Which tests?; “alpha beta” Keep both"`);

		// The person's own message takes none.
		await select('[data-transcript-user="own"] p');
		await new Promise((resolve) => setTimeout(resolve, 600));
		assert.equal(await browser.evaluate(box), undefined);

		await browser.click("[data-composer-send]");
		await browser.wait(`document.querySelectorAll('[data-transcript-answer="final"]').length === 2`);
		const sent = await browser.evaluate(
			`[...[...document.querySelectorAll('[data-transcript-user="own"]')].at(-1).querySelectorAll("[data-transcript-quoted], p")].map((part) => part.textContent)`,
		);
		assert.deepEqual(sent, [
			"The first passage is about tests.",
			"Which tests?",
			"alpha beta",
			"Keep both\n\nThanks.",
		]);
		assert.equal(await browser.evaluate(chips), "", "sent with the message");
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});
