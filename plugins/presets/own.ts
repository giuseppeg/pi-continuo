import { bool, evolve, int, method, nul, obj, Server, SessionId, str, union } from "@earendil-works/pi-roam/v1";
import { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { Adopt, Adoption, Presets, Remove, ResetOffer, Save, SetUse } from "./contract.ts";
import { presetsPlugin } from "./plugin.ts";

/** Where a session's worker reports replies and hears which model to go on with. */
const RouterV1 = presetsPlugin.remote("router", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	state: {
		/** The preset the chat runs on, empty for none. */
		preset: str(),
		/** The entry after which the chat moved to a fallback, 0 while it runs its first model. */
		movedAt: int(),
	},
	methods: {
		/**
		 * `choice` failed with `error`; `ended`: the run ended on it. Answers the model the session is on now, which its
		 * worker hears of a moment later, `null` when it stays, or `ask`: the fallback billed per token to ask the person
		 * about, once the run ended.
		 */
		failed: method(
			obj({ choice: ModelChoice, error: str({ max: 20_000 }), ended: bool(), entry: int() }),
			union([ModelChoice, nul(), obj({ ask: obj({ preset: str(), from: str(), model: ModelChoice }) })]),
		),
		/** How often the chat was stopped, -1 while it is being stopped. */
		stops: method(obj({}), int()),
		/** The chat was compacted since it moved: back to its first model that isn't out. */
		home: method(obj({}), nul()),
	},
});

/** A model answered: clear its outage without changing its subscription reset time. */
const RouterV2 = evolve(RouterV1, (edit) => edit.addMethod("recovered", obj({ choice: ModelChoice }), nul()));

/** `choice` reached its limit: the saved reset to ask the person about. `stopped`: the chat has no model to go on with. */
export const Router = evolve(RouterV2, (edit) =>
	edit.addMethod("resetOffer", obj({ choice: ModelChoice, stopped: bool() }), union([ResetOffer, nul()])),
);

/** Where a main's worker changes the presets for the person the main belongs to. Each answers the presets after it. */
export const MainPresets = presetsPlugin.remote("main-presets", {
	version: 2,
	params: {},
	hostAddress: () => Server(),
	admission: obj({ session: SessionId }),
	methods: {
		save: method(Save, Presets),
		remove: method(Remove, Presets),
		set: method(SetUse, Presets),
		adopt: method(Adopt, Adoption),
	},
});
