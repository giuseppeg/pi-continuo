// Stop beside Send while a chat works, in a real browser. It needs PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN.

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
import { Mains } from "../../core/contract.ts";

const NO_BROWSER = process.env.PI_ROAM_BROWSER_TESTS !== "1" || process.env.CHROMIUM_BIN === undefined;

it("stops a working chat while something is written, and keeps the text", { skip: NO_BROWSER }, async () => {
	const plugins = [
		...["../../core/", "../"].map((path) => fileURLToPath(new URL(path, import.meta.url))),
		TEST_MODEL_PROVIDER,
	];
	const page = await openPage(
		{ plugins, as: owner, viewport: DESKTOP, allowWarnings: "Pi Roam's own page warns" },
		context,
	);
	try {
		const { server, browser, as } = page;
		const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
		const provider = await testModelProvider(
			server,
			{ workspace: pi, by: as, script: [callAnswer("bash", { command: "sleep 60", description: "Wait" }), "Done."] },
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

		const field = "[data-composer-field] [contenteditable]";
		const buttons = `["[data-composer-stop]", "[data-continuo-composer-stop]", "[data-composer-send]"]
			.map((each) => document.querySelectorAll(each).length).join()`;
		await browser.type(field, "Dig.");
		assert.equal(await browser.evaluate(buttons), "0,0,1");
		await browser.enter();
		await browser.wait(`${buttons} === "1,0,0"`);
		await browser.type(field, "Wait");
		await browser.wait(`${buttons} === "0,1,1"`);
		await browser.click("[data-continuo-composer-stop]");
		await browser.wait(`${buttons} === "0,0,1"`);
		assert.equal(await browser.evaluate(`document.querySelector('${field}').innerText.trim()`), "Wait");
	} finally {
		await page.close(context);
	}
});
