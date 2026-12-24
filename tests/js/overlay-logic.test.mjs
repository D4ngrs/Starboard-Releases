// Run by tests/test_snap_js.py with Node.
import assert from "node:assert/strict";
import { editingNow, needsViewport, pageToShow, panelModel, panelZoom, shouldReload, slant } from "../../src/web/overlay-logic.js";
import { tileOptions } from "../../src/web/overlay-tiles.js";
import { helmetLevel, levelOf, hpLevel } from "../../src/web/tile-logic.js";

// Slant (spec): 5° at the bottom edge, -5° at the top, level on the vertical centre line, mirrored on the right.
assert.equal(slant(0.5, 0.9, -5, 5), 0);
assert.equal(slant(0, 1, -5, 5), -5);
assert.equal(slant(0, 0, -5, 5), 5);
assert.equal(slant(1, 1, -5, 5), 5);
assert.equal(slant(0.25, 0.5, -5, 5), 0);
assert.equal(slant(0.75, 0.75, -5, 5), 1.25);

// Shared levels, the same thresholds the info tiles use.
assert.equal(levelOf(0.1), "bad");
assert.equal(levelOf(0.3), "warn");
assert.equal(levelOf(0.9), null);
assert.equal(hpLevel(0.39), "bad");
assert.equal(hpLevel(0.5), "warn");
assert.equal(hpLevel(0.7), "good");
assert.deepEqual(helmetLevel({ breathable: false, oxygen: 0 }), { level: "bad", text: "No helmet!", alert: true });
assert.deepEqual(helmetLevel({ breathable: false, oxygen: 1 }), { level: "good", text: "Helmet on", alert: false });
assert.deepEqual(helmetLevel({ breathable: true }), { level: "off", text: "Air OK", alert: false });

// Hull: the ring is the hull HP.
let m = panelModel("hull", { ship: { name: "Gladius", health: 0.61 } });
assert.equal(m.fraction, 0.61);
assert.equal(m.value, "61%");
assert.equal(m.icon, "mode-scm");
assert.equal(m.empty, false);
assert.equal(m.level, "warn");
// Not in a ship: empty, no value, the crossed-out ship.
m = panelModel("hull", { ship: {} });
assert.equal(m.empty, true);
assert.equal(m.value, "");
assert.equal(m.noShip, true);

// Shields: the faces, sized and coloured by HP, the total as value.
m = panelModel("shields", { ship: { name: "X", shield_level: 0.8, shield_faces: [1, 0.5, 1, 1] } });
assert.deepEqual(m.faces, [1, 0.5, 1, 1]);
assert.equal(m.value, "80%");
m = panelModel("shields", { ship: { name: "X", shield_level: null, shield_faces: [] } });
assert.equal(m.empty, true);

// Helmet: alert without breathable air and without a helmet.
m = panelModel("helmet", { you: { breathable: false, oxygen: 0 } });
assert.equal(m.alert, true);
assert.equal(m.level, "bad");
assert.equal(m.icon, "helmet");

// Vitals.
m = panelModel("food", { you: { hunger: null } });
assert.equal(m.empty, true);
assert.equal(m.value, "");
m = panelModel("water", { you: { thirst: 0.15 } });
assert.equal(m.level, "bad");
assert.equal(m.value, "15%");
m = panelModel("body_temp", { you: { body_temperature: 36.6 } });
assert.equal(m.value, "36.6 °C");
m = panelModel("outside_temp", { you: { outside_temperature: -12.4 } });
assert.equal(m.value, "-12 °C");
m = panelModel("air", { you: { breathable: false, pressure: 0.005 } });
assert.equal(m.value, "NO AIR");
assert.equal(m.level, "bad");
m = panelModel("fuel", { ship: { name: "X", hydrogen_fuel: 0.42 } });
assert.equal(m.value, "42%");
assert.equal(m.icon, "hydrogen-fuel");

// AFK: hidden until the warning, then the time to the kick.
m = panelModel("afk", {}, { warning_active: false, kicking_seconds_remaining: 900, idle_seconds: 10 });
assert.equal(m.hidden, true);
assert.equal(m.label, "AFK");  // "AFK" in the HUD font inside the ring (user, 2026-12-21), also while placing it
m = panelModel("afk", {}, { warning_active: true, kicking_seconds_remaining: 299.4, idle_seconds: 601 });
assert.equal(m.value, "4:59");
assert.equal(m.label, "AFK");
assert.equal(m.hidden, false);
assert.equal(m.level, "warn");
m = panelModel("afk", {}, { warning_active: true, kicking_seconds_remaining: 30, idle_seconds: 870 });
assert.equal(m.level, "bad");
m = panelModel("afk", {}, { warning_active: true, kicking_seconds_remaining: 30, show_in_hud: false });
assert.equal(m.hidden, true);

