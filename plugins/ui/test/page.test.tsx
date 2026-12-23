// The search in Settings, in jsdom over Pi Roam's own Settings: what it shows, and that it leaves them as they were.

import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { PageView, usePageView } from "@earendil-works/pi-roam/v1/web";
import { fireEvent, waitFor } from "@testing-library/dom";
import { SettingsKind } from "../../core/contract.ts";
import coreWeb from "../../core/web.tsx";
import { SettingsSearch } from "../settings-search.tsx";

const pi = ids.workspace("pi");

function Page({ search }: { search: boolean }) {
	return (
		<>
			{search ? <SettingsSearch /> : null}
			<PageView current page={usePageView()} />
		</>
	);
}

let page: PageStandIns;
afterEach(() => page.close(context));

/** The headings and rows that show. */
function shown(): string[] {
	return [...document.querySelectorAll<HTMLElement>("[data-things-workspace-settings] :is(h3, li)")]
		.filter((each) => each.closest("[hidden]") === null)
		.map((each) => each.textContent);
}

it("finds rows, also in folded groups, and leaves Settings as they were", async () => {
	const thing = (id: string, name: string) => ({
		thing: ids.thing(id, SettingsKind),
		kind: SettingsKind.name,
		name,
		ticks: ["read"],
	});
	page = await pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				ticks: ["rename"],
				things: [thing("s1", "Apple"), thing("s2", "Pear")],
			},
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
			],
			facets: [{ name: "continuo-core", facet: coreWeb }],
			address: `/w/${pi}/settings`,
		} as never,
		context,
	);
	page.render(<Page search />);
	const field = await waitFor(() => {
		const found = document.querySelector<HTMLInputElement>("[data-continuo-settings-search]");
		assert.ok(found);
		assert.ok(document.querySelector("[data-things-kind-group]"));
		return found;
	});
	const before = shown();
	const type = (value: string) => fireEvent.input(field, { target: { value } });

	type("PEAR");
	await waitFor(() => {
		assert.deepEqual(shown(), ["Things", "continuo", "Pear"]);
	});

	type("access");
	await waitFor(() => assert.deepEqual(shown(), ["Share", "People with access"]));

	type("nothing like it");
	await waitFor(() => {
		assert.deepEqual(shown(), []);
		assert.equal(document.querySelector("output")?.textContent, "No setting here matches.");
	});

	type("");
	await waitFor(() => assert.deepEqual(shown(), before));

	// The plugin goes off in the middle of a search.
	type("pear");
	await waitFor(() => assert.equal(shown().length, 3));
	page.render(<Page search={false} />);
	await waitFor(() => assert.deepEqual(shown(), before));
	assert.equal(document.querySelector("[data-continuo-settings-search]"), null);
});
