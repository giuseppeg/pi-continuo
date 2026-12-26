// The presets' settings in jsdom: picks save at once, a preset is edited, and saved only with a name and a model. And the
// warning of a missing sign-in, there and under a chat's message field.

import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { allow, constant, BACKGROUND_CONTEXT as context, obj, ordered, str } from "@earendil-works/pi-roam/v1";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { ROOT_MAIN, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	standIn,
	standInRows,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { PageView, usePageView, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { ComposerParts } from "@earendil-works/pi-roam/v1/web/transcript";
import { fireEvent, waitFor } from "@testing-library/dom";
import { ChatPreset, type Preset, type Presets, PresetsKind } from "../contract.ts";
import presetsWeb from "../web.tsx";

const pi = ids.workspace("pi");
const thing = ids.thing("p1", PresetsKind);
const opus = { provider: "claude", model: "opus", thinking: "high" } as never;
const powerful: Preset = { name: "powerful", description: "", main: [opus], threads: [], paid: false };

function Page() {
	return <PageView current page={usePageView()} />;
}

let page: PageStandIns;
afterEach(() => page.close(context));

it("edits a preset and saves it whole", async () => {
	const values = standInValue<Presets>({ presets: [powerful], main: "powerful", model: "auto", effort: "auto" });
	const saved: unknown[] = [];
	page = await pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing, kind: PresetsKind.name, name: "continuo presets", ticks: ["read", "edit"] }],
			},
			serve: [
				standIn(PresetsKind, ({ self }) => ({
					presets: () => values.watch(self),
					save: async (args) => {
						saved.push(args);
						return null;
					},
					remove: async () => null,
					set: async () => null,
				})),
			],
			builtIns: ["things", "preferences", "providers"],
			facets: [{ name: "continuo-presets", facet: presetsWeb }],
			address: `/w/${pi}/t/${thing}/settings`,
		},
		context,
	);
	page.render(<Page />);
	const row = await waitFor(() => {
		const found = document.querySelector<HTMLElement>('[data-continuo-preset="powerful"]');
		assert.ok(found);
		return found;
	});
	fireEvent.click([...row.querySelectorAll("button")].find((button) => button.textContent === "Edit")!);
	const name = await waitFor(() => {
		const found = document.querySelector<HTMLInputElement>('input[aria-label="Name"]');
		assert.ok(found);
		return found;
	});
	const save = document.querySelector<HTMLButtonElement>("[data-continuo-save]")!;
	fireEvent.input(name, { target: { value: "No good" } });
	await waitFor(() => assert.ok(save.disabled));
	fireEvent.input(name, { target: { value: "strong" } });
	await waitFor(() => assert.ok(!save.disabled));
	fireEvent.click(save);
	await waitFor(() => assert.deepEqual(saved, [{ preset: { ...powerful, name: "strong" }, was: "powerful" }]));
	await waitFor(() => assert.ok(document.querySelector("[data-continuo-preset-editor]") === null));
});

it("warns of a missing sign-in on the settings page and in a chat on the preset, once all sign-ins are known", async () => {
	const session = ids.session("s1");
	const gpt = { provider: "old-chatgpt", model: "gpt", thinking: "high" } as never;
	const broken: Preset = { ...powerful, threads: [[opus, gpt]] };
	const values = standInValue<Presets>({ presets: [broken], main: "powerful", model: "auto", effort: "auto" });
	const complete = standInValue<boolean>(false);
	const signIns = standInRows("sign-ins", ordered(obj({ provider: str(), name: str() }), { key: ["provider"] }), [
		{ provider: "claude", name: "Claude" },
		{ provider: "new-chatgpt", name: "OpenAI Codex" },
	]);
	const changed: string[] = [];
	const change = (name: string) => async () => {
		changed.push(name);
		return null;
	};
	page = await pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing, kind: PresetsKind.name, name: "continuo presets", ticks: ["read", "edit"] }],
				children: [{ workspace: session, kind: SessionWorkspace.name, name: "A chat" }],
			},
			serve: [
				standIn(PresetsKind, ({ self }) => ({
					presets: () => values.watch(self),
					save: change("save"),
					remove: change("remove"),
					set: change("set"),
				})),
				signIns,
				{
					serve: (host) => {
						host.serve(
							SessionModels,
							(_params, _principal, _admitted, self) =>
								({
									complete: complete.watch(self),
									providers: constant([]),
									listed: signIns.list(self, "listed").value,
								}) as never,
							{ admit: () => constant(allow({})) },
						);
						host.serve(
							ChatPreset,
							() => ({
								ours: constant(true),
								preset: constant("powerful"),
								model: constant(opus),
								use: change("use"),
								fallback: change("fallback"),
								applyReset: change("applyReset"),
							}),
							{ admit: () => constant(allow({})) },
						);
					},
				},
			],
			builtIns: ["things", "preferences", "providers", "mentions", "transcript"],
			facets: [{ name: "continuo-presets", facet: presetsWeb }],
			address: `/w/${pi}/t/${thing}/settings`,
		},
		context,
	);
	/** What the presets put under a chat's message field. */
	function UnderField() {
		const where = { workspace: session, session, conversation: ROOT_MAIN };
		return [...(useRegistry(ComposerParts)?.values() ?? [])].map(({ value }) =>
			value.slot === "below" ? (
				<value.component focus={() => {}} insert={() => {}} key={value.part} where={where} />
			) : null,
		);
	}
	page.render(
		<>
			<Page />
			<div data-chat="">
				<UnderField />
			</div>
		</>,
	);
	const warnings = () => [...document.querySelectorAll("[data-continuo-missing-sign-in]")];
	await waitFor(() => assert.ok(document.querySelector('[data-continuo-preset="powerful"]')));
	assert.equal(warnings().length, 0);
	complete.set(true);
	await waitFor(() => assert.equal(warnings().length, 2));
	assert.equal(warnings().filter((warning) => warning.closest("[data-chat]")).length, 1);
	for (const warning of warnings()) {
		assert.match(warning.textContent, /powerful points at a missing sign-in: gpt/);
	}
	// It only warns. Once the person picked a sign-in that is there, it goes.
	assert.deepEqual(changed, []);
	values.set({
		presets: [{ ...broken, threads: [[opus, { provider: "new-chatgpt", model: "gpt", thinking: "high" } as never]] }],
		main: "powerful",
		model: "auto",
		effort: "auto",
	});
	await waitFor(() => assert.equal(warnings().length, 0));
});