// Before the first frame nothing throws, nothing shows a dash.
for (const tile of ["hull", "shields", "health", "food", "water", "oxygen", "helmet", "body_temp", "outside_temp", "air", "fuel", "afk"]) {
	const model = panelModel(tile, undefined, undefined);
	assert.ok(!String(model.value).includes("—"), tile);
}
// The server forgot the screen size (it restarted): the overlay sends it again; the preview never does.
// At most every 2 s, sent straight away (a 300 ms poll would keep restarting a delayed report forever).
assert.equal(needsViewport(false, null, 0, 5000), true);
assert.equal(needsViewport(false, null, 4000, 5000), false);
assert.equal(needsViewport(false, [3440, 1440], 0, 5000), false);
assert.equal(needsViewport(true, null, 0, 5000), false);

// Panels scale with the screen height like the game's HUD and the grid do (review 2026-12-21): size 1 at 1440 px.
assert.equal(panelZoom(1, 1440), 1);
assert.equal(panelZoom(1, 1080), 0.75);
assert.equal(panelZoom(1.5, 1440), 1.5);

console.log("overlay logic ok");

// Live changes (spec part 2): reload on a new overlay_version, but never in the middle of a drag.
assert.equal(shouldReload(null, 3, false), false);  // the first poll only records the version
assert.equal(shouldReload(3, 3, false), false);
assert.equal(shouldReload(3, 4, false), true);
assert.equal(shouldReload(3, 4, true), false);  // wait for the drop

// Preview mode (spec part 3): the in-game overlay follows the game's page; the preview only with Follow game.
assert.equal(pageToShow(false, false, "scm", "nav"), "nav");
assert.equal(pageToShow(true, true, "scm", "nav"), "nav");
assert.equal(pageToShow(true, false, "scm", "nav"), "scm");
assert.equal(pageToShow(true, true, "scm", null), "scm");
assert.equal(editingNow(true, false), true);
assert.equal(editingNow(true, false, true), false);  // the demo shows the preview as in the game
assert.equal(editingNow(false, true), true);
assert.equal(editingNow(false, false), false);

