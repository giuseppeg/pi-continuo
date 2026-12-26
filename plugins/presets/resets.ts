// The resets of their Codex limits that OpenAI now and then gives people to use when they like. When a chat reaches the
// limit it asks whether to use one. The pages are the ones Codex's own tools use and are undocumented: what can't be read
// offers nothing.

import { createHash } from "node:crypto";
import { type Ctx, epochNow, invalid, type PiRoamPrincipal, type SessionId } from "@earendil-works/pi-roam/v1";
import type { ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import type { ResetOffer } from "./contract.ts";
import { codexHeaders, usedUpUntil } from "./failures.ts";
import { presetsPlugin } from "./plugin.ts";
import { agentOf, home, keyOf, limitsOf, subscriptionOf, type Tools, unlessArchived } from "./routing.ts";
import { RoutedStore } from "./store.ts";

type Root = Ctx<PiRoamPrincipal>;

const PAGE = "https://chatgpt.com/backend-api/wham/rate-limit-reset-credits";

/**
 * The saved reset to ask about after `choice` reached its limit, the one that expires first. None when a window isn't
 * used up. One chat asks for all on the same login until the limit refills, but a `stopped` one always asks, as it goes
 * on only by its own answer.
 */
export async function offerOf(
	{ session, choice, stopped, tools }: { session: SessionId; choice: ModelChoice; stopped: boolean; tools: Tools },
	root: Root,
): Promise<ResetOffer | null> {
	try {
		const subscription = await subscriptionOf({ session, choice, tools }, root);
		const now = epochNow();
		if (
			subscription?.providerType !== "openai-codex" ||
			(!stopped && (tools.offered.get(choice.provider) ?? 0) > now)
		) {
			return null;
		}
		// Set before anything is awaited: chats that work side by side reach the limit together.
		tools.offered.set(choice.provider, now + 60_000);
		const limits = await limitsOf({ session, choice, tools, within: 60_000 }, root);
		const refillsAt =
			limits === null || limits.failed
				? undefined
				: usedUpUntil({ windows: limits.windows, model: choice.model, now });
		if (refillsAt === undefined) {
			return null;
		}
		const response = await fetch(PAGE, { headers: codexHeaders(subscription), signal: AbortSignal.timeout(5_000) });
		if (!response.ok) {
			return null;
		}
		const { credits } = (await response.json()) as {
			credits: { id: string; reset_type: string; status: string; expires_at: string | null }[];
		};
		const [first] = credits
			.filter(({ reset_type, status }) => reset_type === "codex_rate_limits" && status === "available")
			.map(({ id, expires_at }) => ({ credit: id, expiresAt: expires_at === null ? null : Date.parse(expires_at) }))
			.filter(({ expiresAt }) => expiresAt === null || expiresAt > now)
			.sort((a, b) => (a.expiresAt ?? Infinity) - (b.expiresAt ?? Infinity));
		if (first === undefined) {
			return null;
		}
		tools.offered.set(choice.provider, refillsAt);
		return { ...first, refillsAt };
	} catch {
		// The chat goes on as it would without a reset.
		return null;
	}
}

/**
 * The person said yes: uses the reset, unless the limit refilled meanwhile, and brings back the chats that left this
 * login. Safe to ask again after any failure.
 */
export async function applyReset(
	{
		session,
		request,
		model: choice,
		credit,
		stopped,
		tools,
	}: { session: SessionId; request: string; model: ModelChoice; credit: string; stopped: boolean; tools: Tools },
	root: Root,
): Promise<void> {
	const subscription = await subscriptionOf({ session, choice, tools }, root);
	const limits = await limitsOf({ session, choice, tools, within: 0 }, root);
	if (subscription?.providerType !== "openai-codex" || limits === null || limits.failed) {
		throw invalid(
			"args",
			"continuo: Codex doesn't say how much is used right now, so the reset wasn't used. Try again.",
		);
	}
	if (usedUpUntil({ windows: limits.windows, model: choice.model, now: epochNow() }) !== undefined) {
		// The same key for the same reset, whoever asks and however often: Codex uses it once.
		const key = createHash("sha256").update(credit).digest("hex");
		const redeem = `${key.slice(0, 8)}-${key.slice(8, 12)}-5${key.slice(13, 16)}-a${key.slice(17, 20)}-${key.slice(20, 32)}`;
		const response = await fetch(`${PAGE}/consume`, {
			method: "POST",
			headers: { ...codexHeaders(subscription), "content-type": "application/json" },
			body: JSON.stringify({ redeem_request_id: redeem, credit_id: credit }),
			signal: AbortSignal.timeout(25_000),
		});
		const code = response.ok ? ((await response.json()) as { code: string }).code : `${response.status}`;
		if (code !== "reset" && code !== "already_redeemed") {
			throw invalid(
				"args",
				`continuo: Codex didn't apply the reset (${code}). Trying again never uses a second one.`,
			);
		}
	}
	for (const key of tools.out.keys()) {
		if (key.startsWith(`${choice.provider}/`)) {
			tools.out.delete(key);
		}
	}
	tools.limits.delete(choice.provider);
	tools.offered.delete(choice.provider);
	const store = await root.get(RoutedStore, {});
	// A person who picked another model meanwhile went on by themselves.
	const row = await store.of({ session }, root);
	const current = (await agentOf({ session }, root)).agent.model?.value ?? null;
	const waits = stopped && row !== null && current !== null && keyOf(current) === keyOf(row.model);
	for (const preset of (await tools.presets(root)).presets) {
		for (const row of await store.on({ preset: preset.name }, root)) {
			if (row.movedAt > 0) {
				await unlessArchived(() => home({ session: row.session, tools, to: choice.provider }, root));
			}
		}
	}
	if (waits) {
		await (await root.get(SessionControl, { session })).send(
			{
				text: `The limit of ${choice.model} was reset. Go on where you stopped.`,
				author: { kind: "plugin", plugin: presetsPlugin.name, name: "Presets" },
				requestId: `saved-reset:${request}`,
				whenBusy: "followUp",
			},
			root,
		);
	}
}
