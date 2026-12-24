// Who sent a message that isn't the reader's. One between the chat and its subagents reads as the lines between chats
// do: one muted line that opens to the rest. Pi Roam lets a plugin draw the sender only, so the styles fold the text
// that stands beside it. The other senders are drawn as Pi Roam does, which has no way to ask for its own.

import { Message } from "@earendil-works/elanor-react";
import {
	ChatBubbleIcon,
	ChevronRightIcon,
	ShapesIcon,
	SmartToyIcon,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { type SenderLineProps, useOpenConversation } from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useState } from "react";
import { messages } from "./messages.ts";
import styles from "./sender-line.module.css";
import names from "./thread-lines.module.css";

export function Sender({ sender }: SenderLineProps) {
	const { t } = useMessages(messages);
	switch (sender.kind) {
		case "subagent":
			return <Subagent sender={sender} />;
		case "person":
			return <Message.Sender data-transcript-sender="person">{sender.name ?? t("someone")}</Message.Sender>;
		case "agent":
			return (
				<Message.Sender data-transcript-sender="agent">
					<SmartToyIcon aria-hidden />
					{sender.title ?? t("agent")}
				</Message.Sender>
			);
		case "plugin":
			return (
				<Message.Sender data-transcript-sender="plugin">
					<ShapesIcon aria-hidden />
					{sender.name}
				</Message.Sender>
			);
	}
}

/** A report has an outcome, a message has none. The name opens the subagent, the rest of the line the whole text. */
function Subagent({ sender }: { sender: Extract<SenderLineProps["sender"], { kind: "subagent" }> }) {
	const { t } = useMessages(messages);
	const [isOpen, setIsOpen] = useState(false);
	const openConversation = useOpenConversation();
	const { name, conversation, outcome } = sender;
	/** Pi Roam presses its own Show more, which we hide, to show a message found by a search: the line opens too. */
	const followMore = useCallback((head: HTMLDivElement) => {
		const bubble = head.parentElement!;
		function follow(event: MouseEvent) {
			if ((event.target as Element).closest('button[aria-controls][aria-expanded="false"]')) {
				setIsOpen(true);
			}
		}
		bubble.addEventListener("click", follow);
		return () => bubble.removeEventListener("click", follow);
	}, []);
	return (
		<>
			<div
				className={styles.head}
				data-continuo-said={isOpen ? "open" : "closed"}
				data-transcript-sender="subagent"
				ref={followMore}
			>
				<ChatBubbleIcon aria-hidden />
				{outcome === undefined && <span>{t("messageFrom")}</span>}
				{openConversation === undefined ? (
					<span className={names.name}>{name}</span>
				) : (
					<button
						className={names.name}
						data-transcript-sender-open={conversation}
						onClick={() => openConversation(conversation)}
						title={t("openChat", name)}
						type="button"
					>
						{name}
					</button>
				)}
				{outcome !== undefined && <span>{outcome === "answered" ? t("subagentDone") : t(outcome)}</span>}
			</div>
			<button
				aria-expanded={isOpen}
				aria-label={t("wholeMessage", name)}
				className={styles.toggle}
				data-continuo-said-toggle=""
				onClick={() => setIsOpen(!isOpen)}
				type="button"
			>
				<ChevronRightIcon aria-hidden />
			</button>
		</>
	);
}
