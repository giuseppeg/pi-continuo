// Apply beside "1 plugin changed", in a real browser. It needs PI_ROAM_BROWSER_TESTS=1 and CHROMIUM_BIN.

import assert from "node:assert/strict";
import { chmod, cp, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, openPage, owner } from "@earendil-works/pi-roam/v1/testing";

const NO_BROWSER = process.env.PI_ROAM_BROWSER_TESTS !== "1" || process.env.CHROMIUM_BIN === undefined;

it("applies a changed plugin from the title bar", { skip: NO_BROWSER }, async () => {
	// A copy of the plugins, as the test changes one.
	const root = await mkdtemp(join(tmpdir(), "continuo-apply-"));
	await cp(fileURLToPath(new URL("../../", import.meta.url)), join(root, "plugins"), { recursive: true });
	for (const each of ["node_modules", "package.json", "tsconfig.json"]) {
		await symlink(fileURLToPath(new URL(`../../../${each}`, import.meta.url)), join(root, each));
	}
	const page = await openPage(
		{
			plugins: ["core", "ui"].map((name) => join(root, "plugins", name)),
			as: owner,
			viewport: DESKTOP,
			allowWarnings: "Pi Roam's own page warns",
		},
		context,
	);
	try {
		const { browser } = page;
		await page.open("/");
		await browser.wait(`document.querySelector("[data-title-bar]") !== null`);
		assert.equal(await browser.evaluate(`document.querySelector("[data-continuo-apply]") === null`), true);

		const file = join(root, "plugins/ui/messages.ts");
		await writeFile(file, (await readFile(file, "utf8")).replace('"Search settings"', '"Search all settings"'));
		await browser.wait(`document.querySelector("[data-continuo-apply]") !== null`);
		// Pi Roam refuses while everyone may write its plugins folder: the button says so, and takes another press.
		const own = join(page.server.dataDir, "plugins");
		await mkdir(own, { recursive: true });
		const says = `document.querySelector("[data-continuo-apply]").title`;
		await chmod(own, 0o777);
		await browser.click("[data-continuo-apply]");
		await browser.wait(`${says} !== ""`);
		await chmod(own, 0o755);
		await browser.click("[data-continuo-apply]");
		await browser.wait(`document.querySelector("[data-continuo-apply], [data-plugins-chip]") === null`);
	} finally {
		await page.close(context);
		await rm(root, { recursive: true });
	}
});
