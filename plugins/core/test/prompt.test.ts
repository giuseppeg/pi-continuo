// What a chat's model is told of Pi Roam's own, on a real session worker: other chats in our words, and no skills from
// the folders the settings hide. A session that is none of ours keeps Pi Roam's text.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, epochNow, until } from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	builtInPlugin,
	ids,
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage } from "@earendil-works/pi-roam/v1/worker";
import { SettingsKind } from "../contract.ts";
import { OTHER_CHATS } from "../prompts.ts";
import { CoreStore } from "../store.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const PLUGINS = [ROOT, builtInPlugin("prompt"), builtInPlugin("agent-to-agent"), builtInPlugin("coding")];

it("hides synced skills and says how to answer other chats, in our chats only", { timeout: 60_000 }, async () => {
	// The project lives in a folder of a hidden name: its own skills still show.
	const root = await realpath(await mkdtemp(join(tmpdir(), "continuo-")));
	const folder = join(root, "synced");
	for (const path of ["synced/abc/theirs", "mine", "other"]) {
		const name = path.split("/").at(-1);
		await mkdir(join(folder, ".agents/skills", path), { recursive: true });
		await writeFile(
			join(folder, ".agents/skills", path, "SKILL.md"),
			`---\nname: test-${name}\ndescription: Does ${name}.\n---\n`,
		);
	}
	const t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	const one = (kind: string) =>
		t.host.root(
			async (ctx) =>
				until((await ctx.get(OneThing, { kind: kind as never })).thing, (id) => id !== "", within(kind, ctx)),
			context,
		);
	const location = { machine: (await one(ThisDevice.name)) as never, folder: ids.folder(folder) };
	const h = await testHarness(t, { plugins: PLUGINS, settings: "agent thing", location }, context);
	try {
		async function told() {
			await new Promise((done) => setTimeout(done, 500));
			h.respond([fauxAssistantMessage("ok")]);
			await h.ask("hi", context);
			const skills = h.sections().get("skills") ?? "";
			return {
				skills: skills.match(/test-\w+(?=<)/g),
				others: h.sections().get("a2a"),
				ours: h.sections().get("continuo"),
			};
		}
		const stock = await told();
		assert.deepEqual(stock.skills, ["test-mine", "test-other", "test-theirs"]);
		assert.match(stock.others ?? "", /reply with pi__agent_to_agent__messages__send/);

		const { person } = await machineOwner(t, context);
		await t.host.root(async (ctx) => {
			const place = await (await ctx.get(Things, {})).pi({}, ctx);
			const chat = { session: h.session, role: "main", name: "main", place, parent: "", owner: person } as const;
			const rest = { instructions: "", readOnly: false, own: false, stopping: false, stops: 0, madeAt: epochNow() };
			await (await ctx.get(CoreStore, {})).add({ ...chat, ...rest }, ctx);
		}, context);
		const ours = await told();
		assert.deepEqual(ours.skills, ["test-mine", "test-other"]);
		assert.equal(ours.others, undefined);
		assert.ok(ours.ours?.includes(OTHER_CHATS));

		const thing = (await one(SettingsKind.name)) as never;
		await t.host.root(async (ctx) => {
			const workspace = await (await ctx.get(Things, {})).pi({}, ctx);
			const settings = await ctx.get(SettingsKind.contract, { workspace, thing });
			await settings.hideSkills!({ names: ["synced", "other"] }, ctx);
		}, context);
		assert.deepEqual((await told()).skills, ["test-mine"]);
	} finally {
		await h.close(context);
		await t.close(context);
		await rm(root, { recursive: true, force: true });
	}
});
