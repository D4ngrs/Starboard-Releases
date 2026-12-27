// Run by tests/test_snap_js.py with Node. First-run setup and app state in Settings (src/web/setup-logic.js).
import assert from "node:assert/strict";
import { choices, connectionNote, guideScreens, needsWelcome, overlayText, processText, ready, setupSteps, startScreen, unfinished, uptime, versionText } from "../../src/web/setup-logic.js";

const status = { game_p4k: null, installs: [], assets: "missing", progress: null, passphrase_set: false, error: null, missing: [] };

// A browser, phone or tablet has no app window: only the steps that work over the server.
assert.deepEqual(setupSteps(status, null).map(s => s.id), ["assets", "passphrase"]);
assert.deepEqual(setupSteps(status, { hudTask: false }).map(s => s.id), ["assets", "passphrase", "hudTask"]);
assert.equal(unfinished(setupSteps(status, null)).length, 2);
const done = { ...status, assets: "ok", passphrase_set: true };
assert.equal(unfinished(setupSteps(done, null)).length, 0);
assert.deepEqual(unfinished(setupSteps(done, { hudTask: false })).map(s => s.id), ["hudTask"]);
assert.equal(unfinished(setupSteps(done, { hudTask: true })).length, 0);
// Extracting isn't done yet; nothing known yet (server not answering) means no steps, never "all open".
assert.equal(setupSteps({ ...done, assets: "extracting" }, null)[0].done, false);
assert.deepEqual(setupSteps(null, null), []);

// The game folder choices: the saved one first chosen, also when it isn't among the found ones; else the first found.
const installs = [{ channel: "LIVE", p4k: "D:\\SC\\LIVE\\Data.p4k" }, { channel: "PTU", p4k: "D:\\SC\\PTU\\Data.p4k" }];
assert.equal(choices({ ...status, installs }).selected, installs[0].p4k);
assert.equal(choices({ ...status, installs, game_p4k: installs[1].p4k }).selected, installs[1].p4k);
const own = choices({ ...status, installs, game_p4k: "E:\\Own\\Data.p4k" });
assert.equal(own.selected, "E:\\Own\\Data.p4k");
assert.equal(own.options.length, 3);
assert.deepEqual(choices(status), { options: [], selected: "" });

// The setup screen comes first while something is open. The admin step is optional: once setup was finished without
// it, it doesn't come back for that alone. "Later" holds for this start only (the caller's session).
const none = setupSteps(status, { hudTask: false }), needed = setupSteps(done, { hudTask: false }), all = setupSteps(done, { hudTask: true });
assert.equal(needsWelcome(none, { finished: false, later: false }), true);
assert.equal(needsWelcome(none, { finished: true, later: false }), true);
assert.equal(needsWelcome(none, { finished: false, later: true }), false);
assert.equal(needsWelcome(needed, { finished: false, later: false }), true);
assert.equal(needsWelcome(needed, { finished: true, later: false }), false);
assert.equal(needsWelcome(all, { finished: false, later: false }), false);
assert.equal(needsWelcome([], { finished: false, later: false }), false);
assert.deepEqual([ready(none), ready(needed), ready(all), ready([])], [false, true, true, false]);

// The guide: one screen per question, opened at the start or at what is missing.
const allow = { hudTask: false, offersOverlay: true }, has = (assets, passphrase_set) => ({ ...status, assets: assets ? "ok" : "missing", passphrase_set });
assert.deepEqual(guideScreens(status, allow), ["welcome", "game", "switches", "passphrase", "overlay", "ready"]);
assert.equal(guideScreens(status, { hudTask: true }).includes("overlay"), false);
assert.deepEqual([has(false, false), has(true, false), has(false, true), has(true, true)].map(s => startScreen(s, allow)), ["welcome", "switches", "game", "overlay"]);
assert.equal(startScreen(has(true, true), { hudTask: true }), "ready");
assert.equal(startScreen(has(true, true), allow, true), "welcome");
assert.deepEqual(["ok", "wrong", "off", "none", null].map(state => connectionNote(state).state), ["good", "bad", "warn", "", ""]);
assert.notEqual(connectionNote("off").text, connectionNote("off", { last: true }).text);
assert.equal(connectionNote("off", { last: true }).state, "");  // the game isn't running yet: no warning
assert.deepEqual([true, false, null].map(debug => connectionNote("ok", { debug }).state), ["good", "warn", "good"]);

// The version, and which of two copies on one PC this is.
assert.equal(versionText({ version: "0.1.2", packaged: true }), "0.1.2");
assert.equal(versionText({ version: "0.1.2", packaged: false }), "0.1.2 · development");
assert.equal(versionText(null), "");

assert.equal(uptime(30), "");
assert.equal(uptime(5 * 60), "5 min");
assert.equal(uptime(3 * 3600 + 120), "3 h 2 min");

const now = 10 * 60000;
assert.deepEqual(processText({ status: "running", since: 0, error: null }, now), { text: "Running · 10 min", state: "good" });
// The overlay counts as running once the server hears it (an admin prompt may still be open).
assert.deepEqual(processText({ status: "running", since: 0, error: null }, now, false), { text: "Starting…", state: "warn" });
assert.deepEqual(processText({ status: "crashed", since: 0, error: "Admin rights declined" }, now), { text: "Stopped: Admin rights declined", state: "bad" });
assert.deepEqual(processText({ status: "starting", since: 0, error: "boom" }, now), { text: "Starting again: boom", state: "warn" });
assert.deepEqual(processText({ status: "stopped", since: 0, error: null }, now), { text: "Stopped", state: "idle" });

// The overlay follows the game: off isn't a fault.
const off = { status: "stopped", since: 0, error: null };
assert.deepEqual(overlayText({ hud: off, game: false, hudMode: "auto" }, now, false), { text: "Off, starts with the game", state: "idle" });
assert.deepEqual(overlayText({ hud: off, game: true, hudMode: "off" }, now, false), { text: "Stopped until the next game start", state: "idle" });
assert.deepEqual(overlayText({ hud: { status: "running", since: 0, error: null }, game: true, hudMode: "auto" }, now, true), { text: "Running · 10 min", state: "good" });
