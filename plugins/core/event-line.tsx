// Something that happened in a chat, as one muted line that opens to the rest: a command that ended, a thread started,
// a message between chats.

import { ChevronRightIcon } from "@earendil-works/pi-roam/v1/web";
import type { ComponentType, ReactNode } from "react";
import styles from "./event-line.module.css";

export function EventLine({
	icon: Icon,
	head,
	children,
}: {
	icon: ComponentType<{ "aria-hidden": true }>;
	head: ReactNode;
	children: ReactNode;
}) {
	return (
		<details className={styles.line} data-continuo-event="">
			<summary>
				<Icon aria-hidden />
				{head}
				<ChevronRightIcon aria-hidden className={styles.chevron} />
			</summary>
			{children}
		</details>
	);
}
