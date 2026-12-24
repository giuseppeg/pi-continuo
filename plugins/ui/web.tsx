// How Pi Roam's own page looks. The rules are in `ui.module.css`; this gives them what they need to know: each project's
// color, and the open chat's name and color.

import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { Components, componentOf, pageHold, useMessages, usePageView } from "@earendil-works/pi-roam/v1/web";
import { TitleBarView } from "@earendil-works/pi-roam/v1/web/chrome";
import { composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect } from "react";
import { useSessions } from "../core/contract.web.ts";
import { TitleBar } from "./apply.tsx";
import { projectColor, textOnProjectColor } from "./color.ts";
import { messages } from "./messages.ts";
import { uiPlugin } from "./plugin.ts";
import { SettingsSearch } from "./settings-search.tsx";
import { StopWhileWriting } from "./stop.tsx";
import "./ui.module.css";

export function Ui() {
	const { t } = useMessages(messages);
	const { sessions, projects } = useSessions();

	// A project's name in its color: in Pi Roam's rows, and where a plugin of ours marks one. The rows take no style, and
	// the page refuses an inline <style>, so it is a style sheet made here, with one rule per project.
	useEffect(() => {
		const sheet = new CSSStyleSheet();
		sheet.replaceSync(
			projects
				.map(
					({ place, name }) =>
						`[data-coding-row="${place}"] [data-coding-row-name], [data-continuo-project="${place}"] { color: ${projectColor({ name })}; }`,
				)
				.join("\n"),
		);
		document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
		return () => {
			document.adoptedStyleSheets = document.adoptedStyleSheets.filter((each) => each !== sheet);
		};
	}, [projects]);

	// The open chat's name and color, as continuo writes them: a thread is "⎇ project/thread" in its project's color, or
	// in its own outside a project. A project's main goes by the project's name; Main has the text's color.
	const page = usePageView();
	const target = page.kind === "app" ? page.target : undefined;
	const open =
		target !== undefined && "workspace" in target
			? sessions.find(({ row }) => row.row === target.workspace)
			: undefined;
	const project = projects.find(({ place }) => place === open?.row.parent)?.name;
	const isMain = open?.chat?.role === "main";
	const path = open === undefined || isMain ? project : [project, open.row.name].filter(Boolean).join("/");
	const name = isMain ? (project ?? t("main")) : path === undefined ? undefined : `⎇ ${path}`;
	useEffect(() => {
		if (name === undefined) {
			return;
		}
		const html = document.documentElement;
		html.dataset.continuoChat = "";
		html.style.setProperty("--continuo-chat", JSON.stringify(name));
		html.style.setProperty(
			"--continuo-chat-color",
			path === undefined ? "var(--semantic-color-text-primary)" : projectColor({ name: path }),
		);
		// The chat's tab is filled with it; Main's stays neutral.
		if (path !== undefined) {
			html.style.setProperty("--continuo-tab-fill", projectColor({ name: path }));
			html.style.setProperty("--continuo-tab-text", textOnProjectColor({ name: path }));
		}
		if (project !== undefined) {
			html.style.setProperty("--continuo-title-prefix", JSON.stringify(isMain ? project : `${project}/`));
			html.toggleAttribute("data-continuo-project-main", isMain);
		}
		return () => {
			delete html.dataset.continuoChat;
			delete html.dataset.continuoProjectMain;
			html.style.removeProperty("--continuo-chat");
			html.style.removeProperty("--continuo-chat-color");
			html.style.removeProperty("--continuo-tab-fill");
			html.style.removeProperty("--continuo-tab-text");
			html.style.removeProperty("--continuo-title-prefix");
		};
	}, [name, path, project, isMain]);

	return null;
}

export default defineFacet((_host, self) => {
	pageHold(self, Ui);
	pageHold(self, SettingsSearch);
	self.contribute(Components, [componentOf(TitleBarView, TitleBar, { replaces: true })]);
	composerPart(self, { slot: "controls", part: uiPlugin.id("stop"), component: StopWhileWriting });
	self.contribute(Translations, messages.translations);
});
