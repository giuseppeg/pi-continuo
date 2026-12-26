// An entry of a chat as text: for a summary, and for what memory_read opens.

import type { EntryRecord, Message } from "@earendil-works/pi-roam/v1/worker";

/** An entry as text, its number first, each part cut past `max`, a tool call's arguments past `maxCall`. */
export function entryText(entry: EntryRecord, max: number, maxCall = max): string {
	function cut(text: string, max: number) {
		return text.length > max ? `${text.slice(0, max)}…(cut)` : text;
	}
	function partText(message: Message): string {
		if (typeof message.content === "string") {
			return cut(message.content, max);
		}
		return message.content
			.map((part) =>
				part.type === "text"
					? cut(part.text, max)
					: part.type === "toolCall"
						? `call ${part.name} ${cut(JSON.stringify(part.arguments), maxCall)}`
						: `(${part.type})`,
			)
			.join("\n");
	}
	return (entry.model ?? [])
		.filter(({ role }) => role !== "system")
		.map((message) => `[${entry.id}] ${message.role}: ${partText(message)}`)
		.join("\n");
}
