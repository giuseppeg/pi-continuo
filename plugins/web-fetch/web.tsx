import { defineFacet } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	ForumIcon,
	SwitchRow,
	type ThingSettingsProps,
	thingPage,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { SettingsKind } from "./contract.ts";
import { messages } from "./messages.ts";

const READ = ["useRadius"] as const;

function SettingsPart({ held, readOnly }: ThingSettingsProps<typeof SettingsKind, typeof READ>) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const edit = readOnly ? undefined : held.can.edit;
	return (
		<>
			<SwitchRow
				checked={held.data.useRadius}
				description={t("useRadiusNote")}
				label={t("useRadius")}
				onChange={edit && ((on) => void action.overlap((ctx) => edit.setUseRadius({ on }, ctx)))}
			/>
			<ErrorLine text={action.error} />
		</>
	);
}

export default defineFacet((_host, self) => {
	thingPage(self, SettingsKind, {
		title: messages.message("settings"),
		icon: ForumIcon,
		views: [],
		configuration: true,
		settings: { component: SettingsPart, read: READ },
	});
});
