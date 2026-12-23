import { PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import { HomeApp } from "@earendil-works/pi-roam/v1/home";
import {
	type Command,
	ForumIcon,
	homePath,
	navigate,
	useAction,
	useCommand,
	useHeld,
	useLinks,
	usePageView,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useEffectEvent, useRef } from "react";
import { Mains } from "./contract.ts";
import { messages } from "./messages.ts";
import { corePlugin } from "./plugin.ts";

const NOTHING = [] as const;
const INFO = ["info"] as const;

/** The global main from the command menu, whatever the sidebar shows. */
export const OPEN_MAIN: Command = {
	id: corePlugin.id("open-main"),
	title: messages.message("openMain"),
	icon: ForumIcon,
};

/** The coding app's own New session. Pi Roam doesn't export it: under another id, ours below is never asked. */
const NEW_SESSION: Command = { ...OPEN_MAIN, id: "pi.coding.new-session" };

export function OpenMain() {
	const links = useLinks();
	const page = usePageView();
	const hold = useHeld(Mains, {}, NOTHING);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	const place = pi.kind === "ready" ? pi.held.data.info.workspace : undefined;
	const { run } = useAction(held);
	const ready = held !== undefined && place !== undefined;
	const atHome = page.kind === "app" && page.app.id === HomeApp;
	const atStart =
		page.kind === "app" && page.app.id === CodingApp && page.target === undefined && page.piece.length === 0;

	async function open({ how, wanted }: { how: "open" | "replace"; wanted: () => boolean }) {
		if (held === undefined || place === undefined) {
			return;
		}
		const opened = await run((ctx) => held.plain.open({ place }, ctx));
		if (opened.kind === "done" && wanted()) {
			// From Home, a link without an app would stay in Home.
			links[how]({ kind: "workspace", workspace: opened.value.session }, { kind: "app", app: CodingApp });
		}
	}
	useCommand(OPEN_MAIN, ready ? () => open({ how: "open", wanted: () => true }) : undefined);

	/*
	 * Coding pressed on Home opens the app's empty start. Main takes its place, so Back still goes to Home. A reload
	 * there, or a person who moved on while main opened, is left alone.
	 */
	const fromHome = useRef(false);
	const arrive = useEffectEvent((wanted: () => boolean) => void open({ how: "replace", wanted }));
	useEffect(() => {
		if (atHome) {
			fromHome.current = true;
		}
	}, [atHome]);
	useEffect(() => {
		if (page.kind === "loading" || atHome || (atStart && !ready)) {
			return;
		}
		const came = fromHome.current;
		fromHome.current = false;
		if (!came || !atStart) {
			return;
		}
		let here = true;
		arrive(() => here);
		return () => {
			here = false;
		};
	}, [page.kind, atHome, atStart, ready]);

	// New session on Home opens that same start, and there it is what was asked for.
	useCommand(
		NEW_SESSION,
		atHome
			? () => {
					fromHome.current = false;
					navigate(homePath([], CodingApp));
				}
			: undefined,
	);
	return null;
}