// Wide panels (plan 2026-12-21-wide-overlay-panels, Task 2): Quantum first.
{
	const { panelSlots, panelWidth, wideModel } = await import("../../src/web/overlay-logic.js");
	assert.equal(panelSlots("flight"), 4); assert.equal(panelSlots("quantum"), 3); assert.equal(panelSlots("health"), 1);
	assert.equal(panelWidth(1), 103); assert.equal(panelWidth(4), 472);
	// Not in a ship: no-ship look, no numbers
	let m = wideModel("quantum", { ship: {}, quantum: null }, { memory: {} });
	assert.equal(m.noShip, true); assert.equal(m.eta, "");
	// Destination kept across frames without it; null ETA/distance give empty text
	const memory = {};
	const qt = q => wideModel("quantum", { ship: { name: "Gladius" }, quantum: q }, { memory });
	m = qt({ state: "traveling", destination: "Hurston", eta_seconds: 102, remaining_m: 1.2e9 });
	assert.deepEqual([m.title, m.eta, m.distance, m.bar], ["» HURSTON", "01:42", "1.2 GM", 0]);
	m = qt({ state: "traveling", destination: null, eta_seconds: 3725, remaining_m: 0.6e9 });
	assert.deepEqual([m.title, m.eta, m.bar], ["» HURSTON", "1:02:05", 0.5]);
	m = qt({ state: "traveling", destination: null, eta_seconds: null, remaining_m: null });
	assert.deepEqual([m.eta, m.distance], ["", ""]);
	m = qt({ state: "idle", spool: 0, calibration: 0 });
	assert.equal(m.hidden, true); assert.equal(memory.destination, null);
	// Before a jump: spool and calibration
	m = qt({ state: "aligning", spool: 1, calibration: 0.5, destination: "ArcCorp" });
	// Each stage has its own bar, 0 to full (user, 2026-12-21: an average sat at half while calibrating)
	assert.deepEqual([m.status, m.bar, m.title], ["CALIBRATING", 0.5, "» ARCCORP"]);
	assert.deepEqual(["status", "bar"].map(k => qt({ state: "aligning", spool: 1, calibration: 1 })[k]), ["READY", 1]);
	assert.deepEqual(["status", "bar"].map(k => qt({ state: "aligning", spool: 0.3, calibration: 0 })[k]), ["SPOOLING", 0.3]);
	// Spooled and nothing chosen: not calibrating (seen in the game). Outside NAV mode it is an idle drive.
	const spooled = (state, mode, idle = false) => wideModel("quantum", { ship: { name: "G", mode: { mode } }, quantum: { state, spool: 1, calibration: 0 } }, { memory: {}, options: tileOptions("quantum", { idle }) });
	assert.deepEqual([spooled("idle", "nav").status, spooled("aligning", "scm").status], ["SPOOLED", "SPOOLED"]);
	assert.deepEqual([spooled("idle", "scm").hidden, spooled("idle", "scm", true).status], [true, "READY"]);
	// Cooldown: no bar, the telemetry has no cooldown progress (spool and calibration fill long before it ends)
	assert.deepEqual(["status", "bar"].map(k => qt({ state: "cooldown", spool: 1, calibration: 1 })[k]), ["COOLDOWN", null]);
	// The idle setting
	const idle = state => wideModel("quantum", { ship: { name: "G" }, quantum: { state } }, { memory: {}, options: tileOptions("quantum", { idle: true }) });
	assert.deepEqual([idle("idle").status, idle("idle").hidden], ["READY", false]);
	assert.equal(idle("off").status, "OFF");
	assert.equal(wideModel("quantum", { ship: { name: "G" }, quantum: { state: "off" } }, { memory: {} }).hidden, true);
	// Edit mode shows samples
	m = wideModel("quantum", { ship: {}, quantum: null }, { memory: {}, editing: true });
	assert.deepEqual([m.title, m.eta, m.distance, m.hidden, m.noShip], ["» HURSTON", "01:42", "1.2 GM", false, false]);
}

{
	// The Flight panel
	const { compassMarks, compassShift, wideModel } = await import("../../src/web/overlay-logic.js");
	const flight = (values, options = {}) => wideModel("flight", { ship: { name: "Gladius" }, flight: values }, options);
	const texts = m => m.cells.map(cell => cell.value);
	let m = flight({ heading: 290, speed: 212.4, altitude: 1240, radar_altitude: 380, climb: -3, g: 2.06 });
	assert.deepEqual(texts(m), ["212", "1240", "380", "3", "2.1"]);
	assert.deepEqual([m.heading, m.cells[3].dir, m.empty], [290, "down", false]);
	assert.deepEqual([flight({ climb: 0.2 }).cells[1].dir, flight({ climb: 12 }).cells[1].dir], [null, "up"]);
	// Long numbers stay short; what the game doesn't send is empty, never an old or made-up number
	assert.deepEqual(texts(flight({ heading: 0, speed: 0, altitude: 123456, climb: 0, g: null })), ["0", "123K", "0"]);
	assert.deepEqual(flight({ speed: 5, altitude: null }).cells.map(cell => cell.id), ["speed", "climb"]);  // in space no heights
	// Not in a ship: no numbers; edit mode shows samples
	m = wideModel("flight", { ship: {}, flight: null });
	assert.deepEqual([m.noShip, m.empty, texts(m), m.heading], [true, true, ["", ""], null]);
	m = wideModel("flight", { ship: {}, flight: null }, { editing: true });
	assert.deepEqual([m.noShip, texts(m)], [false, ["212", "1240", "380", "12", "2.1"]]);
	// The compass strip: marks past both ends, so north has neighbours on both sides
	const marks = compassMarks();
	assert.deepEqual(marks.filter(mark => mark.label === "N").map(mark => mark.deg), [0, 360]);
	assert.deepEqual(marks.filter(mark => [-15, 15, 45, 375].includes(mark.deg)).map(mark => mark.label), ["345", "015", "NE", "015"]);
	assert.ok(marks[0].deg <= -60 && marks.at(-1).deg >= 420);
	assert.deepEqual([compassShift(-1), compassShift(361), compassShift(360)], [{ deg: 359, jump: true }, { deg: 1, jump: true }, { deg: 0, jump: true }]);
	// It slides, except across north, where the strip starts over
	assert.deepEqual([compassShift(12, 10).jump, compassShift(1, 359).jump, compassShift(359, 1).jump], [false, true, true]);
}

