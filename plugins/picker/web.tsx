// The one model picker under a main's or a thread's message field (see the README). It takes the stock pickers' place
// in the footer row through Pi Roam's `ComposerFooterView`, keeping the row's other parts and its look. The row names no
// session, so we read it off its `location` part, the sessions plugin's `SessionLocation` with its public props. When
// that or anything else we need is missing, the stock row shows.

import { Composer, Dropdown, SearchableDropdown } from "@earendil-works/elanor-react";
import {
	type Context,
	defineFacet,
	idOf,
	PI_WORKSPACE,
	type SessionId,
	Translations,
} from "@earendil-works/pi-roam/v1";
import { type ConversationKey, type ModelChoice, THINKING_LEVELS } from "@earendil-works/pi-roam/v1/harness";
import { rankLabel } from "@earendil-works/pi-roam/v1/mentions";
import type { ProviderRows } from "@earendil-works/pi-roam/v1/providers";
import { ConversationChoice, ROOT_MAIN } from "@earendil-works/pi-roam/v1/sessions";
import {
	Components,
	componentOf,
	Popover,
	useAction,
	useHeld,
	useMessages,
	usePopup,
	useThing,
	useThings,
} from "@earendil-works/pi-roam/v1/web";
import { useSessionModels } from "@earendil-works/pi-roam/v1/web/providers";
import { useSessionAgent } from "@earendil-works/pi-roam/v1/web/sessions";
import { ComposerFooterView, type ComposerFooterViewProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { isValidElement, useMemo, useState } from "react";
import { ChatLimits, ChatPreset, PresetsKind, type Window } from "../presets/contract.ts";
import { messages } from "./messages.ts";
import styles from "./picker.module.css";

export default defineFacet((_host, self) => {
	self.contribute(Components, [componentOf(ComposerFooterView, Footer, { replaces: true })]);
	self.contribute(Translations, messages.translations);
});

type Where = { readonly session: SessionId; readonly conversation: ConversationKey };

/** The footer row: ours where the location part names the session, else the stock one. */
function Footer(props: ComposerFooterViewProps) {
	const { location, BuiltIn } = props;
	if (!isValidElement<Partial<Where>>(location) || typeof location.props.session !== "string") {
		return <BuiltIn {...props} />;
	}
	const where = { session: location.props.session, conversation: location.props.conversation ?? ROOT_MAIN };
	return <Picker props={props} where={where} />;
}

/** A row of the list: a preset or a model, its name, what stands after it, and what picking it does. */
type Entry = { readonly key: string; readonly name: string; readonly hint: string; readonly pick: () => void };

/** A group of rows under its label: the presets, then each provider's models. */
type Group = { readonly key: string; readonly label: string; readonly entries: readonly Entry[] };

/** A list closing for these puts the focus back in the message's text, as Pi's own picker does. */
const BACK_TO_TEXT = new Set(["item-press", "escape-key", "trigger-press"]);

/**
 * The picker, Pi's footer pickers' look: the model's trigger (the preset and the model it runs on now, or the model
 * picked by hand) opening one searchable list, the presets first, then every model offered by provider; and the
 * effort's. Nothing while the chat loads, so the stock pickers don't flash.
 */
function Picker({ props, where }: { readonly props: ComposerFooterViewProps; readonly where: Where }) {
	const { BuiltIn } = props;
	const { t } = useMessages(messages);
	const chat = useChat(where);
	const { overlap } = useAction();
	const text = Composer.useActions();
	const [query, setQuery] = useState("");
	if (chat.status === "stock") {
		return <BuiltIn {...props} />;
	}
	if (chat.status === "loading") {
		return <BuiltIn {...props} pickers={null} />;
	}
	const { presets, on, chosen, models, held, configure } = chat;
	function act(call: (ctx: Context) => Promise<unknown>) {
		void overlap(call).then((result) => {
			if (result.kind === "failed") {
				throw new Error(result.error);
			}
		});
	}
	function set(model: ModelChoice) {
		act((ctx) => configure.setModel({ conversation: where.conversation, model }, ctx));
	}
	function closed(reason: string) {
		if (BACK_TO_TEXT.has(reason) && !matchMedia("(pointer: coarse)").matches) {
			queueMicrotask(() => text.focus({ at: "caret" }));
		}
	}
	const groups: Group[] = [
		{
			key: "presets",
			label: t("presets"),
			entries: presets.map(({ name, main }) => ({
				key: `preset:${name}`,
				name,
				// The model a preset runs on now: the chat's for its own, else the first of its chain.
				hint: nameOf({ models, choice: name === on && chosen !== null ? chosen : main[0]! }),
				pick: () => act((ctx) => held.plain.use({ preset: name }, ctx)),
			})),
		},
		...(models ?? []).map((row) => ({
			key: row.provider,
			label: row.name,
			entries: row.models.map((info) => ({
				key: `model:${row.provider}/${info.model}`,
				name: info.name,
				hint: row.name,
				// One picked keeps the effort.
				pick: () => set({ provider: row.provider, model: info.model, thinking: chosen?.thinking ?? DEFAULT_LEVEL }),
			})),
		})),
	];
	const all = groups.flatMap(({ entries }) => entries);
	const found =
		query.trim() === ""
			? undefined
			: all
					.map((entry) => ({ entry, rank: Math.max(rankLabel(query, entry.name), rankLabel(query, entry.hint)) }))
					.filter(({ rank }) => rank > 0)
					.sort((a, b) => b.rank - a.rank)
					.map(({ entry }) => entry);
	const key =
		on !== undefined ? `preset:${on}` : chosen === null ? undefined : `model:${chosen.provider}/${chosen.model}`;
	const selected = all.find((entry) => entry.key === key) ?? null;
	const info = chosen === null ? undefined : infoOf({ models, choice: chosen });
	const label =
		chosen === null ? (
			<span className={styles.name}>{t("noModel")}</span>
		) : on !== undefined ? (
			<>
				<span className={styles.name}>{on}/</span>
				<span className={styles.after}>{nameOf({ models, choice: chosen })}</span>
			</>
		) : (
			<>
				<span className={styles.name}>{info?.name ?? chosen.model}</span>
				{info === undefined ? null : (
					<span className={`${styles.after} ${styles.provider}`}>
						({models?.find(({ provider }) => provider === chosen.provider)?.name})
					</span>
				)}
			</>
		);
	const row = (entry: Entry) => (
		<SearchableDropdown.Item data-continuo-entry={entry.key} key={entry.key} value={entry}>
			{entry.name}
			<span className={styles.hint}>{entry.hint}</span>
			<SearchableDropdown.ItemIndicator />
		</SearchableDropdown.Item>
	);
	const pickers = (
		<div className={styles.pickers}>
			<SearchableDropdown.Root
				autoHighlight
				filteredItems={found ?? all}
				inputValue={query}
				isItemEqualToValue={(a: Entry, b: Entry) => a.key === b.key}
				itemToStringLabel={(entry: Entry) => entry.name}
				items={all}
				onInputValueChange={setQuery}
				onOpenChange={(open, details) => {
					if (open) {
						setQuery("");
					} else {
						closed(details.reason);
					}
				}}
				onValueChange={(next: Entry | null) => {
					// The row picked already, picked again, changes nothing.
					if (next !== null && next.key !== key) {
						next.pick();
					}
				}}
				value={selected}
			>
				<SearchableDropdown.Trigger
					aria-label={t("model")}
					className={`${styles.trigger} ${styles.model}`}
					data-continuo-picker=""
					density="compact"
					variant="ghost"
				>
					<span className={styles.label}>{label}</span>
				</SearchableDropdown.Trigger>
				<SearchableDropdown.Portal>
					<SearchableDropdown.Positioner>
						<SearchableDropdown.Popup aria-label={t("model")}>
							<SearchableDropdown.InputGroup>
								<SearchableDropdown.Input aria-label={t("search")} placeholder={t("search")} />
							</SearchableDropdown.InputGroup>
							<SearchableDropdown.Empty>{t("noneFound")}</SearchableDropdown.Empty>
							<SearchableDropdown.List aria-label={t("model")}>
								{found !== undefined
									? found.map(row)
									: groups.map((group) => (
											<SearchableDropdown.Group key={group.key}>
												<SearchableDropdown.GroupLabel>{group.label}</SearchableDropdown.GroupLabel>
												{group.entries.map(row)}
											</SearchableDropdown.Group>
										))}
							</SearchableDropdown.List>
						</SearchableDropdown.Popup>
					</SearchableDropdown.Positioner>
				</SearchableDropdown.Portal>
			</SearchableDropdown.Root>
			{chosen === null || info?.reasoning === false ? null : (
				<Dropdown.Root
					onOpenChange={(open, details) => {
						if (!open) {
							closed(details.reason);
						}
					}}
					onValueChange={(next) => {
						if (next !== null && next !== chosen.thinking) {
							set({ ...chosen, thinking: next });
						}
					}}
					value={chosen.thinking}
				>
					<Dropdown.Trigger
						aria-label={t("effortGroup")}
						className={`${styles.trigger} ${styles.effort}`}
						data-continuo-effort=""
						density="compact"
						variant="ghost"
					>
						<Dropdown.Value />
					</Dropdown.Trigger>
					<Dropdown.Portal>
						<Dropdown.Positioner>
							<Dropdown.Popup>
								<Dropdown.List>
									{THINKING_LEVELS.map((level) => (
										<Dropdown.Item key={level} value={level}>
											<Dropdown.ItemText>{level}</Dropdown.ItemText>
											<Dropdown.ItemIndicator />
										</Dropdown.Item>
									))}
								</Dropdown.List>
							</Dropdown.Popup>
						</Dropdown.Positioner>
					</Dropdown.Portal>
				</Dropdown.Root>
			)}
		</div>
	);
	const figures = (
		<>
			{props.figures}
			{chosen === null ? null : (
				<LimitsFigure
					model={nameOf({ models, choice: chosen })}
					provider={chosen.provider}
					session={where.session}
				/>
			)}
		</>
	);
	return <BuiltIn {...props} figures={figures} pickers={pickers} />;
}

const LIMITS = ["limits"] as const;

/**
 * How much of the subscription the chat's model runs on is used, after Pi's figures and in place of its context: a
 * small bar and number for its hours, under it one for its week, each the window closest to stopping this model, with
 * its reset from 80% on. A press shows every window. Nothing for a model billed per token.
 */
function LimitsFigure({
	session,
	provider,
	model,
}: {
	readonly session: SessionId;
	readonly provider: string;
	readonly model: string;
}) {
	const { t } = useMessages(messages);
	const popup = usePopup();
	const hold = useHeld(
		ChatLimits,
		useMemo(() => ({ session }), [session]),
		LIMITS,
	);
	const limits = hold.kind === "ready" ? hold.held.data.limits : null;
	if (limits === null || limits.provider !== provider) {
		return null;
	}
	const binding = limits.windows.filter(
		({ scope, resetsAt }) =>
			(scope === undefined || model.toLowerCase().includes(scope.toLowerCase())) &&
			(resetsAt === null || resetsAt > Date.now()),
	);
	/** When a used-up window ends, so of two the last to reset counts. */
	function outUntil({ used, resetsAt }: Window): number {
		return used >= 100 ? (resetsAt ?? 0) : 0;
	}
	const shown = [false, true].flatMap((week) =>
		binding
			.filter(({ name }) => name.toLowerCase().includes("week") === week)
			.sort((a, b) => outUntil(b) - outUntil(a) || b.used - a.used)
			.slice(0, 1),
	);
	if (shown.length === 0) {
		return null;
	}
	const name = [
		t("limits"),
		...shown.map(({ name, used }) => `${name} ${t("used", used)}`),
		...(limits.failed ? [t("checkFailed")] : []),
	].join(", ");
	return (
		<Popover.Root popup={popup}>
			<Popover.Trigger
				aria-label={name}
				className={styles.limits}
				data-continuo-limits=""
				render={<button type="button" />}
			>
				<span className={styles.bars}>
					{shown.map(({ name, used, resetsAt }) => (
						<span className={used >= 100 ? styles.out : used >= NEAR ? styles.near : undefined} key={name}>
							<span className={styles.track}>
								<span style={{ inlineSize: `${Math.min(used, 100)}%` }} />
							</span>
							{used >= NEAR && resetsAt !== null ? t("limitUntil", used, resetsAt) : t("limit", used)}
						</span>
					))}
				</span>
				{limits.failed && <span>{t("stale")}</span>}
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner align="end" side="top" sideOffset={4}>
					<Popover.Popup data-continuo-limits-detail="">
						<Popover.Title>{t("limits")}</Popover.Title>
						<dl className={styles.windows}>
							{limits.windows.map(({ name, used, resetsAt }) => (
								<div key={name}>
									<dt>{name}</dt>
									<dd>
										{t("used", used)}, {resetsAt === null ? t("resetUnknown") : t("resets", resetsAt)}
									</dd>
								</div>
							))}
						</dl>
						<p className={styles.checked}>
							{limits.failed && t("checkFailed")} {limits.checkedAt !== null && t("checked", limits.checkedAt)}
						</p>
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/** From this share used on, in percent, a window is near its end. */
const NEAR = 80;

/** The effort a model picked by hand starts with when the chat had none, as Pi's picker does. */
const DEFAULT_LEVEL = "medium";

const CHAT = ["ours", "preset", "model"] as const;
const CHOICE = ["model"] as const;
const PRESETS = ["presets"] as const;
const NO_READ = [] as const;
const STOCK = { status: "stock" } as const;
const LOADING = { status: "loading" } as const;

/**
 * What the picker knows of a chat: `stock` where it doesn't draw (a subagent, no main or thread, no presets, a reader
 * who may not change the model, a hold refused); else its presets, the one it is on (`on`: none once a model was picked
 * by hand), its model and the models offered.
 */
function useChat({ session, conversation }: Where) {
	const main = conversation === ROOT_MAIN;
	const chat = useHeld(
		ChatPreset,
		useMemo(() => (main ? { session } : undefined), [main, session]),
		CHAT,
	);
	const choice = useHeld(
		ConversationChoice,
		useMemo(() => ({ session, conversation }), [session, conversation]),
		CHOICE,
	);
	const agent = useSessionAgent(session, NO_READ);
	const things = useThings(PI_WORKSPACE, { kind: PresetsKind });
	const row = things.kind === "ready" ? things.rows[0] : undefined;
	const presets = useThing(PresetsKind, session, row === undefined ? undefined : idOf(PresetsKind, row), PRESETS);
	const offered = useSessionModels(session, "own");
	const holds = [chat, choice, agent, things, presets];
	if (
		!main ||
		holds.some(({ kind }) => kind === "failed" || kind === "unavailable") ||
		(things.kind === "ready" && row === undefined)
	) {
		return STOCK;
	}
	if (chat.kind !== "ready" || choice.kind !== "ready" || agent.kind !== "ready" || presets.kind !== "ready") {
		return LOADING;
	}
	const list = presets.held.data.presets?.presets ?? [];
	const configure = agent.held.can.configure;
	if (!chat.held.data.ours || list.length === 0 || configure === undefined) {
		return STOCK;
	}
	const { preset, model } = chat.held.data;
	const chosen = choice.held.data.model;
	const same = model !== null && chosen !== null && model.provider === chosen.provider && model.model === chosen.model;
	return {
		status: "ours",
		presets: list,
		on: preset !== "" && same ? preset : undefined,
		chosen,
		models: offered.kind === "ready" ? offered.rows : undefined,
		held: chat.held,
		configure,
	} as const;
}

function infoOf({ models, choice }: { models: readonly ProviderRows[] | undefined; choice: ModelChoice }) {
	return models
		?.find(({ provider }) => provider === choice.provider)
		?.models.find(({ model }) => model === choice.model);
}

/** A model's name as its provider lists it, else its id. */
function nameOf({ models, choice }: { models: readonly ProviderRows[] | undefined; choice: ModelChoice }): string {
	return infoOf({ models, choice })?.name ?? choice.model;
}
