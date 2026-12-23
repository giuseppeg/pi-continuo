// A background command in a real browser: its lines hide the bubble by Pi Roam's own marks, so an update of
// it may break it. The browser needs PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN.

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
const COMMAND = {
	command: "echo digging; echo deeper; sleep 1; exit 3",
	background: true,
	description: "Dig a hole",
	next: "fill it",
};

it("draws a numbered launch and exit for a background command", { skip: NO_BROWSER }, async () => {
	const plugins = [fileURLToPath(new URL("../", import.meta.url)), TEST_MODEL_PROVIDER];
	const page = await openPage(
		{ plugins, as: owner, viewport: DESKTOP, allowWarnings: "Pi Roam's own page warns" },
		context,
	);
	try {
		const { server, browser, as } = page;
		const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		const provider = await testModelProvider(
			server,
			{ workspace: pi, by: as, script: [callAnswer("bash", COMMAND), "Started.", "It failed."] },
			context,
		);
		await server.host.root(async (ctx) => {
			const one = await ctx.get(OneThing, { kind: SessionDefaultsKind.name });
			const thing = (await until(one.thing, (id) => id !== "", within("the defaults", ctx))) as never;
			const defaults = await ctx.get(SessionDefaultsKind.contract, { workspace: pi, thing });
			await defaults.setFields!({ model: { provider, model: ids.model("faux-1"), thinking: "off" } }, ctx);
		}, context);
		const client = await server.client(as, context);
		const session = await client.root(
			async (ctx) => (await (await ctx.get(Mains, {})).open({ place: pi }, ctx)).session as string,
			context,
		);
		await page.open(`/w/${pi}/${session}`);
		await browser.wait(`document.querySelector('[data-composer-attach]') !== null`);

		await browser.type("[data-composer-field] [contenteditable]", "Dig.");
		await browser.enter();
		const launch = "[data-continuo-event]:has([data-continuo-launched])";
		await browser.wait(`document.querySelector('${launch}') !== null`);
		const id = await browser.evaluate<string>(
			`document.querySelector('[data-continuo-launched]').dataset.continuoLaunched`,
		);
		assert.match(id, /^\d+$/);
		assert.equal(
			await browser.evaluate(`document.querySelector('${launch} summary').innerText.replace(/\\s+/g, " ")`),
			`Background job #${id} launched Dig a hole`,
		);
		await browser.click(`${launch} summary`);
		assert.equal(await browser.evaluate(`document.querySelector('${launch} pre').innerText`), `$ ${COMMAND.command}`);

		const line = `[data-continuo-event]:has([data-continuo-ended="${id}"])`;
		await browser.wait(`document.querySelector('${line}') !== null`);
		await browser.wait(`document.querySelectorAll('[data-transcript-answer="final"]').length === 2`);
		assert.equal(
			await browser.evaluate(`document.querySelector('${line} summary').innerText.replace(/\\s+/g, " ")`),
			"Dig a hole exit 3",
		);
		// No sender, no time: the line is all its message shows.
		const shown = `document.querySelector('${line}').closest("[data-transcript-user]").firstElementChild.innerText.trim()`;
		assert.match(await browser.evaluate(shown), /^Dig a hole\s+exit 3$/);
		await browser.click(`${line} summary`);
		assert.match(await browser.evaluate(shown), /echo digging; .*\ndigging\ndeeper[\s\S]*Next: fill it$/);
		assert.deepEqual(browser.errors, []);
	} finally {
		await page.close(context);
	}
});
