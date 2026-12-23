import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { command, pageHold } from "@earendil-works/pi-roam/v1/web";
import { CodingRailSections } from "@earendil-works/pi-roam/v1/web/coding";
import { messages } from "./messages.ts";
import { COMMANDS, Page } from "./page.tsx";
import { sidebarPlugin } from "./plugin.ts";
import { Section } from "./section.tsx";

export default defineFacet((_host, self) => {
	for (const each of Object.values(COMMANDS)) {
		command(self, each);
	}
	pageHold(self, Page);
	self.contribute(CodingRailSections, [
		{ slot: "body", part: sidebarPlugin.id("list"), order: 49, component: Section },
	]);
	self.contribute(Translations, messages.translations);
});
