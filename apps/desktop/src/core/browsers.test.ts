import { test } from "node:test";
import assert from "node:assert/strict";
import { namedProfile, parseProfiles } from "./browsers.ts";

test("the shell's profiles are read; anything else in the list is left out", () => {
  const good = { browser: "brave", profile: "Profile 1", name: "Globex" };
  assert.deepEqual(parseProfiles([good, { ...good, browser: "netscape" }, { ...good, profile: "Guest Profile" }, { ...good, name: 1 }, null, "x"]), [good]);
  assert.deepEqual(parseProfiles(null), []);
});

test("an account's profile has the name the designer gave it, or none once the browser no longer has it", () => {
  const found = parseProfiles([{ browser: "edge", profile: "Profile 1", name: "Initech" }, { browser: "brave", profile: "Profile 1", name: "Globex" }]);
  assert.deepEqual(namedProfile({ browser: "brave", profile: "Profile 1" }, found), { browser: "brave", name: "Globex" });
  assert.deepEqual(namedProfile({ browser: "brave", profile: "Profile 2" }, found), { browser: "brave", name: null });
});
