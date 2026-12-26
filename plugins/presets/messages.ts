import { formatTime } from "@earendil-works/pi-roam/v1";
import { presetsPlugin } from "./plugin.ts";

function day(at: number): string {
	return formatTime(at, {
		weekday: "short",
		day: "numeric",
		month: "short",
		hour: "2-digit",
		minute: "2-digit",
		hourCycle: "h23",
	});
}

/** The texts people read. */
export const messages = presetsPlugin.messages({
	en: {
		title: "continuo presets",
		tickRead: "See the presets",
		tickUse: "Run on a preset",
		tickEdit: "Change the presets",
		main: "Main uses",
		none: "No preset",
		threadModel: "Model of new threads",
		threadEffort: "Effort of new threads",
		auto: "Auto: main picks by the task",
		first: "The preset's first choice",
		own: "The model's own",
		effortNote: "Auto lets the caller choose each time. Default uses the preset or model's effort.",
		newPreset: "New preset",
		name: "Name",
		nameNote: "Lowercase letters, digits and dashes.",
		description: "When to use it, for the model that starts threads",
		mainModels: "Main's models, the first one used, the rest as fallbacks",
		threadChoice: (at: number) => (at === 1 ? "Threads, the default choice" : `Threads, choice ${at}`),
		addModel: "Add a model",
		addFallback: "Add a fallback",
		addChoice: "Add a choice for threads",
		remove: "Remove",
		paid: "Move to models billed per token without asking",
		save: "Save",
		cancel: "Cancel",
		edit: "Edit",
		sameAsMain: "Threads use main's models until you add a choice.",
		switchOnce: "Switch once",
		always: (preset: string) => `Always for ${preset}`,
		useReset: "Use the free reset",
		resetAsk: (model: string, refillsAt: number) =>
			`${model} reached its limit, which refills ${day(refillsAt)}. Use your free Codex reset now?`,
		resetExpires: (at: number) => `The reset expires ${day(at)}.`,
		resetStay: "Decline to stay on the fallback and keep the reset.",
		resetPaid: (model: string) => `Or go on with ${model}, billed per token.`,
		missing: (preset: string, models: string) => `${preset} points at a missing sign-in: ${models}`,
		missingFix: "Edit the preset in continuo presets and pick these models again from a sign-in you have.",
		noChat: "This chat can't be reached right now. Try again in a moment.",
	},
});
