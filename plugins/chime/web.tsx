import { defineFacet } from "@earendil-works/pi-roam/v1";
import { pageHold } from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef } from "react";
import { type Session, useSessions } from "../core/contract.web.ts";
import { chimePlugin } from "./plugin.ts";
import { SOUNDS, type Sound, soundOf } from "./sounds.ts";

/** How long a change must last: a failed run a fallback takes over within it makes no sound. */
const SETTLED = 1500;

function Chime() {
	const { ready, sessions } = useSessions();
	const newest = useRef(sessions);
	const heard = useRef<readonly Session[]>(undefined);
	const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
	useEffect(() => {
		newest.current = sessions;
		if (!ready) {
			return;
		}
		// The first look only sets where things stand, so opening a page is silent.
		heard.current ??= sessions;
		// One look per wait, however often a busy chat's row changes meanwhile.
		timer.current ??= setTimeout(() => {
			timer.current = undefined;
			const sound = soundOf({ was: heard.current!, now: newest.current });
			heard.current = newest.current;
			if (sound !== undefined) {
				play({ sound });
			}
		}, SETTLED);
	}, [ready, sessions]);
	useEffect(() => () => clearTimeout(timer.current), []);
	return null;
}

/** Plays a sound in one of the open tabs: the first to take the lock keeps it until the others have looked. */
function play({ sound }: { sound: Sound }): void {
	void navigator.locks.request(chimePlugin.id("play"), { ifAvailable: true }, async (lock) => {
		if (lock === null) {
			return;
		}
		const audio = new AudioContext();
		let start = audio.currentTime;
		for (const { from, to, seconds, volume } of SOUNDS[sound]) {
			const tone = audio.createOscillator();
			const gain = audio.createGain();
			tone.frequency.setValueAtTime(from, start);
			tone.frequency.exponentialRampToValueAtTime(to, start + seconds);
			gain.gain.setValueAtTime(volume, start);
			gain.gain.setTargetAtTime(0, start, seconds / 6);
			tone.connect(gain).connect(audio.destination);
			tone.start(start);
			tone.stop(start + seconds);
			start += seconds;
		}
		await new Promise((done) => setTimeout(done, 1000));
		await audio.close();
	});
}

export default defineFacet((_host, self) => {
	pageHold(self, Chime);
});