{
	// The Landing panel
	const { wideModel } = await import("../../src/web/overlay-logic.js");
	const memory = {};
	let now = 0;
	const land = values => { now += 250; return wideModel("landing", { ship: { name: "Gladius" }, flight: { speed: 20, climb: -4, gear: "deployed", landed: false, ...values } }, { memory, now }); };
	const texts = m => m.cells.map(cell => cell.value);
	assert.equal(land({ radar_altitude: 900 }).hidden, true);
	assert.equal(land({ radar_altitude: null }).hidden, true);  // in space
	assert.equal(land({ radar_altitude: 0 }).hidden, true);  // nothing under the ship
	assert.equal(land({ radar_altitude: 150, speed: 210, gear: "retracted" }).hidden, true);  // flying past, low
	let m = land({ radar_altitude: 150 });
	assert.deepEqual([m.hidden, m.title, texts(m), m.bar], [false, "LANDING", ["150", "4.0", "DOWN"], 0.3]);
	assert.equal(land({ radar_altitude: 560 }).hidden, false);  // a little margin before it goes
	assert.equal(land({ radar_altitude: 620 }).hidden, true);
	// Gear still up near the ground: a warning, but not while climbing away, and not higher up
	assert.deepEqual([land({ radar_altitude: 300, gear: "retracted" }).alert, land({ radar_altitude: 60, gear: "retracted" }).title], [false, "GEAR UP"]);
	assert.equal(land({ radar_altitude: 60, gear: "retracted", climb: 5 }).alert, false);
	assert.equal(land({ radar_altitude: 60, gear: "retracted", climb: 5 }).cells[1].unit, "CLIMB M/S");
	// Coming down too fast: amber with 6 s left, red with 3 s
	assert.equal(land({ radar_altitude: 50, climb: -10 }).cells[1].tone, "warn");
	assert.deepEqual([land({ radar_altitude: 20, climb: -10 }).title, land({ radar_altitude: 1, climb: -0.5 }).title], ["TOO FAST", "LANDING"]);
	assert.equal(land({ radar_altitude: 50, gear: null }).cells[2].value, "");  // a ship without gear data
	// Touchdown says so for five seconds, then the panel goes; a ship that was parked all along shows nothing
	assert.equal(land({ landed: true }).title, "LANDED");
	for (let i = 0; i < 19; i++) m = land({ landed: true });
	assert.equal(m.hidden, false);
	for (let i = 0; i < 3; i++) m = land({ landed: true });
	assert.equal(m.hidden, true);
	assert.equal(land({ landed: true }).hidden, true);
	assert.equal(wideModel("landing", { ship: { name: "G" }, flight: { landed: true } }, { memory: {}, now }).hidden, true);
	// Back on the page after a while: no late "landed"
	land({ radar_altitude: 50 });
	now += 60000;
	assert.equal(land({ landed: true }).hidden, true);
	// Up and fast with the gear still down: a warning after three seconds, gone with the gear or the speed
	const climbing = { radar_altitude: null, speed: 200, climb: 40 };
	assert.equal(land(climbing).hidden, true);
	for (let i = 0; i < 11; i++) m = land(climbing);
	assert.equal(m.hidden, true);
	m = land(climbing);
	assert.deepEqual([m.hidden, m.title, m.tone, texts(m)], [false, "GEAR DOWN", "warn", ["", "40.0", "DOWN"]]);
	assert.equal(land({ ...climbing, speed: 100 }).hidden, false);  // no flicker at the limit
	assert.equal(land({ ...climbing, gear: "retracting" }).hidden, true);
	assert.equal(land(climbing).hidden, true);  // it starts over
	// On foot: hidden; edit mode shows a sample
	assert.deepEqual([wideModel("landing", { ship: {}, flight: null }).hidden, wideModel("landing", null).hidden], [true, true]);
	m = wideModel("landing", { ship: {}, flight: null }, { editing: true });
	assert.deepEqual([m.hidden, texts(m)], [false, ["64", "4.2", "DOWN"]]);
}

