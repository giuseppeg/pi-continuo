// The answer format picked for each chat. One without a row was never picked.

import {
	eq,
	type FacetHost,
	method,
	obj,
	type PiRoamPrincipal,
	queries,
	query,
	SessionId,
	str,
} from "@earendil-works/pi-roam/v1";
import { Format } from "./contract.ts";
import { answersPlugin } from "./plugin.ts";

const Picked = obj({ session: SessionId, format: Format });

const Rows = answersPlugin.table("formats", {
	version: 1,
	columns: { session: SessionId, format: str<Format>() },
	key: ["session"],
});

export const FormatStore = answersPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		formats: queries(Picked, { of: obj({ session: SessionId }) }),
		put: method(Picked),
		forget: method(obj({ session: SessionId })),
	},
});

export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(FormatStore, (_params, self) => {
		const rows = self.table(Rows);
		return {
			formats: self.queries(
				rows,
				{ map: ({ session, format }) => ({ session, format }), reads: ["session", "format"] },
				{ of: ({ session }: { session: SessionId }) => query(Rows).where((row) => eq(row.session, session)) },
			),
			put: (picked, ctx) =>
				self.tx(async (tx) => {
					tx.put(rows, picked);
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
