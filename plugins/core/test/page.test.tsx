// The core's page in jsdom, inside the real coding app: the Main button opens the person's main, the settings save.

import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	type StandIn,
	standIn,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { homePath, navigate, PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { fireEvent, waitFor } from "@testing-library/dom";
import { DEFAULTS, HIDDEN_SKILLS, Mains, type Settings, SettingsKind } from "../contract.ts";
import coreWeb from "../web.tsx";

const pi = ids.workspace("pi");
const main = ids.workspace("main");
const settings = ids.thing("s1", SettingsKind);

function Page() {
	return <PageView current page={usePageView()} />;
}

let page: PageStandIns;
afterEach(() => page.close(context));

async function open({ address }: { address: string }) {
	const values = standInValue<Settings>(DEFAULTS);
	const mains: StandIn = {
		serve: (host) =>
			host.serve(Mains, () => ({ open: async () => ({ session: main }), stop: async () => null }), {
				admit: () => constant(allow({})),
			}),
	};
	page = await pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				ticks: ["rename"],
				things: [{ thing: settings, kind: SettingsKind.name, name: "continuo", ticks: ["read", "edit"] }],
				children: [
					{ workspace: ids.workspace("web"), kind: ids.kind("pi.coding.project"), name: "web", ticks: ["rename"] },
					{ workspace: main, kind: ids.kind("pi.sessions.session"), name: "main", ticks: ["rename"] },
				],
			},
			serve: [
				mains,
				standIn(SettingsKind, ({ self }) => ({
					settings: () => values.watch(self),
					hiddenSkills: () => constant(HIDDEN_SKILLS),
					hideSkills: async () => null,
					maxSubagents: () => constant(5),
					limitSubagents: async () => null,
					set: async (fields) => {
						values.set({ ...values.value, ...fields });
						return values.value;
					},
				})),
			],
			builtIns: [
				"things",
				"transcript",
				"mentions",
				"preferences",
				"sessions",
				"coding",
				"chrome",
				"commands",
				"layout",
				"home",
			],
			facets: [{ name: "continuo-core", facet: coreWeb }],
			address,
		} as never,
		context,
	);
	// jsdom has no animations, and Home plays one.
	Element.prototype.animate = () =>
		({ finished: Promise.resolve(), cancel: () => {}, finish: () => {}, addEventListener: () => {} }) as never;
	page.render(<Page />);
	return values;
}

it("saves a limit when its field is left, empty for none", async () => {
	const values = await open({ address: `/w/${pi}/t/${settings}/settings` });
	const field = await waitFor(() => {
		const found = document.querySelector<HTMLInputElement>(
			'input[aria-label="Unfinished threads one thread may have"]',
		);
		assert.ok(found);
		return found;
	});
	assert.equal(field.value, "2");
	fireEvent.input(field, { target: { value: "" } });
	fireEvent.focusOut(field);
	await waitFor(() => assert.equal(values.value.maxThreads, null));
});

/** Runs a command from the command menu, by its title. */
async function pick(title: string) {
	fireEvent.keyDown(document.body, { key: "k", code: "KeyK", ctrlKey: true });
	const command = await waitFor(() => {
		const found = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((row) =>
			row.textContent?.includes(title),
		);
		assert.ok(found);
		return found;
	});
	fireEvent.click(command);
}
const atHome = () => waitFor(() => assert.ok(document.querySelector("[data-home-view]")));
async function inMain() {
	await waitFor(() => assert.ok(location.pathname.endsWith(`/${main}`), location.href), { timeout: 5000 });
	assert.equal(new URLSearchParams(location.search).get("app"), "pi.coding.app");
	await waitFor(() => assert.equal(document.querySelector("[data-home-view]"), null));
}

it("opens main in the coding app from Home's command menu", async () => {
	await open({ address: "/?app=pi.home.app" });
	await atHome();
	await pick("Open main");
	await inMain();
});

it("lands in main when Home opens the coding app, and Back is Home", async () => {
	await open({ address: "/?app=pi.home.app" });
	await atHome();
	// The address Home's Coding tile opens.
	navigate(homePath([], CodingApp));
	await inMain();
	page.back();
	await atHome();
});

it("keeps New session on Home a new session", async () => {
	await open({ address: "/?app=pi.home.app" });
	await atHome();
	await pick("New session");
	await waitFor(() => assert.ok(document.querySelector("[data-coding-start]")));
	await new Promise((resolve) => setTimeout(resolve, 200));
	assert.equal(location.pathname, "/");
});

it("leaves the coding app's start alone when not coming from Home", async () => {
	await open({ address: "/?app=pi.coding.app" });
	await waitFor(() => assert.ok(document.querySelector("[data-coding-start]")));
	await new Promise((resolve) => setTimeout(resolve, 200));
	assert.equal(location.pathname, "/");
});
