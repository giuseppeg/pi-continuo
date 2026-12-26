import {
	type Context,
	defineFacet,
	type JsonValue,
	type Reference,
	type Static,
	sessionOf,
	Translations,
} from "@earendil-works/pi-roam/v1";
import {
	BuildIcon,
	ChoiceForm,
	type ChoiceFormProps,
	ErrorLine,
	type RequestFormProps,
	requestForm,
	thingPage,
	useAction,
	useHeld,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useMemo } from "react";
import { ChatPreset, PaidFallback, PresetsKind, SavedReset } from "./contract.ts";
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
	requestForm(self, SavedReset, ResetForm, { description: ResetDescription });
	composerPart(self, { slot: "below", part: presetsPlugin.id("missing-sign-in"), component: MissingSignInPart });
	self.contribute(Translations, messages.translations);
});

/**
 * The question of a fallback billed per token, in the chat and the Inbox: Switch once, Always and Decline.
 */
function FallbackForm(props: RequestFormProps<Static<typeof PaidFallback.input>, { always: boolean }>) {
	const { t } = useMessages(messages);
	const { input, request } = props;
	return (
		<ActForm
			act={({ always }, chat, ctx) =>
				chat.fallback({ request, model: input.model, entry: input.entry, always }, ctx)
			}
			choices={[
				{ value: { always: false }, label: t("switchOnce") },
				{ value: { always: true }, label: t("always", input.preset) },
			]}
			form={props}
		/>
	);
}

type ResetInput = Static<typeof SavedReset.input>;

/** The question of a saved Codex reset: use it, the choices of a fallback billed per token if one is left, or Decline. */
function ResetForm(props: RequestFormProps<ResetInput, Static<typeof SavedReset.answer>>) {
	const { t } = useMessages(messages);
	const { request } = props;
	const { offer, model, stopped, paid } = props.input;
	return (
		<ActForm
			act={({ use }, chat, ctx) =>
				use === "reset" || paid === null
					? chat.applyReset({ request, model, credit: offer.credit, stopped }, ctx)
					: chat.fallback({ request, model: paid.model, entry: paid.entry, always: use === "always" }, ctx)
			}
			choices={[
				{ value: { use: "reset" }, label: t("useReset") },
				...(paid === null
					? []
					: [
							{ value: { use: "once" as const }, label: t("switchOnce") },
							{ value: { use: "always" as const }, label: t("always", paid.preset) },
						]),
			]}
			form={props}
		/>
	);
}

function ResetDescription({ input }: { input: ResetInput }) {
	const { t } = useMessages(messages);
	const { offer, model, stopped, paid } = input;
	return [
		t("resetAsk", model.model, offer.refillsAt),
		...(offer.expiresAt === null ? [] : [t("resetExpires", offer.expiresAt)]),
		...(stopped ? [] : [t("resetStay")]),
		...(paid === null ? [] : [t("resetPaid", paid.model.model)]),
	].join(" ");
}

/** Pi Roam's form of choices, whose pick acts on the chat before it answers: when that fails, the question stays open. */
function ActForm<A extends JsonValue>({
	form,
	choices,
	act,
}: {
	form: RequestFormProps<never, A> | RequestFormProps<JsonValue, A>;
	choices: readonly { value: A; label: string }[];
	act: (value: A, chat: Pick<Reference<typeof ChatPreset>, "fallback" | "applyReset">, ctx: Context) => Promise<null>;
}) {
	const { t } = useMessages(messages);
	const session = sessionOf(form.workspace);
	const chat = useHeld(
		ChatPreset,
		useMemo(() => ({ session }), [session]),
		NO_READ,
	);
	const acting = useAction();
	const choice: ChoiceFormProps = {
		...(form as RequestFormProps<JsonValue, JsonValue>),
		choices,
		pending: form.pending || acting.pending,
		answer: async (value) => {
			const done = await acting.run((ctx) => {
				if (chat.kind !== "ready") {
					throw new Error(t("noChat"));
				}
				return act(value as A, chat.held.plain, ctx);
			});
			if (done.kind === "done") {
				await form.answer(value as A);
			}
		},
	};
	return (
		<>
			<ChoiceForm {...choice} />
			<ErrorLine text={acting.error} />
		</>
	);
}

const NO_READ = [] as const;
