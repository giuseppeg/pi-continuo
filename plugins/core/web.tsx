import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	Components,
	command,
	componentOf,
	ForumIcon,
	pageHold,
	requestForm,
	thingPage,
} from "@earendil-works/pi-roam/v1/web";
import { composerPart, entryRenderer, SenderLine, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { PicksPart } from "./composer-picks.tsx";
import { TrayPart } from "./composer-tray.tsx";
import { SettingsKind } from "./contract.ts";
import { EndedCommand, JobsCount, LaunchedCommand } from "./jobs.tsx";
import { messages } from "./messages.ts";
import { OPEN_MAIN, OpenMain } from "./open-main.tsx";
import { Asked, Ended, Launched, Reported, Told } from "./own.ts";
import { corePlugin } from "./plugin.ts";
import { Questions } from "./questions.ts";
import { QuestionsForm } from "./questions.tsx";
import { Sender } from "./sender-line.tsx";
import { SentPictures } from "./sent-pictures.tsx";
import { SETTINGS_READ, SettingsPart } from "./settings.tsx";
import { MessageLine, ReportedLine, threadsCard } from "./thread-lines.tsx";
import "./transcript.module.css";

export default defineFacet((_host, self) => {
	thingPage(self, SettingsKind, {
		title: messages.message("settings"),
		icon: ForumIcon,
		views: [],
		configuration: true,
		settings: { component: SettingsPart, read: SETTINGS_READ },
	});
	command(self, OPEN_MAIN);
	pageHold(self, OpenMain);
	pageHold(self, SentPictures);
	requestForm(self, Questions, QuestionsForm, { keepDraft: true });
	composerPart(self, { slot: "below", part: corePlugin.id("picks"), component: PicksPart });
	composerPart(self, { slot: "below", part: corePlugin.id("tray"), component: TrayPart });
	composerPart(self, { slot: "footer", part: corePlugin.id("jobs"), component: JobsCount });
	self.contribute(Components, [componentOf(SenderLine, Sender, { replaces: true })]);
	entryRenderer(self, Asked, MessageLine);
	entryRenderer(self, Told, MessageLine);
	entryRenderer(self, Reported, ReportedLine);
	toolCard(self, "threads", threadsCard);
	entryRenderer(self, Launched, LaunchedCommand);
	entryRenderer(self, Ended, EndedCommand);
	self.contribute(Translations, messages.translations);
});
