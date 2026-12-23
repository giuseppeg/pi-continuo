// Stop beside Send while a chat works and something is written, as in continuo. Pi Roam's own Stop shows only while the
// message field is empty; `ui.module.css` gives both the same look.

import { Composer } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { messages } from "./messages.ts";

const CONVERSATIONS = ["conversations"] as const;
const NO_READ = [] as const;

type ConversationKey = NonNullable<ComposerButtonProps["where"]["conversation"]>;

/** A new session's message field has no chat yet, so nothing to stop. */
export function StopWhileWriting({ where: { session, conversation } }: ComposerButtonProps) {
	return session === undefined || conversation === undefined ? null : (
		<Stop conversation={conversation} session={session} />
	);
}

function Stop({ session, conversation }: { session: SessionId; conversation: ConversationKey }) {
	const { t } = useMessages(messages);
	const { empty } = Composer.useStatus();
	const agent = useSessionAgent(session, CONVERSATIONS);
	const chat = useHeld(AgentConversation, { session, conversation }, NO_READ);
	const stop = chat.kind === "ready" ? chat.held.can.stop : undefined;
	const { run } = useAction(stop);
	const working =
		agent.kind === "ready" &&
		agent.held.data.conversations.rows.some(
			({ conversation: key, run }) => key === conversation && run.kind === "busy",
		);
	if (empty || !working || stop === undefined) {
		return null;
	}
	return (
		<Composer.Stop
			aria-label={t("stop")}
			data-continuo-composer-stop=""
			onClick={() => void run((ctx) => stop.abort(ctx))}
			title={t("stop")}
			type="button"
		/>
	);
}
