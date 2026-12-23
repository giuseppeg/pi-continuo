import { defineFacet, type JsonValue, sessionOf, Translations } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import {
	BuildIcon,
	ChoiceForm,
	type ChoiceFormProps,
	type RequestFormProps,
	requestForm,
	thingPage,
	useAction,
	useHeld,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useMemo } from "react";
import { ChatPreset, PaidFallback, PresetsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { MissingSignInPart } from "./missing.tsx";
import { presetsPlugin } from "./plugin.ts";
import { PresetsPart, SETTINGS_READ } from "./settings.tsx";

export default defineFacet((_host, self) => {
	thingPage(self, PresetsKind, {
		title: messages.message("title"),
		icon: BuildIcon,
		views: [],
		configuration: true,
		settings: { component: PresetsPart, read: SETTINGS_READ },
	});
	requestForm(self, PaidFallback, FallbackForm);
	composerPart(self, { slot: "below", part: presetsPlugin.id("missing-sign-in"), component: MissingSignInPart });
	self.contribute(Translations, messages.translations);
});

type FallbackProps = RequestFormProps<
	{ preset: string; from: string; model: ModelChoice; entry: number },
	{ always: boolean }
>;

/**
 * The question of a fallback billed per token, in the chat and the Inbox: Pi Roam's form of choices, Switch once, Always
 * and Decline. A switch moves the chat before it answers, so the chat goes on on the fallback.
 */
function FallbackForm(props: FallbackProps) {
	const { t } = useMessages(messages);
	const { input, workspace, request } = props;
	const session = sessionOf(workspace);
	const chat = useHeld(
		ChatPreset,
		useMemo(() => ({ session }), [session]),
		NO_READ,
	);
	const moving = useAction();
	const choices = [
		{ value: { always: false }, label: t("switchOnce") },
		{ value: { always: true }, label: t("always", input.preset) },
	];
	const choice: ChoiceFormProps = {
		...(props as RequestFormProps<JsonValue, JsonValue>),
		choices,
		pending: props.pending || moving.pending,
		failed: props.failed || moving.error !== undefined,
		answer: async (value) => {
			const { always } = value as { always: boolean };
			const moved = await moving.run((ctx) => {
				if (chat.kind !== "ready") {
					throw new Error(t("noChat"));
				}
				return chat.held.plain.fallback({ request, model: input.model, entry: input.entry, always }, ctx);
			});
			if (moved.kind === "done") {
				await props.answer({ always });
			}
		},
	};
	return <ChoiceForm {...choice} />;
}

const NO_READ = [] as const;
