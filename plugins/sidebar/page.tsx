// On every page: what the sidebar is, as an attribute the styles go by, its commands, the sheet of a new project, and the
// title bar's list while the sidebar is hidden.

import { IconButton } from "@earendil-works/elanor-react";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import {
	AddThing,
	type Command,
	DockToRightIcon,
	ForumIcon,
	useCommand,
	useMessages,
	useNarrowViewport,
	usePageSlot,
} from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { useEffect } from "react";
import { messages } from "./messages.ts";
import { AddingProject, Mode } from "./mode.ts";
import { sidebarPlugin } from "./plugin.ts";
import { ThreadsPopup } from "./popup.tsx";

/** One command per kind of sidebar, each offered while it is another. */
export const COMMANDS = {
	threads: { id: sidebarPlugin.id("use-threads"), title: messages.message("useThreads"), icon: ForumIcon },
	stock: { id: sidebarPlugin.id("use-stock"), title: messages.message("useStock"), icon: DockToRightIcon },
	hidden: { id: sidebarPlugin.id("hide"), title: messages.message("hide"), icon: DockToRightIcon },
} satisfies Record<string, Command>;

export function Page() {
	const { t } = useMessages(messages);
	const [mode, setMode] = usePageSlot(Mode);
	const narrow = useNarrowViewport();
	const [adding, setAdding] = usePageSlot(AddingProject);
	// A phone's sidebar is a drawer: closed it takes no room, so it is never hidden.
	const shown = narrow && mode === "hidden" ? "threads" : mode;
	useCommand(COMMANDS.threads, mode === "threads" ? undefined : () => setMode("threads"));
	useCommand(COMMANDS.stock, mode === "stock" ? undefined : () => setMode("stock"));
	useCommand(COMMANDS.hidden, mode === "hidden" || narrow ? undefined : () => setMode("hidden"));
	useEffect(() => {
		document.documentElement.dataset.continuoSidebar = shown;
		return () => {
			delete document.documentElement.dataset.continuoSidebar;
		};
	}, [shown]);
	const sheet =
		adding !== undefined ? (
			<AddThing
				onAdded={() => setAdding(undefined)}
				onClose={() => setAdding(undefined)}
				opens
				start={{ kind: Project.name }}
				workspace={adding}
			/>
		) : null;
	if (shown !== "hidden") {
		return sheet;
	}
	return (
		<>
			{sheet}
			<TitleBarItem id={sidebarPlugin.id("threads")}>
				<IconButton
					aria-label={t("show")}
					density="compact"
					hierarchy="tertiary"
					onClick={() => setMode("threads")}
				>
					<DockToRightIcon />
				</IconButton>
				<ThreadsPopup icon={ForumIcon} side="bottom" />
			</TitleBarItem>
		</>
	);
}
