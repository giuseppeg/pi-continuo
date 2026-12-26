// The thread list in jsdom, inside the real coding app: what it lists, its filters, and what its buttons do.

import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, epochOf, RequestInbox } from "@earendil-works/pi-roam/v1";
import { BoardKind } from "@earendil-works/pi-roam/v1/canvas";
import { WidgetKind } from "@earendil-works/pi-roam/v1/html-widgets";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { InstructionsKind } from "@earendil-works/pi-roam/v1/prompt";
import { ReadAt } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandIn } from "@earendil-works/pi-roam/v1/testing/page";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { fireEvent, waitFor } from "@testing-library/dom";
import { type ChatRow, Chats, Mains, Sessions } from "../../core/contract.ts";
import { projectColor, textOnProjectColor } from "../../ui/color.ts";
import { Ui } from "../../ui/web.tsx";
import { Page as Always } from "../page.tsx";
import sidebarWeb from "../web.tsx";

const pi = ids.workspace("pi");
const web = ids.workspace("web");
const fix = ids.workspace("fix");
const api = ids.workspace("api");
const main = ids.workspace("main");
const webMain = ids.workspace("web-main");
const loose = ids.workspace("loose");
const old = ids.workspace("old");
const kid = ids.workspace("kid");
const chats: ChatRow[] = [
	{ session: "main" as never, role: "main", name: "main", place: pi, parent: "", work: "none", wakes: false },
	{ session: "web-main" as never, role: "main", name: "main", place: web, parent: "", work: "none", wakes: false },
	{ session: "fix" as never, role: "thread", name: "web/fix", place: web, parent: "", work: "open", wakes: false },
	{
		session: "kid" as never,
		role: "thread",
		name: "web/kid",
		place: web,
		parent: "fix" as never,
		work: "open",
		wakes: false,
	},
];

const people: StandIn = {
	serve: (host) =>
		host.serve(Chats, () => ({ chats: constant(chats) }), {
			admit: () => constant(allow({ person: ids.person("p") })),
		}),
};
/** What the list asked of the server. */
const asked: string[] = [];
const mains: StandIn = {
	serve: (host) =>
		host.serve(
			Mains,
			() => ({
				open: async ({ place }) => ({ session: place === web ? webMain : place === pi ? main : fix }),
				stop: async ({ session }) => {
					asked.push(`stop ${session}`);
					return null;
				},
			}),
			{ admit: () => constant(allow({})) },
		),
};
/** "fix" has a request that waits for the person. */
const inbox: StandIn = {
	serve: (host) =>
		host.serve(
			RequestInbox,
			() => ({
				revision: constant("1"),
				count: async () => 1,
				page: async () => ({ rows: [] }),
				actionablePage: async () => ({ rows: [{ workspace: fix }] }) as never,
			}),
			{ admit: () => constant(allow({})) },
		),
};

/** The page host's view, and what the chrome's frame keeps on every page. */
function Page() {
	return (
		<>
			<Always />
			<Ui />
			<PageView current page={usePageView()} />
		</>
	);
}

let page: PageStandIns;
afterEach(() => page.close(context));

/** The lines of the list, a place's with a colon, each with its status. */
function lines(): string[] {
	return [...document.querySelectorAll<HTMLElement>("[data-continuo-chat], [data-continuo-all]")].map((line) => {
		if (line.dataset.continuoAll !== undefined) {
			return line.textContent!;
		}
		const name = line.querySelector("[data-coding-row-name]")!.textContent;
		return `${name}${line.dataset.continuoGroup === undefined ? "" : ":"} ${line.dataset.continuoChat}`.trim();
	});
}
function press(selector: string) {
	const found = document.querySelector<HTMLElement>(selector);
	assert.ok(found !== null, selector);
	fireEvent.click(found);
}

