// The picker in jsdom: the preset and the model it runs on, the effort, the list's presets each naming its model, a
// pick, and the model's name once a model was picked by hand.

import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { Composer } from "@earendil-works/elanor-react";
import { allow, constant, BACKGROUND_CONTEXT as context, obj, ordered, str } from "@earendil-works/pi-roam/v1";
import type { ConversationKey, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { AgentKind, ConversationChoice, ROOT_MAIN, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import {
	type PageStandIns,
	pageStandIns,
	standIn,
	standInRows,
	standInValue,
} from "@earendil-works/pi-roam/v1/testing/page";
import { SessionLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { ComposerFooterView, type ComposerFooterViewProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { fireEvent, waitFor } from "@testing-library/dom";
import { ChatLimits, ChatPreset, type Limits, type Preset, type Presets, PresetsKind } from "../../presets/contract.ts";
import pickerWeb from "../web.tsx";

const pi = ids.workspace("pi");
const session = ids.session("s1");
const presetsThing = ids.thing("p1", PresetsKind);
const agentThing = ids.thing("a1", AgentKind);
const opus = { provider: "claude", model: "opus", thinking: "high" } as ModelChoice;
const sonnet = { provider: "claude", model: "sonnet", thinking: "high" } as ModelChoice;
const powerful: Preset = { name: "powerful", description: "", main: [opus], threads: [], paid: false };
const cheap: Preset = { name: "cheap", description: "For small work", main: [sonnet], threads: [], paid: false };

function BuiltIn({ pickers, figures }: ComposerFooterViewProps) {
	return (
		<div data-footer="">
			{pickers}
			{figures}
		</div>
	);
}

/** An empty list, for every list the stand-ins hold. */
const none = standInRows("none", ordered(obj({ id: str() }), { key: ["id"] }), []);

let page: PageStandIns;
afterEach(() => page.close(context));

it("shows a preset with the model it runs on, and moves the chat to another", async () => {
	const presets = standInValue<Presets>({
		presets: [powerful, cheap],
		main: "powerful",
		model: "auto",
		effort: "auto",
	});
	const chosen = standInValue<ModelChoice | null>(opus);
	const used: string[] = [];
	const limits = standInValue<Limits | null>({
		provider: "claude",
		checkedAt: Date.now(),
		failed: false,
		windows: [
			{ name: "5h", used: 42, resetsAt: Date.now() + 3_600_000 },
			{ name: "Week", used: 14, resetsAt: Date.now() + 86_400_000 },
			{ name: "Sonnet week", used: 60, resetsAt: Date.now() + 86_400_000, scope: "Sonnet" },
		],
	});
	page = await pageStandIns(
		{
			tree: {
				workspace: pi,
				kind: ids.kind("pi.things.pi"),
				name: "Root",
				things: [{ thing: presetsThing, kind: PresetsKind.name, name: "continuo presets", ticks: ["read"] }],
				children: [
					{
						workspace: session,
						kind: SessionWorkspace.name,
						name: "A chat",
						things: [{ thing: agentThing, kind: AgentKind.name, name: "Agent", ticks: ["configure"] }],
					},
				],
			},
			serve: [
				standIn(PresetsKind, ({ self }) => ({
					presets: () => presets.watch(self),
					save: async () => null,
					remove: async () => null,
					set: async () => null,
				})),
				none,
				standIn(
					AgentKind,
					({ self }) =>
						({
							...Object.fromEntries(
								["conversations", "settings", "subagents", "archivedSubagents"].map((name) => [
									name,
									none.list(self, name).value,
								]),
							),
							model: constant(opus),
							location: constant(null),
							main: constant(ROOT_MAIN),
							setModel: async ({ model }: { model: ModelChoice | null }) => {
								chosen.set(model);
								return null;
							},
							...Object.fromEntries(
								["moveLocation", "setCompaction", "setMain", "addAgent", "setTools", "archiveAgent"].map(
									(name) => [name, async () => null],
								),
							),
						}) as never,
				),
				{
					serve: (host) => {
						host.serve(
							ChatPreset,
							() => ({
								ours: constant(true),
								preset: constant("powerful"),
								model: constant<ModelChoice | null>(opus),
								use: async ({ preset }) => {
									used.push(preset);
									return null;
								},
								fallback: async () => null,
								applyReset: async () => null,
							}),
							{ admit: () => constant(allow({})) },
						);
						host.serve(ChatLimits, (_params, _principal, _admitted, self) => ({ limits: limits.watch(self) }), {
							admit: () => constant(allow({})),
						});
						host.serve(
							SessionModels,
							(_params, _principal, _admitted, self) =>
								({
									complete: constant(true),
									providers: constant([]),
									listed: none.list(self, "listed").value,
								}) as never,
							{ admit: () => constant(allow({})) },
						);
						host.serve(
							ConversationChoice,
							(_params, _principal, _admitted, self) => ({
								model: chosen.watch(self),
								name: constant(null),
								archived: constant(false),
							}),
							{ admit: () => constant(allow({})) },
						);
					},
				},
			],
			facets: [{ name: "continuo-picker", facet: pickerWeb }],
		},
		context,
	);
	page.render(
		<Composer.Root toText={() => ""}>
			<ComposerFooterView
				BuiltIn={BuiltIn}
				figures={null}
				location={<SessionLocation conversation={ROOT_MAIN as ConversationKey} look="icon" session={session} />}
				pickers={<span data-stock="" />}
			/>
		</Composer.Root>,
	);
	const button = await waitFor(() => {
		const found = document.querySelector<HTMLButtonElement>("[data-continuo-picker]");
		assert.equal(found?.textContent, "powerful/opus");
		return found!;
	});
	assert.equal(document.querySelector("[data-continuo-effort]")?.textContent, "high");
	assert.equal(document.querySelector("[data-stock]"), null);
	// Sonnet's own week doesn't bind Opus.
	const shownLimits = () => document.querySelector("[data-continuo-limits]")?.textContent;
	await waitFor(() => assert.equal(shownLimits(), "42%14%"));
	fireEvent.click(button);
	// Each preset names the model it runs on: the chat's own for its preset, else the first of its chain.
	const cheapRow = await waitFor(() => {
		const found = document.querySelector<HTMLElement>('[data-continuo-entry="preset:cheap"]');
		assert.equal(found?.textContent, "cheapsonnet");
		return found;
	});
	assert.equal(document.querySelector('[data-continuo-entry="preset:powerful"]')?.textContent, "powerfulopus");
	fireEvent.click(cheapRow);
	await waitFor(() => assert.deepEqual(used, ["cheap"]));
	// A model picked by hand: the picker names it, the preset no longer.
	chosen.set(sonnet);
	await waitFor(() => assert.equal(button.textContent, "sonnet"));
	assert.equal(shownLimits(), "42%60%");
	// A provider switch must not reuse the previous provider's limits. With no fresh data, Pi's figures stand alone.
	const gpt = { ...sonnet, provider: "openai" as ModelChoice["provider"], model: ids.model("gpt") };
	limits.set({ provider: gpt.provider, checkedAt: null, failed: true, windows: [] });
	await waitFor(() => assert.equal(shownLimits(), undefined));
	chosen.set(gpt);
	await waitFor(() => {
		assert.equal(button.textContent, "gpt");
		assert.equal(shownLimits(), undefined);
	});
	// Billed per token: nothing.
	limits.set(null);
	await waitFor(() => assert.equal(shownLimits(), undefined));
});