{
	// The Zone notice
	const { ZONE, trackZone, wideModel } = await import("../../src/web/overlay-logic.js");
	const memory = {};
	let now = 1000;
	const at = (armistice, jurisdiction, wait = 250) => { now += wait; trackZone(memory, { armistice, jurisdiction }, now); return wideModel("zone", null, { memory, now }); };
	const change = (...args) => { at(...args); return at(...args, ZONE.settleMs); };
	assert.equal(at(true, "Hurston Dynamics").hidden, true);  // the first values are not news
	let m = change(false, "Hurston Dynamics");
	assert.deepEqual([m.hidden, m.title, m.main, m.tone], [false, "ZONE", "ARMISTICE ENDED", "warn"]);
	assert.equal(at(false, "Hurston Dynamics", 6000).hidden, true);
	at(true, "Hurston Dynamics");  // a flicker at the border
	assert.equal(at(false, "Hurston Dynamics").hidden, true);
	assert.equal(at(true, "Hurston Dynamics").hidden, true);
	assert.equal(at(false, "Hurston Dynamics", 5000).hidden, true);
	trackZone(memory, { armistice: null }, now + 100);  // no location data changes nothing
	trackZone(memory, null, now + 200);
	m = change(false, "UEE");
	assert.deepEqual([m.title, m.main], ["JURISDICTION", "UEE"]);
	m = change(false, null, 7000);
	assert.equal(m.main, "NO JURISDICTION");
	m = change(true, "Crusader Industries", 7000);
	assert.deepEqual([m.title, m.main, m.tone], ["CRUSADER INDUSTRIES", "ARMISTICE ZONE", "good"]);
	assert.equal(wideModel("zone", null, { memory: {}, editing: true }).hidden, false);
	// While editing it names where the player really is
	m = wideModel("zone", { you: { location: "New Babbage", armistice: false } }, { memory: {}, editing: true });
	assert.deepEqual([m.title, m.main], ["NEW BABBAGE", "NO ARMISTICE"]);
}

// Scan signature: hidden without a scan, a sample while editing, "UNKNOWN" for a number that fits nothing.
{
	const { scanText, wideModel } = await import("../../src/web/overlay-logic.js");
	const scan = (value, editing = false) => wideModel("scan", { scan: value }, { editing });
	assert.equal(scan(null).hidden, true);
	assert.equal(scan(null, true).main, "3× BEXALITE");
	const shown = scan({ signature: 6340, matches: [{ name: "Quantainium", count: 2, ship: true }] });
	assert.deepEqual([shown.title, shown.main, shown.hidden], ["6,340", "2× QUANTAINIUM", false]);
	assert.equal(scan({ signature: 1234, matches: [] }).main, "UNKNOWN");
	assert.deepEqual(scanText({ signature: 12000, matches: [{ name: "A", count: 4 }, { name: "B", count: 3 }] }).more, ["3× B"]);
}

// Balance, Time, Food and water left, Server: values side by side; samples only in edit mode, blanks without data.
{
	const { panelSlots, wideModel } = await import("../../src/web/overlay-logic.js");
	const cells = (tile, info, options) => wideModel(tile, info, options).cells.map(cell => [cell.value, cell.tone || null]);
	const you = { uec: 184250, uec_session: 12400, session_minutes: 135.6, food_minutes: 61, water_minutes: 9 };
	assert.deepEqual(cells("balance", { you }), [["184,250", null], ["+12,400", "good"]]);
	assert.deepEqual(cells("balance", { you: { ...you, uec_session: -300 } })[1], ["-300", "bad"]);
	assert.deepEqual(cells("balance", { you: { ...you, uec_session: 0 } })[1], ["0", null]);
	assert.deepEqual(cells("time", { you }, { now: new Date(2026, 11, 23, 4, 5).getTime() }), [["04:05", null], ["2:15", null]]);
	assert.deepEqual(cells("supplies", { you }), [["1:01", null], ["0:09", "bad"]]);
	assert.deepEqual(cells("server", { performance: { server_fps: 14.6, ping_ms: 34 } }), [["15", "warn"], ["34", null]]);
	for (const tile of ["balance", "supplies", "server"]) {
		assert.equal(wideModel(tile, null).hidden, true);
		assert.equal(wideModel(tile, null, { editing: true }).hidden, false);
	}
	assert.equal(panelSlots("balance"), 4);
}

