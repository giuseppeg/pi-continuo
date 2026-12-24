// The settings and presets people have saved open only while their shape is the one stored under its version. When this
// fails, after an edit or an update of Pi Roam, keep the old shape, or raise the version with a migration.

import assert from "node:assert/strict";
import { it } from "node:test";
import { schemaFingerprint } from "@earendil-works/pi-roam/v1";
import { HiddenSkills, Settings } from "../plugins/core/contract.ts";
import { Presets } from "../plugins/presets/contract.ts";

it("the saved settings and presets keep the shape of version 1", () => {
	assert.equal(schemaFingerprint(Settings, "settings"), "36481346fc5ae715");
	assert.equal(schemaFingerprint(HiddenSkills, "hidden-skills"), "9d9150c9fc19b7f2");
	assert.equal(schemaFingerprint(Presets, "presets"), "697e5ca241638b55");
});
