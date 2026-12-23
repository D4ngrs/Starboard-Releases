// Run by tests/test_snap_js.py with Node.
import assert from "node:assert/strict";
import { DESIGN_IDS, G_ZONES, dial, dialMax, heading, ring, setDesign, shieldRings, sparkline, tanks, zoneColor } from "../../src/web/gauges.js";
import { SAFETY_RESET_MS, press, safetyTaps, tapsSoFar } from "../../src/web/safety.js";
import { boostLevel } from "../../src/web/tile-logic.js";

// G zones: normal to 4, amber to 7, red above, also past the scale.
assert.equal(zoneColor(4, G_ZONES), "var(--accent)");
assert.equal(zoneColor(4.1, G_ZONES), "var(--warn)");
assert.equal(zoneColor(7.1, G_ZONES), "var(--bad)");
assert.equal(zoneColor(14, G_ZONES), "var(--bad)");

// The speed scale only grows.
const steps = [250, 500, 1000];
assert.equal(dialMax(120, steps), 250);
assert.equal(dialMax(260, steps, 250), 500);
assert.equal(dialMax(10, steps, 500), 500);
assert.equal(dialMax(5000, steps), 1000);

// Every design draws every gauge, for normal values, at the ends, beyond them and with nothing known.
for (const id of DESIGN_IDS) {
	setDesign(id);
	const drawn = [];
	for (const value of [0, 0.2, 5, 10, 25, -2, null]) drawn.push(dial(value, 10, { zones: G_ZONES, label: "x", unit: "G", peak: 12, history: [0, 1], time: 3 }));
	drawn.push(dial(3, 10, { label: "x" }));
	for (const value of [0, 359.9, 360, -10, 725, null]) drawn.push(heading(value));
	for (const value of [0, 0.5, 1, 3, null]) drawn.push(ring(value, "red").svg, tanks([["Hydrogen", value, "red"], ["Quantum", 1, "red"]]));
	drawn.push(shieldRings([[0, 179, "Shields", 1, "red"]], 1, [1, "red"], ""), shieldRings([], null, [null, "red"], ""));
	for (const html of drawn) assert.ok(html.length > 40 && !/NaN|undefined|Infinity|null/.test(html), `${id}: ${html}`);
	assert.ok(dial(3, 10, { label: "x", peak: 5 }).includes("p-peak"), id);
	assert.ok(!dial(3, 10, { label: "x", peak: 0 }).includes("p-peak"), id);
}
setDesign("glass");
assert.equal(sparkline([0, 1, 2]), "▁██");

// Boost words.
assert.deepEqual([1, 0.8, 0.39, 0.1].map(reserves => boostLevel({ reserves }).text), ["Full", "Ready", "Low", "Critical"]);
assert.equal(boostLevel({ reserves: 0.8, critical: true }).level, "bad");

// Safety press: only costly actions need taps; the button's own setting wins; too slow starts over.
assert.equal(safetyTaps({ action_name: "v_eject" }), 3);
assert.equal(safetyTaps({ action_name: "v_jettison_volatile_cargo" }), 2);
assert.equal(safetyTaps({ action_name: "v_lights" }), 1);
assert.equal(safetyTaps({ action_name: "v_eject", taps: 1 }), 1);
assert.equal(safetyTaps({ action_name: "v_lights", taps: 2 }), 2);
assert.deepEqual(press("a", 3, 0), { count: 1, fire: false });
assert.deepEqual(press("a", 3, 500), { count: 2, fire: false });
assert.equal(tapsSoFar("a"), 2);
assert.deepEqual(press("b", 2, 600), { count: 1, fire: false });  // buttons count apart
assert.deepEqual(press("a", 3, 900), { count: 3, fire: true });
assert.deepEqual(press("a", 3, 1000), { count: 1, fire: false });  // sent: starts over
assert.deepEqual(press("a", 3, 1000 + SAFETY_RESET_MS), { count: 1, fire: false });
console.log("gauges ok");
process.exit(0);  // the reset timers would keep Node running
