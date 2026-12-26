// The in-game overlay's rules: where a panel slants, and what each tile's panel shows. No drawing (overlay-panel.js
// draws); pure, so Node tests import it.
import { degrees, hoursMinutes, lingers, MODELS, SAMPLES } from "./overlay-models.js";
import { OVERLAY_TILES, tileOptions } from "./overlay-tiles.js";
import { helmetLevel, pct } from "./tile-logic.js";
import { EVENTS, sampleGraph } from "./graph.js";
import { brief, displayValues } from "./flight-display.js";

/** The visor's slant in degrees at a panel centre (x, y as screen fractions). Spec: the edge value runs from `top`
 * at the top edge to `bottom` at the bottom; it fades to level at the vertical centre line and mirrors on the right
 * (positive = lines rise towards the centre). */
export function slant(x, y, top, bottom) {
	const edge = top + (bottom - top) * y;
	return edge * (x - 0.5) / 0.5 || 0;  // || 0: no -0
}

const num = (value, digits) => Number(value).toFixed(digits);

/** What a ring panel shows: icon (game icon name or null), fraction (the ring, or null), value text, level ("good",
 * "warn", "bad", "off" or null for normal), alert, empty (no data), plus noShip, faces (shields), hidden.
 * `o`: the tile's settings (overlay-tiles.js); `memory`: the caller's object per tile. */
export function panelModel(tile, info, afk, o = tileOptions(tile, {}, { afk_show_in_hud: !afk || afk.show_in_hud !== false }), memory = {}, now = Date.now()) {
	const model = ringModel(tile, info, afk, o, memory, now);
	if (o.icon === false) model.icon = null;
	if (o.label === false) model.label = "";
	if (o.value === false) model.value = "";
	return { ...model, ring: o.ring !== false };
}

