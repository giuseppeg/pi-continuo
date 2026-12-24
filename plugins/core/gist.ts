/**
 * What stands for a text in one line: its TL;DR if it has one, as the answer format writes it, else its first line.
 * A code block holds none.
 */
export function gistOf({ text }: { text: string }): string {
	const prose = text.replace(/^ {0,3}(`{3,}|~{3,}).*\n(?:(?! {0,3}\1).*\n)*(?: {0,3}\1.*|.*$(?![\s\S]))/gm, "").trim();
	const said = /^ {0,3}(?:\*\*TL;DR:?[ \t]+(.+?)\*\*[ \t]*$|(?:\*\*)?TL;DR:?(?:\*\*)?:?[ \t]+(.+))/im.exec(prose);
	return said?.[1] ?? said?.[2] ?? (prose || text.trim()).split("\n")[0]!;
}
