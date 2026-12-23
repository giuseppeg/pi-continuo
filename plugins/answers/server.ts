import { allow, constant, defineFacet, deny, forbidden } from "@earendil-works/pi-roam/v1";
import { callerKey, SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { SessionRemoved } from "@earendil-works/pi-roam/v1/server/sessions";
import { ChatOf } from "../core/contract.server.ts";
import { ChatFormat, FORMATS } from "./contract.ts";
import { FormatStore, serveStore } from "./store.ts";

export default defineFacet((host, self) => {
	serveStore(host);
	host.serve(
		ChatFormat,
		({ session }, principal, _admitted, self) => {
			const store = self.get(FormatStore, {});
			const picked = self.liveQuery(store.formats.of, { session }, { first: 1 });
			const { chat } = self.get(ChatOf, { session });
			return {
				format: self.derive([chat, picked], ([ours, { rows }]) =>
					ours === null ? null : (rows[0]?.format ?? FORMATS[0]),
				),
				set: async ({ format }, ctx) => {
					if (principal.kind !== "person") {
						throw forbidden("continuo: a person picks the answer format");
					}
					await store.put({ session, format }, ctx);
					return null;
				},
			};
		},
		{
			admit: ({ session }, principal, self) =>
				principal.kind === "person"
					? self.derive(
							[self.get(SessionAccess, { session, callerKey: callerKey(principal) }).answer],
							([answer]) =>
								answer?.ticks.includes("configure") === true
									? allow({})
									: deny("continuo: you may not choose this chat's answer format"),
						)
					: constant(
							principal.kind === "worker" && principal.session === session
								? allow({})
								: deny("continuo: the session's own worker only"),
						),
		},
	);
	self.contribute(SessionRemoved, async (session, ctx) => {
		await (await ctx.get(FormatStore, {})).forget({ session }, ctx);
	});
});
