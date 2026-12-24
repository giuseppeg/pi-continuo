// The lines between chats in a real browser: a thread started, messages both ways and the report, and that a name opens
// its chat. It relies on Pi Roam's own marks. The browser needs PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN.

import assert from "node:assert/strict";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	DESKTOP,
	ids,
	openPage,
	owner,
	TEST_MODEL_PROVIDER,
	testModelProvider,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { Mains } from "../contract.ts";

const NO_BROWSER = process.env.PI_ROAM_BROWSER_TESTS !== "1" || process.env.CHROMIUM_BIN === undefined;

// Main and the thread follow the same script. What only the other may do is refused, and they go on.
const SCRIPT = [
	callAnswer("threads", {
		action: "new",
		effort: "default",
		name: "dig",
		message: "Dig it.\n\nWith `care`.",
		next: "Fill it.",
	}),
	callAnswer("threads", { action: "send", name: "main", message: "Which spade?" }),
	callAnswer("codemode", {
		code: `return await tools.threads({ action: "send", name: "dig", message: "The big one. ".repeat(50) })`,
	}),
	"Dug.",
];

it("draws what goes between chats, each name opening its chat", { skip: NO_BROWSER }, async () => {
	const plugins = [fileURLToPath(new URL("../", import.meta.url)), TEST_MODEL_PROVIDER];
	const page = await openPage(
		{ plugins, as: owner, viewport: DESKTOP, allowWarnings: "Pi Roam's own page warns" },
		context,
	);
	try {
		const { server, browser, as } = page;
		const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		const provider = await testModelProvider(server, { workspace: pi, by: as, script: SCRIPT }, context);
		await server.host.root(async (ctx) => {
			const one = await ctx.get(OneThing, { kind: SessionDefaultsKind.name });
			const thing = (await until(one.thing, (id) => id !== "", within("the defaults", ctx))) as never;
			const defaults = await ctx.get(SessionDefaultsKind.contract, { workspace: pi, thing });
			await defaults.setFields!({ model: { provider, model: ids.model("faux-1"), thinking: "off" } }, ctx);
		}, context);
		const client = await server.client(as, context);
		const main = await client.root(
			async (ctx) => (await (await ctx.get(Mains, {})).open({ place: pi }, ctx)).session as string,
			context,
		);
		await page.open(`/w/${pi}/${main}`);
		await browser.wait(`document.querySelector('[data-composer-attach]') !== null`);
		await browser.type("[data-composer-field] [contenteditable]", "Dig.");
		await browser.enter();

		const lines = `[...document.querySelectorAll('[data-continuo-event] summary')].map((line) => line.innerText.replace(/\\s+/g, " ").trim())`;
		const has = (line: string) => browser.wait(`${lines}.some((line) => line.startsWith(${JSON.stringify(line)}))`);
		await has("⎇ dig started Dig it.");
		await has("to dig");
		await has("from dig Which spade?");
		await has("dig done Dug.");

		// The line opens the whole text, without its sender above.
		const started = `[...document.querySelectorAll('[data-continuo-event]')].find((line) => line.innerText.includes("started"))`;
		await browser.evaluate(`${started}.querySelector("summary").click()`);
		assert.equal(await browser.evaluate(`${started}.querySelector("code").innerText`), "care");
		assert.equal(
			await browser.evaluate(
				`[...document.querySelectorAll('[data-transcript-user]:has([data-continuo-event]) [data-transcript-sender]')].some((sender) => sender.checkVisibility())`,
			),
			false,
		);
		// All names in main lead to the thread, and the thread's lead back.
		const targets = `[...new Set([...document.querySelectorAll('[data-continuo-open-chat]')].map((name) => name.dataset.continuoOpenChat))]`;
		const [thread, ...others] = await browser.evaluate<string[]>(targets);
		assert.deepEqual(others, []);
		await browser.evaluate(`${started}.querySelector("button").click()`);
		await browser.wait(`location.pathname.includes(${JSON.stringify(thread)})`);
		await has("from main Dig it.");
		await has("to main Which spade?");
		await browser.evaluate(`document.querySelector('[data-continuo-open-chat="${main}"]').click()`);
		await browser.wait(`location.pathname.includes(${JSON.stringify(main)})`);
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});
