// The tour: one small story in a drawn copy of the app, which the person moves on by doing what they would do for real.
// Nothing in it is live, so it costs nothing. Its end leads to the real main.

import { announce, Button, TextArea } from "@earendil-works/elanor-react";
import { PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import { CodingApp } from "@earendil-works/pi-roam/v1/coding";
import {
	AddIcon,
	ArrowUpwardIcon,
	AutoAwesomeIcon,
	CallSplitIcon,
	ChatBubbleIcon,
	ChevronRightIcon,
	DockToRightIcon,
	ErrorLine,
	FolderIcon,
	LayersIcon,
	SearchIcon,
	SheetFrame,
	SubdirectoryArrowRightIcon,
	useAction,
	useHeld,
	useLinks,
	useMessages,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { WorkingMark } from "@earendil-works/pi-roam/v1/web/transcript";
import { type ReactNode, useRef, useState } from "react";
import { Mains } from "../core/contract.ts";
import type { Status } from "../core/contract.web.ts";
import { messages } from "./messages.ts";
import styles from "./tour.module.css";

const NOTHING = [] as const;
const INFO = ["info"] as const;
const MAIN = "main";
const APP = "my-app";
const LOGIN = "login-bug";
const NOTES = "release-notes";
const DAYS = ["long", "short"] as const;

/** The order of the sidebar's status buttons. */
const STATUSES = ["idle", "done", "failed", "needs", "working"] as const satisfies readonly Status[];

type Step = {
	readonly title: string;
	readonly text: string;
	/** The chat that shows. */
	readonly open: string;
	readonly threads: readonly (readonly [name: string, status: Status])[];
	/** The story goes on by a press in the drawn chat, so Next waits for it. */
	readonly acts: boolean;
};

/** Each step's words, and the sidebar as it stands then. */
const STEPS = [
	{ title: "mainTitle", text: "mainText", open: APP, threads: [], acts: true },
	{
		title: "threadsTitle",
		text: "threadsText",
		open: APP,
		threads: [
			[LOGIN, "working"],
			[NOTES, "working"],
		],
		acts: true,
	},
	{
		title: "followTitle",
		text: "followText",
		open: APP,
		threads: [
			[LOGIN, "working"],
			[NOTES, "working"],
		],
		acts: false,
	},
	{
		title: "presetsTitle",
		text: "presetsText",
		open: LOGIN,
		threads: [
			[LOGIN, "working"],
			[NOTES, "working"],
		],
		acts: false,
	},
	{
		title: "needsTitle",
		text: "needsText",
		open: NOTES,
		threads: [
			[LOGIN, "needs"],
			[NOTES, "working"],
		],
		acts: true,
	},
	{
		title: "answerTitle",
		text: "answerText",
		open: LOGIN,
		threads: [
			[LOGIN, "needs"],
			[NOTES, "working"],
		],
		acts: true,
	},
	{
		title: "digestTitle",
		text: "digestText",
		open: APP,
		threads: [
			[LOGIN, "idle"],
			[NOTES, "done"],
		],
		acts: false,
	},
	{
		title: "commentTitle",
		text: "commentText",
		open: APP,
		threads: [
			[LOGIN, "idle"],
			[NOTES, "done"],
		],
		acts: true,
	},
	{
		title: "tryTitle",
		text: "tryText",
		open: MAIN,
		threads: [
			[LOGIN, "idle"],
			[NOTES, "idle"],
		],
		acts: true,
	},
] as const satisfies readonly Step[];

/** The comment on the marked words: offered, being written, then in the message field. */
type Comment = { status: "offered" } | { status: "writing" } | { status: "added"; text: string };

export function Tour({
	step,
	onStep,
	onClose,
	onStart,
}: {
	step: number;
	onStep: (step: number) => void;
	onClose: () => void;
	onStart: (starter: { session: string; text: string }) => void;
}) {
	const { t } = useMessages(messages);
	const [days, setDays] = useState<(typeof DAYS)[number]>();
	const [comment, setComment] = useState<Comment>({ status: "offered" });
	const words = useRef<HTMLTextAreaElement>(null);
	const next = useRef<HTMLButtonElement>(null);
	const { title, text, open, threads, acts } = STEPS[step]!;
	const last = step === STEPS.length - 1;

	// What was pressed in the story goes with its step, so the focus moves to the button that is always there.
	function go({ to }: { to: number }) {
		onStep(to);
		next.current!.focus();
		announce(`${t(STEPS[to]!.title)}. ${t(STEPS[to]!.text)}`, next.current!);
	}
	/** Puts the comment in the message field, where Send takes the story on. */
	function addComment() {
		const text = words.current!.value.trim();
		if (text !== "") {
			setComment({ status: "added", text });
			next.current!.focus();
		}
	}
	const goOn = () => go({ to: step + 1 });

	return (
		<SheetFrame onClose={onClose} title={t(title)}>
			<div className={styles.tour} data-continuo-tour={step}>
				<p className={styles.words}>{t(text)}</p>
				<div
					className={styles.window}
					data-paced={title === "threadsTitle" || title === "followTitle" ? "" : undefined}
					data-project={open === MAIN ? undefined : ""}
				>
					<Sidebar
						legend={title === "needsTitle"}
						onOpen={goOn}
						open={open}
						threads={threads}
						told={title === "followTitle" ? NOTES : undefined}
					/>
					<section aria-label={t("chat")} className={styles.chat}>
						<div aria-hidden="true" className={styles.tabs}>
							<span>{open}</span>
							<AddIcon />
						</div>
						{/* The key plays each step's entrance. */}
						<div className={styles.transcript} key={step}>
							{title === "mainTitle" ? (
								<>
									<p>
										{t("hello")} <strong>{APP}</strong>. {t("each")}
									</p>
									<p>{t("orchestrator")}</p>
									<p>{t("tryMain")}</p>
								</>
							) : title === "threadsTitle" ? (
								<>
									<p className={styles.bubble}>{t("request")}</p>
									{[LOGIN, NOTES].map((name) => (
										<p className={styles.event} key={name}>
											<CallSplitIcon />
											<strong>{name}</strong> {t("started")}
										</p>
									))}
									<p>{t("onIt")}</p>
								</>
							) : title === "followTitle" ? (
								<>
									<p className={styles.bubble}>{t("followRequest")}</p>
									<p className={styles.event}>
										<SubdirectoryArrowRightIcon />
										{t("messageTo")} <strong>{NOTES}</strong>
									</p>
									<p>{t("passedOn")}</p>
								</>
							) : title === "presetsTitle" ? (
								<Preset />
							) : title === "needsTitle" ? (
								<>
									<p className={styles.event}>
										<ChatBubbleIcon />
										{t("messageFrom")} <strong>{APP}</strong>
									</p>
									<p>{t("writing")}</p>
								</>
							) : title === "answerTitle" ? (
								<>
									<p className={styles.question}>{t("question")}</p>
									<fieldset aria-label={t("question")} className={styles.options}>
										{DAYS.map((each) => (
											<label className={styles.option} key={each}>
												<input
													checked={days === each}
													name="continuo-tour-days"
													onChange={() => setDays(each)}
													type="radio"
												/>
												<span>{t(each)}</span>
												{each === "long" ? <small>{t("recommended")}</small> : null}
											</label>
										))}
									</fieldset>
									<div className={styles.send}>
										<Button disabled={days === undefined} onClick={goOn}>
											{t("send")}
										</Button>
										<small>{t(days === undefined ? "pick" : "picked")}</small>
									</div>
								</>
							) : title === "digestTitle" ? (
								<>
									<p className={styles.gist}>{t("gist", t(days ?? "long"))}</p>
									<p className={styles.quiet}>{t("context")}</p>
									<details>
										<summary>
											<ChevronRightIcon />
											{t("full")}
										</summary>
										<p>
											{t("details")} {t("passage")}
										</p>
									</details>
								</>
							) : title === "commentTitle" ? (
								<>
									<p>
										{t("details")} <mark className={styles.marked}>{t("passage")}</mark>
									</p>
									{comment.status === "offered" ? (
										<button
											className={styles.offer}
											onClick={() => setComment({ status: "writing" })}
											type="button"
										>
											{t("comment")}
										</button>
									) : comment.status === "writing" ? (
										<form
											className={styles.box}
											onSubmit={(event) => {
												event.preventDefault();
												addComment();
											}}
										>
											<p>{t("passage")}</p>
											<TextArea
												aria-label={t("comment")}
												autoFocus
												defaultValue={t("commentWords")}
												onKeyDown={(event) => {
													if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
														event.preventDefault();
														addComment();
													}
												}}
												ref={words}
												rows={2}
											/>
											<div>
												<Button hierarchy="tertiary" onClick={() => setComment({ status: "offered" })}>
													{t("cancel")}
												</Button>
												<Button type="submit">{t("add")}</Button>
											</div>
										</form>
									) : null}
								</>
							) : (
								<Starters onStart={onStart} />
							)}
						</div>
						<Field
							onSend={
								title === "mainTitle" ||
								title === "threadsTitle" ||
								(title === "commentTitle" && comment.status === "added")
									? goOn
									: undefined
							}
							title={title}
						>
							{title === "mainTitle" ? (
								t("request")
							) : title === "threadsTitle" ? (
								t("followRequest")
							) : title === "answerTitle" && days !== undefined ? (
								<span className={styles.chip}>{t(days)}</span>
							) : title === "commentTitle" && comment.status === "added" ? (
								<span className={styles.chip}>
									“{t("passage").slice(0, 24)}…” {comment.text}
								</span>
							) : null}
						</Field>
					</section>
				</div>
				<div className={styles.foot}>
					<Button hierarchy="tertiary" onClick={step === 0 ? onClose : () => go({ to: step - 1 })}>
						{t(step === 0 ? "skip" : "back")}
					</Button>
					<span aria-label={t("at", step + 1, STEPS.length)} className={styles.dots} role="img">
						{STEPS.map((each, at) => (
							<span data-current={at === step ? "" : undefined} key={each.title} />
						))}
					</span>
					{/* Waits for the press the story asks for. It keeps the focus meanwhile, and Done never waits. */}
					<Button
						disabled={acts && !last}
						focusableWhenDisabled
						hierarchy={acts ? "secondary" : "primary"}
						onClick={last ? onClose : goOn}
						ref={next}
					>
						{t(last ? "done" : "next")}
					</Button>
				</div>
			</div>
		</SheetFrame>
	);
}

/**
 * The sidebar as the real one draws it. Its buttons are only pictures: what counts is the list and its marks. Only a
 * thread that needs the person and isn't open can be opened.
 * `legend`: says what each mark means. `told`: the thread main passes a message to, which lights up.
 */
function Sidebar({
	open,
	threads,
	legend,
	told,
	onOpen,
}: Pick<Step, "open" | "threads"> & { legend: boolean; told: string | undefined; onOpen: () => void }) {
	const { t } = useMessages(messages);
	const all: Step["threads"] = [[MAIN, "idle"], [APP, "idle"], ...threads];
	return (
		<section aria-label={t("sidebar")} className={styles.sidebar}>
			<div aria-hidden="true" className={styles.tools}>
				<div>
					<AddIcon />
					<FolderIcon />
					<DockToRightIcon />
				</div>
				<div className={styles.search}>
					<SearchIcon />
					{t("search")}
				</div>
				<div className={styles.counts}>
					{STATUSES.map((status) => ({ status, count: all.filter((each) => each[1] === status).length }))
						.filter(({ count }) => count > 0)
						.map(({ status, count }) => (
							<span data-status={status} key={status}>
								{count} <Mark status={status} />
							</span>
						))}
				</div>
			</div>
			<ul>
				{all.map(([name, status]) => (
					<li
						data-current={name === open ? "" : undefined}
						data-told={name === told ? "" : undefined}
						data-kind={name === MAIN ? "main" : name === APP ? "project" : "thread"}
						key={name}
					>
						{name === MAIN || name === APP ? <ChevronRightIcon /> : null}
						{status === "needs" && name !== open ? (
							<button className={styles.open} onClick={onOpen} type="button">
								{name}
							</button>
						) : (
							<span>{name}</span>
						)}
						{name === APP && threads.length > 0 ? <small>{threads.length}</small> : null}
						<Mark status={status} />
					</li>
				))}
			</ul>
			{legend ? (
				<ul className={styles.legend}>
					{(["working", "done", "failed", "idle"] as const).map((status) => (
						<li key={status}>
							<Mark status={status} />
							<span aria-hidden="true">{t(status === "done" ? "doneStatus" : status)}</span>
						</li>
					))}
				</ul>
			) : null}
		</section>
	);
}

function Mark({ status }: { status: Status }) {
	const { t } = useMessages(messages);
	return status === "needs" ? (
		<strong>{t("needs")}</strong>
	) : (
		<span aria-label={t(status === "done" ? "doneStatus" : status)} className={styles.mark} role="img">
			{status === "working" ? <WorkingMark working /> : <span className={styles.dot} data-status={status} />}
		</span>
	);
}

/** The preset's models in their order, the first one out. Made-up names: the tour names no company or product. */
function Preset() {
	const { t } = useMessages(messages);
	return (
		<div className={styles.preset}>
			<p>
				<LayersIcon />
				<strong>powerful</strong>
				<small>{t("preset")}</small>
			</p>
			<ol>
				{(
					[
						["Model A", "limit"],
						["Model B", "goesOn"],
						["Model C", "fallback"],
					] as const
				).map(([model, state]) => (
					<li data-state={state} key={model}>
						<span>{model}</span>
						<span aria-hidden="true" className={styles.usage} />
						<small>{t(state)}</small>
					</li>
				))}
			</ol>
		</div>
	);
}

/** The message field with the model under it. Only its Send works, and only where the story asks for it. */
function Field({
	children,
	title,
	onSend,
}: {
	children: ReactNode;
	title: (typeof STEPS)[number]["title"];
	onSend: (() => void) | undefined;
}) {
	const { t } = useMessages(messages);
	const model = title === "presetsTitle" || title === "needsTitle" || title === "answerTitle" ? "Model B" : "Model A";
	return (
		<div className={styles.dock}>
			<div className={styles.field}>
				<div className={onSend && styles.draft} key={title}>
					{children ?? <span className={styles.quiet}>{t("message")}</span>}
				</div>
				<div className={styles.buttons}>
					<AddIcon />
					{/* Lit where the words are about it: it sets how a chat answers. */}
					<span data-hint={title === "digestTitle" ? "" : undefined}>
						<AutoAwesomeIcon />
					</span>
					{onSend === undefined ? (
						<span>
							<ArrowUpwardIcon />
						</span>
					) : (
						<button aria-label={t("send")} data-hint="" key={title} onClick={onSend} type="button">
							<ArrowUpwardIcon />
						</button>
					)}
				</div>
			</div>
			<div className={styles.model}>
				powerful/ <span key={model}>{model}</span>
			</div>
		</div>
	);
}

/** Two messages worth sending first. A press opens the real main with it. */
function Starters({ onStart }: { onStart: (starter: { session: string; text: string }) => void }) {
	const { t } = useMessages(messages);
	const links = useLinks();
	const mains = useHeld(Mains, {}, NOTHING);
	const held = mains.kind === "ready" ? mains.held : undefined;
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	const place = pi.kind === "ready" ? pi.held.data.info.workspace : undefined;
	const { run, pending, error } = useAction(held);

	async function start({ text }: { text: string }) {
		if (held === undefined || place === undefined) {
			return;
		}
		const opened = await run((ctx) => held.plain.open({ place }, ctx));
		if (opened.kind === "done") {
			onStart({ session: opened.value.session, text });
			// From Home, a link without an app would stay in Home.
			links.open({ kind: "workspace", workspace: opened.value.session }, { kind: "app", app: CodingApp });
		}
	}
	return (
		<>
			<p className={styles.question}>{t("tryQuestion")}</p>
			<div className={styles.options}>
				{(
					[
						["tryThreads", "tryThreadsMessage"],
						["tryPresets", "tryPresetsMessage"],
					] as const
				).map(([title, message]) => (
					<button
						className={styles.option}
						disabled={pending || held === undefined || place === undefined}
						key={title}
						onClick={() => void start({ text: t(message) })}
						type="button"
					>
						<span>
							{t(title)}
							<small>{t(message)}</small>
						</span>
						<ChevronRightIcon />
					</button>
				))}
			</div>
			<ErrorLine text={error} />
		</>
	);
}
