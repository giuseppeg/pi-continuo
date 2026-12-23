import assert from "node:assert/strict";
import { it } from "node:test";
import { matcherOf } from "../search.ts";

it("finds what was typed, or what is one typo away when nothing has it", () => {
	const texts = ["web/sidebar-threads", "web/session", "api/code", "api/core"];
	const found = (query: string) => texts.filter(matcherOf({ query, texts }));
	assert.deepEqual(found("SIDE"), ["web/sidebar-threads"]);
	for (const typo of ["sde", "sdie", "siide", "sude", "web sde", "thraeds"]) {
		assert.deepEqual(found(typo), ["web/sidebar-threads"], typo);
	}
	assert.deepEqual(found("core"), ["api/core"]);
	assert.deepEqual(found("cose"), ["api/code", "api/core"]);
	for (const none of ["xide", "sd", "sdbr", "/ /"]) {
		assert.deepEqual(found(none), [], none);
	}
});
