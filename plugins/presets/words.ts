import type { Presets } from "./contract.ts";

/** What a chat that starts threads is told: the choices, and who picks. It changes only with the presets. */
export function wordsOf({ settings, preset: name }: { settings: Presets; preset: string }): string {
	const effort =
		settings.effort === "auto"
			? 'New thread `effort` is Auto: choose a level for every `new` call. Do not pass "default".'
			: `For each new thread, pass \`effort: "default"\` to use ${settings.effort === "default" ? "the preset's or model's own effort" : `the configured ${settings.effort} level`}, unless the user asks for another level.`;
	const own = settings.presets.find((preset) => preset.name === name);
	if (own === undefined) {
		return effort;
	}
	const choices = own.threads.map(([head], at) => `${head!.model}${at === 0 ? " (default)" : ""}`).join(", ");
	const others = settings.presets
		.filter((preset) => preset !== own)
		.map(({ name, description }) => (description === "" ? name : `${name} (${description})`));
	const lines = [
		own.threads.length < 2
			? "`model` for a new thread: leave it out."
			: settings.model === "auto"
				? `\`model\` for a new thread: ${choices}. Pick by how hard the task is, not its topic. Unsure: leave it out.`
				: `\`model\` for a new thread: leave it out unless the user names one: ${choices}.`,
		...(others.length === 0 ? [] : [`Other presets for \`model\`, only when the user asks: ${others.join(", ")}.`]),
		effort,
	];
	return lines.join("\n");
}
