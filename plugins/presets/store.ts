// Which preset each main and thread runs on, and the model we put it on last.

import {
	arr,
	bool,
	eq,
	type FacetHost,
	int,
	method,
	nul,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { presetsPlugin } from "./plugin.ts";

/**
 * A chat on a preset. `chain`: main's (empty), or a thread choice, by its first model as `provider/model`. `model` is
 * what we set last: a session on another model was moved by a person, and is left alone. `effort`: one set over the
 * preset's, which goes along to any model, empty for none.
 */
export const Routed = obj({
	session: SessionId,
	preset: str(),
	chain: str(),
	model: ModelChoice,
	effort: str<ModelChoice["thinking"] | "">(),
	movedAt: int(),
});
export type Routed = Static<typeof Routed>;

const Rows = presetsPlugin.table("routed", {
	version: 1,
	columns: {
		session: SessionId,
		preset: str(),
		chain: str(),
		provider: str<ModelChoice["provider"]>(),
		model: str<ModelChoice["model"]>(),
		thinking: str<ModelChoice["thinking"]>(),
		effort: str<ModelChoice["thinking"] | "">(),
		movedAt: int(),
	},
	key: ["session"],
	indexes: { by_preset: ["preset"] },
});

export const RoutedStore = presetsPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		routed: queries(Routed, { of: obj({ session: SessionId }) }),
		of: method(obj({ session: SessionId }), union([Routed, nul()])),
		on: method(obj({ preset: str() }), arr(Routed)),
		put: method(Routed),
		/** Attaches an individual-model chat only if no route was saved meanwhile. */
		adopt: method(Routed, bool()),
		/** A preset got another name: its chats follow. */
		rename: method(obj({ was: str(), name: str() })),
		forget: method(obj({ session: SessionId })),
	},
});

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(RoutedStore, (_params, self) => {
		const rows = self.table(Rows);
		return {
			routed: self.queries(
				rows,
				{
					map: routedOf,
					reads: ["session", "preset", "chain", "provider", "model", "thinking", "effort", "movedAt"],
				},
				{ of: ({ session }: { session: SessionId }) => query(Rows).where((row) => eq(row.session, session)) },
			),
			of: ({ session }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(rows, { session });
					return row === undefined ? null : routedOf(row);
				}, ctx),
			on: ({ preset }, ctx) =>
				self.tx(async (tx) => {
					const { items } = await tx.page(
						rows,
						query(Rows).where((row) => eq(row.preset, preset)),
						1000,
					);
					return items.map(routedOf);
				}, ctx),
			put: ({ session, preset, chain, model, effort, movedAt }, ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, { session, preset, chain, ...model, effort, movedAt });
					return null;
				}, ctx),
			adopt: ({ session, preset, chain, model, effort, movedAt }, ctx) =>
				self.tx(async (tx) => {
					if ((await tx.get(rows, { session })) !== undefined) {
						return false;
					}
					tx.put(rows, { session, preset, chain, ...model, effort, movedAt });
					return true;
				}, ctx),
			rename: ({ was, name }, ctx) =>
				self.tx(async (tx) => {
					const chats = query(Rows).where((row) => eq(row.preset, was));
					for (const { session } of (await tx.page(rows, chats, 1000)).items) {
						tx.update(rows, { session }, { preset: name });
					}
					return null;
				}, ctx),
			forget: ({ session }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(rows, { session });
					return null;
				}, ctx),
		};
	});
}

function routedOf({
	session,
	preset,
	chain,
	provider,
	model,
	thinking,
	effort,
	movedAt,
}: Omit<Routed, "model"> & ModelChoice): Routed {
	return { session, preset, chain, model: { provider, model, thinking }, effort, movedAt };
}