function ringModel(tile, info, afk, o, memory, now) {
	const you = (info && info.you) || {}, ship = (info && info.ship) || {}, flight = info && info.flight;
	const model = { icon: null, fraction: null, value: "", level: null, alert: false, empty: true, noShip: false, hidden: false };
	const levelFor = fraction => fraction == null ? null : fraction < o.bad / 100 ? "bad" : fraction < o.warn / 100 ? "warn" : null;
	const gauge = (icon, fraction, value = pct(fraction)) => {
		const level = levelFor(fraction);
		return { ...model, icon, fraction, value, level, alert: o.flash && level === "bad", empty: fraction == null, hidden: o.show === "low" && !(fraction < o.limit / 100 && fraction != null) };
	};
	const supply = (icon, fraction, minutes) => gauge(icon, fraction, o.unit === "time" && minutes != null ? hoursMinutes(minutes) : undefined);
	const temperature = (icon, t, fraction, digits, odd) => {
		if (t == null) return { ...model, icon, hidden: o.show === "odd" };
		const out = t < o.cold || t > o.hot;
		return { ...model, icon, fraction: Math.max(0, Math.min(1, fraction)), value: degrees(t, o.unit, digits), level: out ? odd : null, empty: false, hidden: o.show === "odd" && !out };
	};
	switch (tile) {
		case "hull":
		case "shields": {
			const away = o.show !== "always", hull = tile === "hull";
			if (!ship.name) return { ...model, icon: "mode-scm", noShip: true, hidden: away };
			const hit = ship.damage && ship.damage.age_ms < 2000 && (hull ? ship.damage.hull : ship.damage.faces.length > 0);
			const recent = lingers(memory, Boolean(hit), now, o.stay);
			const faces = !hull && ship.shield_faces && ship.shield_faces.length ? ship.shield_faces.slice(0, 4) : null;
			const shown = gauge("mode-scm", hull ? ship.health : ship.shield_level);
			if (o.show === "hit") shown.hidden = !recent;
			return hull ? shown : { ...shown, faces, faceLevels: faces && faces.map(hp => levelFor(hp) || "good"), empty: ship.shield_level == null && !faces };
		}
		case "health": return gauge("health", you.health);
		case "food": return supply("food", you.hunger, you.food_minutes);
		case "water": return supply("water", you.thirst, you.water_minutes);
		case "oxygen": return gauge("oxygen", you.oxygen);
		case "heart": {
			const rate = you.heart_rate;
			if (!rate) return { ...model, icon: "pulse", hidden: o.show === "high" };
			return { ...model, icon: "pulse", fraction: Math.max(0, Math.min(1, (rate - 40) / 160)), value: String(Math.round(rate)), level: rate > o.bad ? "bad" : rate > o.limit ? "warn" : null, empty: false, hidden: o.show === "high" && rate <= o.limit };
		}
		case "helmet": {
			const st = helmetLevel(you);
			return { ...model, icon: "helmet", value: st.text, level: st.level, alert: o.flash && st.alert, empty: st.level === "off" && !st.text,
				hidden: o.show === "air" ? you.breathable !== false : o.show === "off" && !st.alert };
		}
		case "body_temp": return temperature("temp-body", you.body_temperature, (you.body_temperature - 30) / 14, 1, "bad");
		case "outside_temp": return temperature("temp-outside", you.outside_temperature, (you.outside_temperature + 100) / 200, 0, "warn");
		case "air": {
			const ok = you.breathable;
			if (ok == null) return { ...model, icon: "lungs", hidden: o.show === "bad" };
			const vacuum = you.pressure != null && you.pressure < 0.05;  // space reads about 0.005 bar
			return { ...model, icon: "lungs", value: ok ? "SAFE" : vacuum ? "NO AIR" : "TOXIC", level: ok ? "good" : "bad", alert: o.flash && !ok, empty: false, hidden: o.show === "bad" && ok };
		}
		case "fuel": {
			const quantum = o.tank === "quantum", icon = quantum ? "quantum-fuel" : "hydrogen-fuel";
			if (!ship.name) return { ...model, icon, noShip: true, hidden: o.show === "low" };
			return gauge(icon, quantum ? ship.quantum_fuel : ship.hydrogen_fuel);
		}
		case "gforce": {
			const g = !ship.name || !flight ? null : o.unit === "peak" ? flight.g_peak : flight.g;
			if (g == null) return { ...model, label: "G", noShip: !ship.name, hidden: o.show === "high" };
			return { ...model, label: "G", fraction: Math.max(0, Math.min(1, g / o.bad)), value: num(g, 1), level: g > o.bad ? "bad" : g > o.limit ? "warn" : null, empty: false, hidden: o.show === "high" && g <= o.limit };
		}
		case "crime": {
			const stars = you.crime_stat;
			return { ...model, icon: "crime-badge", fraction: stars ? Math.min(1, stars / 5) : null, value: stars == null ? "" : String(stars), level: stars > 2 ? "bad" : stars ? "warn" : null, empty: stars == null, hidden: o.show !== "always" && !stars };
		}
		case "afk": {
			// Once idle time crosses the app's warning, or later when the tile says so; never in the menu.
			const left = afk ? Math.max(0, Math.floor(afk.kicking_seconds_remaining)) : null;
			const on = afk && afk.warning_active && !afk.in_menu && o.show !== "never" && (o.show === "warning" || left <= Number(o.show));
			if (!on) return { ...model, label: "AFK", hidden: true };
			const total = left + (afk.idle_seconds || 0);
			return { ...model, label: "AFK", fraction: total ? left / total : null, value: `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`, level: left < o.bad ? "bad" : "warn", alert: left < o.bad, empty: false };
		}
		default:
			return model;
	}
}

/** Reload layouts and settings when the server's overlay_version moved, except during a drag (it waits for the
 * drop). The first poll (seenVersion null) only records the version. */
/** A panel's zoom: the Size setting, at the screen height (size 1 is the game's panel size on a 1440 px high screen;
 * the game's HUD, and the grid, scale with the height too). Review 2026-12-21. */
export function panelZoom(scale, height) {
	return scale * height / 1440;
}

/** One tile's own width and height, as parts of its normal size: 1 unless its corner was dragged. `size` was both at
 * once (2026-12-23, before width and height were free). */
export const TILE_SHAPE = { w: [0.4, 3], h: [0.3, 3], step: 0.05 };
/** The narrowest a tile may get, as a part of its normal width: a wide one down to a single value (56 panel px). */
export const leastWidth = tile => Math.min(TILE_SHAPE.w[0], Number((56 / panelWidth(panelSlots(tile))).toFixed(2)));
const within = (value, [least, most]) => Math.max(least, Math.min(most, value));
export const tileShape = widget => ({
	w: within(Number(widget.w ?? widget.size) || 1, [leastWidth(widget.tile), TILE_SHAPE.w[1]]),
	h: within(Number(widget.h ?? widget.size) || 1, TILE_SHAPE.h),
});

/** The shape after the corner went from `from` to `to` (screen px from the panel's centre, which stays in place). */
export function draggedShape(shape, from, to, least = TILE_SHAPE.w[0]) {
	const along = (part, a, b) => {
		const wanted = Math.abs(a) > 1 ? part * b / a : part;
		return Math.round(wanted / TILE_SHAPE.step) * TILE_SHAPE.step;
	};
	return {
		w: Number(within(along(shape.w, from.x, to.x), [least, TILE_SHAPE.w[1]]).toFixed(2)),
		h: Number(within(along(shape.h, from.y, to.y), TILE_SHAPE.h).toFixed(2)),
	};
}

