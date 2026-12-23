// What the search box finds: the texts with what was typed in them, or, when none has it, those one typo away.

/** Whether a text is found, among all that could be. */
export function matcherOf({ query, texts }: { query: string; texts: readonly string[] }): (text: string) => boolean {
	const words = query.trim().toLowerCase();
	const has = (text: string) => text.toLowerCase().includes(words);
	if (texts.some(has)) {
		return has;
	}
	const typed = wordsOf(words);
	return (text) =>
		typed.length > 0 &&
		typed.every((word) => wordsOf(text).some((each) => each.includes(word) || isTypoOf({ word, text: each })));
}

function wordsOf(text: string): string[] {
	return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

/**
 * Whether `text` starts with `word` but for one typo, never in its first letter: "sde" and "sdie" for "sidebar", and
 * from four letters on also one too many or a wrong one, "siide" and "sude". A shorter word would find too much.
 */
function isTypoOf({ word, text }: { word: string; text: string }): boolean {
	const at = [...word].findIndex((_, index) => word[index] !== text[index]);
	if (word.length < 3 || at < 1) {
		return false;
	}
	const rest = text.slice(at);
	const missing = rest.slice(1).startsWith(word.slice(at));
	const swapped = rest.startsWith(`${word[at + 1]}${word[at]}${word.slice(at + 2)}`);
	const extra = rest.startsWith(word.slice(at + 1));
	const wrong = rest.slice(1).startsWith(word.slice(at + 1));
	return missing || swapped || (word.length > 3 && (extra || wrong));
}
