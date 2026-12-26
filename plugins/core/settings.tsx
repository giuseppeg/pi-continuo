import { Input, Stack, Text } from "@earendil-works/elanor-react";
import {
	ErrorLine,
	PickRow,
	type ThingSettingsProps,
	useAction,
	useMessages,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { LocationPicker } from "@earendil-works/pi-roam/v1/web/sessions";
import { useState } from "react";
import type { Policy, Settings, SettingsKind } from "./contract.ts";
import { messages } from "./messages.ts";

export const SETTINGS_READ = ["settings", "hiddenSkills", "maxSubagents"] as const;

/** Every setting, each saved on its own as it changes. */
export function SettingsPart({
	held,
	readOnly,
	workspace,
}: ThingSettingsProps<typeof SettingsKind, typeof SETTINGS_READ>) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const edit = readOnly ? undefined : held.can.edit;
	const { settings, hiddenSkills, maxSubagents } = held.data;
	const [names, setNames] = useState<string>();

	async function save(fields: Partial<Settings>): Promise<void> {
		await action.overlap((ctx) => edit!.set(fields, ctx));
	}

	return (
		<Stack gap="small">
			<ValueRow
				control={
					<LocationPicker
						empty={messages.message("workspaceDefault")}
						look="row"
						onChange={edit === undefined ? undefined : (location) => void save({ workspace: location })}
						value={settings.workspace}
						workspace={workspace}
					/>
				}
				label={t("workspace")}
			/>
			<Text>{t("workspaceNote")}</Text>
			<PickRow<Policy>
				label={t("policy")}
				onPick={edit === undefined ? undefined : (policy) => void save({ policy })}
				options={(["family", "project", "open"] as const).map((policy) => ({ value: policy, label: t(policy) }))}
				value={settings.policy}
			/>
			<NumberRow
				label={t("compactAt")}
				onSave={edit && ((value) => save({ compactAt: value ?? 200_000 }))}
				value={settings.compactAt}
			/>
			<NumberRow
				label={t("maxDepth")}
				onSave={edit && ((maxDepth) => save({ maxDepth }))}
				value={settings.maxDepth}
			/>
			<NumberRow
				label={t("maxThreads")}
				onSave={edit && ((maxThreads) => save({ maxThreads }))}
				value={settings.maxThreads}
			/>
			<NumberRow label={t("maxMain")} onSave={edit && ((maxMain) => save({ maxMain }))} value={settings.maxMain} />
			<NumberRow
				label={t("maxSubagents")}
				onSave={
					edit &&
					(async (max) => {
						await action.overlap((ctx) => edit.limitSubagents({ max }, ctx));
					})
				}
				value={maxSubagents}
			/>
			<Text>{t("limitNote")}</Text>
			<ValueRow
				control={
					<Input
						aria-label={t("hiddenSkills")}
						disabled={edit === undefined}
						onBlur={async () => {
							if (names !== undefined) {
								const list = names.split(",").flatMap((name) => name.trim() || []);
								await action.overlap((ctx) => edit!.hideSkills({ names: list }, ctx));
							}
							setNames(undefined);
						}}
						onChange={(event) => setNames(event.currentTarget.value)}
						value={names ?? hiddenSkills.join(", ")}
					/>
				}
				label={t("hiddenSkills")}
			/>
			<Text>{t("hiddenSkillsNote")}</Text>
			<ErrorLine text={action.error} />
		</Stack>
	);
}

/** A number, empty for none, saved when the field is left. */
function NumberRow({
	label,
	value,
	onSave,
}: {
	label: string;
	value: number | null;
	onSave: ((value: number | null) => Promise<void>) | undefined;
}) {
	const [draft, setDraft] = useState<string>();
	return (
		<ValueRow
			control={
				<Input
					aria-label={label}
					disabled={onSave === undefined}
					inputMode="numeric"
					onBlur={async () => {
						if (draft !== undefined && /^\d*$/.test(draft)) {
							await onSave?.(draft === "" ? null : Number(draft));
						}
						setDraft(undefined);
					}}
					onChange={(event) => setDraft(event.currentTarget.value)}
					value={draft ?? String(value ?? "")}
				/>
			}
			label={label}
		/>
	);
}
