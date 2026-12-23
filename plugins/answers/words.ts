import type { Format } from "./contract.ts";

const MEANING: Record<Format, string> = {
	auto: "reports of work you did follow the reply template; answers to questions and chat are plain and short",
	standard: "always plain and short, without the reply template",
	digest: "always the reply template",
};

/** continuo's reply template. The page draws its parts (`digest.ts`), so each question must read without the details. */
const TEMPLATE = `The reply template, for anything longer than a one-line answer. Braces mark what to write there: write it, never the braces.

\`\`\`
{details: short and simple, laid out to facilitate reading. list items should be just a few words not paragraphs-long.}

Context: {one short paragraph}

TL;DR {the answer in one or two lines}

{
  ---

  optional question or list of questions (few words, each understandable without the details: name what it decides, never "see above" or a step number), each with its options in the app's question list format if it has one
}
\`\`\``;

/** What a chat is told of its answer format. */
export function wordsOf({ format }: { format: Format }): string {
	const words = `Answer format for this chat: ${format}, ${MEANING[format]}.`;
	return format === "standard" ? words : `${words}\n\n${TEMPLATE}`;
}
