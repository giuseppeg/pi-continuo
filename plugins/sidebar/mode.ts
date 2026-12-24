import { arr, bool, oneOf, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { sidebarPlugin } from "./plugin.ts";

/** What the sidebar is on this device: our list, Pi Roam's own, or hidden. */
export const Mode = sidebarPlugin.pageSlot("mode", {
	initial: "threads" as "threads" | "stock" | "hidden",
	stored: { version: 1, schema: oneOf("threads", "stock", "hidden") },
});

/** The places folded in the list on this device. */
export const Folded = sidebarPlugin.pageSlot("folded-places", {
	initial: [] as readonly WorkspaceId[],
	stored: { version: 1, schema: arr(WorkspaceId) },
});

/** Whether each group of things in the list is open on this device. */
export const OpenThings = sidebarPlugin.pageSlot("open-things", {
	initial: false,
	stored: { version: 1, schema: bool() },
});

/** Where the page asks for a new project, none when it doesn't. It outlives the popup it was asked from. */
export const AddingProject = sidebarPlugin.pageSlot("adding-project", {
	initial: undefined as WorkspaceId | undefined,
});
