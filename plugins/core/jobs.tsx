// The commands in the background of every chat, as in continuo: while any run, the row under a message field counts them
// with a blinking dot. The count opens their list, where a press on one shows its output live and a button stops it.
// In its chat, a background command gets a line when it launches or moves, and another that opens to its result.

import { IconButton } from "@earendil-works/elanor-react";
import {
	ChevronRightIcon,
	ErrorLine,
	Popover,
	StopCircleIcon,
	TerminalIcon,
	useAction,
	useHeld,
	useMessages,
	usePopup,
} from "@earendil-works/pi-roam/v1/web";
import type { EntryRendererProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect, useRef, useState } from "react";
import { Job, type JobRow, Jobs } from "./contract.ts";
import { EventLine } from "./event-line.tsx";
import styles from "./jobs.module.css";
import { messages } from "./messages.ts";
import type { Ended, Launched } from "./own.ts";

const JOBS = ["jobs"] as const;
const OUTPUT = ["output"] as const;
const NO_READ = [] as const;

/** The count, gone while nothing runs. It stays while its list is open, as that may show how a command ended. */
export function JobsCount() {
	const { t } = useMessages(messages);
	const hold = useHeld(Jobs, {}, JOBS);
	const popup = usePopup();
	// It takes the focus itself, so no row looks chosen as it opens.
	const popupElement = useRef<HTMLDivElement>(null);
	const jobs = hold.kind === "ready" ? hold.held.data.jobs : [];
	if (jobs.length === 0 && !popup.open) {
		return null;
	}
	return (
		<Popover.Root popup={popup}>
			<Popover.Trigger className={styles.count} data-continuo-jobs="" render={<button type="button" />}>
				{jobs.length > 0 && <span aria-hidden className={styles.dot} />}
				{t("jobs", jobs.length)}
			</Popover.Trigger>
			<Popover.Portal>
				<Popover.Positioner align="center" side="top">
					{/* The message field keeps the focus on a press in its row, which would keep text here from being selected. */}
					<Popover.Popup
						className={styles.popup}
						data-continuo-jobs-list=""
						initialFocus={popupElement}
						onMouseDown={(event) => event.stopPropagation()}
						ref={popupElement}
					>
						<Popover.Title className={styles.title}>{t("jobsTitle")}</Popover.Title>
						<JobsList jobs={jobs} />
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

/** The list. All start closed, and the open one stays after its end, until another is opened. */
function JobsList({ jobs }: { jobs: readonly JobRow[] }) {
	const [open, setOpen] = useState<JobRow>();
	const isOpen = (job: JobRow) => job.session === open?.session && job.id === open.id;
	const shown = open === undefined || jobs.some(isOpen) ? jobs : [...jobs, open];
	return (
		<ul className={styles.list}>
			{shown.map((job) => (
				<JobItem
					isOpen={isOpen(job)}
					isRunning={jobs.includes(job)}
					job={job}
					key={`${job.session} ${job.id}`}
					onToggle={() => setOpen(isOpen(job) ? undefined : job)}
				/>
			))}
		</ul>
	);
}

function JobItem({
	job,
	isOpen,
	isRunning,
	onToggle,
}: {
	job: JobRow;
	isOpen: boolean;
	isRunning: boolean;
	onToggle: () => void;
}) {
	const { t } = useMessages(messages);
	const { session, id, command, description, role, name, place, started } = job;
	const hold = useHeld(Job, isRunning ? { session, id } : undefined, NO_READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const stop = held?.can.stop;
	const action = useAction(held);
	return (
		<li className={styles.job} data-continuo-job={id}>
			<div className={styles.head}>
				<button aria-expanded={isOpen} className={styles.open} onClick={onToggle} type="button">
					{/* The name alone: its color says which project. */}
					<span className={styles.chat}>
						<span className={styles.name} data-continuo-project={place}>
							{role === "thread" ? `⎇ ${name}` : name === "main" ? t("main") : name}
						</span>
						<span>#{id}</span>
						{isRunning && <Elapsed from={started} />}
					</span>
					{description !== "" && <span className={styles.description}>{description}</span>}
					<span className={styles.command}>
						<TerminalIcon aria-hidden />
						<code title={command}>{command}</code>
						<ChevronRightIcon aria-hidden />
					</span>
				</button>
				{stop !== undefined && (
					<IconButton
						aria-label={t("stopJob", id)}
						data-continuo-job-stop=""
						density="compact"
						disabled={action.pending}
						hierarchy="tertiary"
						onClick={() => void action.run((ctx) => stop.abort({}, ctx))}
						title={t("stopJob", id)}
					>
						<StopCircleIcon />
					</IconButton>
				)}
			</div>
			<ErrorLine text={action.error} />
			{isOpen && (
				<div className={styles.below}>
					<Output id={id} session={session} />
				</div>
			)}
		</li>
	);
}

/** What a command printed, its newest lines in view until the person scrolls up, and how it ended. */
function Output({ session, id }: Pick<JobRow, "session" | "id">) {
	const { t } = useMessages(messages);
	const hold = useHeld(Job, { session, id }, OUTPUT);
	if (hold.kind === "loading") {
		return null;
	}
	const output = hold.kind === "ready" ? hold.held.data.output : null;
	if (output === null) {
		return <p className={styles.note}>{t("jobGone")}</p>;
	}
	const text = plain(output.text);
	return (
		<>
			{text !== "" && (
				<div className={styles.output} data-continuo-job-output="">
					<pre>
						{output.dropped > 0 && `${t("jobDropped", output.dropped)}\n`}
						{text}
					</pre>
				</div>
			)}
			{(output.end !== "" || text === "") && <p className={styles.note}>{output.end || t("jobSilent")}</p>}
		</>
	);
}

/** The start of a job in its chat, beside Pi Roam's ordinary bash activity. */
export function LaunchedCommand({ entry }: EntryRendererProps<Launched>) {
	const { t } = useMessages(messages);
	const { id, command, description, moved } = entry.data;
	return (
		<EventLine
			head={
				<>
					<span>{moved ? t("jobMoved", id) : t("jobLaunched", id)}</span>
					<span className={styles.what}>{description || <code>{command}</code>}</span>
				</>
			}
			icon={TerminalIcon}
		>
			<div className={styles.ended} data-continuo-launched={id}>
				<div className={styles.output}>
					<pre>$ {command}</pre>
				</div>
			</div>
		</EventLine>
	);
}

/** The end of a command in its chat: one line that says what ran and whether it worked, open to its output. */
export function EndedCommand({ entry }: EntryRendererProps<Ended>) {
	const { t } = useMessages(messages);
	const { id, command, description, end, output, full, next } = entry.data;
	const code = /^Command exited with code (\d+)$/.exec(end)?.[1];
	const text = plain(output);
	return (
		<EventLine
			head={
				<>
					<span className={styles.what}>{description || <code>{command}</code>}</span>
					<span className={code === "0" ? undefined : styles.failed}>
						{code === undefined ? t("notFinished") : t("exited", code)}
					</span>
				</>
			}
			icon={TerminalIcon}
		>
			<div className={styles.ended} data-continuo-ended={id}>
				<div className={styles.output}>
					<pre>
						<b>$ {command}</b>
						{text !== "" && `\n${text}`}
					</pre>
				</div>
				{code === undefined && <p className={styles.note}>{end}</p>}
				{full !== "" && <p className={styles.note}>{full}</p>}
				{next !== "" && <p className={styles.note}>{t("commandNext", next)}</p>}
			</div>
		</EventLine>
	);
}

function Elapsed({ from }: { from: number }) {
	const { t } = useMessages(messages);
	const [now, setNow] = useState(Date.now);
	useEffect(() => {
		const timer = setInterval(() => setNow(Date.now()), 1000);
		return () => clearInterval(timer);
	}, []);
	return <span className={styles.elapsed}>{t("elapsed", Math.max(0, Math.floor((now - from) / 1000)))}</span>;
}

/** Output as a terminal would leave it, without colors: a carriage return starts its line over, control codes go. */
function plain(text: string): string {
	return text
		.split("\n")
		.map((line) => line.replace(/\r+$/, "").replace(/^.*\r/, ""))
		.join("\n")
		.replace(
			// biome-ignore lint/suspicious/noControlCharactersInRegex: they are what goes.
			/\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b[\s\S]?|[\x00-\x08\x0b-\x1f\x7f-\x9f]/g,
			"",
		)
		.trimEnd();
}
