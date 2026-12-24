// The thread list with what its buttons do, the same in the sidebar and in the title bar's popup.

import { MyMarks, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { CodingApp, Project } from "@earendil-works/pi-roam/v1/coding";
import { ReadAt } from "@earendil-works/pi-roam/v1/sessions";
import {
	AddIcon,
	ErrorLine,
	FolderIcon,
	useAction,
	useHeld,
	useLinks,
	useMessages,
	usePageSlot,
	usePageView,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import {
	CommandGroup,
	CommandItem,
	useCommandMenuQuery,
	useOpenCommandMenu,
} from "@earendil-works/pi-roam/v1/web/commands";
import { Mains } from "../core/contract.ts";
import { type Session, useSessions } from "../core/contract.web.ts";
import { messages } from "./messages.ts";
import { AddingProject } from "./mode.ts";
import { ThreadList, type ThreadListProps } from "./thread-list.tsx";

const NOTHING = [] as const;
const MAKES = ["makes"] as const;

export function Threads(on: Pick<ThreadListProps, "onPick" | "lineView" | "below" | "corner" | "filter" | "onFilter">) {
	const { onPick } = on;
	const links = useLinks();
	const all = useSessions();
	const { actions, current, mains, acting, openMain, read, error } = useThreadActions({ all, onPick });

	function stop({ session: { chat } }: { session: Session }) {
		if (mains.kind === "ready" && chat !== undefined) {
			const { plain } = mains.held;
			void acting.overlap((ctx) => plain.stop({ session: chat.session }, ctx));
		}
	}

	return (
		<>
			<ThreadList
				{...all}
				{...on}
				actions={actions}
				current={current}
				hrefOf={({ workspace }) => links.href({ kind: "workspace", workspace })}
				onMake={(args) => void openMain(args)}
				onRead={read}
				onStop={stop}
			/>
			<ErrorLine text={error} />
		</>
	);
}

/** The buttons above the list, which the collapsed sidebar shows too, and what they share with the list. */
export function useThreadActions({
	all: { pi, sessions, projects },
	onPick,
}: {
	all: ReturnType<typeof useSessions>;
	onPick?: (() => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const [, addProject] = usePageSlot(AddingProject);
	const place = useWorkspace(PI_WORKSPACE, MAKES);
	const mayAdd = place.kind === "ready" && place.held.data.makes.includes(Project.name);
	const page = usePageView();
	const target = page.kind === "app" || page.kind === "target" ? page.target : undefined;
	const current = target !== undefined && "workspace" in target ? target.workspace : undefined;
	// By the page's path, as an old session may not be in the list yet.
	const path = page.kind === "app" || page.kind === "target" ? page.path : [];
	const project = projects.find(({ place }) => path.some(({ workspace }) => workspace === place));
	const openMenu = useOpenCommandMenu();
	const mains = useHeld(Mains, {}, NOTHING);
	const acting = useAction(mains.kind === "ready" ? mains.held : undefined);
	const marks = useHeld(MyMarks, {}, NOTHING);
	const reading = useAction(marks.kind === "ready" ? marks.held : undefined);

	/** Opens a place's main, made the first time. */
	async function openMain({ place }: { place: WorkspaceId }) {
		if (mains.kind !== "ready") {
			return;
		}
		const { plain } = mains.held;
		const opened = await acting.run((ctx) => plain.open({ place }, ctx));
		if (opened.kind === "done") {
			links.open({ kind: "workspace", workspace: opened.value.session });
			onPick?.();
		}
	}
	/** The coding app's start screen, as its own New opens it. Pi Roam has no public name for it. */
	function start({ place }: { place: WorkspaceId }) {
		links.open({ kind: "workspace", workspace: place }, { kind: "app", app: CodingApp, piece: ["~new", place] });
	}
	/** As Pi Roam does when the person sees the answer. */
	function read({ session: { row } }: { session: Session }) {
		const answeredAt = row.summary?.answeredAt;
		if (marks.kind === "ready" && typeof answeredAt === "number") {
			const { plain } = marks.held;
			void reading.overlap((ctx) =>
				plain.set({ workspace: row.row, row: row.row, mark: ReadAt.name, value: answeredAt }, ctx),
			);
		}
	}

	const actions: ThreadListProps["actions"] = [
		...(pi === undefined
			? []
			: [
					{
						label: t("newSession"),
						icon: AddIcon,
						run: () => {
							const places = [{ place: pi, name: t("main") }, ...projects];
							const here = sessions.find(({ row }) => row.row === current)?.row.parent ?? current;
							openMenu?.({
								title: t("newIn"),
								page: (
									<Places
										onPick={start}
										places={places.sort((a, b) => Number(b.place === here) - Number(a.place === here))}
									/>
								),
							});
							onPick?.();
						},
					},
				]),
		...(mayAdd
			? [
					{
						label: t("newProject"),
						icon: FolderIcon,
						run: () => {
							addProject(pi);
							onPick?.();
						},
					},
				]
			: []),
	];
	return { actions, current, project, mains, acting, openMain, read, error: acting.error ?? reading.error };
}

/** The command menu's page that asks where a new session goes: the places its words match. */
function Places({
	places,
	onPick,
}: {
	readonly places: readonly { readonly place: WorkspaceId; readonly name: string }[];
	readonly onPick: (args: { readonly place: WorkspaceId }) => void;
}) {
	const query = useCommandMenuQuery().trim().toLowerCase();
	return (
		<CommandGroup title={messages.message("newIn")}>
			{places
				.filter(({ name }) => name.toLowerCase().includes(query))
				.map(({ place, name }) => (
					<CommandItem icon={FolderIcon} key={place} onPick={() => onPick({ place })} title={name} />
				))}
		</CommandGroup>
	);
}
