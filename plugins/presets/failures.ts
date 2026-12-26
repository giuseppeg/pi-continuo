// Which failures move a chat to its next model, and until when a model is out. The rules and words are continuo's.

import type { Window } from "./contract.ts";

/** A used-up subscription, as the ChatGPT and Claude subscriptions say it. */
const LIMIT = /usage.?limit|usage_limit|your account.s rate limit/i;
/** A provider that is down, overloaded or can't be reached. */
const OUTAGE =
	/overloaded|\b529\b|\b503\b|service.?unavailable|fetch failed|connection error|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|EHOSTUNREACH|ENETUNREACH|socket hang up|other side closed/i;
/** An API key's spend cap reads like a limit, but is billing: it never moves a chat. */
const BILLING = /\bAPI usage limits?\b/i;

export function failureOf({ error }: { error: string }): "limit" | "outage" | undefined {
	if (BILLING.test(error)) {
		return undefined;
	}
	return LIMIT.test(error) ? "limit" : OUTAGE.test(error) ? "outage" : undefined;
}

const WAIT = 15 * 60_000;

/** The wait an error names, like "Try again in ~158 min.", else 15 minutes. */
export function waitOf({ error }: { error: string }): number {
	const named = /try again in ~?(\d+)\s*(min|h|s)/i.exec(error);
	const unit = { s: 1000, min: 60_000, h: 3_600_000 }[named?.[2]?.toLowerCase() ?? "min"]!;
	return named === null ? WAIT : Number(named[1]) * unit;
}

/**
 * A subscription's windows, from the page the provider's own tools read. Neither page is documented: what doesn't read as
 * expected throws, and the caller goes by the error's words.
 */
export async function windowsOf({
	providerType,
	token,
	signal,
}: {
	providerType: "anthropic" | "openai-codex";
	token: string;
	signal: AbortSignal;
}): Promise<Window[]> {
	if (providerType === "anthropic") {
		const headers = { authorization: `Bearer ${token}`, "anthropic-beta": "oauth-2025-04-20" };
		const response = await fetch("https://api.anthropic.com/api/oauth/usage", { headers, signal });
		if (!response.ok) {
			throw new Error(`Claude's usage page said ${response.status}`);
		}
		const { limits } = (await response.json()) as {
			limits: {
				kind: string;
				percent: number;
				resets_at?: string | null;
				scope?: { model?: { display_name?: string } } | null;
			}[];
		};
		return limits.flatMap(({ kind, percent, resets_at, scope }) => {
			const resetsAt = resets_at === undefined || resets_at === null ? null : Date.parse(resets_at);
			const named = scope?.model?.display_name;
			// A window of some models that doesn't name them says nothing we can use.
			if (scope && named === undefined) {
				return [];
			}
			const name =
				kind === "session" ? "5h" : kind === "weekly_all" ? "Week" : named === undefined ? kind : `${named} week`;
			return [{ name, used: percent, resetsAt, ...(named === undefined ? {} : { scope: named }) }];
		});
	}
	const response = await fetch("https://chatgpt.com/backend-api/wham/usage", {
		headers: codexHeaders({ token }),
		signal,
	});
	if (!response.ok) {
		throw new Error(`ChatGPT's usage page said ${response.status}`);
	}
	type Page = { used_percent: number; limit_window_seconds: number; reset_at?: number | null } | null;
	const { rate_limit } = (await response.json()) as {
		rate_limit: { primary_window: Page; secondary_window: Page } | null;
	};
	return [rate_limit?.primary_window, rate_limit?.secondary_window].flatMap((window) =>
		window
			? [
					{
						name:
							window.limit_window_seconds === 604_800
								? "Week"
								: `${Math.round(window.limit_window_seconds / 3600)}h`,
						used: window.used_percent,
						resetsAt: window.reset_at ? window.reset_at * 1000 : null,
					},
				]
			: [],
	);
}

/** What ChatGPT's pages want. For a Codex OAuth token, not the OpenAI Responses API's separate Sign in with ChatGPT flow. */
export function codexHeaders({ token }: { token: string }) {
	const claims = JSON.parse(Buffer.from(token.split(".")[1] ?? "", "base64url").toString("utf8")) as {
		"https://api.openai.com/auth"?: { chatgpt_account_id?: string };
	};
	const account = claims["https://api.openai.com/auth"]?.chatgpt_account_id;
	if (typeof account !== "string" || account === "") {
		throw new Error("The Codex sign-in has no ChatGPT account ID");
	}
	return { authorization: `Bearer ${token}`, "chatgpt-account-id": account, originator: "pi" };
}

/** Until when a model is out by its subscription's windows: `undefined` when none that binds it is used up, or none says until when. */
export function usedUpUntil({
	windows,
	model,
	now,
}: {
	windows: readonly Omit<Window, "name">[];
	model: string;
	now: number;
}): number | undefined {
	const resets = windows
		.filter(
			({ used, scope }) => used >= 100 && (scope === undefined || model.toLowerCase().includes(scope.toLowerCase())),
		)
		.flatMap(({ resetsAt }) => (resetsAt !== null && resetsAt > now ? [resetsAt] : []));
	return resets.length === 0 ? undefined : Math.max(...resets);
}