// A panel's own width and height: dragged by its corner, the centre stays; kept in steps and within limits.
{
	const { contentScale, draggedShape, tileShape } = await import("../../src/web/overlay-logic.js");
	assert.deepEqual(tileShape({}), { w: 1, h: 1 });
	assert.deepEqual(tileShape({ size: 0.8 }), { w: 0.8, h: 0.8 });  // from before width and height were free
	assert.deepEqual(tileShape({ size: 0.8, w: 1.5 }), { w: 1.5, h: 0.8 });
	assert.deepEqual(tileShape({ w: "x", h: 9 }), { w: 1, h: 3 });
	const from = { x: 50, y: 70 }, one = { w: 1, h: 1 };
	assert.deepEqual(draggedShape(one, from, from), one);
	assert.deepEqual(draggedShape(one, from, { x: 75, y: 35 }), { w: 1.5, h: 0.5 });
	assert.deepEqual(draggedShape({ w: 1.5, h: 1 }, from, { x: 25, y: 70 }), { w: 0.75, h: 1 });
	assert.deepEqual(draggedShape(one, from, { x: -90, y: -90 }), { w: 0.4, h: 0.3 });  // past the centre
	assert.deepEqual(draggedShape(one, { x: 0, y: 0 }, from), one);
	// The content fills the panel; the ring panels keep the game's size until it no longer fits.
	const base = { w: 103, h: 142 }, ring = { w: 84, h: 105 };
	assert.equal(contentScale(base, base, ring, true), 1);
	assert.equal(contentScale({ w: 206, h: 142 }, base, ring, true), 1);
	assert.equal(contentScale({ w: 206, h: 284 }, base, ring, true), 2);
	assert.ok(contentScale({ w: 60, h: 142 }, base, ring, true) < 0.7);
	const wide = { w: 349, h: 142 }, text = { w: 150, h: 45 };
	assert.equal(contentScale(wide, wide, text), 2);
	assert.ok(contentScale({ w: 349, h: 60 }, wide, text) > 1);  // a flat panel still has room for text of normal size
	assert.ok(contentScale({ w: 140, h: 142 }, wide, text) < 1);
	// Wide tiles get as narrow as one value, the ring panels as before.
	const { leastWidth } = await import("../../src/web/overlay-logic.js");
	assert.equal(leastWidth("performance"), 0.16);
	assert.equal(leastWidth("health"), 0.4);
	assert.equal(tileShape({ tile: "performance", w: 0.1 }).w, 0.16);
	assert.equal(draggedShape(one, from, { x: 5, y: 70 }, leastWidth("performance")).w, 0.16);
}

// The parts of a panel are boxes: side by side while that is largest, in rows when the panel is narrow.
{
	const { bestFit, cellRows } = await import("../../src/web/overlay-logic.js");
	const base = { w: 349, h: 142 }, columns = (rooms, w, h, now) => {
		const options = cellRows(rooms, 42, 18, 14);
		return options[bestFit({ w, h }, base, options, false, now)].columns;
	};
	assert.deepEqual(cellRows([50, 60], 42, 18, 14), [{ w: 128, h: 42, columns: 2 }, { w: 60, h: 98, columns: 1 }]);
	assert.deepEqual(cellRows([50, 50, 50, 50, 50], 42, 18, 14).map(o => o.columns), [5, 3, 2, 1]);  // 4 + 1 is wider than 3 + 2, not lower
	assert.equal(columns([50, 60], 349, 142), 2);
	assert.equal(columns([50, 60], 140, 250), 1);  // the user's narrow panel
	assert.equal(columns([50, 60, 60, 50], 349, 142), 4);
	assert.equal(columns([50, 60, 60, 50], 160, 160), 2);
	assert.equal(columns([50, 60, 60, 50], 60, 300), 1);
	assert.equal(columns([50], 60, 300), 1);
	// In use already: a small gain is no reason to move.
	const options = [{ w: 100, h: 40 }, { w: 84, h: 40 }], narrow = { w: 90, h: 142 };
	assert.equal(bestFit(narrow, base, options), 1);
	assert.equal(bestFit(narrow, base, options, false, 1), 1);
	assert.equal(bestFit(narrow, base, [{ w: 92, h: 40 }, { w: 88, h: 40 }], false, 1), 1);
	assert.equal(bestFit(narrow, base, [{ w: 92, h: 40 }, { w: 88, h: 40 }]), 0);
}
