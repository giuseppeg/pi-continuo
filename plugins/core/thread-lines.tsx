// What goes between chats, as in continuo: a line for each thread started, message sent, message received and report.
// The name opens the other chat, the rest of the line opens the whole text.

import { Markdown } from "@earendil-works/elanor-markdown/react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { inputAuthor } from "@earendil-works/pi-roam/v1/harness";
import {
	ChatBubbleIcon,
	SubdirectoryArrowRightIcon,
	useHeld,
	useLinks,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import type { CardArgs, EntryRendererProps, ItemCall, ToolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ChatRow, Chats } from "./contract.ts";
import { EventLine } from "./event-line.tsx";
import { gistOf } from "./gist.ts";
import { messages } from "./messages.ts";
import type { Call, CallSubject, Reported, Told } from "./own.ts";
import styles from "./thread-lines.module.css";

const CHATS = ["chats"] as const;

/** The `threads` tool: a thread started and a message sent are lines of their own, the rest stays among the steps. */
export const threadsCard: ToolCard = {
	describe: ({ args, subject }) => {
		const { action = "", name = "" } = { ...argsOf(args), ...subject } as Partial<Call>;
		return { kind: "agent", verb: messages.message("threadsCall", action, name), object: name };
	},
	// A script keeps only the start of a long call: enough to know what it did.
	standalone: (args) =>
		args.kind === "cut" ? /"action":"(new|send)"/.test(args.text) : /^(new|send)$/.test(String(args.value.action)),
	item: SentLine,
};

/** Cast: a call that ran had the tool's own arguments. */
function argsOf(args: CardArgs): Partial<Call> {
	return args.kind === "object" ? (args.value as Partial<Call>) : {};
}

/** A thread started, or a message sent to a chat. */
function SentLine({ call }: { call: ItemCall }) {
	const { t } = useMessages(messages);
	const chats = useChats();
	const { message = "", ...args } = argsOf(call.args);
	// Cast: the tool's own details, or what a script kept of them. Calls from before it had any have only the name.
	const known = (call.subject ?? call.details ?? {}) as Partial<CallSubject>;
	const { action, name = "" } = { ...args, ...known };
	const session = known.session ?? namedBy({ chats, from: call.session, name });
	const isNew = action === "new";
	return (
		<EventLine
			head={
				<>
					{!isNew && <span>{t("messageTo")}</span>}
					<ChatName chats={chats} name={name} session={session} />
					{isNew && <span>{t("threadStarted")}</span>}
					<Preview text={message} />
				</>
			}
			icon={isNew ? ThreadSign : SubdirectoryArrowRightIcon}
		>
			<Text text={message || t("messageCut")} />
		</EventLine>
	);
}

/** The sign threads have everywhere, as in the title bar. */
function ThreadSign() {
	return (
		<span aria-hidden className={styles.sign}>
			⎇
		</span>
	);
}

/** Work or a message from another chat. */
export function MessageLine({ entry, committed }: EntryRendererProps<Told>) {
	const { t } = useMessages(messages);
	const chats = useChats();
	const author = inputAuthor(committed);
	const { from, text } = entry.data;
	return (
		<EventLine
			head={
				<>
					<span>{t("messageFrom")}</span>
					<ChatName chats={chats} name={from} session={author?.kind === "agent" ? author.session : undefined} />
					<Preview text={text} />
				</>
			}
			icon={ChatBubbleIcon}
		>
			<Text text={text} />
		</EventLine>
	);
}

/** A thread's report. */
export function ReportedLine({ entry }: EntryRendererProps<Reported>) {
	const { from, session, state, text } = entry.data;
	return (
		<EventLine
			head={
				<>
					<ChatName chats={useChats()} name={from} session={session} />
					<span>{state}</span>
					<Preview text={text} />
				</>
			}
			icon={ChatBubbleIcon}
		>
			<Text text={text} />
		</EventLine>
	);
}

/** A chat's name, as it is now if the reader has that chat, in its project's color. It opens the chat. */
function ChatName({
	chats,
	name,
	session,
}: {
	chats: readonly ChatRow[];
	name: string;
	session: SessionId | undefined;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const chat = chats.find((each) => each.session === session);
	const shown = chat?.name ?? name;
	if (session === undefined) {
		return <span className={styles.name}>{shown}</span>;
	}
	return (
		<button
			className={styles.name}
			data-continuo-open-chat={session}
			data-continuo-project={chat?.place}
			onClick={() => links.open({ kind: "workspace", workspace: session })}
			title={t("openChat", shown)}
			type="button"
		>
			{shown}
		</button>
	);
}

function Preview({ text }: { text: string }) {
	return <span className={styles.preview}>{gistOf({ text })}</span>;
}

function Text({ text }: { text: string }) {
	return (
		<div className={styles.text}>
			<Markdown breaks text={text} />
		</div>
	);
}

function useChats(): readonly ChatRow[] {
	const hold = useHeld(Chats, {}, CHATS);
	return hold.kind === "ready" ? hold.held.data.chats : [];
}

/** The chat a name means to the one that wrote it, as the desk reads it. */
function namedBy({
	chats,
	from,
	name,
}: {
	chats: readonly ChatRow[];
	from: SessionId;
	name: string;
}): SessionId | undefined {
	const caller = chats.find(({ session }) => session === from);
	let main = caller;
	while (main !== undefined && main.role !== "main") {
		const { parent } = main;
		main = chats.find(({ session }) => session === parent);
	}
	if (name === "main") {
		return main?.session;
	}
	const project = caller?.name.includes("/") ? caller.name.split("/")[0] : undefined;
	const thread = chats.find(
		(chat) => chat.role === "thread" && (chat.name === name || chat.name === `${project}/${name}`),
	);
	return (thread ?? (main?.name === name ? main : undefined))?.session;
}
