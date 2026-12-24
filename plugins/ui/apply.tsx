// Apply beside "1 plugin changed" in the title bar. Pi Roam's own notice only links to the Plugins page, and still does.

import { Button } from "@earendil-works/elanor-react";
import { ControlPlugins } from "@earendil-works/pi-roam/v1/control";
import { useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import type { TitleBarViewProps } from "@earendil-works/pi-roam/v1/web/chrome";
import styles from "./apply.module.css";
import { messages } from "./messages.ts";

const READ = ["toApply"] as const;

/** Pi Roam's title bar. The notice is there only for an owner, the one who may apply; a phone has no room for more. */
export function TitleBar({ BuiltIn, ...bar }: TitleBarViewProps) {
	const plugins =
		bar.plugins === null || bar.form === "phone" ? (
			bar.plugins
		) : (
			<>
				{bar.plugins}
				<Apply />
			</>
		);
	return <BuiltIn {...bar} BuiltIn={BuiltIn} plugins={plugins} />;
}

/** Shown while there is something to apply. A plugin that then fails to load, the notice says itself. */
function Apply() {
	const { t } = useMessages(messages);
	const hold = useHeld(ControlPlugins, {}, READ);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const { run, pending, error } = useAction(held);
	if (held === undefined || held.data.toApply === 0) {
		return null;
	}
	return (
		<Button
			className={styles.apply}
			data-continuo-apply=""
			density="compact"
			disabled={pending}
			hierarchy="secondary"
			onClick={() => run((ctx) => held.plain.apply({}, ctx))}
			semantic={error === undefined ? "neutral" : "negative"}
			title={error}
		>
			{pending ? t("applying") : t(error === undefined ? "apply" : "applyFailed")}
		</Button>
	);
}
