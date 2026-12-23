// A store written before chats had `own` opens with the code of now.

import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	defineFacet,
	epochNow,
	type Facet,
	type Host,
	method,
	obj,
	openStore,
	type PiRoamPrincipal,
	Server,
	SessionId,
	sqliteBackend,
} from "@earendil-works/pi-roam/v1";
import { callerKey, openNodeSqliteDatabase } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { corePlugin } from "../plugin.ts";
import { ChatsV1, CoreStore, serveStore } from "../store.ts";

const OldStore = corePlugin.local("store", {
	version: 1,
	params: {},
	members: { put: method(obj({ session: SessionId })) },
});

const oldFacet = defineFacet((host) => {
	host.serve(OldStore, (_params, self) => {
		const chats = self.table(ChatsV1);
		return {
			put: ({ session }, ctx) =>
				self.tx(async (tx) => {
					tx.put(chats, {
						session,
						role: "main",
						name: "main",
						place: ids.workspace("pi"),
						parent: "",
						owner: ids.person("p"),
						instructions: "",
						readOnly: false,
						stopping: false,
						stops: 0,
						madeAt: epochNow(),
					});
					return null;
				}, ctx),
		};
	});
});

async function on({
	path,
	facet,
	work,
}: {
	path: string;
	facet: Facet<PiRoamPrincipal>;
	work: (host: Host<PiRoamPrincipal>) => Promise<void>;
}): Promise<void> {
	const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(path)), context);
	const host = createHost<PiRoamPrincipal>({
		address: Server(),
		principal: { kind: "server" },
		principalKey: callerKey,
		store,
		onError: (error) => assert.fail(error.kind),
	});
	try {
		await host.load([{ name: "continuo.core", facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}

it("keeps the chats of an older store, none of them the person's own", async () => {
	const path = join(await mkdtemp(join(tmpdir(), "continuo-")), "store.db");
	const session = ids.session("s");
	await on({
		path,
		facet: oldFacet,
		work: async (host) => {
			await (await host.get(OldStore, {}, context)).put({ session }, context);
		},
	});
	await on({
		path,
		facet: defineFacet((host) => serveStore(host)),
		work: async (host) => {
			const chat = await (await host.get(CoreStore, {}, context)).chat({ session }, context);
			assert.deepEqual([chat?.name, chat?.own], ["main", false]);
		},
	});
});
