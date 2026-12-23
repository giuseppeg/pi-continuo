import { IconButton, Tooltip } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { ROOT_MAIN } from "@earendil-works/pi-roam/v1/sessions";
import {
	AutoAwesomeIcon,
	DescriptionIcon,
	TaskAltIcon,
	useAction,
	useHeld,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import type { ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useMemo } from "react";
import styles from "./answers.module.css";
import { ChatFormat, FORMATS } from "./contract.ts";
import { messages } from "./messages.ts";

const ICONS = { auto: AutoAwesomeIcon, standard: DescriptionIcon, digest: TaskAltIcon };
const FORMAT = ["format"] as const;

/** The switch beside Send in a main's or a thread's own chat: a press goes to the next format. */
export function FormatPart({ where: { session, conversation } }: ComposerButtonProps) {
	return session === undefined || conversation !== ROOT_MAIN ? null : <Switch session={session} />;
}

function Switch({ session }: { session: SessionId }) {
	const { t } = useMessages(messages);
	const chat = useHeld(
		ChatFormat,
		useMemo(() => ({ session }), [session]),
		FORMAT,
	);
	const held = chat.kind === "ready" ? chat.held : undefined;
	const { run, pending, error } = useAction(held);
	const format = held?.data.format ?? null;
	// None of ours, or a reader who may not change it.
	if (held === undefined || format === null) {
		return null;
	}
	const Icon = ICONS[format];
	const next = FORMATS[(FORMATS.indexOf(format) + 1) % FORMATS.length]!;
	return (
		<Tooltip.Root>
			<Tooltip.Trigger
				render={
					<IconButton
						aria-label={t("format", format)}
						className={styles.switch}
						data-continuo-format={format}
						disabled={pending}
						hierarchy="tertiary"
						onClick={() => void run((ctx) => held.plain.set({ format: next }, ctx))}
					/>
				}
			>
				<Icon />
			</Tooltip.Trigger>
			<Tooltip.Portal>
				<Tooltip.Positioner side="top">
					<Tooltip.Popup>{error ?? t("formatNext", format, next)}</Tooltip.Popup>
				</Tooltip.Positioner>
			</Tooltip.Portal>
		</Tooltip.Root>
	);
}
