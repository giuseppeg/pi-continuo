// Questions a chat writes in its reply: each a paragraph and a list whose items start with a mark, `( )` to pick one,
// `[ ]` to pick several, `(?)` and `[?]` for what it recommends. The worker and the page read them the same way.

import { obj, participant, str } from "@earendil-works/pi-roam/v1";
import { corePlugin } from "./plugin.ts";

export type Question = {
	/** The paragraph before the list. */
	text: string;
	many: boolean;
	options: { label: string; recommended: boolean }[];
};

/** Three months: a question waits as long as Pi Roam lets it. */
const LASTS = 90 * 86_400_000;

/**
 * A reply with open questions, as Pi Roam's own request: so it is in the Inbox, marks its chat, keeps a thread's work
 * open, and Pi Roam says who may answer. The answer itself is a message to the chat, which closes the request.
 */
export const Questions = corePlugin.request("questions", {
	version: 1,
	input: obj({ reply: str() }),
	answeredBy: { atLeast: participant },
	raisedBy: "agents",
	workerRaise: true,
	notice: false,
	lasts: LASTS,
	title: "Questions",
	describe: ({ reply }) =>
		questionsOf({ text: reply })
			.map(({ text }) => text)
			.join("\n"),
});

const OPTION = /^\s*(?:[-*+]|\d+[.)]) +(?:\(([ ?x])\)|\[([ ?x])\]) (.+)$/i;
const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/**
 * The questions of a reply. A code block holds none, so marks can be shown there, and neither does a list with an `x`:
 * a checklist, or an answer said back.
 */
export function questionsOf({ text }: { text: string }): Question[] {
	const questions: Question[] = [];
	const ticked = new Set<Question>();
	let paragraph: string[] = [];
	let list: Question | undefined;
	let fence = "";
	let blank = false;
	for (const line of text.split("\n")) {
		const marker = FENCE.exec(line)?.[1];
		if (fence !== "" || marker !== undefined) {
			if (fence === "") {
				fence = marker!;
			} else if (marker?.startsWith(fence)) {
				fence = "";
			}
			paragraph = [];
			list = undefined;
			continue;
		}
		if (line.trim() === "") {
			blank = true;
			continue;
		}
		const option = OPTION.exec(line);
		if (option === null && list !== undefined && /^\s/.test(line)) {
			// More of the option above.
			list.options.at(-1)!.label += `\n${line.trim()}`;
		} else if (option === null) {
			paragraph = blank || list !== undefined ? [line] : [...paragraph, line];
			list = undefined;
		} else {
			const [, one, several] = option;
			const words = option[3]!.trim();
			// Models also write the recommended mark beside the empty one, or after the option.
			const label = words.replace(/^(?:\(\?\)|\[\?\]) | (?:\(\?\)|\[\?\])$/, "").trim();
			const many = several !== undefined;
			if (list === undefined || list.many !== many) {
				list = { text: paragraph.join("\n"), many, options: [] };
				questions.push(list);
				paragraph = [];
			}
			list.options.push({ label, recommended: (one ?? several) === "?" || label !== words });
			if (/x/i.test(one ?? several!)) {
				ticked.add(list);
			}
		}
		blank = false;
	}
	return questions.filter((question) => !ticked.has(question));
}

/** The options picked, by the question's place in the reply. */
export type Picks = Readonly<Record<string, readonly number[]>>;

/** What a pick sends: each question answered, with only the options picked. */
export function answerText({ questions, picks }: { questions: readonly Question[]; picks: Picks }): string {
	return questions
		.flatMap(({ text, many, options }, at) => {
			const picked = options.filter((_, index) => picks[at]?.includes(index));
			const lines = picked.map(({ label }) => `- ${many ? "[x]" : "(x)"} ${label.replaceAll("\n", "\n  ")}`);
			return lines.length === 0 ? [] : [`${text}\n\n${lines.join("\n")}`.trim()];
		})
		.join("\n\n");
}
