import { Button, Heading, Input, Stack, Text } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import {
	CheckRow,
	ErrorLine,
	PickRow,
	RowList,
	type ThingSettingsProps,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { ModelPicker, useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useState } from "react";
import { EFFORTS, type Preset, type Presets, type PresetsKind } from "./contract.ts";
import { messages } from "./messages.ts";
import { MissingSignIn } from "./missing.tsx";

export const SETTINGS_READ = ["presets"] as const;

/** A preset as it is edited: a chain may be empty until its first model is picked. */
type Draft = Omit<Preset, "main" | "threads"> & {
	readonly was: string | undefined;
	readonly main: readonly ModelChoice[];
	readonly threads: readonly (readonly ModelChoice[])[];
};

const EMPTY: Draft = { was: undefined, name: "", description: "", main: [], threads: [], paid: false };

/** What new chats use, then the presets, one of them open to edit at a time. */
export function PresetsPart({
	held,
	readOnly,
	workspace,
}: ThingSettingsProps<typeof PresetsKind, typeof SETTINGS_READ>) {
	const { t } = useMessages(messages);
	const action = useAction(held);
	const edit = readOnly ? undefined : held.can.edit;
	const { presets } = held.data;
	const [draft, setDraft] = useState<Draft>();

	function set(fields: Partial<Pick<Presets, "main" | "model" | "effort">>): void {
		void action.overlap((ctx) => edit!.set(fields, ctx));
	}

	async function save(preset: Preset, was: string | undefined): Promise<void> {
		const saved = await action.run((ctx) => edit!.save({ preset, ...(was === undefined ? {} : { was }) }, ctx));
		if (saved.kind === "done") {
			setDraft(undefined);
		}
	}

	return (
		<Stack gap="medium">
			<RowList>
				<PickRow
					label={t("main")}
					onPick={edit && ((main) => set({ main }))}
					options={[
						{ value: "", label: t("none") },
						...presets.presets.map(({ name }) => ({ value: name, label: name })),
					]}
					value={presets.main}
				/>
				<PickRow<Presets["model"]>
					label={t("threadModel")}
					onPick={edit && ((model) => set({ model }))}
					options={[
						{ value: "auto", label: t("auto") },
						{ value: "default", label: t("first") },
					]}
					value={presets.model}
				/>
				<PickRow<Presets["effort"]>
					description={t("effortNote")}
					label={t("threadEffort")}
					onPick={edit && ((effort) => set({ effort }))}
					options={EFFORTS.map((value) => ({
						value,
						label: value === "auto" ? t("auto") : value === "default" ? t("own") : value,
					}))}
					value={presets.effort}
				/>
			</RowList>
			{presets.presets.map((preset) =>
				draft?.was === preset.name ? null : (
					<Stack gap="xSmall" key={preset.name}>
						<Stack align="center" data-continuo-preset={preset.name} direction="row" gap="small">
							<Text>
								<strong>{preset.name}</strong> {preset.main.map(({ model }) => model).join(", ")}
							</Text>
							{edit === undefined ? null : (
								<>
									<Button hierarchy="tertiary" onClick={() => setDraft({ ...preset, was: preset.name })}>
										{t("edit")}
									</Button>
									<Button
										hierarchy="tertiary"
										onClick={() => void action.run((ctx) => edit.remove({ name: preset.name }, ctx))}
									>
										{t("remove")}
									</Button>
								</>
							)}
						</Stack>
						<MissingSignIn agents="new" preset={preset} workspace={workspace} />
					</Stack>
				),
			)}
			{edit === undefined ? null : draft === undefined ? (
				<Button data-continuo-new-preset onClick={() => setDraft(EMPTY)}>
					{t("newPreset")}
				</Button>
			) : (
				<Editor
					draft={draft}
					onCancel={() => setDraft(undefined)}
					onChange={setDraft}
					onSave={save}
					pending={action.pending}
					workspace={workspace}
				/>
			)}
			<ErrorLine text={action.error} />
		</Stack>
	);
}

function Editor({
	draft,
	workspace,
	pending,
	onChange,
	onSave,
	onCancel,
}: {
	draft: Draft;
	workspace: WorkspaceId;
	pending: boolean;
	onChange: (draft: Draft) => void;
	onSave: (preset: Preset, was: string | undefined) => Promise<void>;
	onCancel: () => void;
}) {
	const { t } = useMessages(messages);
	const { was, ...rest } = draft;
	// A choice whose models were all removed goes.
	const preset = {
		...rest,
		main: [...rest.main],
		threads: rest.threads.filter((chain) => chain.length > 0).map((chain) => [...chain]),
	};
	const ready = /^[a-z0-9][a-z0-9-]*$/.test(preset.name) && preset.main.length > 0;
	return (
		<Stack data-continuo-preset-editor gap="small">
			<Input
				aria-label={t("name")}
				onChange={(event) => onChange({ ...draft, name: event.currentTarget.value })}
				placeholder={t("name")}
				value={draft.name}
			/>
			<Text>{t("nameNote")}</Text>
			<Input
				aria-label={t("description")}
				onChange={(event) => onChange({ ...draft, description: event.currentTarget.value })}
				placeholder={t("description")}
				value={draft.description}
			/>
			<ChainEditor
				chain={draft.main}
				label={t("mainModels")}
				onChange={(main) => onChange({ ...draft, main })}
				workspace={workspace}
			/>
			{draft.threads.length === 0 ? <Text>{t("sameAsMain")}</Text> : null}
			{draft.threads.map((chain, at) => (
				<ChainEditor
					chain={chain}
					// biome-ignore lint/suspicious/noArrayIndexKey: a choice has no id but its place.
					key={at}
					label={t("threadChoice", at + 1)}
					onChange={(next) => onChange({ ...draft, threads: draft.threads.with(at, next) })}
					workspace={workspace}
				/>
			))}
			<Button hierarchy="tertiary" onClick={() => onChange({ ...draft, threads: [...draft.threads, []] })}>
				{t("addChoice")}
			</Button>
			<RowList>
				<CheckRow checked={draft.paid} label={t("paid")} onChange={(paid) => onChange({ ...draft, paid })} />
			</RowList>
			<Stack direction="row" gap="small">
				<Button data-continuo-save disabled={!ready} onClick={() => void onSave(preset, was)} pending={pending}>
					{t("save")}
				</Button>
				<Button hierarchy="tertiary" onClick={onCancel}>
					{t("cancel")}
				</Button>
			</Stack>
		</Stack>
	);
}

/** Models in the order they are tried, and an empty picker that adds one. */
function ChainEditor({
	chain,
	label,
	workspace,
	onChange,
}: {
	chain: readonly ModelChoice[];
	label: string;
	workspace: WorkspaceId;
	onChange: (chain: readonly ModelChoice[]) => void;
}) {
	const { t } = useMessages(messages);
	const models = useSessionModels(workspace, "new");
	const rows = models.kind === "ready" ? models.rows : undefined;
	return (
		<Stack gap="xSmall">
			<Heading level={4} size={6}>
				{label}
			</Heading>
			{chain.map((choice, at) => (
				<Stack align="center" direction="row" gap="xSmall" key={`${choice.provider}/${choice.model}`}>
					<ModelPicker models={rows} onChange={(next) => onChange(chain.with(at, next))} value={choice} />
					<Button hierarchy="tertiary" onClick={() => onChange(chain.filter((_, index) => index !== at))}>
						{t("remove")}
					</Button>
				</Stack>
			))}
			<Text>{t(chain.length === 0 ? "addModel" : "addFallback")}</Text>
			<ModelPicker
				addProvidersAt={workspace}
				models={rows}
				onChange={(next) => onChange([...chain, next])}
				value={null}
			/>
			<ErrorLine
				text={models.kind === "failed" ? models.error : models.kind === "unavailable" ? models.why : undefined}
			/>
		</Stack>
	);
}
