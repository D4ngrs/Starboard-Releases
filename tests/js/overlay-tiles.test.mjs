// Run by tests/test_snap_js.py with Node: every overlay tile's own settings, and the tiles that speak up by themselves.
import assert from "node:assert/strict";
import { panelModel, panelSlots, wideModel } from "../../src/web/overlay-logic.js";
import { COLORS, defaultOf, GROUPS, LOOK_OPTIONS, offeredOptions, optionsOf, OVERLAY_TILES, setOption, tileOptions } from "../../src/web/overlay-tiles.js";
import { wrap } from "../../src/web/overlay-models.js";

const ship = more => ({ ship: { name: "Gladius", warnings: [], ...more }, you: {}, flight: {} });
const wide = (tile, info, opts = {}, more = {}) => wideModel(tile, info, { options: tileOptions(tile, opts), memory: {}, now: 1e6, ...more });

// Every tile: a group, sound settings, and nothing thrown without data, with samples, or with everything switched off.
for (const [tile, { label, group }] of Object.entries(OVERLAY_TILES)) {
	assert.ok(label && GROUPS.includes(group), tile);
	const options = optionsOf(tile), keys = options.map(option => option.key);
	assert.equal(new Set(keys).size, keys.length, `${tile}: a setting twice`);
	assert.ok(options.length > LOOK_OPTIONS.length, `${tile} has settings of its own`);
	for (const option of options) {
		const def = defaultOf(option);
		if (option.type === "range") assert.ok(def >= option.min && def <= option.max && Math.abs((def - option.min) / option.step % 1) < 1e-9, `${tile} ${option.key}`);
		if (option.type === "choice") assert.ok(option.options.some(([key]) => key === def), `${tile} ${option.key}`);
		for (const key of Object.keys(option.when || {})) assert.ok(keys.includes(key), `${tile} ${option.key}`);
	}
	const off = Object.fromEntries(options.filter(option => option.type === "toggle").map(option => [option.key, false]));
	for (const opts of [{}, off]) for (const info of [null, {}, ship({})]) for (const editing of [false, true]) {
		const o = tileOptions(tile, opts);
		const model = panelSlots(tile) > 1 ? wideModel(tile, info, { editing, options: o, memory: {} }) : panelModel(tile, info, null, o);
		assert.ok(!JSON.stringify(model).match(/NaN|undefined|—/), tile);
	}
}
assert.ok(COLORS[tileOptions("hull").color]);

// Only what differs is stored; nonsense falls back; the switches all tiles shared before still count.
const widget = { tile: "landing" };
setOption(widget, "below", 900);
assert.deepEqual(widget.opts, { below: 900 });
setOption(widget, "nonsense", 1);
setOption(widget, "below", 500);
assert.equal(widget.opts, undefined);
assert.deepEqual([tileOptions("landing", { below: "x", stay: 999, bar: "no" }).below, tileOptions("landing", { stay: 999 }).stay, tileOptions("landing", { bar: "no" }).bar], [500, 60, true]);
assert.equal(tileOptions("flight", {}, { overlay_wide_text: false }).text, false);
assert.equal(tileOptions("quantum", {}, { overlay_quantum_idle: true }).idle, true);
assert.equal(tileOptions("afk", {}, { afk_show_in_hud: false }).show, "never");
assert.ok(!offeredOptions("health", tileOptions("health")).some(option => option.key === "limit"));
assert.ok(offeredOptions("health", tileOptions("health", { show: "low" })).some(option => option.key === "limit"));