/** How large a panel's content is drawn, like the info tiles' (tiles.js fitTile): as large as the panel allows, smaller
 * only when it has to be. need: { w, h } of the content in panel px. With `keep` (the ring panels) it has the game's
 * size in a panel of normal shape: it only grows with the panel, and shrinks once it no longer fits. */
export function contentScale(box, base, need, keep = false) {
	const fits = Math.min(box.w * 0.92 / need.w, box.h * 0.84 / need.h);
	const larger = Math.max(1, Math.min(box.w / base.w, box.h / base.h));
	return keep ? Math.min(larger, fits) : Math.min(2 * larger, fits);
}

/** The arrangement of a panel's parts that lets them be largest. options: contents { w, h, ... } with the usual one first;
 * another one must gain a tenth, and with `now` (the one in use, at the same panel size) so must every change, or the
 * parts would jump about with the numbers. Returns the option's index. */
export function bestFit(box, base, options, keep = false, now = null) {
	const scales = options.map(need => contentScale(box, base, need, keep));
	const start = options[now] ? now : 0;
	return scales.reduce((best, scale, i) => scale > scales[best] * (best === start ? 1.1 : 1.001) ? i : best, start);
}

/** Room for a graph with the values, below or beside them: where it gets the most without the text losing more than a fifth.
 * needs: as for bestFit(). Returns { content, graph }, each { x, y, w, h } in panel px, or null: then the graph is left out. */
export function graphRoom(box, base, needs) {
	const larger = Math.max(1, Math.min(box.w / base.w, box.h / base.h)), side = 12;
	const scale = room => Math.max(...needs.map(need => contentScale(room, { w: room.w / larger, h: room.h / larger }, need)));
	const least = scale(box) * 0.8;
	let best = null;
	for (let part = 0.3; part < 0.9; part += 0.05) {
		const below = { content: { x: 0, y: 0, w: box.w, h: box.h * part }, graph: { x: side, y: box.h * part, w: box.w - 2 * side, h: box.h * (0.92 - part) } };
		const beside = { content: { x: 0, y: 0, w: box.w * part, h: box.h }, graph: { x: box.w * part, y: box.h * 0.14, w: box.w * (1 - part) - side, h: box.h * 0.72 } };
		for (const one of [below, beside]) {
			if (one.graph.w < 60 || one.graph.h < 20 || scale(one.content) < least) continue;
			if (!best || one.graph.w * one.graph.h > best.graph.w * best.graph.h) best = one;
		}
	}
	return best;
}

/** The ways to put values into rows: { w, h, columns }, all in one row first. rooms: each value's width; more than one
 * row has columns of the same width. row: a row's height, gap and rowGap: between columns and rows. */
export function cellRows(rooms, row, gap, rowGap) {
	const n = rooms.length, widest = Math.max(...rooms);
	const options = [{ w: rooms.reduce((sum, room) => sum + room, 0) + gap * (n - 1), h: row, columns: n }];
	for (let columns = n - 1; columns > 0; columns--) {
		const rows = Math.ceil(n / columns);
		if (rows === Math.ceil(n / (columns + 1)) && columns + 1 < n) options.pop();  // the same rows, but narrower
		options.push({ w: widest * columns + gap * (columns - 1), h: rows * row + (rows - 1) * rowGap, columns });
	}
	return options;
}

/** The in-game overlay tells the server its screen size again when the server has none (after a restart), at most
 * every 2 s. */
export function needsViewport(preview, viewport, lastSent, now) {
	return !preview && !viewport && now - lastSent >= 2000;
}

export function shouldReload(seenVersion, version, dragging) {
	return seenVersion !== null && version !== seenVersion && !dragging;
}

/** The page to draw: the in-game overlay always follows the game; the Overlay tab's preview only with Follow game
 * (and while the game reports no page it keeps the chosen one). */
export function pageToShow(preview, follow, chosen, telemetryPage) {
	if (!preview || follow) return telemetryPage || chosen;
	return chosen;
}

/** Edit mode: the preview always (drag and ×) except while the demo plays, the in-game overlay with F10. */
export function editingNow(preview, controlEditing, demo = false) {
	return preview ? !demo : controlEditing;
}

// ---- Wide panels (spec 2026-12-21-wide-overlay-panels) ------------------------------------------------------------

