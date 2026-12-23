// The tour in jsdom: it opens by itself for a newcomer only, is done by doing, and ends with a message in main's field.

import assert from "node:assert/strict";
import { afterEach, it } from "node:test";
import { Composer } from "@earendil-works/elanor-react";
import { allow, constant, BACKGROUND_CONTEXT as context, obj, ordered, str } from "@earendil-works/pi-roam/v1";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { ROOT_MAIN } from "@earendil-works/pi-roam/v1/sessions";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandIn, standInRows } from "@earendil-works/pi-roam/v1/testing/page";
import { useHeld, useMe } from "@earendil-works/pi-roam/v1/web";
import { fireEvent, waitFor } from "@testing-library/dom";
import { type ChatRow, Chats, Mains } from "../../core/contract.ts";
import tourWeb, { StarterPart, TourHold } from "../web.tsx";

const pi = ids.workspace("pi");
const main = ids.session("main");
const thread: ChatRow = {
	session: ids.session("fix"),
	role: "thread",
	name: "fix",
	place: pi,
	parent: "",
	work: "none",
	wakes: false,
};

const none = standInRows("none", ordered(obj({ id: str() }), { key: ["id"] }), []);

let page: PageStandIns;
afterEach(() => page.close(context));

/** Shows once the page knows what the tour goes by. */
function Known() {
	const me = useMe();
	const chats = useHeld(Chats, {}, ["chats"]);
	const models = useHeld(SessionModels, { workspace: pi, agents: "new" }, ["providers"]);
	const known = me !== undefined && chats.kind === "ready" && chats.held.data.chats.length >= 0;
	return known && models.kind === "ready" && models.held.data.providers.length >= 0 ? <i data-known="" /> : null;
}

/** The page with the tour and main's message field. Answers what was put in the field. */
async function open({ chats, providers = ["claude"] }: { chats: ChatRow[]; providers?: string[] }) {
	const written: unknown[] = [];
	page = await pageStandIns(
		{
			tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" },
			serve: [
				none,
				{
					serve: (host: Parameters<StandIn["serve"]>[0]) => {
						host.serve(Chats, () => ({ chats: constant(chats) }), {
							admit: () => constant(allow({ person: ids.person("p") })),
						});
						host.serve(
							SessionModels,
							(_params, _principal, _admitted, self) =>
								({
									complete: constant(true),
									providers: constant(providers),
									listed: none.list(self, "listed").value,
								}) as never,
							{ admit: () => constant(allow({})) },
						);
						host.serve(Mains, () => ({ open: async () => ({ session: main }), stop: async () => null }), {
							admit: () => constant(allow({})),
						});
					},
				},
			],
			builtIns: ["things", "transcript", "mentions", "preferences"],
			facets: [{ name: "continuo-tour", facet: tourWeb }],
		} as never,
		context,
	);
	const insert = (value: unknown) => written.push(value);
	const where = { session: main, conversation: ROOT_MAIN } as never;
	page.render(
		<>
			<TourHold />
			<Known />
			<Composer.Root toText={() => ""}>
				<StarterPart focus={() => {}} insert={insert} where={where} />
			</Composer.Root>
		</>,
	);
	return written;
}

const step = () => document.querySelector<HTMLElement>("[data-continuo-tour]")?.dataset.continuoTour;
function button(text: string) {
	const found = [...document.querySelectorAll("button")].find((each) =>
		(each.textContent || each.ariaLabel)?.startsWith(text),
	);
	assert.ok(found, text);
	return found;
}
const press = (text: string) => fireEvent.click(button(text));

it("walks a newcomer to a first message, once", async () => {
	const written = await open({ chats: [] });
	await waitFor(() => assert.equal(step(), "0"));
	press("Next");
	assert.equal(step(), "0", "waits for the message to be sent");
	press("Send");
	await waitFor(() => assert.equal(step(), "1"));
	press("Send");
	await waitFor(() => assert.match(document.body.textContent!, /to release-notes/));
	press("Next");
	await waitFor(() => assert.equal(step(), "3"));
	press("Next");
	await waitFor(() => assert.equal(step(), "4"));
	press("login-bug");
	await waitFor(() => assert.equal(step(), "5"));
	assert.ok(button("Send").disabled, "nothing picked yet");
	fireEvent.click(document.querySelectorAll("[data-continuo-tour] input")[1]!);
	await waitFor(() => assert.equal(button("Send").disabled, false));
	press("Next");
	assert.equal(step(), "5", "waits for the answer to be sent");
	press("Send");
	await waitFor(() => assert.match(document.body.textContent!, /Logins now last 1 day/));
	press("Next");
	await waitFor(() => assert.equal(step(), "7"));
	press("Comment");
	await waitFor(() => button("Add to reply"));
	press("Next");
	assert.equal(step(), "7", "waits for the comment to be sent");
	fireEvent.submit(document.querySelector("[data-continuo-tour] form")!);
	await waitFor(() => button("Send"));
	press("Send");
	await waitFor(() => assert.equal(button("Watch threads work").disabled, false));
	press("Watch threads work");
	await waitFor(() => assert.equal(written.length, 1));
	assert.match(String(written[0]), /^Show me how threads work/);
	assert.equal(step(), undefined, "closed, and it stays closed");
});

it("leaves someone with threads alone", async () => {
	await open({ chats: [thread] });
	await waitFor(() => assert.ok(document.querySelector("[data-known]")));
	assert.equal(step(), undefined);
});

it("waits for Pi Roam's own setup while no model is connected", async () => {
	await open({ chats: [], providers: [] });
	await waitFor(() => assert.ok(document.querySelector("[data-known]")));
	assert.equal(step(), undefined);
});
