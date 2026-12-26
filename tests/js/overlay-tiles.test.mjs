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
// Performance: FPS as a plain number with its own limits, what is slowest, the network, video memory with its bar
{
	const performance = { fps: 71.6, frame_ms: 13.97, main_ms: 11.2, render_ms: 8.9, gpu_ms: 13.1, vram_used_mb: 9420, vram_budget_mb: 15200, ping_ms: 34.4, loss_percent: 0, in_bps: 312000, out_bps: 1240000,
		server_fps: 28, server_max_ms: 48.2, hitches: 3, shard: "pub_euw1b" };
	const texts = (tile, more, opts) => wide(tile, { performance: { ...performance, ...more } }, opts).cells.map(cell => [cell.value, cell.unit, cell.tone || null]);
	assert.deepEqual(texts("performance"), [["72", "FPS", null], ["14.0", "FRAME MS", null], ["GPU", "SLOWEST", null]]);
	assert.deepEqual(["main_ms", "render_ms"].map(key => texts("performance", { [key]: 20 })[2][0]), ["MAIN", "RENDER"]);
	assert.equal(texts("performance", { gpu_ms: null })[2][0], "MAIN");
	for (const tile of ["performance", "network", "vram"]) assert.ok(wide(tile, { performance }).cells.every(cell => cell.widest.length >= cell.value.length), tile);  // room for every usual value
	assert.deepEqual([40, 20].map(fps => texts("performance", { fps })[0][2]), ["warn", "bad"]);
	assert.equal(texts("performance", {}, { warn: 90 })[0][2], "warn");
	assert.ok(wide("performance", { performance }).bar == null);  // no ring, no bar: FPS has no maximum
	assert.deepEqual(texts("network"), [["34", "PING MS", null], ["0%", "LOSS", null], ["312", "DOWN KBIT", null], ["1.2", "UP MBIT", null]]);
	assert.deepEqual([80, 150].map(ping_ms => texts("network", { ping_ms })[0][2]), ["warn", "bad"]);
	assert.deepEqual([2, 6].map(loss_percent => texts("network", { loss_percent })[1][2]), ["warn", "bad"]);
	assert.equal(wide("network", { performance: { ...performance, ping_ms: null, loss_percent: null, in_bps: null, out_bps: null } }).hidden, true);
	const memory = wide("vram", { performance });
	assert.deepEqual([memory.bar.toFixed(2), memory.cells[0].value, memory.cells[0].unit, memory.tone], ["0.62", "9.2", "OF 14.8 GB", null]);
	assert.equal(texts("vram", {}, { unit: "pct" })[0][0], "62%");
	assert.deepEqual([12800, 14500].map(vram_used_mb => wide("vram", { performance: { ...performance, vram_used_mb } }).tone), ["warn", "bad"]);
	assert.deepEqual([wide("vram", { performance: { ...performance, vram_budget_mb: 0 } }).bar ?? null, wide("vram", { performance: { ...performance, vram_used_mb: null } }).hidden], [null, true]);
	// Only when bad: comes with it, stays a while, so a value at its limit doesn't flicker
	for (const [tile, bad] of [["performance", { fps: 30 }], ["network", { ping_ms: 200 }], ["vram", { vram_used_mb: 15000 }]]) {
		const memory = {}, options = tileOptions(tile, { show: "bad", stay: 5 });
		const at = (more, now) => wideModel(tile, { performance: { ...performance, ...more } }, { options, memory, now }).hidden;
		assert.deepEqual([at({}, 0), at(bad, 1000), at({}, 5000), at({}, 6100)], [true, false, false, true], tile);
		assert.equal(wide(tile, { performance: null }).hidden, true);
		assert.equal(wide(tile, null, {}, { editing: true }).hidden, false);
	}
	// Graph, highest, lowest, 1% low: off until chosen, over the chosen time; without history the values keep their room
	{
		const history = { now: 1000, samples: [[900, 200], [960, 90], [980, 30], [1000, 70]] }, all = { high: true, low: true, low1: true, graph: true };
		const model = (opts, graph = history) => wide("performance", { performance }, opts, { graph }), values = (opts, graph) => model(opts, graph).cells.slice(3).map(cell => cell.value);
		assert.deepEqual([model({}).cells.length, model({}).graph], [3, undefined]);
		assert.deepEqual([values(all), values({ ...all, seconds: "120" })], [["90", "30", "30"], ["200", "30", "30"]]);
		assert.deepEqual([model(all).graph.seconds, model(all).cells.at(-1).unit], [60, "1% LOW"]);
		assert.deepEqual([values(all, { now: null, samples: [] }), model(all, null).graph], [["", "", ""], undefined]);
		const sample = wide("performance", null, all, { editing: true });
		assert.ok(sample.graph.data.samples.length && sample.cells.every(cell => cell.value));
		const time = opts => offeredOptions("performance", tileOptions("performance", opts)).some(option => option.key === "seconds");
		assert.deepEqual([time({}), time({ low1: true }), time({ graph: true })], [false, true, true]);
	}
	// The graph gets the room the values leave, below or beside; the text loses a fifth at most, or the graph goes
	{
		const { cellRows, contentScale, graphRoom } = await import("../../src/web/overlay-logic.js");
		const base = { w: 349, h: 142 }, one = cellRows([50], 42, 18, 14), six = cellRows([50, 60, 90, 50, 50, 50], 42, 18, 14);
		assert.ok(graphRoom(base, base, one) && graphRoom(base, base, six).graph.y > 0);
		assert.ok(graphRoom({ w: 349, h: 43 }, base, one).graph.x > 12);  // flat: beside
		assert.equal(graphRoom({ w: 56, h: 43 }, base, one), null);
		for (const needs of [one, six]) for (const w of [56, 140, 226, 349, 700, 1047]) for (const h of [43, 71, 142, 284, 426]) {
			const box = { w, h }, room = graphRoom(box, base, needs);
			if (!room) continue;
			const { content, graph } = room, larger = Math.max(1, Math.min(w / base.w, h / base.h));
			const scale = part => Math.max(...needs.map(need => contentScale(part, { w: part.w / larger, h: part.h / larger }, need)));
			assert.ok(graph.x >= 0 && graph.y >= 0 && graph.x + graph.w <= w && graph.y + graph.h <= h && (graph.x >= content.w || graph.y >= content.h), `${w}x${h}`);
			assert.ok(scale(content) >= scale(box) * 0.8 - 1e-9, `${w}x${h}`);
		}
	}
	// Server: what the info tile has too, each off until chosen
	assert.deepEqual(texts("server").map(cell => cell[1]), ["SERVER FPS", "PING MS"]);
	assert.deepEqual(texts("server", {}, { hitches: true, slowest: true }).slice(2), [["3", "HITCHES", null], ["48", "SLOWEST MS", null]]);
	const only = wide("server", { performance }, { fps: false, ping: false, shard: true });
	assert.deepEqual([only.title, only.hidden], ["PUB_EUW1B", false]);
	assert.deepEqual(["performance", "network", "server", "vram"].map(tile => OVERLAY_TILES[tile].group), Array(4).fill("Performance"));
}
// Every value beside others says how much room it needs, and what the game doesn't send keeps its room: the text stays as large
for (const tile of ["flight", "landing", "combat", "weapons", "range", "medical", "environment", "boost", "performance", "network", "vram"]) {
	const { cells } = wide(tile, null, { show: "always" }, { editing: true });
	assert.ok(cells.length && cells.every(cell => cell.widest && cell.widest.length >= cell.value.length), tile);
}
{
	const flight = { speed: 100, altitude: 5200, radar_altitude: 380, climb: 0, g: 1 }, spare = more => (wide("flight", { ship: { name: "G" }, flight: { ...flight, ...more } }).spare || []).map(cell => cell.unit);
	assert.deepEqual([spare({}), spare({ altitude: null, radar_altitude: null })], [[], ["ALT M", "GROUND M"]]);
	const speeds = [980, 9999, 12345, 99999, 120000, 999999, 1234567, 204000000];
	assert.deepEqual(speeds.map(speed => wide("flight", { ship: { name: "G" }, flight: { ...flight, speed } }).cells[0].value), ["980", "9999", "12.3K", "100K", "120K", "1.0M", "1.2M", "204M"]);
	const left = more => wide("range", ship({ hydrogen_fuel: 0.9, quantum_fuel: 0.3, ...more })).spare.map(cell => cell.unit);
	assert.deepEqual([left({}), left({ hydrogen_minutes: 74 })], [["TIME LEFT"], []]);
}
// Flight graph: one line for each value, the time as on the info tile, what isn't sent makes room
{
	const { graphSvg } = await import("../../src/web/overlay-graph.js");
	const { TIMES, sampleGraph } = await import("../../src/web/graph.js");
	const inShip = { ship: { name: "G" }, flight: { landed: false } }, data = sampleGraph(1e6);
	const graph = (opts, more = {}, info = inShip) => wide("graph", info, opts, { graph: data, ...more });
	const all = { speed: true, altitude: true, ground: true, high: true, average: true, grid: true, marks: true };
	assert.deepEqual(OVERLAY_TILES.graph.options.find(option => option.key === "seconds").options.map(([key]) => Number(key)), TIMES.map(([seconds]) => seconds));
	assert.deepEqual([graph({}).seconds, graph({}).lanes.map(lane => lane.id)], [30, ["speed"]]);
	assert.deepEqual(graph(all).lanes.map(lane => lane.unit), ["SPEED M/S", "ALT M", "GROUND M"]);
	const speed = data.samples.at(-1)[1];
	assert.deepEqual([graph({}).lanes[0].value, graph({ unit: "kmh" }).lanes[0].value], [String(Math.round(speed)), String(Math.round(speed * 3.6))]);
	const space = { ...data, samples: data.samples.map(([t, v]) => [t, v, null, null, 0, 1]) };
	assert.deepEqual(graph(all, { graph: space }).lanes.map(lane => lane.id), ["speed"]);
	assert.equal(graph({}, { graph: { ...data, now: data.now + 10 } }).lanes[0].value, "");  // the line moves on, the old value isn't "now"
	assert.equal(graph({}, { graph: { ...data, now: data.now + 31 } }).empty, true);
	assert.deepEqual([graph({}, {}, { ship: {} }).noShip, graph({}, { graph: null }).empty, graph({}, { graph: null, editing: true }).empty], [true, true, false]);
	assert.deepEqual([{}, { landed: false }].map(opts => graph(opts, {}, { ...inShip, flight: { landed: true } }).hidden), [false, true]);
	const font = { em: 1000, glyphs: Object.fromEntries([..."0123456789.-KMSPEDALTGROUNVX/H "].map(ch => [ch, ["M0 0h400v-700z", 560]])) };
	for (const [width, height] of [[56, 43], [226, 43], [113, 142], [226, 142], [678, 426]]) for (const [seconds] of TIMES) for (const opts of [{}, all, { ...all, value: false, text: false }]) for (const letters of [null, font]) {
		const html = graphSvg({ width, height, model: graph({ ...opts, seconds: String(seconds) }), font: letters });
		assert.ok(!/NaN|undefined|Infinity|null/.test(html), `${width}x${height}: ${html.slice(0, 300)}`);
		assert.ok(html.includes('class="line"'));
		for (const [, d] of html.matchAll(/class="line" d="([^"]+)"/g)) for (const [, x, y] of d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)) assert.ok(x >= 0 && x <= width && y >= 0 && y <= height, `${width}x${height} line at ${x} ${y}`);
		for (const [, x, y] of html.matchAll(/(?:x="|translate\()(-?[\d.]+)(?:" y="| )(-?[\d.]+)/g)) assert.ok(x >= 0 && x <= width && y >= 0 && y <= height, `${width}x${height} text at ${x} ${y}`);
	}
}
console.log("overlay tiles ok");