/** A tile's width in game panel slots; one slot is the small ring panel. */
export const panelSlots = tile => (OVERLAY_TILES[tile] && OVERLAY_TILES[tile].slots) || 1;
/** A panel's width in panel px: slots of the game's 123 px panel step, less the 20 px gap (1 slot = 103). */
export const panelWidth = slots => slots * 123 - 20;
/** A panel's height in panel px: the game's, or a tile's own multiple of it. */
export const panelHeight = tile => 142 * ((OVERLAY_TILES[tile] && OVERLAY_TILES[tile].high) || 1);

const two = n => String(n).padStart(2, "0");
function eta(seconds) {
	if (seconds == null) return "";
	const s = Math.max(0, Math.round(seconds)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
	return h ? `${h}:${two(m)}:${two(s % 60)}` : `${two(m)}:${two(s % 60)}`;
}
function distance(m) {
	if (m == null) return "";
	return m >= 1e9 ? `${num(m / 1e9, 1)} GM` : m >= 1e6 ? `${num(m / 1e6, 1)} MM` : m >= 1e3 ? `${num(m / 1e3, 0)} KM` : `${num(m, 0)} M`;
}

const QUANTUM_SAMPLE = { title: "» HURSTON", eta: "01:42", distance: "1.2 GM", bar: 0.6, status: "", state: "traveling" };

// ---- Flight panel ----

const FLIGHT_SAMPLE = { heading: 290, speed: 212, altitude: 1240, radar_altitude: 380, climb: 12, g: 2.1 };
const COMPASS_NAMES = { 0: "N", 45: "NE", 90: "E", 135: "SE", 180: "S", 225: "SW", 270: "W", 315: "NW" };

/** The compass strip's marks, every 5 degrees with a name or number every 15, from -60 to 420: past both ends, so
 * north has neighbours on both sides. */
export function compassMarks() {
	const marks = [];
	for (let deg = -60; deg <= 420; deg += 5) {
		const at = (deg + 360) % 360;
		marks.push({ deg, label: at % 15 ? "" : COMPASS_NAMES[at] || String(at).padStart(3, "0") });
	}
	return marks;
}

/** Where the strip goes for a heading: 0 to 360, and `jump` when it must not slide there (the first time, and across
 * north, where the strip starts over). */
export function compassShift(heading, previous = null) {
	const deg = ((heading % 360) + 360) % 360;
	return { deg, jump: previous == null || Math.abs(deg - previous) > 180 };
}

/** A whole number in at most five letters: 9999, 12.3K, 120K, 1.2M, 204M. */
function short(value) {
	if (value == null) return "";
	const size = Math.abs(value), part = (by, letter) => `${(value / by).toFixed(size / by >= 99.95 ? 0 : 1)}${letter}`;
	return size >= 999500 ? part(1e6, "M") : size >= 9999.5 ? part(1e3, "K") : String(Math.round(value));
}

function flightModel(base, info, editing, o) {
	const live = base.noShip ? null : info.flight;
	const flight = live || (editing ? FLIGHT_SAMPLE : null);
	const { heading = null, speed, altitude, radar_altitude: ground, climb, g } = flight || {};
	const dir = climb > 0.5 ? "up" : climb < -0.5 ? "down" : null, kmh = o.unit === "kmh";
	// In space there is no height: what the game doesn't send makes room, but the text keeps its size (`spare`: values that may come).
	const sent = { altitude: altitude != null, ground: ground != null, g: g != null };
	const on = ["speed", "altitude", "ground", "climb", "g"].filter(id => o[id]);
	const cells = [
		{ id: "speed", value: short(speed == null ? null : kmh ? speed * 3.6 : speed), unit: kmh ? "KM/H" : "SPEED M/S", widest: "00.0K" },
		{ id: "altitude", value: short(altitude), unit: "ALT M", widest: "00.0K" },
		{ id: "ground", value: short(ground), unit: "GROUND M", widest: "00.0K" },
		{ id: "climb", value: climb == null ? "" : short(Math.abs(climb)), unit: "CLIMB M/S", dir, arrow: true, widest: "000" },
		{ id: "g", value: g == null ? "" : g.toFixed(1), unit: "G", widest: "-0.0" },
	].filter(cell => on.includes(cell.id));
	return {
		...base, noShip: base.noShip && !flight, empty: !flight, heading: o.compass ? heading : null, compass: o.compass,
		hidden: Boolean(!o.landed && live && live.landed && !editing),
		cells: cells.filter(cell => sent[cell.id] ?? true), spare: cells.filter(cell => sent[cell.id] === false),
	};
}

// ---- Flight graph ----

const GRAPH_FRESH_S = 3;  // an older sample is not the value now
let graphSample = null;
/** What overlay-graph.js draws. data: graph-data.js. A value the game hasn't sent in that time (no height in space) makes room. */
function graphModel(base, info, editing, o, data) {
	const seconds = Number(o.seconds), has = one => one && one.now && one.samples.length && one.samples.at(-1)[0] >= one.now - seconds;
	const live = !base.noShip && has(data) ? data : null, flight = info && info.flight;
	const from = live || (editing ? graphSample || (graphSample = sampleGraph()) : null);
	const hidden = Boolean(!o.landed && !base.noShip && flight && flight.landed && !editing);
	if (!from) return { ...base, empty: true, hidden, lanes: [] };
	const start = from.now - seconds, last = from.samples.at(-1), fresh = from.now - last[0] <= GRAPH_FRESH_S;
	const speed = value => o.unit === "kmh" ? value * 3.6 : value, same = value => value;
	const chosen = [["speed", 1, o.unit === "kmh" ? "KM/H" : "SPEED M/S", speed], ["altitude", 2, "ALT M", same], ["ground", 3, "GROUND M", same]].filter(([id]) => o[id]);
	const sent = chosen.filter(([, at]) => from.samples.some(sample => sample[0] >= start && sample[at] != null));
	const lanes = sent.map(([id, at, unit, turn]) => {
		const say = value => value == null ? "" : short(turn(value));
		return { id, at, unit, say, value: fresh ? say(last[at]) : "" };
	});
	return { ...base, noShip: false, hidden, empty: !lanes.length, lanes, seconds, show: o, data: { ...from, events: from.events.filter(([, kind]) => EVENTS[kind]) } };
}

// ---- Flight display ----

/** What overlay-display.js draws: the scales' values and texts, and whether the ship is too low. */
function displayModel(base, info, editing, memory, o) {
	const live = base.noShip ? null : info.flight, flight = live || (editing ? { ...FLIGHT_SAMPLE, gear: "retracted" } : null);
	const hidden = Boolean(!o.landed && live && live.landed && !editing);
	if (!flight) return { ...base, empty: true, hidden };
	const values = displayValues(flight, { unit: o.unit, warn: o.warn }, memory), say = value => value == null ? "" : brief(value).toUpperCase();
	return { ...base, noShip: false, hidden, empty: !["speed", "altitude", "heading", "ground", "low"].some(key => o[key]), show: o, values, low: values.low,
		speed: say(values.speed), altitude: say(values.altitude), height: say(values.ground), heading: flight.heading || 0 };
}

// ---- Landing panel ----

/** The panel comes up low and slow (or low with the gear down) and goes away a little later than it came, so it doesn't
 * flicker at the limit. After touchdown it says so for a moment. The limits are the tile's settings. */
const HIDE_ABOVE = 1.2, HIDE_FASTER = 4 / 3;  // times the height and the speed it shows at
/** Flying with the gear still down: said after a while at speed, so a normal take-off passes without it. */
export const GEAR_DOWN = { faster: 120, until: 90, afterMs: 3000 };
const LANDING_SAMPLE = { ground: 64, sink: 4.2, gear: "deployed" };
const GEAR_WORDS = { deployed: ["DOWN", "good"], deploying: ["MOVING", "warn"], retracting: ["MOVING", "warn"], retracted: ["UP", null] };

function landingModel(base, info, editing, memory, now, o) {
	const f = base.noShip ? null : info.flight;
	if (memory.at != null && now - memory.at > 2000) Object.assign(memory, { shown: false, landedAt: null, fastSince: null });  // another page was shown meanwhile
	memory.at = now;
	const cells = (ground, sink, gear, tones = {}) => [
		{ id: "ground", value: ground == null ? "" : short(ground), unit: "HEIGHT M", tone: tones.ground, widest: "0000" },
		{ id: "sink", value: sink == null ? "" : num(Math.abs(sink), 1), unit: sink < -0.05 ? "CLIMB M/S" : "SINK M/S", tone: tones.sink, widest: "00.0", widestUnit: "CLIMB M/S" },
		{ id: "gear", value: gear ? GEAR_WORDS[gear][0] : "", unit: "GEAR", tone: tones.gear !== undefined ? tones.gear : gear ? GEAR_WORDS[gear][1] : null, widest: "MOVING" },
	].filter(cell => o[cell.id]);
	const height = ground => o.bar ? Math.min(1, ground / o.below) : null;
	const model = { ...base, title: "LANDING", tone: null, alert: false, bar: null };
	const away = () => editing
		? { ...model, noShip: false, cells: cells(LANDING_SAMPLE.ground, LANDING_SAMPLE.sink, LANDING_SAMPLE.gear), bar: height(LANDING_SAMPLE.ground) }
		: { ...model, noShip: false, hidden: true, cells: cells(null, null, null) };
	if (!f) {
		memory.shown = false;
		memory.fastSince = null;
		return away();
	}
	const gear = GEAR_WORDS[f.gear] ? f.gear : null;
	if (f.landed) {
		memory.fastSince = null;
		if (memory.shown && memory.landedAt == null) memory.landedAt = now;
		if (memory.landedAt == null || now - memory.landedAt > o.stay * 1000) {
			memory.shown = false;
			return away();
		}
		return { ...model, title: "LANDED", tone: "good", cells: cells(0, 0, gear), bar: height(0) };
	}
	memory.landedAt = null;
	const ground = f.radar_altitude > 0 ? f.radar_altitude : null;  // 0: nothing under the ship
	const down = gear === "deployed" || gear === "deploying";
	memory.shown = ground != null && ground < o.below * (memory.shown ? HIDE_ABOVE : 1)
		&& (down || (f.speed || 0) < o.slower * (memory.shown ? HIDE_FASTER : 1));
	const flying = o.geardown && gear === "deployed" && (f.speed || 0) > (memory.fastSince == null ? GEAR_DOWN.faster : GEAR_DOWN.until);
	memory.fastSince = flying ? memory.fastSince ?? now : null;
	if (!memory.shown) {
		if (!flying || now - memory.fastSince < GEAR_DOWN.afterMs) return away();
		return { ...model, title: "GEAR DOWN", tone: "warn", alert: true, cells: cells(ground, -(f.climb || 0), gear) };
	}
	const sink = -(f.climb || 0), seconds = sink > 1 ? ground / sink : Infinity;
	const gearUp = o.gearwarn && gear === "retracted" && ground < o.gearbelow && sink > -0.5;  // not while taking off
	const fast = seconds < o.fast ? "bad" : seconds < o.fast * 2 ? "warn" : null;
	return {
		...model, bar: height(ground),
		title: fast === "bad" ? "TOO FAST" : gearUp ? "GEAR UP" : "LANDING",
		tone: fast === "bad" || gearUp ? "bad" : null, alert: fast === "bad" || gearUp,
		cells: cells(ground, sink, gear, { sink: fast, ...(gearUp ? { gear: "bad" } : {}) }),
	};
}

// ---- Zone notice ----

export const ZONE = { settleMs: 1000 };

/** Watch the armistice and the jurisdiction (call it on every update, whatever page is shown). The first values are
 * only remembered; a change must last settleMs, then it is news (the tile's settings say for how long). No location data: nothing changes. */
export function trackZone(memory, you, now) {
	if (!you || you.armistice == null) return;
	for (const [key, value] of [["armistice", Boolean(you.armistice)], ["jurisdiction", you.jurisdiction || ""]]) {
		const seen = memory[key] || (memory[key] = { value, since: null, next: value, at: null });
		if (value === seen.value) {
			seen.since = null;
		} else if (seen.since == null || seen.next !== value) {
			Object.assign(seen, { since: now, next: value });
		} else if (now - seen.since >= ZONE.settleMs) {
			Object.assign(seen, { value, since: null, at: now });
		}
	}
}

// ---- Scan signature ----

/** What a signature stands for, in words: { title: the number, main: "3× BEXALITE", more: how many other readings fit }. */
export function scanText(scan) {
	const [first, ...others] = scan.matches;
	return { title: scan.signature.toLocaleString("en-US"), main: first ? `${first.count}× ${first.name}` : "", more: others.map(match => `${match.count}× ${match.name}`) };
}

const SCAN_SAMPLE = { signature: 10800, matches: [{ name: "Bexalite", count: 3, ship: true }] };

function scanModel(base, info, editing, memory, now, o) {
	const live = info && info.scan;
	if (live) Object.assign(memory, { scan: live, seen: now });
	const kept = memory.scan && now - memory.seen < o.stay * 1000 ? memory.scan : null;
	const scan = live || kept || (editing ? SCAN_SAMPLE : null);
	if (!scan) return { ...base, title: "", main: "", tone: null, hidden: true };
	const { title, main, more } = scanText(scan);
	return { ...base, title: o.value ? title : "", main: o.name ? main.toUpperCase() || "UNKNOWN" : "", lines: o.others ? more.slice(0, 2).map(text => text.toUpperCase()) : [], tone: null };
}

function zoneModel(base, editing, memory, now, you, o) {
	const news = key => memory[key] && memory[key].at != null && now - memory[key].at < o.stay * 1000 ? memory[key] : null;
	const armistice = o.armistice && news("armistice"), law = o.law && news("jurisdiction");
	const place = you && you.location ? you.location.toUpperCase() : "";
	const say = (title, main, tone) => ({ ...base, title: o.title ? title : "", main, tone });
	if (!armistice && !law) {
		const known = you && you.armistice != null;
		if (!editing && !(o.show === "always" && known)) return { ...say("", "", null), hidden: true };
		// To place the panel: where the player is, or a sample without the game
		if (!known) return say("HURSTON DYNAMICS", "ARMISTICE ZONE", "good");
		if (!o.armistice) return say(place || "ZONE", (you.jurisdiction || "No jurisdiction").toUpperCase(), null);
		return say(place || "ZONE", you.armistice ? "ARMISTICE ZONE" : "NO ARMISTICE", you.armistice ? "good" : null);
	}
	const name = law && (law.value || "No jurisdiction").toUpperCase();
	if (!armistice) return say("JURISDICTION", name, null);
	return say(name || place || "ZONE", armistice.value ? "ARMISTICE ZONE" : "ARMISTICE ENDED", armistice.value ? "good" : "warn");
}

// ---- Values side by side: what the game itself doesn't keep on screen ----

const signed = value => `${value > 0 ? "+" : value < 0 ? "-" : ""}${Math.abs(value).toLocaleString("en-US")}`;
const VALUES_SAMPLE = {
	you: { uec: 1284500, uec_session: 12400, session_minutes: 95, food_minutes: 130, water_minutes: 38 },
	performance: { server_fps: 28, ping_ms: 34, loss_percent: 0, hitches: 2, server_max_ms: 48, shard: "Shard" },
};

/** Balance, Time, Food and water left, Server. In edit mode missing values are samples. */
function valuesModel(tile, base, info, editing, memory, now, o) {
	const pick = (part, key) => ((info && info[part]) || {})[key] ?? (editing ? VALUES_SAMPLE[part][key] : null);
	const you = key => pick("you", key), game = key => pick("performance", key);
	const cells = [];
	const add = (id, value, unit, tone = null) => { if (o[id]) cells.push({ id, value, unit, tone }); };
	const over = (value, warn, bad) => value == null ? null : value > bad ? "bad" : value > warn ? "warn" : null;
	let shown = true, title = "";
	if (tile === "balance") {
		const change = you("uec_session"), uec = you("uec");
		if (o.show === "change") {
			shown = lingers(memory, Boolean(uec && memory.uec && memory.uec !== uec), now, o.stay);
			memory.uec = uec || memory.uec;
		}
		add("balance", uec ? uec.toLocaleString("en-US") : "", "AUEC");
		add("session", change == null ? "" : signed(change), "THIS SESSION", change > 0 ? "good" : change < 0 ? "bad" : null);
	} else if (tile === "time") {
		const clock = new Date(now), hours = clock.getHours(), half = o.hours === "12";
		add("clock", `${half ? hours % 12 || 12 : two(hours)}:${two(clock.getMinutes())}${o.seconds ? `:${two(clock.getSeconds())}` : ""}${half ? hours < 12 ? " AM" : " PM" : ""}`, "TIME");
		add("played", hoursMinutes(you("session_minutes")), "PLAYED");
	} else if (tile === "supplies") {
		const food = you("food_minutes"), water = you("water_minutes");
		const level = minutes => minutes == null ? null : minutes < o.bad ? "bad" : minutes < o.limit ? "warn" : null;
		add("food", hoursMinutes(food), "FOOD LEFT", level(food));
		add("water", hoursMinutes(water), "WATER LEFT", level(water));
		if (o.show === "low") shown = cells.some(cell => cell.tone);
	} else {
		const fps = game("server_fps"), ping = game("ping_ms"), loss = game("loss_percent");
		add("fps", fps == null ? "" : String(Math.round(fps)), "SERVER FPS", fps == null ? null : fps < o.limit / 2 ? "bad" : fps < o.limit ? "warn" : null);
		add("ping", ping == null ? "" : String(Math.round(ping)), "PING MS", over(ping, o.slow, o.slow * 2));
		add("loss", loss == null ? "" : `${num(loss, loss && loss < 10 ? 1 : 0)}%`, "LOSS", over(loss, 1, 5));
		if (o.show === "bad") shown = cells.some(cell => cell.tone);
		const hitches = game("hitches"), slowest = game("server_max_ms");
		add("hitches", hitches == null ? "" : String(hitches), "HITCHES");
		add("slowest", slowest == null ? "" : String(Math.round(slowest)), "SLOWEST MS");
		if (o.shard) title = (game("shard") || "").toUpperCase();
	}
	const empty = !title && cells.every(cell => !cell.value);
	return { ...base, values: true, title, cells, empty, hidden: (empty || !shown) && !editing };
}

/** What a wide panel shows: { title, lines, main, side, bar, cells, tone, alert, hidden }, each only when the tile has it.
 * `memory`: the caller's object per tile (the last destination name, the trip's start, how long to stay).
 * `o`: the tile's settings (overlay-tiles.js). In edit mode an empty or hidden panel shows sample values. */
export function wideModel(tile, info, { editing = false, options = tileOptions(tile), memory = {}, now = Date.now(), graph = null } = {}) {
	const o = options, ship = (info && info.ship) || {};
	const base = { kind: tile, empty: false, noShip: false, hidden: false };
	if (tile === "flight") return flightModel({ ...base, noShip: !ship.name }, info, editing, o);
	if (tile === "graph") return graphModel({ ...base, noShip: !ship.name }, info, editing, o, graph);
	if (tile === "flight_display") return displayModel({ ...base, noShip: !ship.name }, info, editing, memory, o);
	if (tile === "landing") return landingModel({ ...base, noShip: !ship.name }, info, editing, memory, now, o);
	if (tile === "zone") return zoneModel(base, editing, memory, now, info && info.you, o);
	if (tile === "scan") return scanModel(base, info, editing, memory, now, o);
	if (tile === "quantum") return quantumModel(base, info, editing, memory, o);
	if (!MODELS[tile]) return valuesModel(tile, base, info, editing, memory, now, o);
	const parts = from => ({ ...from, ship: (from && from.ship) || {}, you: (from && from.you) || {}, flight: (from && from.flight) || null });
	const live = MODELS[tile](parts(info), o, memory, now, graph);
	if (live && !live.hidden) return { ...base, ...live };
	if (!editing) return { ...base, ...live, hidden: true };
	const sample = SAMPLES[tile] && MODELS[tile](parts(SAMPLES[tile]), o, {}, now);
	return { ...base, ...(sample || { title: OVERLAY_TILES[tile].label.toUpperCase() }), alert: false, hidden: false };
}

function quantumModel(base, info, editing, memory, o) {
	const ship = (info && info.ship) || {};
	const blank = { ...base, title: "", eta: "", distance: "", bar: null, status: "", state: null };
	const show = model => ({ ...model, title: o.title ? model.title : "", distance: o.distance ? model.distance : "", bar: o.bar ? model.bar : null });
	const sample = () => show({ ...blank, ...QUANTUM_SAMPLE });
	const q = info && info.quantum;
	if (!ship.name || !q) return editing ? sample() : { ...blank, noShip: !ship.name, empty: true };
	if (q.destination) memory.destination = q.destination;
	else if (q.state === "idle" || q.state === "off") memory.destination = null;
	if (q.state !== "traveling") memory.start = null;
	const target = q.destination || memory.destination;
	const model = { ...blank, state: q.state, title: target ? `» ${target.toUpperCase()}` : "QUANTUM" };
	if (q.state === "traveling") {
		if (q.remaining_m != null) memory.start = Math.max(memory.start || 0, q.remaining_m);
		const bar = q.remaining_m != null && memory.start ? 1 - q.remaining_m / memory.start : null;
		return show({ ...model, eta: eta(q.eta_seconds), distance: distance(q.remaining_m), bar });
	}
	const spool = q.spool || 0, calibration = q.calibration || 0;
	// Cooldown: no bar. The telemetry has no cooldown progress, and spool and calibration fill long before it ends.
	if (q.state === "cooldown") return o.cooldown || editing ? show({ ...model, status: "COOLDOWN" }) : { ...model, hidden: true };
	// Spooled once, the drive stays so while idle: outside NAV mode that is nothing to show.
	const resting = q.state === "idle" && spool >= 1 && !calibration && (ship.mode && ship.mode.mode) !== "nav";
	if (!resting && (q.state === "aligning" || spool > 0)) {
		// Each stage fills its own bar from 0 (user, 2026-12-21)
		if (spool < 1) return show({ ...model, status: "SPOOLING", bar: spool });
		if (!calibration) return show({ ...model, status: "SPOOLED", bar: 1 });  // waits for a target
		if (calibration < 1) return show({ ...model, status: "CALIBRATING", bar: calibration });
		return show({ ...model, status: "READY", bar: 1 });
	}
	// Idle or off: hidden unless the setting shows it (or edit mode, to place it)
	if (!o.idle) return editing ? sample() : { ...model, hidden: true };
	return show({ ...model, status: q.state === "off" ? "OFF" : "READY" });
}
