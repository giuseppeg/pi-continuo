// The lines between a chat and its subagents in a real browser. It relies on Pi Roam's own marks. The browser needs
// PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN.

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

// Main and the subagent follow the same script. A subagent may start none, so its own try fails, and it goes on.
const TASK = `Dig it.\\n\\n${"Deeper. ".repeat(20)}\\n\\n`.repeat(20);
const SCRIPT = [
	callAnswer("codemode", {
		code: `return await tools.pi__subagents__tools__spawn({ name: "scout", task: "${TASK}The end." })`,
	}),
	`Dug, ${"and deeper ".repeat(30)}\n\n${"With `care`.\n\n".repeat(20)}`,
];

it("draws what goes between a chat and its subagents the same way", { skip: NO_BROWSER }, async () => {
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

		// Pi Roam's marks: a message, and our line in it.
		const said = `[...document.querySelectorAll('[data-transcript-user]:has([data-continuo-said])')]`;
		const line = (start: string) =>
			`${said}.find((each) => each.innerText.replace(/\\s+/g, " ").trim().startsWith(${JSON.stringify(start)}))`;
		const height = (start: string) => browser.evaluate<number>(`${line(start)}.getBoundingClientRect().height`);

		await browser.wait(`${line("scout done Dug,")} !== undefined`);
		assert.ok((await height("scout done")) < 30);
		const toggle = `${line("scout done")}.querySelector("[data-continuo-said-toggle]").click()`;
		await browser.evaluate(toggle);
		await browser.wait(`${line("scout done")}.getBoundingClientRect().height > 800`);
		await browser.evaluate(toggle);
		await browser.wait(`${line("scout done")}.getBoundingClientRect().height < 30`);
		// Pi Roam opens a message found by a search by its own Show more.
		await browser.evaluate(`${line("scout done")}.querySelector("button[aria-controls]").click()`);
		await browser.wait(`${line("scout done")}.getBoundingClientRect().height > 800`);

		// Its name opens it beside the chat, where main's long task is one line too, and opens to its end.
		await browser.evaluate(`${line("scout done")}.querySelector("[data-transcript-sender-open]").click()`);
		await browser.wait(`${line("from main Dig it.")} !== undefined`);
		assert.ok((await height("from main")) < 30);
		await browser.evaluate(`${line("from main")}.querySelector("[data-continuo-said-toggle]").click()`);
		await browser.wait(`${line("from main")}.getBoundingClientRect().height > 1500`);
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});
