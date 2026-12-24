import { bool, defineFacet } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { SettingsKind } from "./contract.ts";
import { webFetchPlugin } from "./plugin.ts";

const UseRadius = webFetchPlugin.thingValue(SettingsKind, "use-radius", {
	version: 1,
	schema: bool(),
	empty: true,
});

export default defineFacet((host) => {
	thingServer(host, SettingsKind, {
		values: [UseRadius],
		implement: ({ thing, self }) => {
			const useRadius = UseRadius.at(self, thing);
			return {
				useRadius: () => useRadius.value,
				setUseRadius: async ({ on }, ctx) => {
					await useRadius.update(() => on, ctx);
					return null;
				},
			};
		},
	});
});
