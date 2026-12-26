// The overlay tiles that watch for something and speak up (2026-12-23): injuries, combat, warnings, changes,
// surroundings, boost, contract, weapons and fuel. Each gets the telemetry's info, its own settings (overlay-tiles.js), a memory of
// its own and the time, and returns what to show. Pure: Node tests import it; overlay-logic.js wideModel() calls it.
import { fpsStats, sampleFps } from "./performance-tile.js";
import { hpLevel } from "./tile-logic.js";

const pct = value => value == null ? "" : `${Math.round(value * 100)}%`;
const tone = (value, warn, bad) => value == null ? null : value < bad / 100 ? "bad" : value < warn / 100 ? "warn" : null;
const two = n => String(n).padStart(2, "0");
export const hoursMinutes = minutes => minutes == null ? "" : `${Math.floor(minutes / 60)}:${two(Math.floor(minutes) % 60)}`;
export const degrees = (celsius, unit, digits = 0) => celsius == null ? "" : unit === "f" ? `${(celsius * 1.8 + 32).toFixed(digits)} °F` : `${celsius.toFixed(digits)} °C`;

// A cell's `widest`: the longest text its value normally has. The panel keeps that much room for it, so the text is as large
// as it can be and doesn't change its size with every new number. `spare`: cells that may still come, to keep their room.

/** True while `active`, and `seconds` longer. */
export function lingers(memory, active, now, seconds) {
	if (active) memory.until = now + seconds * 1000;
	return active || memory.until != null && now < memory.until;
}

const SIDES = { 1: ["SHIELD"], 2: ["FRONT", "BACK"], 4: ["FRONT", "BACK", "LEFT", "RIGHT"] };

function combat({ ship }, o, memory, now) {
	if (!ship.name) return null;
	const damage = ship.damage, faces = ship.shield_faces || [], names = SIDES[faces.length] || [];
	const lit = id => (ship.warnings || []).some(light => light.id === id);
	const fresh = damage && damage.age_ms < 2000;
	if (fresh) memory.hit = damage.hull ? "HULL HIT" : damage.faces.length ? `HIT ${damage.faces.map(i => names[i]).filter(Boolean).join(", ")}` : memory.hit;
	const missile = o.missile && lit("misl"), fire = lit("hit") || fresh;
	const shown = lingers(memory, missile || fire, now, o.stay);
	if (!shown) memory.hit = null;
	const cells = [];
	if (o.sides) faces.forEach((hp, i) => names[i] && cells.push({ id: names[i].toLowerCase(), value: pct(hp), unit: names[i], tone: warnOf(hpLevel(hp)), widest: "000%" }));
	if (o.hull) cells.push({ id: "hull", value: pct(ship.health), unit: "HULL", tone: warnOf(hpLevel(ship.health)), widest: "000%" });
	const title = missile ? "MISSILE" : shown ? memory.hit || "UNDER FIRE" : "SHIELDS";
	return { title: o.title ? title : null, tone: missile || shown && damage && damage.hull ? "bad" : shown ? "warn" : null, alert: o.flash && (missile || fire), cells, hidden: o.show !== "always" && !shown };
}
const warnOf = level => level === "good" ? null : level;

const LIGHT_WORDS = { pwr: "POWER", wpn: "WEAPONS", thr: "THRUSTERS", shld: "SHIELDS", cool: "COOLING", qdrv: "QUANTUM DRIVE", radr: "RADAR", prox: "PROXIMITY", hit: "UNDER FIRE", misl: "MISSILE" };

function warnings({ ship }, o) {
	const lit = (ship.warnings || []).filter(light => o[light.id] && (o.level === "minor" || light.level === "major"));
	if (!ship.name || !lit.length) return null;
	const major = lit.filter(light => light.level === "major"), first = [...major, ...lit.filter(light => light.level !== "major")];
	const words = first.slice(0, 3).map(light => LIGHT_WORDS[light.id]);
	return { title: o.title ? (major.length ? "WARNING" : "CAUTION") : null, main: words.join(", ") + (first.length > 3 ? ` +${first.length - 3}` : ""), tone: major.length ? "bad" : "warn", alert: o.flash && lit.some(light => light.flashing) };
}

