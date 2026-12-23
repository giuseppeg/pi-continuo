// The list in a popup, where the sidebar doesn't show it: from the title bar while hidden, from the sidebar's own top while
// collapsed. It opens ready to search.

import { IconButton, Popover } from "@earendil-works/elanor-react";
import { useMessages } from "@earendil-works/pi-roam/v1/web";
import { type ComponentType, useRef, useState } from "react";
import { messages } from "./messages.ts";
import styles from "./sidebar.module.css";
import { NO_FILTER } from "./thread-list.tsx";
import { Threads } from "./threads.tsx";

export function ThreadsPopup({ icon: Icon, side }: { icon: ComponentType; side: "bottom" | "inline-end" }) {
	const { t } = useMessages(messages);
	const [open, setOpen] = useState(false);
	const [filter, onFilter] = useState(NO_FILTER);
	const popup = useRef<HTMLDivElement>(null);
	return (
		<Popover.Root
			onOpenChange={(open) => {
				setOpen(open);
				if (open) {
					onFilter(NO_FILTER);
				}
			}}
			open={open}
		>
			<Popover.Trigger
				render={
					<IconButton
						aria-label={t("threads")}
						data-continuo-open-threads=""
						density="compact"
						hierarchy="tertiary"
						title={t("threads")}
					/>
				}
			>
				<Icon />
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner align={side === "bottom" ? "center" : "start"} side={side}>
					<Popover.Popup initialFocus={() => popup.current?.querySelector("input") ?? true}>
						<div className={styles.popup} ref={popup}>
							<Threads filter={filter} onFilter={onFilter} onPick={() => setOpen(false)} />
						</div>
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}
