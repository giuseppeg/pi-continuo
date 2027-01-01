// The core on a real server with real session workers and a fake model, whose script each session follows: what a person
// says to main, the thread main starts, and what comes back.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	epochNow,
	idOf,
	type PiRoamPrincipal,
	RequestInbox,
	type SessionId,
	sessionOf,
	ThingsList,
	until,
	uuidv7,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { makeWorkspace, OneThing, Things } from "@earendil-works/pi-roam/v1/server";
import {
	AgentConversation,
	SessionControl,
	SessionDefaultsKind,
	SessionWorkspace,
} from "@earendil-works/pi-roam/v1/sessions";
import {
	callAnswer,
	ids,
	owner as machineOwner,
	type PagePerson,
	person,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import type { ConversationView } from "@earendil-works/pi-roam/v1/web";
import { Job, Jobs, Mains, type Settings, SettingsKind } from "../contract.ts";
import { followingText, sweep, threads } from "../desk.ts";
import { read, search } from "../memory.ts";
import type { Call } from "../own.ts";
import { type Chat, CoreStore, type Request } from "../store.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let folder: string;
let owner: PagePerson;
let pi: WorkspaceId;

beforeEach(async () => {
	folder = await realpath(await mkdtemp(join(tmpdir(), "continuo-")));
	t = await testServer({ plugins: [ROOT, TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	pi = await server(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx));
});
afterEach(async () => {
	await t?.close(context);
	await rm(folder, { recursive: true, force: true });
});

function server<T>(fn: (ctx: Ctx<PiRoamPrincipal>) => Promise<T>): Promise<T> {
	return t.host.root(fn, context);
}

/** Pi's new sessions run on a fake model following `script`, one answer per turn of a session. */
async function follow({ script }: { script: string[] }): Promise<void> {
	const provider = await testModelProvider(t, { workspace: pi, by: owner, script }, context);
	await server(async (ctx) => {
		const one = await ctx.get(OneThing, { kind: SessionDefaultsKind.name });
		const thing = (await until(one.thing, (id) => id !== "", within("the defaults", ctx))) as never;
		const defaults = await ctx.get(SessionDefaultsKind.contract, { workspace: pi, thing });
		await defaults.setFields!({ model: { provider, model: ids.model("faux-1"), thinking: "off" } }, ctx);
	});
}

async function makeProject({ name }: { name: string }): Promise<WorkspaceId> {
	return server(async (ctx) => {
		const by = { kind: "person", person: owner.person } as const;
		const input = { folder: ids.folder(folder) };
		return (await makeWorkspace(await ctx.get(Things, {}), Project, { workspace: pi, name, input, by }, ctx))
			.workspace;
	});
}

async function openMain({ place }: { place: WorkspaceId }): Promise<SessionId> {
	const client = await t.client(owner, context);
	return client.root(
		async (ctx) => sessionOf((await (await ctx.get(Mains, {})).open({ place }, ctx)).session),
		context,
	);
}

/** Says something to a chat as the person. */
async function say({ session, text }: { session: SessionId; text: string }): Promise<void> {
	const client = await t.client(owner, context);
	await client.root(async (ctx) => {
		const feed = await ctx.get(AgentConversation, { session, conversation: "1" as never });
		await withTicks(feed, "send")!.submit({ parts: [text], whenBusy: "steer", requestId: uuidv7() }, ctx);
	}, context);
}

async function rows(): Promise<{ chats: Chat[]; requests: Request[] }> {
	return server(async (ctx) => {
		const store = await ctx.get(CoreStore, {});
		const chats = await store.chatsOf({ owner: owner.person }, ctx);
		const requests = (await Promise.all(chats.map(({ session }) => store.waitsFor({ from: session }, ctx)))).flat();
		return { chats, requests };
	});
}

async function eventually<T>(what: string, read: () => Promise<T | undefined | false>): Promise<T> {
	for (let tries = 0; tries < 150; tries++) {
		const value = await read();
		if (value !== undefined && value !== false) {
			return value;
		}
		await new Promise((done) => setTimeout(done, 100));
	}
	throw new Error(`never: ${what}; ${JSON.stringify(await rows())}`);
}

/** A chat's transcript as one text. */
async function transcript({ session }: { session: SessionId }): Promise<string> {
	const client = await t.client(owner, context);
	return client.root(async (ctx) => {
		const feed = withTicks(await ctx.get(AgentConversation, { session, conversation: "1" as never }), "read")!;
		const view = await until(feed.view, (value) => value !== null, within("the view", ctx));
		return JSON.stringify((view as ConversationView).entries);
	}, context);
}

async function idle({ session }: { session: SessionId }): Promise<boolean> {
	return server(async (ctx) => (await (await ctx.get(SessionControl, { session })).answer({}, ctx)).state === "idle");
}

it("opens one main per place, the same each time", async () => {
	await follow({ script: ["ok"] });
	const main = await openMain({ place: pi });
	assert.equal(await openMain({ place: pi }), main);
	assert.notEqual(await openMain({ place: await makeProject({ name: "web" }) }), main);
});

it("a project's main goes by the project's name, and its thread reaches it as main or by that name", async () => {
	await follow({ script: ["ok"] });
	const web = await makeProject({ name: "web" });
	const main = await openMain({ place: web });
	await call({ main, args: { action: "new", effort: "default", name: "dig", message: "Dig." }, script: ["Dug."] });
	const nameOf = async () => (await rows()).chats.find(({ session }) => session === main)?.name;
	assert.equal(await nameOf(), "web");
	const { session } = (await rows()).chats.find(({ name }) => name === "web/dig")!;
	const text = await transcript({ session });
	assert.ok(text.includes('"from":"web"') && !text.includes('"from":"main"'), text);
	for (const name of ["main", "web"]) {
		assert.match(await call({ main: session, args: { action: "send", name, message: "Hi." } }), /^Sent to web\./);
	}

	// A main stored before it had its project's name, and a project renamed since.
	await server(async (ctx) => {
		await (await ctx.get(CoreStore, {})).rename({ session: main, name: "main" }, ctx);
		await sweep(ctx);
	});
	assert.equal(await nameOf(), "web");
	const client = await t.client(owner, context);
	await client.root(async (ctx) => {
		await withTicks(await ctx.get(Workspace, { workspace: web }), "rename")!.setName({ name: "site" }, ctx);
	}, context);
	await server(sweep);
	assert.equal(await nameOf(), "site");
	const global = await openMain({ place: pi });
	await server(sweep);
	assert.equal((await rows()).chats.find(({ session }) => session === global)?.name, "main");
});

it("main starts a thread with a note: the report wakes main", async () => {
	// Main and thread follow the same script: the thread's first answer is the call too, refused as too deep only at 3.
	await follow({
		script: [
			callAnswer("threads", { action: "new", effort: "default", name: "dig", message: "Dig it.", next: "Fill it." }),
			"Dug.",
		],
	});
	const main = await openMain({ place: pi });
	await say({ session: main, text: "dig a hole" });
	const thread = await eventually("the thread", async () => (await rows()).chats.find(({ name }) => name === "dig"));
	assert.equal(thread.parent, main);
	await eventually("the report in main", async () =>
		(await transcript({ session: main })).includes("[thread dig, done]\\nDug."),
	);
	assert.match(await transcript({ session: main }), /What you meant to do next: Fill it\./);
	await eventually(
		"nothing open",
		async () => (await rows()).requests.length === 0 && (await idle({ session: main })),
	);
});

/** Main's call of the threads tool, made here instead of by its model. A new thread follows a script of its own. */
async function call({
	main,
	args,
	script,
}: {
	main: SessionId;
	args: Call;
	script?: Parameters<typeof testModelProvider>[1]["script"];
}): Promise<string> {
	const provider =
		script === undefined ? undefined : await testModelProvider(t, { workspace: pi, by: owner, script }, context);
	const choose = async () => ({
		model: { provider: provider!, model: ids.model("faux-1"), thinking: "off" as const },
	});
	const models = { choose, setEffort: async () => {} };
	const tools = { models: () => (provider === undefined ? undefined : models), keep: () => undefined as never };
	return (await server((ctx) => threads({ session: main, call: uuidv7(), args, tools }, ctx))).text;
}

it("refuses to start a thread without an effort", async () => {
	await follow({ script: ["ok"] });
	const main = await openMain({ place: pi });
	await assert.rejects(call({ main, args: { action: "new", name: "dig", message: "Dig." } }), /requires effort/);
	assert.equal((await rows()).chats.length, 1);
});

it("without a note the report is quiet: main is not woken", async () => {
	await follow({ script: ["main speaks"] });
	const main = await openMain({ place: pi });
	assert.equal(
		await call({ main, args: { action: "new", effort: "default", name: "dig", message: "Dig." }, script: ["Dug."] }),
		"Started dig.",
	);
	await eventually("done", async () => (await rows()).requests.length === 0);
	assert.ok(!(await transcript({ session: main })).includes("Dug."));
	assert.match(await call({ main, args: { action: "status" } }), /dig/);
});

it("a thread's report waits for the threads it started, and is its last word", async () => {
	await follow({ script: ["main heard"] });
	const main = await openMain({ place: pi });
	const start = callAnswer("threads", { action: "new", effort: "default", name: "kid", message: "Help." });
	// The kid follows the same script. Its own start is refused, too deep, so its report is "waiting".
	await call({
		main,
		args: { action: "new", effort: "default", name: "boss", message: "Do it.", next: "go on" },
		script: [start, "waiting", "all of it"],
	});
	const text = await eventually("the report", async () => {
		const all = await transcript({ session: main });
		return all.includes("[thread boss, done]") && all;
	});
	assert.ok(text.includes("[thread boss, done]\\nall of it"), text);
	assert.equal(text.split("[thread boss, done]").length, 2);
	const { chats } = await rows();
	assert.equal(chats.find(({ name }) => name === "kid")?.parent, chats.find(({ name }) => name === "boss")?.session);
});

it("a question in a reply keeps the work open, in the Inbox, until the person writes", async () => {
	await follow({ script: ["main"] });
	const main = await openMain({ place: pi });
	const ask = callAnswer("codemode", {
		code: "return await tools.pi__things__workspace__ask({ question: 'Red or blue?' })",
	});
	const paints = callAnswer("bash", { command: "sleep 2", description: "Work" });
	await call({
		main,
		args: { action: "new", effort: "default", name: "paint", message: "Paint." },
		script: [ask, "Which color?\n\n- (?) Red\n- ( ) Blue", paints, "painted red"],
	});
	const paint = (await rows()).chats.find(({ name }) => name === "paint")!.session;
	const client = await t.client(owner, context);
	async function inbox() {
		return client.root(async (ctx) => {
			const { rows } = await (await ctx.get(RequestInbox, {})).actionablePage({ limit: 5 }, ctx);
			return rows.map(({ workspace, description }) => ({ workspace, description }));
		}, context);
	}
	await eventually("asked", async () => (await inbox()).length > 0 && (await idle({ session: paint })));
	await new Promise((done) => setTimeout(done, 500));
	assert.deepEqual(await inbox(), [{ workspace: paint, description: "Which color?" }]);
	assert.equal((await rows()).requests.length, 1);
	assert.match(await call({ main, args: { action: "status" } }), /^paint: waits for the user's answer/);
	assert.match(await transcript({ session: paint }), /with a list of its options/, "Pi Roam's own ask is refused");
	await say({ session: paint, text: "Red" });
	await eventually("answered", async () => (await inbox()).length === 0);
	assert.equal((await rows()).requests.length, 1, "still at work on the answer");
	await eventually("done", async () => (await rows()).requests.length === 0);
});

it("a thread's report waits for its subagents", async () => {
	await follow({ script: ["main heard"] });
	const main = await openMain({ place: pi });
	const code = "return await tools.pi__subagents__tools__spawn({ name: 'helper', task: 'Help.' })";
	// The helper follows the same script: it may not spawn, and answers "waiting".
	await call({
		main,
		args: { action: "new", effort: "default", name: "boss", message: "Do it.", next: "go on" },
		script: [callAnswer("codemode", { code }), "waiting", "all of it"],
	});
	const text = await eventually("the report", async () => {
		const all = await transcript({ session: main });
		return all.includes("[thread boss, done]") && all;
	});
	assert.ok(text.includes("[thread boss, done]\\nall of it"), text);
	assert.equal(text.split("[thread boss, done]").length, 2);
});

it("a chat has no more subagents at work at once than the settings say", async () => {
	await follow({ script: ["main"] });
	await server(async (ctx) => {
		const one = await ctx.get(OneThing, { kind: SettingsKind.name });
		const thing = (await until(one.thing, (id) => id !== "", within("the settings", ctx))) as never;
		const settings = await ctx.get(SettingsKind.contract, { workspace: pi, thing });
		assert.equal(await until(settings.maxSubagents!, () => true, ctx), 5);
		await settings.limitSubagents!({ max: 2 }, ctx);
	});
	const main = await openMain({ place: pi });
	// Four at once: two start and two are refused. Once those two are done, there is room again.
	const spawn = (name: string) =>
		`tools.pi__subagents__tools__spawn({ name: "${name}", task: "Help.", once: true }).then(() => "ran", (error) => String(error))`;
	const code = `const first = await Promise.all([${["a", "b", "c", "d"].map(spawn).join(", ")}]);
return { ran: first.filter((each) => each === "ran").length, refused: first.filter((each) => each.includes("2 subagents at work at once")).length, later: await ${spawn("e")} };`;
	await call({
		main,
		args: { action: "new", effort: "default", name: "boss", message: "Do it." },
		script: [callAnswer("codemode", { code }), "done"],
	});
	await eventually("done", async () => (await rows()).requests.length === 0);
	const { session } = (await rows()).chats.find(({ name }) => name === "boss")!;
	const text = (await transcript({ session })).replaceAll("\\", "");
	assert.match(text, /"ran":2,"refused":2,"later":"ran"/, text);
});

it("stop ends a thread and the threads below it", async () => {
	await follow({ script: ["main"] });
	const main = await openMain({ place: pi });
	const script = [
		callAnswer("threads", { action: "new", effort: "default", name: "kid", message: "Help." }),
		callAnswer("bash", { command: "sleep 60", description: "Work" }),
		"done",
	];
	await call({
		main,
		args: { action: "new", effort: "default", name: "boss", message: "Do it.", next: "go on" },
		script,
	});
	await eventually("both at work", async () => (await rows()).requests.length === 2);
	const { chats } = await rows();
	assert.match(await call({ main, args: { action: "stop", name: "boss" } }), /Stopped boss, kid\./);
	assert.equal((await rows()).requests.length, 0);
	for (const chat of chats.filter(({ role }) => role === "thread")) {
		assert.ok(await idle({ session: chat.session }), chat.name);
	}
	assert.ok(!(await transcript({ session: main })).includes("[thread"), "who stops it isn't told");
});

it("the person stops a thread and the threads below it from the page, never main, and main is told", async () => {
	await follow({ script: ["main"] });
	const main = await openMain({ place: pi });
	const script = [
		callAnswer("threads", { action: "new", effort: "default", name: "kid", message: "Help." }),
		callAnswer("bash", { command: "sleep 60", description: "Work" }),
		"done",
	];
	await call({
		main,
		args: { action: "new", effort: "default", name: "boss", message: "Do it.", next: "go on" },
		script,
	});
	await eventually("both at work", async () => (await rows()).requests.length === 2);
	const client = await t.client(owner, context);
	const stop = ({ session }: { session: SessionId }) =>
		client.root(async (ctx) => (await ctx.get(Mains, {})).stop({ session }, ctx), context);
	const { chats } = await rows();
	await assert.rejects(stop({ session: main }));
	await stop({ session: chats.find(({ name }) => name === "boss")!.session });
	for (const chat of chats.filter(({ role }) => role === "thread")) {
		await eventually(`${chat.name} idle`, () => idle({ session: chat.session }));
	}
	await eventually("main told", async () => (await transcript({ session: main })).includes("[thread boss, "));
});

it("a long command moves aside when the person writes, and its end comes back", async () => {
	const command = "echo digging; sleep 7; echo dug";
	await follow({ script: [callAnswer("bash", { command, description: "Dig a hole" }), "I am here", "all done"] });
	const main = await openMain({ place: pi });
	await say({ session: main, text: "dig" });
	await eventually("it runs", async () => (await transcript({ session: main })).includes("sleep 7"));
	await say({ session: main, text: "are you there?" });
	const during = await eventually("the answer and job notice", async () => {
		const all = await transcript({ session: main });
		return all.includes("I am here") && all.includes('"kind":"continuo.core.launched"') && all;
	});
	assert.match(during, /moved to the background/);
	const id = /Still running, as command (\d+)/.exec(during)![1];
	assert.ok(during.includes(JSON.stringify({ id, command, description: "Dig a hole", moved: true })));
	assert.ok(!during.includes("[command "));
	const after = await eventually("its end", async () => {
		const all = await transcript({ session: main });
		return all.includes("all done") && all;
	});
	assert.match(after, /Command exited with code 0\\n\\ndigging\\ndug/);
});

/** A thread whose script runs a long command, which has moved to the background. */
async function digger({ main, name, command }: { main: SessionId; name: string; command: string }): Promise<SessionId> {
	const code = `return (await tools.bash({ command: ${JSON.stringify(command)}, description: "Dig" })).output`;
	const script = [callAnswer("codemode", { code }), "waiting", "all of it"];
	await call({ main, args: { action: "new", effort: "default", name, message: "Dig.", next: "go on" }, script });
	const { session } = (await rows()).chats.find((chat) => chat.name === name)!;
	await eventually("it runs", async () => (await transcript({ session })).includes("tools.bash"));
	await call({ main, args: { action: "send", name, message: "Hurry." } });
	await eventually(
		"it moved",
		async () => (await transcript({ session })).includes("waiting") && (await idle({ session })),
	);
	return session;
}

it("the person sees the commands of every chat, watches one and stops it", async () => {
	await follow({ script: ["main heard"] });
	const main = await openMain({ place: pi });
	const file = join(folder, "stopped");
	const a = await digger({ main, name: "a", command: `echo digging; sleep 12; touch ${file}` });
	await digger({ main, name: "b", command: "sleep 6" });
	const client = await t.client(owner, context);
	await client.root(async (ctx) => {
		const { jobs } = await ctx.get(Jobs, {});
		const both = await until(jobs, (now) => now.length === 2, within("both", ctx));
		assert.deepEqual(
			both.map(({ name, command }) => [name, command.split(";")[0]]),
			[
				["a", "echo digging"],
				["b", "sleep 6"],
			],
		);
		const { output, abort } = await ctx.get(Job, { session: a, id: both[0]!.id }).then((job) => ({
			output: withTicks(job, "read")!.output,
			abort: withTicks(job, "stop")!.abort,
		}));
		const seen = await until(output, (now) => now !== null, within("the output", ctx));
		assert.deepEqual(seen, { text: "digging\n", dropped: 0, end: "" });
		await abort({}, ctx);
		await until(output, (now) => now?.end === "Stopped.", within("its end", ctx));
		await until(jobs, (now) => now.length === 0, within("none", ctx));
	}, context);
	await eventually("the report", async () => (await transcript({ session: main })).includes("[thread a, done]"));
	assert.ok(!(await transcript({ session: a })).includes("[command "));
	assert.equal(existsSync(file), false);
});

it("the model starts a command in the background, says what it is and what comes next, and stops one", async () => {
	await follow({ script: ["main heard"] });
	const main = await openMain({ place: pi });
	const args = { command: "sleep 5; echo found", background: true, description: "Dig a\nhole", next: "fill it" };
	await call({
		main,
		args: { action: "new", effort: "default", name: "dig", message: "Dig.", next: "go on" },
		script: [callAnswer("bash", args), "waiting", "filled"],
	});
	const client = await t.client(owner, context);
	await client.root(async (ctx) => {
		const { jobs } = await ctx.get(Jobs, {});
		const [job] = await until(jobs, (now) => now.length === 1, within("the job", ctx));
		assert.deepEqual([job!.command, job!.description], ["sleep 5; echo found", "Dig a hole"]);
	}, context);
	await eventually("the report", async () =>
		(await transcript({ session: main })).includes("[thread dig, done]\\nfilled"),
	);
	const { session } = (await rows()).chats.find(({ name }) => name === "dig")!;
	const said = await transcript({ session });
	assert.match(said, /Started command \d+ in the background/);
	assert.match(said, /\[command \d+\] \$ sleep 5; echo found.*exited with code 0.*found.*\(next: fill it\)/);

	// Without a description it doesn't run. A script gets the id from the text, as the model does.
	const bare = join(folder, "bare");
	const code = `const { output } = await tools.bash({ command: "sleep 30", description: "Wait", background: true });
return await tools.stop({ id: Number(/command (\\d+)/.exec(output)[1]) });`;
	await call({
		main,
		args: { action: "new", effort: "default", name: "halt", message: "Start and stop.", next: "go on" },
		script: [callAnswer("bash", { command: `touch ${bare}` }), callAnswer("codemode", { code }), "halted"],
	});
	await eventually("its report", async () =>
		(await transcript({ session: main })).includes("[thread halt, done]\\nhalted"),
	);
	const halt = (await rows()).chats.find(({ name }) => name === "halt")!.session;
	const halted = await transcript({ session: halt });
	assert.match(halted, /description: missing/);
	assert.equal(existsSync(bare), false);
	assert.match(halted, /Stopped command \d+/);
});

it("a thread's report waits for a command its script left running", async () => {
	await follow({ script: ["main heard"] });
	const main = await openMain({ place: pi });
	await digger({ main, name: "dig", command: "sleep 8" });
	assert.ok((await rows()).requests.length > 0);
	const text = await eventually("the report", async () => {
		const all = await transcript({ session: main });
		return all.includes("[thread dig, done]") && all;
	});
	assert.ok(text.includes("[thread dig, done]\\nall of it"), text);
});

it("a stop ends a thread's command in the background, a server restart tells the chat it was cut short", async () => {
	await follow({ script: ["main heard"] });
	const main = await openMain({ place: pi });
	const [stopped, cut] = [join(folder, "stopped"), join(folder, "cut")];
	const a = await digger({ main, name: "a", command: `sleep 12; touch ${stopped}` });
	await call({ main, args: { action: "stop", name: "a" } });
	const b = await digger({ main, name: "b", command: `sleep 12; touch ${cut}` });
	const launched = '"kind":"continuo.core.launched"';
	await eventually("the job notice", async () => (await transcript({ session: b })).includes(launched));
	t = await t.restart(context);
	await eventually("the report", async () =>
		(await transcript({ session: main })).includes("[thread b, done]\\nall of it"),
	);
	const interrupted = await transcript({ session: b });
	assert.match(interrupted, /Interrupted by a restart/);
	assert.equal(interrupted.split(launched).length - 1, 1);
	assert.ok(!(await transcript({ session: a })).includes("[command "));
	await new Promise((done) => setTimeout(done, 10_000));
	assert.deepEqual([existsSync(stopped), existsSync(cut)], [false, false]);
});

it("a server restart in the middle of a thread's work: the report still comes, once", async () => {
	await follow({ script: ["main heard"] });
	const main = await openMain({ place: pi });
	await call({
		main,
		args: { action: "new", effort: "default", name: "slow", message: "Go.", next: "go on" },
		script: [callAnswer("bash", { command: "sleep 2", description: "Work" }), "finished"],
	});
	await new Promise((done) => setTimeout(done, 1000));
	t = await t.restart(context);
	const text = await eventually("the report", async () => {
		const all = await transcript({ session: main });
		return all.includes("[thread slow, done]") && all;
	});
	assert.equal(text.split("[thread slow, done]").length, 2);
});

it("refuses what the policy and the limits don't allow", async () => {
	await follow({ script: ["main"] });
	const main = await openMain({ place: pi });
	const script = [callAnswer("bash", { command: "sleep 20", description: "Work" })];
	await call({ main, args: { action: "new", effort: "default", name: "a", message: "Go." }, script });
	await call({ main, args: { action: "new", effort: "default", name: "b", message: "Go." }, script });
	const { chats } = await rows();
	const a = chats.find(({ name }) => name === "a")!.session;
	await assert.rejects(
		call({ main: a, args: { action: "send", name: "b", message: "hi" } }),
		/only your parent and your own threads/,
	);
	await assert.rejects(call({ main: a, args: { action: "stop", name: "a" } }), /that is you/);
	await assert.rejects(
		call({ main, args: { action: "new", effort: "default", name: "a", message: "again" } }),
		/a thread a already, first asked: "Go\."/,
	);
	await assert.rejects(
		call({ main, args: { action: "new", effort: "default", name: "nope/x", message: "x" } }),
		/Projects: none/,
	);
	await call({ main: a, args: { action: "new", effort: "default", name: "a1", message: "x" }, script });
	await call({ main: a, args: { action: "new", effort: "default", name: "a2", message: "x" }, script });
	await assert.rejects(
		call({ main: a, args: { action: "new", effort: "default", name: "a3", message: "x" }, script }),
		/already have 2/,
	);
	const a1 = (await rows()).chats.find(({ name }) => name === "a1")!.session;
	await assert.rejects(
		call({ main: a1, args: { action: "new", effort: "default", name: "deep", message: "x" }, script }),
		/may not start threads/,
	);
});

it("main makes a project outside the workspace, and leaves its files to a thread of it", async () => {
	const workspace = join(folder, "workspace");
	await mkdir(workspace);
	const script = [
		callAnswer("project", { name: "inside", folder: workspace }),
		callAnswer("project", { name: "web", folder }),
		callAnswer("write", { path: join(folder, "web", "a.txt"), content: "a" }),
		callAnswer("write", { path: "b.txt", content: "b" }),
		"made",
	];
	await follow({ script });
	await set({ workspace: { machine: await thisDevice(), folder: ids.folder(workspace) } });
	const main = await openMain({ place: pi });
	await say({ session: main, text: "make web" });
	const text = await eventually("made", async () => {
		const all = await transcript({ session: main });
		return all.includes('"made"') && all;
	});
	assert.match(text, /would be one inside the other/);
	assert.match(text, /Made the project web/);
	assert.match(text, /That file is in the project web/);
	assert.deepEqual([existsSync(join(folder, "web", "a.txt")), existsSync(join(workspace, "b.txt"))], [false, true]);
	// A thread of the project works in its folder.
	await call({
		main,
		args: { action: "new", effort: "default", name: "web/add", message: "Add a." },
		script: [callAnswer("write", { path: "a.txt", content: "a" }), "added"],
	});
	await eventually("added", async () => (await rows()).requests.length === 0);
	assert.ok(existsSync(join(folder, "web", "a.txt")));
});

it("a read-only thread changes nothing", async () => {
	await follow({ script: ["main"] });
	await set({ workspace: { machine: await thisDevice(), folder: ids.folder(folder) } });
	const main = await openMain({ place: pi });
	const script = [
		callAnswer("write", { path: "a.txt", content: "a" }),
		callAnswer("bash", { command: "touch b.txt", description: "Work" }),
		callAnswer("codemode", {
			code: "return await tools.bash({ command: 'touch c.txt', description: 'Make a file' })",
		}),
		"looked",
	];
	await call({
		main,
		args: { action: "new", effort: "default", name: "review", message: "Review.", readOnly: true },
		script,
	});
	await eventually("looked", async () => (await rows()).requests.length === 0);
	assert.deepEqual(await readdir(folder), []);
});

it("past its size a chat is compacted: our summary for the model, the whole transcript for the person", async () => {
	// About 2,500 tokens an answer: the newest 20,000 always stay, so and 60,000 is the least a chat may be compacted at.
	await follow({ script: ["long ".repeat(1_990)] });
	await set({ compactAt: 60_000 });
	const main = await openMain({ place: pi });
	for (let turn = 1; turn <= 32; turn++) {
		await say({ session: main, text: turn === 1 ? "first words" : `turn ${turn}` });
		await eventually(
			`answer ${turn}`,
			async () =>
				(await transcript({ session: main })).split("long long long").length > 1 && (await idle({ session: main })),
		);
	}
	const text = await transcript({ session: main });
	assert.match(text, /pi\.compaction/);
	assert.match(text, /memory_read opens the entries/);
	// The page's view is a window on the newest entries: the first ones are read as when scrolling up.
	const client = await t.client(owner, context);
	const oldest = await client.root(async (ctx) => {
		const feed = withTicks(await ctx.get(AgentConversation, { session: main, conversation: "1" as never }), "read")!;
		return JSON.stringify((await feed.entries({ limit: 10, order: "ascending" }, ctx)).items);
	}, context);
	assert.match(oldest, /first words/);
});

it("finds what another thread said, within its reach, and follows a rename", async () => {
	await follow({ script: ["main"] });
	const main = await openMain({ place: pi });
	await call({
		main,
		args: { action: "new", effort: "default", name: "a", message: "Find the zebra." },
		script: [
			callAnswer("bash", { command: "echo stripes-$((0 + 1))", description: "Look" }),
			"The zebra is in Kenya.",
		],
	});
	await call({ main, args: { action: "new", effort: "default", name: "b", message: "Rest." }, script: ["Resting."] });
	const { chats } = await rows();
	const [a, b] = ["a", "b"].map((name) => chats.find((chat) => chat.name === name)!.session);
	const dataDir = t.dataDir;
	const found = await eventually("indexed", async () => {
		const text = await server((ctx) => search({ session: main, words: "zebra Kenya", dataDir }, ctx));
		return text.includes("Kenya") && text;
	});
	const [, chat, entry] = /chat ([^)]+)\) entry (\d+)/.exec(found)!;
	assert.equal(chat, a);
	const at = { from: Number(entry), to: Number(entry), dataDir };
	assert.match(await server((ctx) => read({ session: main, chat: a!, ...at }, ctx)), /in Kenya/);

	// The task it was given is found too, and the entries named open it with the tool work after it.
	const task = /entries (\d+) to (\d+), a task it was given, [^:]+:\d+: Find the zebra\./.exec(found)!;
	const span = { from: Number(task[1]), to: Number(task[2]), dataDir };
	const work = await server((ctx) => read({ session: main, chat: a!, ...span }, ctx));
	assert.match(work, /Find the zebra\..*call bash .*toolResult: stripes-1/s);
	assert.ok(!found.includes("stripes"));

	// What an old command printed is no match, though it stands as the person's message.
	await say({ session: b!, text: "[command 3] exited with 0: quagga" });
	await say({ session: b!, text: "And the okapi?" });
	const find = (words: string) => server((ctx) => search({ session: main, words, dataDir }, ctx));
	await eventually("indexed", async () => (await find("okapi")).includes("okapi"));
	assert.equal(await find("quagga"), "Nothing found.");

	// From Pi Roam 1.12 on (format 2), the index keeps each Japanese character apart. What is read is as it was written.
	const index = new DatabaseSync(join(dataDir, "server", "search.sqlite"), { readOnly: true });
	const format = index.prepare("PRAGMA user_version").get()?.user_version;
	index.close();
	if (format === 2) {
		await say({ session: b!, text: "成城石井は何時まで? Until 22時." });
		await eventually("indexed", async () => (await find("成城石井")).includes("成城石井は何時まで? Until 22時."));
		assert.equal(await find("城成"), "Nothing found.");
	}

	// Each match names who really sent it, a person only when one did.
	assert.match(await find("okapi"), /entry \d+, person "[^"]+", [^:]+:\d+: And the okapi/);
	await server(async (ctx) => {
		const author = { kind: "agent", session: main, name: "main" } as const;
		await (await ctx.get(SessionControl, { session: b! })).send(
			{ text: "Seen a gnu?", author, requestId: uuidv7() },
			ctx,
		);
	});
	await eventually("indexed", async () => (await find("gnu")).includes("gnu"));
	assert.match(await find("gnu"), /entry \d+, agent "main", /);

	// Its sibling is out of reach.
	assert.equal(await server((ctx) => search({ session: b!, words: "zebra", dataDir }, ctx)), "Nothing found.");
	await assert.rejects(
		server((ctx) => read({ session: b!, chat: a!, ...at }, ctx)),
		/may not read/,
	);

	const client = await t.client(owner, context);
	await client.root(async (ctx) => {
		await withTicks(await ctx.get(Workspace, { workspace: a! }), "rename")!.setName!({ name: "zebra-hunt" }, ctx);
	}, context);
	assert.match(
		await call({ main, args: { action: "send", name: "zebra-hunt", message: "More." } }),
		/Sent to zebra-hunt/,
	);

	// Archived, it is still found, by those who could read it before.
	await client.root(async (ctx) => {
		const place = withTicks(await ctx.get(Workspace, { workspace: pi }), "move")!;
		await place.archiveWorkspace!({ workspace: a!, archived: true }, ctx);
	}, context);
	assert.match(
		await server((ctx) => search({ session: main, words: "zebra Kenya", dataDir }, ctx)),
		/"zebra-hunt, archived"/,
	);
	assert.match(await server((ctx) => read({ session: main, chat: a!, ...at }, ctx)), /in Kenya/);
	assert.equal(await server((ctx) => search({ session: b!, words: "zebra", dataDir }, ctx)), "Nothing found.");
});

it("a project's thread follows its Session defaults, a main stays Private, and a chat reads only what all its readers may", async () => {
	await follow({ script: ["The zebra is in Kenya."] });
	const main = await openMain({ place: await makeProject({ name: "web" }) });
	await say({ session: main, text: "where?" });
	await call({ main, args: { action: "new", effort: "default", name: "open", message: "Go." }, script: ["ok"] });
	// The project's own defaults, made with it.
	await server(async (ctx) => {
		const { place } = (await rows()).chats.find(({ session }) => session === main)!;
		const list = await ctx.get(ThingsList, { workspace: place, kind: SessionDefaultsKind.name, from: "" });
		const { rows: found } = await until(list.list, (now) => now.rows.length > 0, within("the defaults", ctx));
		const thing = idOf(SessionDefaultsKind, found.at(-1)!)!;
		const defaults = await ctx.get(SessionDefaultsKind.contract, { workspace: place, thing });
		await defaults.setFields!({ shared: false }, ctx);
	});
	await call({ main, args: { action: "new", effort: "default", name: "closed", message: "Go." }, script: ["ok"] });
	await call({
		main: await openMain({ place: pi }),
		args: { action: "new", effort: "default", name: "bare", message: "Go." },
	});

	const { chats } = await rows();
	const isPrivate = await server(async (ctx) =>
		Promise.all(
			chats.map(async ({ session, name }) => {
				const { info } = await ctx.get(Workspace, { workspace: session });
				const now = await until(info, () => true, within("the session", ctx));
				return [name, now.present && now.private];
			}),
		),
	);
	assert.deepEqual(isPrivate, [
		["web", true],
		["web/open", false],
		["web/closed", true],
		["main", true],
		["bare", true],
	]);

	// Alone, each finds the Private main, by any of the words, but not its own words.
	const [open, closed] = ["web/open", "web/closed"].map((name) => chats.find((chat) => chat.name === name)!.session);
	const dataDir = t.dataDir;
	const find = (session: SessionId, words: string) => server((ctx) => search({ session, words, dataDir }, ctx));
	await eventually("indexed", async () => (await find(closed!, "zebra nowhere")).includes("Kenya"));
	assert.match(await find(open!, "zebra"), /Kenya/);
	assert.equal(await find(main, "zebra"), "Nothing found.");

	// With a guest, a Private thread finds only what the guest may open too.
	const ann = await person(t, { name: "Ann", in: [closed!], role: "participant" }, context);
	assert.equal(await find(closed!, "zebra"), "Nothing found.");
	await assert.rejects(
		server((ctx) => read({ session: closed!, chat: main, from: 1, to: 9, dataDir }, ctx)),
		/may not read/,
	);
	assert.match(await find(open!, "zebra"), /Kenya/);

	// Another person's Private chat: Pi's owner may open it, their mains read it only once it is shared with them.
	const { place } = chats.find(({ session }) => session === main)!;
	const hers = await server(async (ctx) => {
		const by = { kind: "person", person: ann.person } as const;
		const input = { workspace: place, name: "hers", input: { shared: false }, by };
		return sessionOf((await makeWorkspace(await ctx.get(Things, {}), SessionWorkspace, input, ctx)).workspace);
	});
	const client = await t.client(ann, context);
	await client.root(async (ctx) => {
		const feed = await ctx.get(AgentConversation, { session: hers, conversation: "1" as never });
		await withTicks(feed, "send")!.submit({ parts: ["quagga?"], whenBusy: "steer", requestId: uuidv7() }, ctx);
	}, context);
	const global = chats.find(({ name }) => name === "main")!.session;
	const share = { kind: "person", person: owner.person } as const;
	await new Promise((done) => setTimeout(done, 3000));
	for (const session of [main, global]) {
		assert.equal(await find(session, "quagga"), "Nothing found.");
	}
	await client.root(async (ctx) => {
		await withTicks(await ctx.get(Workspace, { workspace: hers }), "share")!.setRole(
			{ party: share, role: "viewer" },
			ctx,
		);
	}, context);
	for (const session of [main, global]) {
		await eventually("shared", async () => (await find(session, "quagga")).includes('"hers"'));
	}
});

it("a chat the person starts becomes a thread main knows, once they have a main", async () => {
	await follow({ script: ["Hello.", "Hello again.", "Forty-two."] });
	const own = await server(async (ctx) => {
		const by = { kind: "person", person: owner.person } as const;
		const made = await makeWorkspace(
			await ctx.get(Things, {}),
			SessionWorkspace,
			{ workspace: pi, name: "fix a/b", input: { shared: false }, by },
			ctx,
		);
		return sessionOf(made.workspace);
	});
	await say({ session: own, text: "hi" });
	await eventually("answered", async () => (await transcript({ session: own })).includes("Hello."));
	assert.deepEqual((await rows()).chats, []);

	const main = await openMain({ place: pi });
	await say({ session: own, text: "hi again" });
	const chat = await eventually("joined", async () => (await rows()).chats.find(({ session }) => session === own));
	assert.deepEqual([chat.role, chat.name, chat.parent, chat.own], ["thread", "fix a-b", main, true]);
	assert.match(await call({ main, args: { action: "status" } }), /fix a-b: the user's own chat/);
	await eventually("answered again", async () => (await transcript({ session: own })).includes("Hello again."));
	await call({ main, args: { action: "send", name: "fix a-b", message: "How many?" } });
	await eventually("its report", async () =>
		(await call({ main, args: { action: "status" } })).includes('fix a-b: done, "Forty-two."'),
	);
});

it("lists every thread at work, failed or being stopped, and the ten whose work ended last", () => {
	const main: Chat = {
		session: ids.session("main"),
		role: "main",
		name: "main",
		place: pi,
		parent: "",
		owner: owner.person,
		instructions: "",
		readOnly: false,
		own: false,
		stopping: false,
		stops: 0,
		madeAt: epochNow(),
	};
	const names = ["busy", "broken", "halted", ...Array.from({ length: 12 }, (_, at) => `t${at + 10}`)];
	const chats = names.map(
		(name): Chat => ({
			...main,
			session: ids.session(name),
			role: "thread",
			name,
			parent: main.session,
			stopping: name === "halted",
		}),
	);
	// Asked in this order and ended in it, so the first two that ended fall off.
	const requests = chats.map(
		({ session, name }, at): Request => ({
			id: name,
			from: main.session,
			to: session,
			owner: owner.person,
			text: "Go.",
			next: "",
			state: name === "busy" || name === "broken" ? "open" : "done",
			failure: name === "broken" ? "no credit" : "",
			asking: false,
			report: "- a detail\n\nTL;DR ok",
			delivered: true,
			sent: true,
			at: (at + 1) as never,
			endedAt: (at + 1) as never,
		}),
	);
	assert.deepEqual(followingText({ from: main, chats: [main, ...chats], requests }).split("\n"), [
		"broken: failed (no credit). Send it on or stop it",
		"busy: working",
		"halted: being stopped",
		...names.slice(5).map((name) => `${name}: done, "ok"`),
	]);
});

// ------------------------------------------------------------- what a review found, December 22, each once a bug

it("a thread at work reads as working, never as failed", async () => {
	await follow({ script: ["main"] });
	const main = await openMain({ place: pi });
	const script = [callAnswer("bash", { command: "sleep 3", description: "Work" }), "done"];
	await call({ main, args: { action: "new", effort: "default", name: "slow", message: "Go." }, script });
	for (let look = 0; look < 10; look++) {
		assert.match(await call({ main, args: { action: "status" } }), /^slow: working/);
		await new Promise((done) => setTimeout(done, 150));
	}
});

it("a thread that ends without words still reports", async () => {
	await follow({ script: ["main"] });
	const main = await openMain({ place: pi });
	await call({ main, args: { action: "new", effort: "default", name: "mute", message: "Go." }, script: [""] });
	await eventually("ended", async () => (await rows()).requests.length === 0);
	assert.match(await call({ main, args: { action: "status" } }), /ended without an answer/);
});

it("work asked of an archived thread ends, and who waited for it goes on", async () => {
	await follow({ script: ["main heard"] });
	const main = await openMain({ place: pi });
	await call({
		main,
		args: { action: "new", effort: "default", name: "a", message: "Go.", next: "go on" },
		script: ["Well?\n\n- ( ) Yes\n- ( ) No"],
	});
	const { chats } = await rows();
	const client = await t.client(owner, context);
	await client.root(async (ctx) => {
		const place = withTicks(await ctx.get(Workspace, { workspace: pi }), "move")!;
		await place.archiveWorkspace!(
			{ workspace: chats.find(({ name }) => name === "a")!.session, archived: true },
			ctx,
		);
	}, context);
	await server(sweep);
	await eventually("told", async () => (await transcript({ session: main })).includes("[thread a, stopped]"));
	await assert.rejects(call({ main, args: { action: "send", name: "a", message: "hi" } }), /is archived/);
});

it("a message that didn't reach its thread is placed again, once", async () => {
	await follow({ script: ["main"] });
	const main = await openMain({ place: pi });
	await call({ main, args: { action: "new", effort: "default", name: "a", message: "Go." }, script: ["one", "two"] });
	await eventually("the first answer", async () => (await rows()).requests.length === 0);
	const thread = (await rows()).chats.find(({ name }) => name === "a")!.session;
	// As a send that failed leaves it: on record, and in nobody's hands.
	await server(async (ctx) => {
		const request: Request = {
			id: "lost",
			from: main,
			to: thread,
			owner: owner.person,
			text: "Again.",
			next: "",
			state: "open",
			failure: "",
			asking: false,
			report: "",
			delivered: false,
			sent: false,
			at: epochNow(),
			endedAt: 0 as never,
		};
		await (await ctx.get(CoreStore, {})).ask(request, ctx);
	});
	await Promise.all([server(sweep), server(sweep)]);
	await eventually("the second answer", async () => (await rows()).requests.length === 0);
	const asked = await server(async (ctx) => (await ctx.get(CoreStore, {})).askedOf({ to: thread }, ctx));
	assert.deepEqual(
		asked.map(({ report }) => report),
		["two", "one"],
	);
});

it("blocks Pi Roam's own messages and ask tools, by the names they have now", async () => {
	const code = `const said = [];
		for (const act of [
			() => tools.pi__things__workspace__ask({ question: "Which?" }),
			() => tools.pi__agent_to_agent__messages__send({ session: "x", message: "hi" }),
		]) {
			try { await act(); } catch (error) { said.push(String(error)); }
		}
		return said.join(" ");`;
	await follow({ script: [callAnswer("codemode", { code }), "ok"] });
	const main = await openMain({ place: pi });
	await say({ session: main, text: "try" });
	const text = await eventually("the answer", async () => {
		const [, result] = (await transcript({ session: main })).split('"toolResult"');
		return result;
	});
	assert.match(text, /Write the question in your reply/);
	assert.match(text, /Use the threads tool to reach other chats/);
});

it("a read-only thread's own threads are read-only too", async () => {
	await follow({ script: ["main"] });
	const main = await openMain({ place: pi });
	const script = [callAnswer("threads", { action: "new", effort: "default", name: "kid", message: "Write." }), "ok"];
	await call({
		main,
		args: { action: "new", effort: "default", name: "review", message: "Look.", readOnly: true },
		script,
	});
	const kid = await eventually("the kid", async () => (await rows()).chats.find(({ name }) => name === "kid"));
	assert.ok(kid.readOnly);
});

it("calls at once don't pass the limit or share a name, and one place has one main", async () => {
	await follow({ script: ["main"] });
	const [main, same] = await Promise.all([openMain({ place: pi }), openMain({ place: pi })]);
	assert.equal(main, same);
	const script = [callAnswer("bash", { command: "sleep 20", description: "Work" })];
	await call({ main: main!, args: { action: "new", effort: "default", name: "boss", message: "Go." }, script });
	const boss = (await rows()).chats.find(({ name }) => name === "boss")!.session;
	const started = await Promise.allSettled(
		["x", "x", "y", "z", "w"].map((name) =>
			call({ main: boss, args: { action: "new", effort: "default", name, message: "Go." }, script }),
		),
	);
	assert.equal(started.filter(({ status }) => status === "fulfilled").length, 2);
	assert.equal(new Set((await rows()).chats.map(({ name }) => name)).size, (await rows()).chats.length);
});

it("a stop right after a start leaves nothing at work", async () => {
	await follow({ script: ["main"] });
	const main = await openMain({ place: pi });
	const script = [callAnswer("bash", { command: "sleep 20", description: "Work" })];
	await call({ main, args: { action: "new", effort: "default", name: "boss", message: "Go." }, script });
	const boss = (await rows()).chats.find(({ name }) => name === "boss")!.session;
	const starting = call({
		main: boss,
		args: { action: "new", effort: "default", name: "kid", message: "Go." },
		script,
	}).catch(() => "");
	await new Promise((done) => setTimeout(done, 30));
	await call({ main, args: { action: "stop", name: "boss" } });
	await starting;
	await new Promise((done) => setTimeout(done, 500));
	const { chats, requests } = await rows();
	assert.equal(requests.length, 0);
	for (const { role, session, name } of chats) {
		assert.ok(role === "main" || (await idle({ session })), name);
	}
});

it("two messages answered by one run bring one report with both notes", async () => {
	await follow({ script: ["main heard"] });
	const main = await openMain({ place: pi });
	const script = [callAnswer("bash", { command: "sleep 2", description: "Work" }), "both done"];
	await call({
		main,
		args: { action: "new", effort: "default", name: "a", message: "One.", next: "first note" },
		script,
	});
	await call({ main, args: { action: "send", name: "a", message: "Two.", next: "second note" } });
	const text = await eventually("the report", async () => {
		const all = await transcript({ session: main });
		return all.includes("[thread a, done]") && all;
	});
	assert.match(text, /first note\\nsecond note/);
	await eventually("nothing open", async () => (await rows()).requests.length === 0);
	assert.equal((await transcript({ session: main })).split("[thread a, done]").length, 2);
});

async function set(fields: Partial<Settings>): Promise<void> {
	await server(async (ctx) => {
		const one = await ctx.get(OneThing, { kind: SettingsKind.name });
		const thing = (await until(one.thing, (id) => id !== "", within("the settings", ctx))) as never;
		await (await ctx.get(SettingsKind.contract, { workspace: pi, thing })).set!(fields, ctx);
	});
}

async function thisDevice() {
	return server(async (ctx) => {
		const one = await ctx.get(OneThing, { kind: ThisDevice.name });
		return (await until(one.thing, (id) => id !== "", within("this device", ctx))) as never;
	});
}