it("lists main and each project with its threads, filters them, and does what its lines say", async () => {
	const now = Date.now();
	const session = (workspace: typeof fix, name: string, { ago = 0, unread = false } = {}) => ({
		workspace,
		kind: ids.kind("pi.sessions.session"),
		name,
		ticks: ["rename"],
		facts: { touchedAt: epochOf(now - ago), summary: { answeredAt: 2 } },
		marks: { [ReadAt.name]: unread ? 1 : 2 },
	});
	const doc = (name: string) => ({ thing: ids.thing(name), kind: DocumentKind.name, name });
	const instructions = (name: string) => ({ thing: ids.thing(name), kind: InstructionsKind.name, name });
	const many = Array.from({ length: 10 }, (_, at) => ids.workspace(`n${at}`));
	page = await pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				ticks: ["rename"],
				makes: ["pi.sessions.session", "pi.coding.project"],
				things: [instructions("rules"), { thing: ids.thing("counter"), kind: WidgetKind.name, name: "counter" }],
				children: [
					session(main, "main"),
					session(loose, "loose", { unread: true }),
					session(old, "old", { ago: 2 * 24 * 60 * 60 * 1000 }),
					{
						workspace: web,
						kind: ids.kind("pi.coding.project"),
						name: "web",
						ticks: ["rename"],
						things: [
							doc("plan"),
							instructions("house"),
							{ thing: ids.thing("map"), kind: BoardKind.name, name: "map" },
						],
						children: [
							{ ...session(webMain, "main"), things: [doc("notes")] },
							{ ...session(fix, "fix"), things: [doc("draft"), instructions("fix instructions")] },
							session(kid, "kid"),
						],
					},
					{
						workspace: api,
						kind: ids.kind("pi.coding.project"),
						name: "api",
						ticks: ["rename"],
						children: many.map((each, at) => session(each, `n${at}`, { ago: at, unread: at >= 8 })),
					},
				],
			},
			selections: [{ selection: Sessions, workspace: pi, rows: [main, webMain, kid, fix, loose, old, ...many] }],
			serve: [people, mains, inbox],
			kinds: [BoardKind, DocumentKind, InstructionsKind, WidgetKind],
			builtIns: [
				"things",
				"canvas",
				"html-widgets",
				"markdown-documents",
				"prompt",
				"transcript",
				"mentions",
				"preferences",
				"sessions",
				"coding",
				"chrome",
				"commands",
				"layout",
			],
			facets: [{ name: "continuo-sidebar", facet: sidebarWeb }],
			address: `/w/${pi}/${web}?app=pi.coding.app`,
		} as never,
		context,
	);
	page.render(<Page />);
	const few = ["n8 done", "n9 done", ...many.slice(0, 6).map((each) => `${each} idle`)];
	const all = ["main: idle", "loose done", "api:", ...few, "Show all 10", "web: idle", "kid working", "fix needs"];
	await waitFor(() => assert.deepEqual(lines(), all));

	// The layers button says which things show: those with a view of their own, then all of them, then none.
	const things = () =>
		[
			...document.querySelectorAll(
				"[data-continuo-threads] [data-coding-thing] [data-coding-row-name], [data-continuo-things]",
			),
		].map((each) => each.textContent);
	const layers = "[data-coding-things-switch]";
	await waitFor(() => assert.deepEqual(things(), ["counter", "notes", "map", "plan"]));
	const fixFold = '[data-continuo-threads] [data-coding-fold="fix"]';
	const kidFold = '[data-continuo-threads] [data-coding-fold="kid"]';
	await waitFor(() => assert.ok(document.querySelector(fixFold)));
	assert.ok(!document.querySelector(kidFold), "an empty thread has no arrow in Content");
	press(fixFold);
	await waitFor(() => assert.deepEqual(things(), ["counter", "draft", "notes", "map", "plan"]));
	press(fixFold);
	press(layers);
	await waitFor(() =>
		assert.deepEqual(things(), [
			"counter",
			"Settings and more1",
			"Settings and more2",
			"notes",
			"map",
			"plan",
			"Settings and more3",
		]),
	);
	// The arrows walk every line, a fold of things too.
	const walked = document.querySelector<HTMLElement>("[data-continuo-threads] input")!;
	walked.focus();
	for (const _ of document.querySelectorAll("[data-continuo-threads] [data-continuo-line]")) {
		fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
	}
	assert.equal(document.activeElement!.getAttribute("data-continuo-things"), "web:other");
	walked.focus();
	press('[data-continuo-things="web:other"]');
	await waitFor(() => assert.deepEqual(things().slice(-2), ["house", "Inherited2"]));
	press('[data-continuo-things="web:inherited"]');
	await waitFor(() => assert.deepEqual(things().slice(-3), ["Inherited2", "rules", "counter"]));
	// A thread's arrow opens its own, in the thread.
	press(fixFold);
	await waitFor(() => assert.ok(things().includes("fix instructions")));
	assert.match(
		document.querySelector<HTMLAnchorElement>('[data-continuo-threads] [data-coding-thing="draft"]')!.pathname,
		/\/fix\/.*~thing\/draft$/,
	);
	assert.ok(!document.querySelector(kidFold), "an empty thread has no arrow in All either");
	// Searching while a thread's things are open still shows threads only.
	const search = document.querySelector<HTMLInputElement>("[data-continuo-threads] input")!;
	fireEvent.change(search, { target: { value: "fix" } });
	await waitFor(() => {
		assert.deepEqual(things(), []);
		assert.ok(!document.querySelector('[data-continuo-threads] [data-coding-fold="fix"]'));
	});
	fireEvent.change(search, { target: { value: "" } });
	await waitFor(() => assert.ok(things().includes("draft")));
	press(layers);
	await waitFor(() => assert.deepEqual(things(), []));
	assert.ok(!document.querySelector('[data-continuo-threads] [data-coding-fold="fix"]'), "a thread has no arrow");

	// A place shows eight threads until asked for all.
	press("[data-continuo-all]");
	await waitFor(() => assert.deepEqual(lines().slice(11, 14), ["n6 idle", "n7 idle", "Show less"]));
	press("[data-continuo-all]");
	await waitFor(() => assert.deepEqual(lines(), all));

	// Working on an old thread brings it out from behind Show all, before the unread ones.
	const last = many[7]!;
	page.behavior.setFacts(last, { touchedAt: epochOf(now - 2 * 24 * 60 * 60 * 1000), attention: "working" });
	await waitFor(() => assert.deepEqual(lines().slice(3, 5), ["n7 working", "n8 done"]));
	page.behavior.setFacts(last, { touchedAt: epochOf(now - 7), attention: "none" });
	await waitFor(() => assert.deepEqual(lines(), all));

	// The project worked in last comes first, but none moves while the pointer is over them.
	const heads = () => lines().filter((line) => /^(api|web):/.test(line));
	const list = document.querySelector("[data-continuo-group=api]")!.closest("ul")!;
	fireEvent.pointerOver(list);
	page.behavior.setFacts(fix, { touchedAt: epochOf(now + 1) });
	await new Promise((done) => setTimeout(done, 100));
	assert.deepEqual(heads(), ["api:", "web: idle"]);
	fireEvent.pointerOut(list);
	await waitFor(() => assert.deepEqual(heads(), ["web: idle", "api:"]));
	page.behavior.setFacts(fix, { touchedAt: epochOf(now) });
	await waitFor(() => assert.deepEqual(lines(), all));

	// Each project's name in its color, nothing else.
	const rules = document.adoptedStyleSheets.flatMap((sheet) => [...sheet.cssRules].map(({ cssText }) => cssText));
	const colored = [...document.querySelectorAll("[data-continuo-threads] span")].filter((each) =>
		rules.some((rule) => rule.includes("light-dark") && each.matches(rule.slice(0, rule.indexOf("{")))),
	);
	assert.deepEqual(
		colored.map((each) => each.textContent),
		["api", "web"],
	);

	// The arrow folds a place, which then says the most pressing of what is in it.
	const before = location.pathname;
	const fold = "[data-continuo-group=web] [data-coding-fold]";
	press(fold);
	await waitFor(() => assert.deepEqual(lines(), [...all.slice(0, -3), "web: needs"]));

	// A filter keeps one status, whatever is folded. An old idle thread shows only when asked for, or searched.
	press('[data-continuo-filter="needs"]');
	await waitFor(() => assert.deepEqual(lines(), ["web: idle", "fix needs"]));
	press('[data-continuo-filter="older"]');
	await waitFor(() => assert.deepEqual(lines(), ["main: idle", "old idle"]));
	press('[data-continuo-filter="older"]');
	const box = document.querySelector<HTMLInputElement>("[data-continuo-threads] input")!;
	fireEvent.change(box, { target: { value: "OL" } });
	await waitFor(() => assert.deepEqual(lines(), ["main: idle", "old idle"]));
	fireEvent.change(box, { target: { value: "web/k" } });
	await waitFor(() => assert.deepEqual(lines(), ["web: idle", "kid working"]));

	// A typo finds it too. The clear button and Escape empty the box, which keeps the focus.
	fireEvent.change(box, { target: { value: "lose" } });
	await waitFor(() => assert.deepEqual(lines(), ["main: idle", "loose done"]));
	press("[data-continuo-clear]");
	await waitFor(() => assert.equal(box.value, ""));
	assert.ok(document.activeElement === box, "the search field has focus");
	assert.ok(document.querySelector("[data-continuo-clear]") === null, "search clear is hidden");
	fireEvent.change(box, { target: { value: "lose" } });
	fireEvent.keyDown(box, { key: "Escape" });
	await waitFor(() => assert.equal(box.value, ""));
	press(fold);
	await waitFor(() => assert.deepEqual(lines(), all));
	assert.equal(location.pathname, before);

	// Every line has Pi Roam's own menu.
	assert.equal(
		document.querySelectorAll("[data-continuo-chat] [data-coding-more]").length,
		document.querySelectorAll("[data-continuo-chat]").length,
	);

	// The arrows walk the box and the lines.
	box.focus();
	fireEvent.keyDown(box, { key: "ArrowDown" });
	assert.equal(document.activeElement, document.querySelector("[data-continuo-chat] a"));
	fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" });
	assert.equal(document.activeElement, box);
	document.querySelector<HTMLElement>("[data-continuo-all]")!.focus();
	fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" });
	fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
	assert.equal(document.activeElement, document.querySelector("[data-continuo-all]"));

	// A thread at work is stopped, and a done one read, without opening them. A filter goes with its last chat.
	press("[data-continuo-stop]");
	await waitFor(() => assert.deepEqual(asked, ["stop kid"]));
	const readAll = "[data-continuo-read-all]";
	assert.ok(document.querySelector(readAll) === null, "mark all is hidden");
	press('[data-continuo-filter="done"]');
	await waitFor(() => assert.equal(document.querySelector(readAll)?.getAttribute("aria-label"), "Mark 3 read"));
	fireEvent.change(box, { target: { value: "n" } });
	await waitFor(() => assert.deepEqual(lines(), ["api:", "n8 done", "n9 done"]));
	assert.equal(document.querySelector(readAll)?.getAttribute("aria-label"), "Mark 2 read");
	press(readAll);
	await waitFor(() => assert.ok(document.querySelector(readAll) === null, "mark all disappears"));
	press("[data-continuo-clear]");
	await waitFor(() => assert.deepEqual(lines(), ["main: idle", "loose done"]));
	press("[data-continuo-read]");
	// Once read, they are back among the idle ones, by time.
	const read = many.slice(0, 8).map((each) => `${each} idle`);
	await waitFor(() => assert.deepEqual(lines(), ["main: idle", "loose idle", "api:", ...read, ...all.slice(11)]));
	assert.ok(document.querySelector("[data-continuo-filter][aria-pressed=true]") === null, "no filter is active");
	assert.equal(location.pathname, before);

	// What the styles go by in Pi Roam's own markup: its New and its Search, which the list has its own of.
	assert.equal(document.documentElement.dataset.continuoSidebar, "threads");
	for (const part of [
		"[data-coding-rail-actions] > :has(> [data-coding-new])",
		"[data-coding-rail-actions] > [data-command-menu-button]",
	]) {
		assert.ok(document.querySelector(part) !== null, part);
	}
	press('[data-continuo-threads] [aria-label="New session"]');
	const options = () => [...document.querySelectorAll<HTMLElement>("[role=option]")];
	await waitFor(() =>
		assert.deepEqual(
			options().map((option) => option.textContent),
			["web", "main", "api"],
		),
	);
	fireEvent.click(options()[0]!);
	await waitFor(() => assert.ok(document.querySelector("[data-coding-start]") !== null, "the start screen"));

	// A project without a main: the press makes it and opens it (the stand-in answers with "fix").
	press('[data-continuo-chat=""] a');
	await waitFor(() => assert.match(location.pathname, /fix/));
	await waitFor(() =>
		assert.equal(
			document.querySelector("[data-continuo-chat] [aria-current=page] [data-coding-row-name]")?.textContent,
			"fix",
		),
	);
	// The open chat's tab goes by its name.
	await waitFor(() => assert.equal(document.documentElement.style.getPropertyValue("--continuo-chat"), '"⎇ web/fix"'));
	assert.equal(
		document.documentElement.style.getPropertyValue("--continuo-chat-color"),
		projectColor({ name: "web" }),
	);
	assert.equal(
		document.documentElement.style.getPropertyValue("--continuo-tab-text"),
		textOnProjectColor({ name: "web" }),
	);
	assert.equal(document.documentElement.style.getPropertyValue("--continuo-title-prefix"), '"web/"');
	assert.ok(document.querySelector("[data-focused] [data-pane-tab][data-active]") !== null, "the tab in use");
	assert.ok(document.querySelector('[data-pane-tab="transcript"] [data-pane-title]') !== null, "the chat's tab");

	// Collapsed, the sidebar has the list's buttons, and its search opens the list.
	press("[data-continuo-toggle]");
	await waitFor(() =>
		assert.deepEqual(
			[...document.querySelectorAll("[data-continuo-collapsed] button")].map((each) =>
				each.getAttribute("aria-label"),
			),
			["Expand sidebar", "Switch main", "New session", "New project", "1 needs you", "Threads"],
		),
	);
	// Its ⎇ has the color of the open chat's project, and switches to any main.
	const branch = "[data-continuo-collapsed] [data-continuo-switch]";
	const items = () => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")];
	assert.ok(document.querySelector(`${branch} [data-continuo-project=web]`) !== null);
	press(branch);
	await waitFor(() =>
		assert.deepEqual(
			items().map((item) => item.textContent),
			["main", "api", "web"],
		),
	);
	fireEvent.click(items()[2]!);
	await waitFor(() => assert.match(location.pathname, /web-main/));
	// The stand-in page draws no sidebar while the next chat loads.
	await waitFor(() => assert.ok(document.querySelector(branch) !== null));
	press(branch);
	await waitFor(() => assert.equal(items().length, 3));
	fireEvent.click(items()[0]!);
	await waitFor(() => assert.match(location.pathname, /\/main$/));
	await waitFor(() => assert.ok(document.querySelector('[aria-label="1 needs you"]') !== null));
	assert.ok(document.querySelector(`${branch} [data-continuo-project]`) === null, "plain outside a project");
	press("[data-continuo-collapsed] [data-continuo-open-threads]");
	await waitFor(() => assert.equal(document.querySelectorAll("[data-continuo-threads]").length, 2));

	// What needs the person opens the sidebar with only that.
	press('[data-continuo-collapsed] [aria-label="1 needs you"]');
	await waitFor(() => assert.ok(document.querySelector("[data-continuo-collapsed]") === null));
	assert.ok(
		document.querySelector('[data-coding-sidebar] [data-continuo-filter="needs"][aria-pressed=true]') !== null,
	);
	await waitFor(() => assert.equal(document.activeElement?.getAttribute("aria-label"), "Collapse sidebar"));
});
