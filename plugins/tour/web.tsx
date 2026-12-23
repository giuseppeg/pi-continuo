// The tour's place on the page: it opens by itself once for a newcomer, and from the command menu for everyone.

import { Composer } from "@earendil-works/elanor-react";
import { bool, defineFacet, PI_WORKSPACE, Translations } from "@earendil-works/pi-roam/v1";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { ROOT_MAIN } from "@earendil-works/pi-roam/v1/sessions";
import {
	AutoAwesomeIcon,
	type Command,
	command,
	pageHold,
	useCommand,
	useHeld,
	useMe,
	usePageSlot,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import { type ComposerButtonProps, composerPart } from "@earendil-works/pi-roam/v1/web/transcript";
import { useEffect } from "react";
import { Chats } from "../core/contract.ts";
import { messages } from "./messages.ts";
import { tourPlugin } from "./plugin.ts";
import { Tour } from "./tour.tsx";

const CHATS = ["chats"] as const;
const INFO = ["info"] as const;
const PROVIDERS = ["providers"] as const;

const OPEN: Command = { id: tourPlugin.id("open"), title: messages.message("tour"), icon: AutoAwesomeIcon };

/** The step that shows, `null` while the tour is closed. */
const Step = tourPlugin.pageSlot<number | null>("step", { initial: null });

/** Whether it was closed once on this device. */
const Seen = tourPlugin.pageSlot("seen", { initial: false, stored: { version: 1, schema: bool() } });

/** The message picked at the tour's end, until main's field has it. */
const Starter = tourPlugin.pageSlot<{ session: string; text: string } | null>("starter", { initial: null });

export function TourHold() {
	const [step, setStep] = usePageSlot(Step);
	const [seen, setSeen] = usePageSlot(Seen);
	const [, setStarter] = usePageSlot(Starter);
	// What this device remembers is known once the person is.
	const known = useMe() !== undefined;
	const chats = useHeld(Chats, {}, CHATS);
	// Someone with threads knows them, whatever this device remembers.
	const newcomer =
		known && !seen && chats.kind === "ready" && !chats.held.data.chats.some(({ role }) => role === "thread");
	// Pi Roam's own setup comes first: without a model there is no main to try at the end.
	const pi = useWorkspace(PI_WORKSPACE, INFO);
	const place = pi.kind === "ready" ? pi.held.data.info.workspace : undefined;
	const models = useHeld(
		SessionModels,
		newcomer && place !== undefined ? { workspace: place, agents: "new" } : undefined,
		PROVIDERS,
	);
	const ready = models.kind === "ready" && models.held.data.providers.length > 0;
	const shown = step ?? (newcomer && ready ? 0 : null);
	useCommand(OPEN, () => setStep(0));

	function close() {
		setStep(null);
		setSeen(true);
	}
	return shown === null ? null : (
		<Tour
			onClose={close}
			onStart={(starter) => {
				setStarter(starter);
				close();
			}}
			onStep={setStep}
			step={shown}
		/>
	);
}

/** Draws nothing: puts the picked message in main's field, unless the person has words of their own there. */
export function StarterPart({ where: { session, conversation }, insert, focus }: ComposerButtonProps) {
	const [starter, setStarter] = usePageSlot(Starter);
	const { empty } = Composer.useStatus();
	const text = conversation === ROOT_MAIN && starter?.session === session ? starter?.text : undefined;
	useEffect(() => {
		if (text === undefined) {
			return;
		}
		setStarter(null);
		if (empty) {
			insert(text);
		}
		focus();
	}, [text, empty, insert, focus, setStarter]);
	return null;
}

export default defineFacet((_host, self) => {
	command(self, OPEN);
	pageHold(self, TourHold);
	composerPart(self, { slot: "below", part: tourPlugin.id("starter"), component: StarterPart });
	self.contribute(Translations, messages.translations);
});