function medical({ you }, o, memory, now) {
	if (you.health == null) return null;
	const state = you.state || {}, hit = state.hit_ms != null;
	const low = you.health < o.limit / 100;
	const hurt = Boolean(state.down || hit || state.bleeding || state.healing);
	if (hit) memory.hit = Math.round(state.hit_amount * 100);
	const shown = lingers(memory, hurt || low, now, o.stay);
	const title = state.down ? state.down.toUpperCase() : hit ? `HIT -${memory.hit}%` : state.bleeding ? "BLEEDING" : state.healing ? "HEALING" : low ? "INJURED" : "HEALTH";
	const cells = [];
	if (o.health) cells.push({ id: "health", value: pct(you.health), unit: "HEALTH", tone: tone(you.health, 40, 20), widest: "000%" });
	if (o.heart) cells.push({ id: "heart", value: you.heart_rate ? String(Math.round(you.heart_rate)) : "", unit: "BPM", widest: "000" });
	if (o.temp) cells.push({ id: "temp", value: degrees(you.body_temperature, "c", 1), unit: "BODY", tone: you.body_temperature < 35 || you.body_temperature > 39 ? "bad" : null, widest: "00.0 °C" });
	return { title, tone: state.down || hit || state.bleeding || low ? "bad" : state.healing ? "good" : null, alert: o.flash && Boolean(state.bleeding || state.down), ...(o.bar ? { bar: you.health } : {}), cells, hidden: o.show !== "always" && !shown };
}

function environment({ you }, o) {
	const t = you.outside_temperature;
	if (t == null && you.breathable == null) return null;
	const cold = t != null && t < o.cold, hot = t != null && t > o.hot, noAir = you.breathable === false, rays = you.radiation > 0;
	const vacuum = noAir && you.pressure != null && you.pressure < 0.05;
	const dangers = [noAir && (vacuum ? "NO AIR" : "TOXIC AIR"), rays && "RADIATION", hot && "HOT", cold && "COLD"].filter(Boolean);
	const cells = [];
	if (o.temp) cells.push({ id: "temp", value: degrees(t, o.unit), unit: "OUTSIDE", tone: hot || cold ? "bad" : null, widest: "-000 °C" });
	if (o.pressure) cells.push({ id: "pressure", value: you.pressure == null ? "" : you.pressure.toFixed(2), unit: "BAR", tone: vacuum ? "bad" : null, widest: "0.00" });
	if (o.radiation) cells.push({ id: "radiation", value: you.radiation == null ? "" : you.radiation.toFixed(1), unit: "REM/S", tone: rays ? "bad" : null, widest: "0.0" });
	if (o.gravity) cells.push({ id: "gravity", value: you.gravity == null ? "" : you.gravity.toFixed(1), unit: "G", widest: "0.0" });
	const seated = o.onfoot && you.seat && you.seat !== "On foot" && you.seat !== "In space (EVA)";
	return { title: dangers.join(", ") || "SAFE", tone: dangers.length ? "bad" : "good", cells, hidden: seated || o.show !== "always" && !dangers.length };
}

function weapons({ ship, weapons: data }, o) {
	if (!data || !ship.name) return null;
	const count = key => data.weapons.reduce((sum, group) => sum + group[key], 0);
	const { decoy, noise } = data.countermeasures, few = value => value != null && value < o.limit;
	const cells = [];
	if (o.ready && count("count")) cells.push({ id: "ready", value: `${count("ready")}/${count("count")}`, unit: "READY", tone: count("ready") === 0 ? "bad" : null, widest: `${count("count")}/${count("count")}`.replace(/\d/g, "0") });
	if (o.decoy && decoy != null) cells.push({ id: "decoy", value: String(decoy), unit: "DECOYS", tone: decoy === 0 ? "bad" : few(decoy) ? "warn" : null, widest: "00" });
	if (o.noise && noise != null) cells.push({ id: "noise", value: String(noise), unit: "NOISE", tone: noise === 0 ? "bad" : few(noise) ? "warn" : null, widest: "00" });
	if (!cells.length) return null;
	return { cells, hidden: o.show === "low" && !(o.decoy && few(decoy) || o.noise && few(noise)) };
}

