// Run by tests/test_snap_js.py with Node. What the Help page says (src/web/help-logic.js).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { PAGES, connectionHelp, problems } from "../../src/web/help-logic.js";

const web = name => readFileSync(new URL(`../../src/web/${name}`, import.meta.url), "utf8"), html = web("index.html");
const views = [...html.matchAll(/data-view="(\w+)"/g)].map(match => match[1]);

// The connection: only "ok" with all its switches is good, and what the setup can solve leads there.
assert.equal(connectionHelp("ok", true).state, "good");
assert.equal(connectionHelp("ok", null).state, "good");
for (const [state, debug] of [["none"], ["wrong"], ["off"], ["ok", false]]) assert.ok(connectionHelp(state, debug).setup && connectionHelp(state, debug).text, state);
assert.ok(!connectionHelp("gone").setup && connectionHelp(null).state === "idle");

// Every button leads to something that exists, and every page of the menu is explained.
const cards = web("settings.js") + web("setup.js");
for (const { title, text, go } of problems({ toggle: "F9", camera: "F4" })) {
	assert.ok(text.length && text.every(part => /[.!]$/.test(part)), title);
	if (go && !go.setup && !go.copy) assert.ok(views.includes(go.view) && (!go.card || cards.includes(`"${go.card}"`)), title);
}
assert.deepEqual(PAGES.map(([view]) => view), views.filter(view => !["home", "help"].includes(view)));

// The user's own keys, and nothing about a key that isn't set.
const overlay = keys => problems(keys).find(one => one.title.includes("overlay")).text.join(" ");
assert.ok(overlay({ toggle: "F8", camera: "F4" }).includes("Press F8") && overlay({ toggle: "F8", camera: "F4" }).includes("set to F4"));
assert.ok(!/Press|undefined|is set to/.test(overlay({})));
console.log("help ok");
