// The whole suite on a real server: every plugin loads and its page builds, and with core switched off Pi Roam stays up.

import assert from "node:assert/strict";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { testServer } from "@earendil-works/pi-roam/v1/testing";

const NAMES = [
	"continuo.answers",
	"continuo.chime",
	"continuo.comments",
	"continuo.core",
	"continuo.picker",
	"continuo.presets",
	"continuo.sidebar",
	"continuo.tour",
	"continuo.ui",
	"continuo.web-fetch",
];

it("loads, builds its pages, and switches off and on without a restart", { timeout: 90_000 }, async () => {
	// Loaded as from the owner's plugin folder: a plugin under test is required and can't be switched.
	const root = await mkdtemp(fileURLToPath(new URL("../.root-", import.meta.url)));
	await cp(fileURLToPath(new URL("../plugins", import.meta.url)), `${root}/continuo/plugins`, { recursive: true });
	await cp(fileURLToPath(new URL("../package.json", import.meta.url)), `${root}/continuo/package.json`);
	const t = await testServer({ plugins: [], sharedRoot: root }, context);
	try {
		const { value } = await t.host.registry(ServerRuntime, context);
		const loaded = JSON.stringify(value.plugins.rows());
		for (const name of NAMES) {
			assert.ok(loaded.includes(`"${name}"`), name);
		}
		async function change(plugins: string[], on: boolean) {
			const request = { plugins, on, others: "with" };
			return t.host.root((ctx) => value.plugins.change({ kind: "switch", request } as never, ctx), context);
		}
		const page = await fetch(`http://127.0.0.1:${t.port}/`);
		assert.equal(page.status, 200);
		const html = await page.text();
		// The page takes styles from files only: the sidebar's rules are in one of those it links.
		const sheets = [...html.matchAll(/["'(]([^"'()\s]+\.css[^"'()\s]*)/g)].map(([, href]) => href!);
		const styles = await Promise.all(
			[...new Set(sheets)].map(async (href) => (await fetch(new URL(href, `http://127.0.0.1:${t.port}/`))).text()),
		);
		assert.ok(
			styles.some((css) => css.includes("data-continuo-sidebar")),
			"the sidebar's rules",
		);
		assert.ok(
			styles.some((css) => css.includes("data-composer-field") && css.includes("--continuo-chat-color")),
			"the look's rules",
		);
		for (const on of [false, true]) {
			const answer = (await change(NAMES, on)) as {
				kind: string;
				record?: { steps: { hosts: { failed: unknown[] }[] }[] };
			};
			assert.equal(answer.kind, "delivered", JSON.stringify(answer).slice(0, 500));
			assert.deepEqual(
				answer.record!.steps.flatMap(({ hosts }) => hosts.flatMap(({ failed }) => failed)),
				[],
			);
		}
		assert.deepEqual(t.errors, []);
		assert.deepEqual(t.pageErrors, []);
	} finally {
		await t.close(context);
		await rm(root, { recursive: true });
	}
});
