/** What stands for a text in one line: its TL;DR if it has one, as the answer format writes it, else its first line. */
export function gistOf({ text }: { text: string }): string {
	return /^ {0,3}(?:\*\*)?TL;DR:?(?:\*\*)?:?[ \t]+(.+)/im.exec(text)?.[1] ?? text.trim().split("\n")[0]!;
}
