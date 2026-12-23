import assert from "node:assert/strict";
import { it } from "node:test";
import { failureOf, usedUpUntil, waitOf } from "../failures.ts";

it("tells a used-up subscription and an outage from what moves nothing", () => {
	const all = {
		"You have hit your ChatGPT usage limit. Try again in ~158 min.": "limit",
		"429 This request would exceed your account's rate limit": "limit",
		subscription_sharing_usage_limit_exceeded: "limit",
		"529 overloaded_error": "outage",
		"fetch failed": "outage",
		"You have reached your specified API usage limits": undefined,
		"401 invalid x-api-key": undefined,
		"prompt is too long": undefined,
	};
	for (const [error, failure] of Object.entries(all)) {
		assert.equal(failureOf({ error }), failure, error);
	}
});

it("waits as long as the error says, else 15 minutes", () => {
	assert.equal(waitOf({ error: "Try again in ~158 min." }), 158 * 60_000);
	assert.equal(waitOf({ error: "overloaded" }), 15 * 60_000);
});

it("a model is out until the last window that binds it resets", () => {
	const windows = [
		{ used: 100, resetsAt: 500 },
		{ used: 100, resetsAt: 900 },
		{ used: 40, resetsAt: 2000 },
		{ used: 100, resetsAt: 3000, scope: "Fable" },
	];
	assert.equal(usedUpUntil({ windows, model: "claude-opus-5-5", now: 100 }), 900);
	assert.equal(usedUpUntil({ windows, model: "claude-fable-5", now: 100 }), 3000);
	assert.equal(usedUpUntil({ windows: [{ used: 80, resetsAt: 900 }], model: "x", now: 100 }), undefined);
});
