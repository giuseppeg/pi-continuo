// Attachments above the message's words, in a real browser: it relies on Pi Roam's own chips and marks, so an update of
// it may break it. The browser needs PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN.

import assert from "node:assert/strict";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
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

const NO_BROWSER = process.env.PI_ROAM_BROWSER_TESTS !== "1" || process.env.CHROMIUM_BIN === undefined;

it(
	"keeps attachments above the words, removes and names them, and shows them in the sent message",
	{ skip: NO_BROWSER },
	async () => {
		const plugins = [fileURLToPath(new URL("../", import.meta.url)), TEST_MODEL_PROVIDER];
		const page = await openPage(
			{ plugins, as: owner, viewport: DESKTOP, allowWarnings: "Pi Roam's own page warns" },
			context,
		);
		try {
			const { server, browser, as } = page;
			const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
			const provider = await testModelProvider(server, { workspace: pi, by: as, script: ["Done."] }, context);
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
			// What the person sees of the words: the text less what is hidden.
			const words = `document.querySelector('${field}').innerText.replace(/[\\u200b\\n]/g, "")`;
			const pictures = `[...document.querySelectorAll('[data-continuo-picture]:has(img)')].map((each) => each.dataset.continuoPicture).join()`;
			const attach = (names: string[]) =>
				browser.evaluate(`(async () => {
				const canvas = Object.assign(document.createElement("canvas"), { width: 300, height: 120 });
				const draw = canvas.getContext("2d");
				draw.fillStyle = "teal";
				draw.fillRect(0, 0, 300, 120);
				const bytes = await new Promise((resolve) => canvas.toBlob(resolve));
				const files = new DataTransfer();
				for (const name of ${JSON.stringify(names)}) {
					files.items.add(new File([bytes], name, { type: name.endsWith("png") ? "image/png" : "text/plain" }));
				}
				const input = document.querySelector('[data-composer-field] input[type="file"]');
				input.files = files.files;
				input.dispatchEvent(new Event("change", { bubbles: true }));
			})()`);
			const press = (key: string, modifiers = 0, commands: string[] = []) =>
				browser.call("Input.dispatchKeyEvent", {
					type: "rawKeyDown",
					key,
					code: key,
					windowsVirtualKeyCode: { Backspace: 8, ArrowLeft: 37 }[key],
					modifiers,
					commands,
				});

			// In the middle of the words: the pictures go above them, and two of a name are told apart.
			await browser.type(field, "look here");
			for (let left = 0; left < 4; left++) {
				await press("ArrowLeft", 0, ["moveLeft"]);
			}
			await attach(["image.png", "notes.txt", "image.png"]);
			await browser.wait(`${pictures} === "image.png,image-2.png"`);
			assert.equal(await browser.evaluate(words), "look here");
			assert.equal(
				await browser.evaluate(`document.querySelector('[data-continuo-chip="file"]').textContent`),
				"notes.txt",
			);
			const square = await browser.box("[data-continuo-picture] button");
			assert.equal(square.width, square.height);
			assert.ok(square.y + square.height < (await browser.box(field)).y);

			// Option-click names one in the words, at the caret, a plain one opens it, its × removes it.
			for (let left = 0; left < 4; left++) {
				await press("ArrowLeft", 0, ["moveLeft"]);
			}
			await new Promise((resolve) => setTimeout(resolve, 300));
			const second = await browser.box('[data-continuo-picture="image-2.png"] button');
			for (const type of ["mousePressed", "mouseReleased"]) {
				await browser.call("Input.dispatchMouseEvent", {
					type,
					x: second.x + 20,
					y: second.y + 20,
					button: "left",
					clickCount: 1,
					modifiers: 1,
				});
			}
			await browser.wait(`${words}.includes("@image-2.png")`);
			assert.equal(await browser.evaluate(words), "look @image-2.png here");
			// Named, it has a color of its own, on its border and on its name; the other has none.
			assert.equal(
				await browser.evaluate(
					`[...CSS.highlights].flatMap(([key, ranges]) => [...ranges].map((range) => key + " " + range)).join()`,
				),
				"continuo-picture-1 @image-2.png",
			);
			const border = (name: string) =>
				browser.evaluate(
					`getComputedStyle(document.querySelector('[data-continuo-picture="${name}"] button')).borderColor`,
				);
			assert.match((await border("image-2.png")) as string, / 168\)/);
			assert.doesNotMatch((await border("image.png")) as string, / 30\)/);
			await browser.click('[data-continuo-picture="image-2.png"] button');
			await browser.wait(`document.querySelector('[role="dialog"] img') !== null`);
			await browser.escape();
			await browser.wait(`document.querySelector('[role="dialog"] img') === null`);
			await browser.click('[data-continuo-picture="image.png"] > button:last-child');
			await browser.wait(`${pictures} === "image-2.png"`);

			// The keys reach only the words: deleting them all, and once more, leaves what is above.
			await browser.evaluate(`document.querySelector('${field}').focus()`);
			await press("a", 4, ["selectAll"]);
			await press("Backspace", 0, ["deleteBackward"]);
			await browser.wait(`${words} === ""`);
			await press("Backspace", 0, ["deleteBackward"]);
			await press("ArrowLeft", 0, ["moveLeft"]);
			await browser.type(field, "one two");
			await press("Backspace", 4, ["deleteToBeginningOfLine"]);
			await browser.wait(`${words} === ""`);
			await browser.type(field, "See it.");
			await browser.wait(`${words} === "See it."`);
			assert.equal(await browser.evaluate(pictures), "image-2.png");
			await page.open(`/w/${pi}/${session}`);
			await browser.wait(`${pictures} === "image-2.png" && ${words} === "See it."`);

			// Two pictures of a kind go out; sent, they stand above the words as squares, and the text file stays a chip.
			await attach(["shot.png"]);
			await browser.wait(`${pictures} === "image-2.png,shot.png"`);
			await browser.type(field, " Not @shot.png");
			await browser.click("[data-composer-send]");
			await browser.wait(`document.querySelector('[data-transcript-answer="final"]') !== null`);
			assert.equal(await browser.evaluate(`document.querySelectorAll('[data-continuo-picture]').length`), 0);
			const message = '[data-transcript-user="own"]';
			const squares = `[...document.querySelectorAll('${message} img')].map(({ alt }) => alt).join()`;
			await browser.wait(`${squares} === "image-2.png,shot.png"`);
			const sent = (await browser.evaluate(`document.querySelector('${message}').innerText`)) as string;
			assert.match(sent, /notes\.txt/);
			assert.match(sent, /See it\./);
			assert.match(sent, /Not @shot\.png/);
			assert.doesNotMatch(sent, /image-2\.png/);
			// The one its words name keeps its color, on the name too.
			const borders = (await browser.evaluate(
				`[...document.querySelectorAll('${message} button:has(img)')].map((each) => getComputedStyle(each).borderColor)`,
			)) as string[];
			assert.deepEqual(
				borders.map((color) => / 168\)/.test(color)),
				[false, true],
			);
			assert.equal(
				await browser.evaluate("[...CSS.highlights.get('continuo-picture-1')].map(String).join()"),
				"@shot.png",
			);
			await browser.click(`${message} button:has(img)`);
			await browser.wait(`document.querySelector('[role="dialog"] img') !== null`);
			await browser.escape();
			await page.open(`/w/${pi}/${session}`);
			await browser.wait(`${squares} === "image-2.png,shot.png"`);
			assert.deepEqual(browser.errors, []);
		} finally {
			await page.close(context);
		}
	},
);
