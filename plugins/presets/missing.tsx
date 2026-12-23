// The warning that a preset points at a sign-in that is gone, as when one was removed and made anew, which gives it
// another id. It only says so: the person picks the model again.

import { Notice } from "@earendil-works/elanor-react";
import { idOf, PI_WORKSPACE, type SessionId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { ROOT_MAIN } from "@earendil-works/pi-roam/v1/sessions";
import { useHeld, useMessages, useThing, useThings } from "@earendil-works/pi-roam/v1/web";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useMemo } from "react";
import { ChatPreset, type Preset, PresetsKind } from "./contract.ts";
import { messages } from "./messages.ts";

const SIGN_INS = ["listed", "complete"] as const;
const CHAT = ["preset"] as const;
const PRESETS = ["presets"] as const;

/** Names the preset's models whose sign-in the agents at `workspace` don't have. Nothing until all sign-ins are known. */
export function MissingSignIn({
	preset,
	workspace,
	agents,
}: {
	preset: Preset;
	workspace: WorkspaceId;
	agents: "own" | "new";
}) {
	const { t } = useMessages(messages);
	const hold = useHeld(
		SessionModels,
		useMemo(() => ({ workspace, agents }), [workspace, agents]),
		SIGN_INS,
	);
	if (hold.kind !== "ready" || !hold.held.data.complete) {
		return null;
	}
	const known = new Set(hold.held.data.listed.rows.map(({ provider }) => provider));
	const missing = [preset.main, ...preset.threads].flat().filter(({ provider }) => !known.has(provider));
	if (missing.length === 0) {
		return null;
	}
	const models = [...new Set(missing.map(({ model }) => model))].join(", ");
	return (
		<Notice.Root data-continuo-missing-sign-in={preset.name} defaultOpen live={false} semantic="warning">
			<Notice.Icon />
			<Notice.Title>{t("missing", preset.name, models)}</Notice.Title>
			<Notice.Detail>{t("missingFix")}</Notice.Detail>
		</Notice.Root>
	);
}

/** The warning under a chat's message field, for the preset the chat is on. */
export function MissingSignInPart({ where }: ComposerButtonProps) {
	return where.session === undefined || (where.conversation ?? ROOT_MAIN) !== ROOT_MAIN ? null : (
		<ChatWarning session={where.session} />
	);
}

function ChatWarning({ session }: { session: SessionId }) {
	const chat = useHeld(
		ChatPreset,
		useMemo(() => ({ session }), [session]),
		CHAT,
	);
	const things = useThings(PI_WORKSPACE, { kind: PresetsKind });
	const row = things.kind === "ready" ? things.rows[0] : undefined;
	const presets = useThing(PresetsKind, session, row === undefined ? undefined : idOf(PresetsKind, row), PRESETS);
	if (chat.kind !== "ready" || presets.kind !== "ready") {
		return null;
	}
	const preset = presets.held.data.presets?.presets.find(({ name }) => name === chat.held.data.preset);
	return preset === undefined ? null : <MissingSignIn agents="own" preset={preset} workspace={session} />;
}