function range({ ship }, o) {
	const h = ship.hydrogen_fuel, q = ship.quantum_fuel;
	if (!ship.name || h == null && q == null) return null;
	const cells = [], left = { id: "time", value: hoursMinutes(ship.hydrogen_minutes), unit: "TIME LEFT", tone: tone(h, o.limit, o.bad), widest: "00:00" };
	const known = ship.hydrogen_minutes != null;  // after two minutes of flight; until then its room stays free
	if (o.hydrogen) cells.push({ id: "hydrogen", value: pct(h), unit: "HYDROGEN", tone: tone(h, o.limit, o.bad), widest: "000%" });
	if (o.time && known) cells.push(left);
	if (o.quantum) cells.push({ id: "quantum", value: pct(q), unit: "QUANTUM", tone: tone(q, o.limit, o.bad), widest: "000%" });
	const low = (on, value) => on && value != null && value < o.limit / 100;
	return { cells, spare: o.time && !known ? [left] : [], hidden: o.show === "low" && !low(o.hydrogen || o.time, h) && !low(o.quantum, q) };
}

function boost({ ship }, o, memory, now) {
	const b = ship.name && ship.boost;
	if (!b) return null;
	const level = b.critical ? "bad" : tone(b.reserves, o.warn, o.bad);
	const shown = lingers(memory, b.engaged || b.reserves < 0.98, now, o.stay);
	return { title: o.text ? (b.critical ? "BOOST CRITICAL" : b.engaged ? "BOOSTING" : "BOOST") : null, tone: level, ...(o.bar ? { bar: b.reserves } : {}), cells: o.value ? [{ id: "reserves", value: pct(b.reserves), unit: "", tone: level, widest: "000%" }] : [], hidden: o.show !== "always" && !shown };
}

const CHANGES = {
	gear: ["LANDING GEAR", ({ flight }) => ({ deployed: "DOWN", retracted: "UP" })[flight.gear]],
	coupled: ["FLIGHT", ({ flight }) => flight.assists && flight.assists.coupled != null ? flight.assists.coupled ? "COUPLED" : "DECOUPLED" : null],
	mode: ["MASTER MODE", ({ ship }) => ship.mode && ship.mode.mode && ship.mode.spooled !== false ? ship.mode.mode.toUpperCase() : null],
	cruise: ["CRUISE CONTROL", onOff("cruise")], vtol: ["VTOL", ({ flight }) => ({ deployed: "ON", retracted: "OFF" })[flight.vtol]],
	esp: ["ESP", onOff("esp")], g_safe: ["G-SAFE", onOff("g_safe")],
	doors: ["DOORS", ({ ship }) => ship.doors ? ship.doors.toUpperCase() : null],
};
function onOff(key) { return ({ flight }) => flight.assists && flight.assists[key] != null ? flight.assists[key] ? "ON" : "OFF" : null; }

function changes(info, o, memory, now) {
	if (!info.ship.name || !info.flight) { memory.ship = null; return null; }
	const fresh = memory.ship !== info.ship.name;  // another ship: its states are not news
	if (fresh) Object.assign(memory, { ship: info.ship.name, seen: {}, news: null });
	for (const [key, [title, read]] of Object.entries(CHANGES)) {
		const value = read(info);
		if (value == null) continue;  // moving, or not sent: keep the last known
		if (memory.seen[key] != null && memory.seen[key] !== value && o[key]) memory.news = { title, main: value, until: now + o.stay * 1000 };
		memory.seen[key] = value;
	}
	const news = memory.news;
	if (!news || now >= news.until) return null;
	return { title: o.title ? news.title : null, main: news.main, tone: ["DECOUPLED", "OPEN"].includes(news.main) ? "warn" : ["COUPLED", "ON", "DOWN"].includes(news.main) ? "good" : null };
}

