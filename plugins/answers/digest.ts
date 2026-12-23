// What an answer in the reply template says first: its TL;DR and its context line.

import { MarkdownBlocks, parse } from "@earendil-works/elanor-markdown/core";

/** A line that starts one of the two parts, as models write it: `TL;DR x`, `**TL;DR:** x`, `Context: x`. */
export const LABEL = /^ {0,3}(?:\*\*)?(Context|TL;DR):?(?:\*\*)?:?[ \t]+/i;

export type Digest = { gist: string; context: string | undefined };

/** The first TL;DR and context of an answer, `undefined` without a TL;DR. A code block or a list holds none. */
export function digestOf({ text }: { text: string }): Digest | undefined {
	const parts = new Map<string, string>();
	const { settled, open } = new MarkdownBlocks().update(text);
	for (const { source } of [...settled, ...open]) {
		if (!LABEL.test(source) || parse(source)[0]?.type !== "paragraph") {
			continue;
		}
		// Written without an empty line between them, both are one paragraph.
		for (const part of source.split(/\n(?= {0,3}(?:\*\*)?(?:Context|TL;DR)\b)/i)) {
			const [start, name] = LABEL.exec(part) ?? [];
			if (start !== undefined && name !== undefined && !parts.has(name.toLowerCase())) {
				parts.set(name.toLowerCase(), part.slice(start.length).trim());
			}
		}
	}
	const gist = parts.get("tl;dr");
	return gist ? { gist, context: parts.get("context") } : undefined;
}