// Landing: from its own height, and gone after its own time.
{
	const at = (radar_altitude, opts) => wide("landing", { ship: { name: "G" }, flight: { radar_altitude, speed: 20, climb: -2, gear: "deployed" } }, opts).hidden;
	assert.deepEqual([at(700, {}), at(700, { below: 1000 }), at(200, { below: 100 })], [true, false, true]);
	const memory = {}, options = tileOptions("landing", { stay: 1 });
	const land = (flight, now) => wideModel("landing", { ship: { name: "G" }, flight: { gear: "deployed", speed: 5, climb: -1, ...flight } }, { options, memory, now });
	land({ radar_altitude: 20 }, 0);
	assert.equal(land({ landed: true }, 500).title, "LANDED");
	assert.equal(land({ landed: true }, 1200).hidden, false);
	assert.equal(land({ landed: true }, 1700).hidden, true);
}
// Flight: both heights, each on its own switch
{
	const flight = { speed: 100, altitude: 5200, radar_altitude: 380, climb: 0, g: 1, landed: true };
	const ids = opts => wide("flight", { ship: { name: "G" }, flight }, opts).cells.map(cell => cell.id);
	assert.deepEqual([ids({}), ids({ altitude: false, g: false })], [["speed", "altitude", "ground", "climb", "g"], ["speed", "ground", "climb"]]);
	const kmh = wide("flight", { ship: { name: "G" }, flight }, { unit: "kmh", landed: false });
	assert.deepEqual([kmh.cells[0].value, kmh.cells[0].unit, kmh.hidden], ["360", "KM/H", true]);
}
// Ring panels: only when low, after a hit, in other units
{
	const show = (tile, info, opts, memory = {}, now = 0) => panelModel(tile, info, null, tileOptions(tile, opts), memory, now);
	assert.deepEqual([0.5, 0.3].map(health => show("health", { you: { health } }, { show: "low" }).hidden), [true, false]);
	assert.equal(show("health", { you: { health: 0.5 } }, { warn: 60 }).level, "warn");
	const memory = {}, hull = (damage, now) => show("hull", ship({ health: 0.9, damage }), { show: "hit", stay: 5 }, memory, now).hidden;
	assert.deepEqual([hull(null, 0), hull({ age_ms: 0, faces: [], hull: true }, 1000), hull(null, 5000), hull(null, 6100)], [true, false, false, true]);
	assert.equal(show("outside_temp", { you: { outside_temperature: 100 } }, { unit: "f" }).value, "212 °F");
	assert.equal(show("food", { you: { hunger: 0.5, food_minutes: 75 } }, { unit: "time" }).value, "1:15");
	assert.deepEqual([show("crime", { you: { crime_stat: 0 } }).hidden, show("crime", { you: { crime_stat: 3 } }).value], [true, "3"]);
	const afk = { warning_active: true, kicking_seconds_remaining: 200, idle_seconds: 700 };
	assert.deepEqual(["warning", "300", "120", "never"].map(when => panelModel("afk", {}, afk, tileOptions("afk", { show: when })).hidden), [false, false, true, true]);
}
// Combat: comes with a hit, says where, stays a while
{
	const memory = {}, options = tileOptions("combat");
	const at = (more, now) => wideModel("combat", ship({ health: 0.8, shield_faces: [1, 1, 0.3, 1], ...more }), { options, memory, now });
	assert.equal(at({}, 0).hidden, true);
	let m = at({ damage: { age_ms: 50, faces: [2], hull: false } }, 1000);
	assert.deepEqual([m.hidden, m.title, m.cells[2].tone, m.cells.length], [false, "HIT LEFT", "bad", 5]);
	assert.equal(at({}, 9000).title, "HIT LEFT");
	assert.equal(at({}, 11500).hidden, true);
	m = at({ warnings: [{ id: "misl", level: "major", flashing: true }] }, 20000);
	assert.deepEqual([m.title, m.tone, m.alert], ["MISSILE", "bad", true]);
}
// Ship warnings: red ones, or yellow too
{
	const lit = ship({ warnings: [{ id: "shld", level: "minor" }, { id: "thr", level: "major" }] });
	assert.deepEqual([wide("warnings", lit).main, wide("warnings", lit, { level: "minor" }).main], ["THRUSTERS", "THRUSTERS, SHIELDS"]);
	assert.equal(wide("warnings", lit, { thr: false }).hidden, true);
}
// Ship changes: a change is news, the first state and another ship's are not
{
	const memory = {}, options = tileOptions("changes");
	const at = (gear, now, name = "Gladius") => wideModel("changes", { ship: { name }, flight: { gear, assists: {} } }, { options, memory, now });
	assert.deepEqual([at("deployed", 0).hidden, at("retracting", 1000).hidden], [true, true]);
	assert.deepEqual([at("retracted", 2000).title, at("retracted", 2100).main, at("retracted", 5100).hidden], ["LANDING GEAR", "UP", true]);
	assert.equal(at("deployed", 6000, "Cutlass").hidden, true);
}
// Injuries, surroundings, supplies in the ship, contract
{
	const you = { health: 0.9, heart_rate: 100, body_temperature: 37, state: { bleeding: true } };
	assert.deepEqual([wide("medical", { you }).title, wide("medical", { you: { ...you, state: null } }).hidden], ["BLEEDING", true]);
	const outside = { outside_temperature: -80, breathable: true, radiation: 0, pressure: 1, seat: "On foot" };
	assert.equal(wide("environment", { you: outside }).title, "COLD");
	assert.equal(wide("environment", { you: { ...outside, seat: "Pilot seat" } }).hidden, true);
	assert.equal(wide("environment", { you: outside }, { cold: -100 }).hidden, true);
	assert.deepEqual([wide("range", ship({ hydrogen_fuel: 0.9, quantum_fuel: 0.3 }), { show: "low" }).hidden, wide("range", ship({ hydrogen_fuel: 0.9, quantum_fuel: 0.6 }), { show: "low" }).hidden], [false, true]);
	const contract = { title: "Deliver", objective: "Pick up 4 boxes", done: 1, total: 3, ends_at_unix_ms: 1e6 + 5 * 60000 };
	const m = wide("contract", { contract });
	assert.deepEqual([m.title, m.lines, m.main, m.side, m.sideTone], ["Deliver", ["Pick up 4 boxes"], "1/3", "0:05", "bad"]);
	const memory = {}, options = tileOptions("contract", { show: "change" }), at = (more, now) => wideModel("contract", { contract: { ...contract, ...more } }, { options, memory, now }).hidden;
	assert.deepEqual([at({}, 0), at({ done: 2 }, 1000), at({ done: 2 }, 17000)], [true, false, true]);
	assert.deepEqual(wrap("one two three four five", 9, 2), ["one two", "three…"]);
}
console.log("overlay tiles ok");