/** Text in lines of at most `width` letters, broken at spaces; what doesn't fit in `most` lines ends in "…". */
export function wrap(text, width, most) {
	const lines = [""];
	for (const word of text.split(/\s+/).filter(Boolean)) {
		const line = lines.at(-1);
		if (line && line.length + 1 + word.length > width) lines.push(word);
		else lines[lines.length - 1] = line ? `${line} ${word}` : word;
	}
	const shown = lines.slice(0, most).map(line => line.length > width ? line.slice(0, width - 1) + "…" : line);
	if (lines.length > most) shown[most - 1] = shown[most - 1].slice(0, width - 1).replace(/[\s,.]+$/, "") + "…";
	return shown.filter(Boolean);
}

function contract({ contract: c }, o, memory, now) {
	if (!c) { memory.key = null; return null; }
	const key = `${c.title}|${c.objective}|${c.done}`;
	const changed = memory.key !== undefined && memory.key !== null && memory.key !== key || memory.key === null;
	memory.key = key;
	const shown = lingers(memory, changed, now, o.stay);
	const left = c.ends_at_unix_ms ? Math.max(0, c.ends_at_unix_ms - now) / 60000 : null;
	const total = c.total || 0;
	return {
		title: o.title ? wrap(c.title || "CONTRACT", 34, 1)[0] : null, lines: o.objective && c.objective ? wrap(c.objective, 38, 2) : [],
		main: o.progress && total ? `${c.done}/${total}` : "", side: o.timer && left != null ? hoursMinutes(left) : "", sideTone: left != null && left < 10 ? "bad" : null,
		...(o.progress && total ? { bar: c.done / total } : {}), hidden: o.show === "change" && !shown,
	};
}

// ---- Performance: only while the game's telemetry debug info is on ----

const above = (value, warn, bad) => value == null ? null : value > bad ? "bad" : value > warn ? "warn" : null;

/** history: the frames per second of the last half hour (graph-data.js), or the sample's own. */
function performance({ performance: p, fps_graph }, o, memory, now, history) {
	if (!p || !p.fps) return null;
	const level = p.fps < o.bad ? "bad" : p.fps < o.warn ? "warn" : null, cells = [];
	if (o.fps) cells.push({ id: "fps", value: String(Math.round(p.fps)), unit: "FPS", tone: level, widest: "000" });
	if (o.frame) cells.push({ id: "frame", value: p.frame_ms ? p.frame_ms.toFixed(1) : "", unit: "FRAME MS", tone: o.fps ? null : level, widest: "00.0" });
	const [name, ms] = [["MAIN", p.main_ms], ["RENDER", p.render_ms], ["GPU", p.gpu_ms]].reduce((most, part) => (part[1] || 0) > most[1] ? part : most, ["", 0]);
	if (o.slowest) cells.push({ id: "slowest", value: ms ? name : "", unit: "SLOWEST", widest: "RENDER" });
	const data = fps_graph || history, seconds = Number(o.seconds), ready = data && data.now;
	const seen = ready && (o.high || o.low || o.low1) && fpsStats(data.samples, data.now - seconds) || {};
	for (const [id, unit] of [["high", "HIGH"], ["low", "LOW"], ["low1", "1% LOW"]]) if (o[id]) cells.push({ id, value: seen[id] ? String(Math.round(seen[id])) : "", unit, widest: "000" });
	const shown = lingers(memory, level != null, now, o.stay);
	return { cells, ...(o.graph && ready ? { graph: { data: { now: data.now, samples: data.samples }, seconds } } : {}), hidden: o.show === "bad" && !shown };
}

const bits = (id, bps, word) => bps >= 1e6 ? { id, value: (bps / 1e6).toFixed(1), unit: `${word} MBIT`, widest: "000", widestUnit: `${word} MBIT` } : { id, value: bps == null ? "" : String(Math.round(bps / 1e3)), unit: `${word} KBIT`, widest: "000", widestUnit: `${word} MBIT` };

function network({ performance: p }, o, memory, now) {
	if (!p || p.ping_ms == null) return null;
	const loss = p.loss_percent, cells = [];
	const pingTone = above(p.ping_ms, o.warn, o.bad), lossTone = above(loss, o.losswarn, o.lossbad);
	if (o.ping) cells.push({ id: "ping", value: String(Math.round(p.ping_ms)), unit: "PING MS", tone: pingTone, widest: "000" });
	if (o.loss) cells.push({ id: "loss", value: loss == null ? "" : `${loss.toFixed(loss && loss < 10 ? 1 : 0)}%`, unit: "LOSS", tone: lossTone, widest: "0.0%" });
	if (o.down) cells.push(bits("down", p.in_bps, "DOWN"));
	if (o.up) cells.push(bits("up", p.out_bps, "UP"));
	const shown = lingers(memory, Boolean(pingTone || lossTone), now, o.stay);
	return { cells, hidden: o.show === "bad" && !shown };
}

function vram({ performance: p }, o, memory, now) {
	if (!p || p.vram_used_mb == null) return null;
	const part = p.vram_budget_mb ? p.vram_used_mb / p.vram_budget_mb : null, gb = mb => (mb / 1024).toFixed(1);
	const level = above(part, o.warn / 100, o.bad / 100), percent = o.unit === "pct";
	const cells = o.value ? [{ id: "used", value: percent ? pct(part) : gb(p.vram_used_mb), unit: percent ? "USED" : part == null ? "GB" : `OF ${gb(p.vram_budget_mb)} GB`, tone: level, widest: percent ? "000%" : "00.0" }] : [];
	const shown = lingers(memory, level != null, now, o.stay);
	return { title: o.text ? "VIDEO MEMORY" : null, tone: level, ...(o.bar && part != null ? { bar: part } : {}), cells, hidden: o.show === "bad" && !shown };
}

export const MODELS = { combat, warnings, medical, environment, weapons, range, boost, changes, contract, performance, network, vram };

/** What each shows in edit mode when it has nothing to say, to place it. */
const SHIP = { name: "SAMPLE", health: 0.81, shield_faces: [0.35, 1, 0.62, 1], hydrogen_fuel: 0.46, quantum_fuel: 0.72, hydrogen_minutes: 74, boost: { engaged: true, reserves: 0.55 }, mode: null,
	damage: { age_ms: 0, faces: [0], hull: false }, warnings: [{ id: "misl", level: "major", flashing: false }] };
const PERFORMANCE = { fps: 72, frame_ms: 13.9, main_ms: 11.2, render_ms: 8.9, gpu_ms: 13.1, vram_used_mb: 9400, vram_budget_mb: 15200, ping_ms: 34, loss_percent: 0, in_bps: 312000, out_bps: 74000 };
let fpsSample = null;
export const SAMPLES = {
	combat: { ship: { ...SHIP, warnings: [{ id: "hit", level: "major" }] } }, warnings: { ship: SHIP }, weapons: { ship: SHIP, weapons: { weapons: [{ count: 6, ready: 4 }], countermeasures: { decoy: 24, noise: 6 } } },
	medical: { you: { health: 0.44, heart_rate: 132, body_temperature: 36.8, state: { bleeding: true } } },
	environment: { you: { outside_temperature: -86, pressure: 0.01, radiation: 0, gravity: 0.2, breathable: false } },
	range: { ship: SHIP }, boost: { ship: SHIP },
	...Object.fromEntries(["network", "vram"].map(tile => [tile, { performance: PERFORMANCE }])),
	performance: { performance: PERFORMANCE, get fps_graph() { return fpsSample || (fpsSample = sampleFps()); } },
	contract: { contract: { title: "Clear the outpost", objective: "Defeat the remaining hostiles at the relay station", done: 2, total: 5, ends_at_unix_ms: null } },
};
