// Info tiles: one renderer for the Info view and for info tiles placed on button pages.
// Icons come from src/web/sc-icons/ (copied from the player's own game by scripts/extract_icons.py);
// when that folder is missing the tiles still work, just without icons.
import { hitSides } from "./combat-text.js";
import { GRID, api, withToken } from "./core.js";
import { ACTIVITY_PARTS, ActivityData, drawActivity, periodOf } from "./activity.js";
import { GRAPH_PARTS, drawGraph, graphOptions } from "./graph.js";
import { DISPLAY_PARTS, displayOptions, drawDisplay } from "./flight-display.js";
import { GraphData } from "./graph-data.js";
import { mapData } from "./map-data.js";
import { MAP_PARTS, mapTile } from "./map-logic.js";
import { G_ZONES, dial, dialMax, getDesign, heading, levelBar, number, pair, ring, shieldRings, tanks } from "./gauges.js";
import { scanText } from "./overlay-logic.js";
import { besides, fpsLine, fpsSeconds, fpsStats } from "./performance-tile.js";
import { lineUp, stack } from "./stack.js";
import { boostLevel, helmetLevel, hpLevel, levelOf, pct } from "./tile-logic.js";
import { partShown } from "./tile-text.js";

const DASH = "";  // an unknown value shows nothing (user rule: no "—"); the symbol and colour tell the state
/** A part of a tile that the popover can show or hide (see tile-text.js); on is the default (true, false or "auto"). */
const P = (key, label, on = true) => ({ key, label, on });
const SYMBOL = P("icon", "Symbol"), VALUE = P("value", "Value"), TEXT_OFF = P("text", "Text", false);
const COLORS = { good: "var(--good)", warn: "var(--warn)", bad: "var(--bad)", accent: "var(--accent)" };
// CrimeStat badge colour by level: 0 green, 1–2 yellow, 3–4 orange, 5 red.
const CRIME_COLORS = ["#7dcf9b", "#e8d36a", "#e8d36a", "#f0a050", "#f0a050", "#ef7d73"];

const esc = value => String(value).replace(/[&<>"]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]);
const num = (value, digits = 0) => value == null ? DASH : Number(value).toLocaleString(undefined, { maximumFractionDigits: digits, minimumFractionDigits: digits });

function icon(name, color = "var(--ink)", size = 34) {
	const url = withToken(`/web/sc-icons/${name}.svg`);
	return `<i class="sc-ic" style="--u:url('${url}');--c:${color};width:${size}px;height:${size}px"></i>`;
}

/** The small gauge with an icon (or the given centre HTML) in it, drawn by the design; fraction null draws only the track. */
function arc(fraction, color, iconName, iconColor, size = 70, center = null) {
	const drawn = ring(fraction, color);
	return `<div class="gauge${drawn.flat ? " flat" : ""}" style="width:${size}px;height:${size}px">${drawn.svg}<div class="center p-icon">${center || icon(iconName, iconColor, Math.round(size * (drawn.flat ? 0.58 : 0.45)))}</div></div>`;
}

/** Colour for a 0..1 level where low is bad. */
function levelColor(fraction, normal = COLORS.accent) {
	const level = levelOf(fraction);
	return level ? COLORS[level] : normal;
}

/** A tile of the shared layout (stack.js); items: see there, one per key of the tile's `stack`. */
function stacked(widget, items, style) {
	return stack(widget, TILES[widget.tile], items, innerSize(widget), { style });
}
/** A symbol or drawing for it, a value, and a quiet line. */
const shows = widget => key => partShown(widget, TILES[widget.tile].parts.find(part => part.key === key));
/** A number with its caption, and beside it what there is room for (performance-tile.js). */
const factTile = (widget, value, color, caption, rows, graph = null, asked = 0) => besides({ ...innerSize(widget), rows, graph, asked: widget.topped ? 0 : asked, main: box => stack(widget, TILES[widget.tile], [says(value, color), quiet(caption)], box) });
const drawn = draw => ({ draw }), symbol = draw => ({ draw: size => draw(Math.round(size * 0.86)) }), says = (text, color, cls = "") => ({ text, color, cls }), quiet = (text, color, cls = "") => ({ text, color, cls: `quiet ${cls}`, mono: false });

function small(widget, fraction, color, iconName, value, { iconColor, valueColor, warn, sub } = {}) {
	return stacked(widget, [drawn(size => arc(fraction, color, warn || iconName, iconColor || (warn ? COLORS.bad : "var(--ink)"), size)), says(value, valueColor), quiet(sub || "")]);
}

/** "~2 h 30" / "~45 min": time left until a level runs out (food, water), from the server's estimate. */
function timeLeft(minutes) {
	if (minutes == null || !isFinite(minutes)) return "";
	if (minutes < 60) return `~${Math.max(1, Math.round(minutes))} min left`;
	const h = Math.floor(minutes / 60), m = Math.round(minutes % 60);
	return h >= 24 ? "~1 day+ left" : `~${h} h ${String(m).padStart(2, "0")} left`;
}

function crimeBadge(level, size = 76) {
	const n = Math.max(0, Math.min(5, level || 0));
	const color = CRIME_COLORS[n];
	return `<div class="crime-badge" style="width:${size}px;height:${size}px">${icon("crime-badge", color, size)}<span style="--lc:${color}">${level == null ? DASH : n}</span></div>`;
}

/** The game reports intoxication as a tier (vitals.intoxication_level), not the HUD's percentage.
 * Measured in game: Medium from about 50 %, High from about 75 %. The arc sits at the tier's lower bound. */
const INTOX_TIERS = [
	{ name: "Low", color: COLORS.good, fill: 0 },
	{ name: "Medium", color: COLORS.warn, fill: 0.5 },
	{ name: "High", color: "#f0a050", fill: 0.75 },
	{ name: "Overdose", color: COLORS.bad, fill: 1 },
];
export function intoxTier(level) {
	if (level == null) return null;
	const n = Math.max(0, Math.min(3, Math.round(level)));
	return { level: n, ...INTOX_TIERS[n] };
}

const BODY_PARTS = ["torso", "head", "left-arm", "right-arm", "left-leg", "right-leg"];
/** The game's body outline. Per-limb injuries aren't in the telemetry yet, so every part is neutral. */
function bodyFigure(size, color = "var(--ink-muted)", extra = "") {
	const parts = BODY_PARTS.map(part => `<i class="sc-ic part" style="--u:url('${withToken(`/web/sc-icons/body-line-${part}.svg`)}');--c:${color}"></i>`).join("");
	return `<div class="body-figure${extra}" style="width:${size}px;height:${size}px">${parts}</div>`;
}

/** Heart-rate colour: green at 60 bpm or less, through yellow, to red at 160 or more. */
const heartColor = bpm => bpm ? `hsl(${Math.round(130 - 130 * Math.max(0, Math.min(1, (bpm - 60) / 100)))} 65% 62%)` : "var(--ink-subtle)";
/** Seconds per sweep of the line: 1.5 s at 60 bpm, shorter as the heart beats faster. */
const beatSeconds = bpm => bpm ? (90 / bpm).toFixed(3) : 1.5;
const ecg = (width, height, stroke = 2.2) => `<svg class="ecg" width="${width}" height="${height}" viewBox="0 0 90 44"><path pathLength="100" d="M0 26 H28 L34 26 L39 8 L45 40 L50 18 L55 26 H90" fill="none" stroke="var(--hr)" stroke-width="${stroke}" stroke-linejoin="round"/></svg>`;
const ECG = ecg(96, 44);
/** How far the heart-rate ring is filled: empty at 40 bpm, full at 200. */
const heartFill = bpm => bpm ? Math.max(0, Math.min(1, (bpm - 40) / 160)) : null;

function compass(heading) {
	if (heading == null) return "";
	const marks = [];
	for (let d = -60; d <= 60; d += 10) {
		const deg = (Math.round(heading / 10) * 10 + d + 360) % 360;
		const x = 190 + (deg - heading + (deg - heading > 180 ? -360 : deg - heading < -180 ? 360 : 0)) * 3;
		const big = deg % 30 === 0;
		marks.push(`<path d="M${x} ${big ? 20 : 22}v${big ? 8 : 4}" stroke="var(--line-control)"/>`);
		if (big) marks.push(`<text x="${x}" y="14">${({ 0: "N", 90: "E", 180: "S", 270: "W" })[deg] || String(deg).padStart(3, "0")}</text>`);
	}
	return `<svg class="compass p-compass" viewBox="0 0 380 38" preserveAspectRatio="xMidYMid meet"><g fill="var(--ink-muted)" font-size="10" font-family="Consolas,monospace" text-anchor="middle">${marks.join("")}</g><path d="M0 24 H380" stroke="var(--line-control)"/><path d="M184 36 L190 26 L196 36 Z" fill="var(--accent)"/></svg>`;
}

/**
 * Every tile: label (shown in the editor's library), cols × rows in 24 px grid cells, and html(info) for its body.
 * info is the telemetry's info block; anything the game didn't send is null.
 */
/** Tile sizes are in 24 px cells on the info unit grid: 1-4 units of 5 cells with 1-cell gaps (5, 11, 17, 23). */
export const TILES = {
	// Health on foot, with your state from the server (checked live 2026-12-20): a hit flashes the tile red and shows
	// what it took; bleeding, healing, downed and dead get their own line. The state line keeps its space.
	health: { label: "Health", cols: 5, rows: 5, stack: ["icon", "value", "state"], parts: [SYMBOL, VALUE, P("state", "State")], html: ({ you }, widget) => {
		const st = vitalState(you);
		const value = st.down ? st.text : pct(you.health);
		return `${st.hit ? '<span class="t-hitflash p-flash"></span>' : ""}${stacked(widget, [drawn(size => arc(st.down ? 0 : you.health, st.down ? COLORS.bad : levelColor(you.health, COLORS.bad), "health", "var(--ink)", size)),
			says(value, st.down ? COLORS.bad : null, st.down ? "flash" : ""), { ...quiet(st.down ? "" : st.text, st.color), cls: "strong" }])}`;
	} },
	// Like the big tile: the running line and the colours follow the heart rate; the ring fills with it.
	heart: { label: "Heart rate", cols: 5, rows: 5, stack: ["icon", "value"], parts: [P("icon", "Pulse line"), VALUE], html: ({ you }, widget) => stacked(widget, [drawn(size => `<div class="hr-gauge">${arc(heartFill(you.heart_rate), "var(--hr)", null, null, size, ecg(size * 0.57, size * 0.28, 3))}</div>`),
		says(you.heart_rate ? `${Math.round(you.heart_rate)} bpm` : DASH, "var(--hr)", "t-value")], `--beat:${beatSeconds(you.heart_rate)}s;--hr:${heartColor(you.heart_rate)}`) },
	body_temp: { label: "Body temperature", cols: 5, rows: 5, stack: ["icon", "value"], parts: [SYMBOL, VALUE], html: ({ you }, widget) => {
		const t = you.body_temperature, off = t != null && (t < 35 || t > 39);
		return small(widget, t == null ? null : Math.max(0, Math.min(1, (t - 30) / 14)), off ? COLORS.bad : COLORS.good, "temp-body", t == null ? DASH : `${num(t, 1)} °C`, off && t > 39 ? { warn: "warn-heat" } : {});
	} },
	outside_temp: { label: "Outside temperature", cols: 5, rows: 5, stack: ["icon", "value"], parts: [SYMBOL, VALUE], html: ({ you }, widget) => small(widget, you.outside_temperature == null ? null : Math.max(0, Math.min(1, (you.outside_temperature + 100) / 200)), COLORS.accent, "temp-outside", you.outside_temperature == null ? DASH : `${num(you.outside_temperature)} °C`) },
	food: { label: "Food", cols: 5, rows: 5, stack: ["icon", "value", "text"], parts: [SYMBOL, VALUE, P("text", "Time left")], html: ({ you }, widget) => small(widget, you.hunger, levelColor(you.hunger), "food", pct(you.hunger), { iconColor: you.hunger != null && you.hunger < 0.4 ? levelColor(you.hunger) : undefined, sub: timeLeft(you.food_minutes) }) },
	water: { label: "Water", cols: 5, rows: 5, stack: ["icon", "value", "text"], parts: [SYMBOL, VALUE, P("text", "Time left")], html: ({ you }, widget) => small(widget, you.thirst, levelColor(you.thirst), "water", pct(you.thirst), you.thirst != null && you.thirst < 0.2 ? { warn: "warn-water", sub: timeLeft(you.water_minutes) } : { iconColor: you.thirst != null && you.thirst < 0.4 ? COLORS.warn : undefined, sub: timeLeft(you.water_minutes) }) },
	oxygen: { label: "Oxygen", cols: 5, rows: 5, stack: ["icon", "value"], parts: [SYMBOL, VALUE], html: ({ you }, widget) => small(widget, you.oxygen, levelColor(you.oxygen), "oxygen", pct(you.oxygen), you.oxygen != null && you.oxygen < 0.2 ? { warn: "warn-oxygen" } : {}) },
	intox: { label: "Intoxication", cols: 5, rows: 5, stack: ["icon", "value"], parts: [SYMBOL, VALUE], html: ({ you }, widget) => {
		const tier = intoxTier(you.intoxication);
		return small(widget, tier && tier.fill, tier ? tier.color : COLORS.warn, "intox", tier ? tier.name : DASH, { valueColor: tier && tier.level ? tier.color : undefined });
	} },
	radiation: { label: "Radiation", cols: 5, rows: 5, stack: ["icon", "value"], parts: [SYMBOL, VALUE], html: ({ you }, widget) => {
		const r = you.radiation, high = r != null && r > 1;
		return small(widget, r == null ? null : Math.min(1, r / 10), high ? COLORS.bad : COLORS.good, "radiation", r == null ? DASH : `${num(r, 1)} R/s`, high ? { warn: "warn-radiation" } : {});
	} },
	// Helmet (user, 2026-12-20). The telemetry has no helmet field: without breathable air, blood oxygen tells it
	// (100 % = helmet on, 0 = off and suffocating); in breathable air it can't be told, so the helmet is grey.
	helmet: { label: "Helmet", cols: 5, rows: 5, stack: ["icon", "text"], parts: [SYMBOL, TEXT_OFF], html: ({ you }, widget) => {
		const st = helmetState(you);
		return stacked(widget, [symbol(size => `<span class="p-icon${st.alert ? " t-alert" : ""}">${icon("helmet", st.color, size)}</span>`), quiet(st.text, st.color)]);
	} },
	air: { label: "Air", cols: 5, rows: 5, stack: ["icon", "value"], parts: [SYMBOL, VALUE], html: ({ you }, widget) => {
		const ok = you.breathable, color = ok == null ? "var(--ink-muted)" : ok ? COLORS.good : COLORS.bad;
		// Not breathable: vacuum when there's next to no pressure (space reads about 0.005 bar), else bad air.
		const vacuum = you.pressure != null && you.pressure < 0.05;
		return small(widget, null, color, "lungs", ok == null ? DASH : ok ? "SAFE" : vacuum ? "NO AIR" : "TOXIC", { iconColor: color, valueColor: color });
	} },
	pressure: { label: "Pressure", cols: 5, rows: 5, stack: ["icon", "value"], parts: [SYMBOL, VALUE], html: ({ you }, widget) => small(widget, you.pressure == null ? null : Math.min(1, you.pressure / 2), COLORS.accent, "pressure", you.pressure == null ? DASH : `${num(you.pressure, 2)} bar`) },
	gravity: { label: "Gravity", cols: 5, rows: 5, stack: ["icon", "value"], parts: [SYMBOL, VALUE], html: ({ you }, widget) => small(widget, you.gravity == null ? null : Math.min(1, you.gravity / 3), COLORS.accent, "gravity", you.gravity == null ? DASH : `${num(you.gravity, 2)} G`) },
	uec: { label: "aUEC", cols: 5, rows: 5, stack: ["icon", "value"], parts: [SYMBOL, VALUE], html: ({ you }, widget) => stacked(widget, [symbol(size => icon("uec", COLORS.warn, size)), says(you.uec == null ? DASH : num(you.uec))]) },  // symbol and number, no ring
	crimestat: { label: "CrimeStat", cols: 5, rows: 5, symbol: true, stack: [null, "text"], parts: [P("text", "Jurisdiction")], html: ({ you }, widget) => stacked(widget, [drawn(size => crimeBadge(you.crime_stat, size)), quiet(you.armistice ? "Armistice" : esc(you.jurisdiction || ""), CRIME_COLORS[Math.max(0, Math.min(5, you.crime_stat || 0))])]) },
	quantum_fuel: { label: "Quantum fuel", cols: 11, rows: 5, parts: [SYMBOL, VALUE], html: ({ ship }) => fuel("Quantum fuel", "quantum-fuel", ship.quantum_fuel, ship) },
	hydrogen_fuel: { label: "Hydrogen fuel", cols: 11, rows: 5, parts: [SYMBOL, VALUE], html: ({ ship }) => fuel("Hydrogen fuel", "hydrogen-fuel", ship.hydrogen_fuel, ship) },
	fuel: { label: "Fuel (both)", cols: 11, rows: 5, parts: [P("icon", "Symbols"), P("value", "Values")], html: ({ ship }) => noFuel(ship) || `<span class="t-label">Fuel</span><div class="t-fuels">${fuelRow("hydrogen-fuel", ship.hydrogen_fuel)}${fuelRow("quantum-fuel", ship.quantum_fuel)}${boostRow(ship.boost)}</div>` },
	health_big: { label: "Health (big)", cols: 11, rows: 5, parts: [VALUE, P("state", "State"), P("text", "Status", false)], html: ({ you }) => {
		const st = vitalState(you);
		const status = you.health == null || st.down ? "" : you.health < 0.25 ? "Critical" : you.health < 0.6 ? "Injured" : "Stable";
		return `${st.hit ? '<span class="t-hitflash p-flash"></span>' : ""}<span class="t-label">Health</span><div class="t-row">${arc(st.down ? 0 : you.health, st.down ? COLORS.bad : levelColor(you.health, COLORS.bad), "health", st.down ? COLORS.bad : "var(--ink)", 76)}<div class="t-vbig"><div class="t-big p-value${st.down ? " flash" : ""}" style="${st.down ? `color:${COLORS.bad}` : ""}">${st.down ? st.text : pct(you.health)}</div><div class="t-vstate p-state" style="color:${st.color}">${st.down ? "" : st.text}</div><div class="t-sub p-text">${status}</div></div></div>`;
	} },
	heart_big: { label: "Heart rate (big)", cols: 11, rows: 5, parts: [VALUE, P("text", "Text")], html: ({ you }) => `<span class="t-label">Heart rate</span><div class="t-row" style="--beat:${beatSeconds(you.heart_rate)}s;--hr:${heartColor(you.heart_rate)}">${ECG}<div><div class="t-big p-value" style="color:var(--hr)">${you.heart_rate ? Math.round(you.heart_rate) : DASH}</div><div class="t-sub p-text">bpm${you.heart_rate > 120 ? " · high" : you.heart_rate ? " · resting" : ""}</div></div></div>` },
	crimestat_big: { label: "CrimeStat (big)", cols: 11, rows: 5, parts: [P("text", "Text", "auto")], html: ({ you }) => `<span class="t-label">CrimeStat</span><div class="t-row">${crimeBadge(you.crime_stat, 84)}<div class="t-side p-text"><div class="t-big">${you.crime_stat == null ? DASH : you.crime_stat}</div><div class="t-sub">${you.armistice ? "Armistice zone" : esc(you.jurisdiction || "")}</div></div></div>` },
	// The body takes the on-foot state's colour (vitalState): red and the tile flashing on a hit, red when downed or
	// dead, amber while bleeding, green while healing; the State line under it names it.
	vitals: { label: "Vitals", cols: 17, rows: 11, parts: [P("value", "Values"), P("state", "State"), P("pulse", "Heart rate and temperature")], html: ({ you }) => {
		const mini = (fraction, color, name, value) => `<div class="t-mini">${arc(fraction, color, name, "var(--ink)", 48)}<span class="t-value sm p-value">${value}</span></div>`;
		const st = vitalState(you), health = st.down ? 0 : you.health;
		const body = st.text ? st.color : "var(--ink-muted)";
		return `${st.hit ? '<span class="t-hitflash p-flash"></span>' : ""}<span class="t-label">Vitals</span><div class="t-row vitals">
			<div class="t-col">${mini(health, st.down ? COLORS.bad : levelColor(you.health, COLORS.bad), "health", pct(health))}${mini(you.hunger, levelColor(you.hunger), "food", pct(you.hunger))}</div>
			<div class="t-vbody">${bodyFigure(170, body, st.down ? " down" : "")}<span class="t-vstate p-state${st.down ? " flash" : ""}" style="color:${st.color}">${st.text}</span></div>
			<div class="t-col">${mini(you.thirst, levelColor(you.thirst), "water", pct(you.thirst))}${mini(you.oxygen, levelColor(you.oxygen), "oxygen", pct(you.oxygen))}</div></div>
			<div class="vitals-hr p-pulse" style="--beat:${beatSeconds(you.heart_rate)}s;--hr:${heartColor(you.heart_rate)}">${ecg(40, 20, 3)}<span class="t-value sm" style="color:var(--hr)">${you.heart_rate ? Math.round(you.heart_rate) + " bpm" : DASH}</span><span class="t-sub">· ${you.body_temperature == null ? DASH : num(you.body_temperature, 1) + " °C"}</span></div>`;
	} },
	flight: { label: "Flight", cols: 23, rows: 5, parts: [P("compass", "Compass"), P("speed", "Speed"), P("alt", "Altitude"), P("climb", "Climb"), P("g", "G"), P("text", "Names and units")], html: ({ flight }) => {
		if (!flight) return noShip("Flight");
		const stat = (part, label, value, sub, color) => `<div class="t-mini p-${part}"><span class="t-sub p-text">${label}</span><span class="t-big"${color ? ` style="color:${color}"` : ""}>${value}</span><span class="t-sub p-text">${value === "" ? "" : sub}</span></div>`;
		const climb = flight.climb || 0;
		return `<span class="t-label">Flight</span>${compass(flight.heading)}<div class="t-row spread">
			${stat("speed", "Speed", num(flight.speed), "m/s")}
			${stat("alt", "Altitude", flight.altitude == null ? DASH : num(flight.altitude), flight.radar_altitude ? `m · ground ${num(flight.radar_altitude)}` : "m")}
			${stat("climb", "Climb", `${climb > 0.5 ? "▲" : climb < -0.5 ? "▼" : ""} ${num(Math.abs(climb))}`, "m/s", climb > 0.5 ? COLORS.good : climb < -0.5 ? COLORS.warn : null)}
			${stat("g", "G", flight.g == null ? DASH : num(flight.g, 1), flight.g_peak ? `peak ${num(flight.g_peak, 1)}` : "")}</div>`;
	} },
	// Hull: the ship's one health value (all parts plus Maelstrom damage; it moves slowly). Flashes red while the game's
	// HIT light flashes: that means under fire (shield hits, hull hits, even near misses), on for the whole burst
	// plus about 1 s (checked live 2026-12-20). The hull value tells whether you took damage.
	hull: { label: "Hull", cols: 5, rows: 5, stack: ["icon", "value"], parts: [SYMBOL, VALUE, P("flash", "Flash on hit")], html: ({ ship }, widget) => {
		if (!ship.name) return noShip("Hull");
		const hp = ship.health, hit = lightState(ship, "hit").state === "major";
		return (hit ? '<span class="t-hitflash p-flash"></span>' : "") + stacked(widget, [drawn(size => arc(hp, hpColor(hp), null, null, size, icon(SHIP_ICON, hit ? COLORS.bad : "var(--ink)", Math.round(size * 0.48)))), says(hp == null ? "" : pct(hp))]);
	} },
	// Combat: what the game tells about an attacker. Checked live with a second player (2026-12-20): RADR lights while
	// someone targets you, HIT while a targeting ship fires at you (near misses too: "under fire"), MISL for
	// missiles. A real hit comes from the server, from shield face or hull drops, with the side it landed on.
	combat: { label: "Combat", cols: 11, rows: 5, parts: [P("ship", "Ship and sides"), P("text", "Status"), P("chips", "Lights")], html: ({ ship }) => {
		if (!ship.name) return noShip("Combat");
		const c = combatState(ship);
		// Fixed boxes: the state on one line, the hit sides on the next, so the tile doesn't rescale with the text.
		const detail = c.hit ? (c.incoming ? "Hit · " : "") + c.hitText : "";
		const status = c.incoming ? ["Missile incoming", COLORS.bad] : c.hit ? ["Hit", COLORS.bad] : c.missile ? ["Missile lock", COLORS.bad] : c.fire ? ["Under fire", COLORS.bad]
			: c.targeted ? ["Targeted", COLORS.warn] : ["Clear", "var(--ink-subtle)"];
		const chip = (on, text, color, blink) => `<span class="t-cchip${on ? " on" : ""}${blink ? " flash" : ""}" style="${on ? `--c:${color}` : ""}">${text}</span>`;
		return `<span class="t-label">Combat</span><div class="t-row">${hitShip(ship, c, 64)}<div class="t-combat">
			<div class="t-cstatus p-text" style="color:${status[1]}">${status[0]}</div>
			<div class="t-cdetail p-text" style="color:${COLORS.bad}">${detail}</div>
			<div class="t-cchips p-chips">${chip(c.targeted, "TARGETED", COLORS.warn)}${chip(c.fire, "FIRE", COLORS.bad, c.fire)}${chip(c.hit, "HIT", COLORS.bad)}${chip(c.missile, "MISSILE", COLORS.bad, c.incoming)}</div></div></div>`;
	} },
	combat_alert: { label: "Combat alert", cols: 5, rows: 5, stack: ["icon", "text"], parts: [SYMBOL, TEXT_OFF], html: ({ ship }, widget) => {
		if (!ship.name) return noShip("Combat");
		const c = combatState(ship);
		const [text, color] = c.incoming ? ["Missile!", COLORS.bad] : c.missile ? ["Missile lock", COLORS.bad] : c.fire ? ["Under fire", COLORS.bad] : c.targeted ? ["Targeted", COLORS.warn] : ["Clear", "var(--ink-subtle)"];
		return stacked(widget, [drawn(size => radarSvg(color, c.fire || c.incoming, size)), quiet(text, color)]);
	} },
	hit_alert: { label: "Hit warning", cols: 5, rows: 5, stack: ["ship", "text"], parts: [P("ship", "Ship and sides"), P("text", "Side")], html: ({ ship }, widget) => {
		if (!ship.name) return noShip("Hit");
		const c = combatState(ship);
		return stacked(widget, [drawn(size => hitShip(ship, c, size)), quiet(c.hit ? c.hitText : "No hits", c.hit ? COLORS.bad : null)]);
	} },
	shield_total: { label: "Shield total", cols: 5, rows: 5, stack: ["icon", "value"], parts: [SYMBOL, VALUE], html: ({ ship }, widget) => {
		if (!ship.name) return noShip("Shields");
		const level = ship.shield_level;
		return small(widget, level, hpColor(level), "shields", level == null ? "Off" : pct(level), level == null ? { iconColor: "var(--ink-subtle)" } : {});
	} },
	shields: { label: "Ship shields", cols: 11, rows: 5, parts: [SYMBOL, P("text", "Names"), VALUE, P("total", "Total"), P("hull", "Hull")], html: ({ ship }) => {
		if (!ship.name) return noShip("Ship shields");
		const faces = ship.shield_faces && ship.shield_faces.length ? ship.shield_faces : null;
		// Face order from the protocol, checked live (2026-12-20: front, left, back hits): Front, Back, Left, Right;
		// two-face ships send Front, Back; bubble shields one face.
		const names = SHIELD_FACE_NAMES[faces ? faces.length : 0] || [];
		// Two columns (Front | Back, Left | Right), then Total | Hull after a divider: half the rows, so the tile's
		// content can be twice as large. A bubble shows Shields | Hull.
		const cells = faces && faces.length > 1 ? faces.slice(0, 4).map((v, i) => hpCell(names[i] || `Face ${i + 1}`, v)).join("") : "";
		const total = hpCell(faces && faces.length > 1 ? "Total" : "Shields", ship.shield_level, faces && faces.length > 1 ? " p-total" : "");
		return `<span class="t-label">Ship shields</span><div class="t-hpgrid">${cells}<div class="t-hpsum">${total}${hpCell("Hull", ship.health, " p-hull", true)}</div></div>`;
	} },
	location: { label: "Location", cols: 11, rows: 5, parts: [SYMBOL, P("text", "Planet / moon")], html: ({ you }) => `<span class="t-label">Location</span><div class="t-row"><span class="p-icon">${icon("location", COLORS.accent, 30)}</span><div><div class="t-big sm">${esc(you.location || DASH)}</div><div class="t-sub p-text">${esc(you.location_parent || "")}</div></div></div>` },
	position: { label: "Position", cols: 11, rows: 5, parts: [P("text", "Caption", false)], html: ({ you }) => `<span class="t-label">Position</span><div><div class="t-big sm">${esc(you.seat || DASH)}</div><div class="t-sub p-text">Position</div></div>` },
	contract: { label: "Contract", cols: 11, rows: 5, parts: [SYMBOL, P("objective", "Objective"), P("title", "Contract name"), P("giver", "Giver"), P("progress", "Progress"), P("timer", "Time left")], html: ({ contract }) => contractTile(contract) },
	// ---- Flight states (gear, coupled, cruise, assists) ----
	gear: { label: "Landing gear", cols: 5, rows: 5, symbol: true, stack: [null, "text"], parts: [TEXT_OFF], html: ({ flight }, widget) => {
		if (!flight) return noShip("Gear");
		const g = GEAR[flight.gear] || GEAR.none;
		return stacked(widget, [symbol(size => `<div class="${g.moving ? "blink" : ""}">${icon(gearIcon(flight.landed ? "deployed" : flight.gear), g.color, size)}</div>`), quiet(flight.landed ? "Landed" : g.text, g.color)]);
	} },
	coupled: { label: "Coupled / Decoupled", cols: 5, rows: 5, symbol: true, stack: [null, "text"], parts: [TEXT_OFF], html: ({ flight }, widget) => {
		if (!flight) return noShip("Coupled");
		const on = flight.assists && flight.assists.coupled;
		const color = on == null ? "var(--ink-subtle)" : on ? COLORS.good : COLORS.warn;
		return stacked(widget, [symbol(size => icon("coupled", color, size)), quiet(on == null ? "" : on ? "Coupled" : "Decoupled", color)]);
	} },
	cruise: { label: "Cruise control", cols: 5, rows: 5, symbol: true, stack: [null, "speed"], parts: [P("speed", "Speed")], html: ({ flight }, widget) => {
		if (!flight) return noShip("Cruise");
		const on = flight.assists && flight.assists.cruise;
		const color = on ? COLORS.accent : "var(--surface-3)";
		// The badge with the speed under it while cruise is on (the telemetry has no set speed: actual speed). The line
		// keeps its place while off.
		return stacked(widget, [drawn(size => cruiseBadge(color, Math.round(size * 0.85))), says(on ? `${num(flight.speed)} m/s` : "", color)]);
	} },
	flight_assists: { label: "Flight assists", cols: 17, rows: 5, parts: [P("text", "Names")], html: ({ flight }) => {
		if (!flight) return noShip("Flight assists");
		const assists = flight.assists || {};
		const gear = GEAR[flight.gear] || GEAR.none;
		// One cell per state, all the same size (the label never moves the others): lit in its colour while on,
		// dim while off, faint when the ship lacks it.
		const cell = (iconName, label, state, color = COLORS.good, extra = "") => {
			const tint = state == null ? "var(--surface-3)" : state ? color : "var(--ink-subtle)";
			const symbol = iconName === "cruise" ? cruiseBadge(tint, 22) : iconName === "prox" ? proxBadge(state, true) : icon(iconName, tint, 22);
			return `<div class="t-as ${state == null ? "na" : state ? "on" : "off"}${extra}" style="--c:${color}">${symbol}<span class="t-as-label p-text">${label}</span></div>`;
		};
		const gearLabel = flight.landed ? "Landed" : flight.gear == null ? "Gear" : gear.moving ? gear.text : `Gear ${gear.short}`;
		return `<span class="t-label">Flight assists</span><div class="t-assists">
			${cell(gearIcon(flight.landed ? "deployed" : flight.gear), gearLabel, flight.gear == null ? null : flight.gear !== "retracted", gear.color, gear.moving ? " blink" : "")}
			${cell("coupled", assists.coupled === false ? "Decoupled" : "Coupled", assists.coupled == null ? null : true, assists.coupled === false ? COLORS.warn : COLORS.good)}
			${cell("cruise", "Cruise", assists.cruise, COLORS.accent)}
			${cell("esp", "ESP", assists.esp)}
			${cell("g-limiter", "G-safe", assists.g_safe)}
			${cell("prox", "Prox", assists.proximity_assist)}
			${cell("gravity-generator", "Grav comp", assists.gravity_compensation)}
			${cell("vtol", "VTOL", flight.vtol == null ? null : flight.vtol !== "retracted", COLORS.accent)}</div>`;
	} },
	// Separate state tiles: each lights up only while its state is true (dim otherwise; struck through when the ship lacks it).
	st_gear_down: { label: "Gear down", cols: 5, rows: 5, symbol: true, stack: [null, "text"], parts: [TEXT_OFF], html: ({ flight }, widget) => stateLight(widget, flight, "landing-gear-none", (f, a) => f.gear === "deployed" && !f.landed, COLORS.good, (f, a) => f.gear != null) },
	st_gear_up: { label: "Gear up", cols: 5, rows: 5, symbol: true, stack: [null, "text"], parts: [TEXT_OFF], html: ({ flight }, widget) => stateLight(widget, flight, "landing-gear-up", (f, a) => f.gear === "retracted", COLORS.accent, (f, a) => f.gear != null) },
	st_gear_moving: { label: "Gear moving", cols: 5, rows: 5, symbol: true, stack: [null, "text"], parts: [TEXT_OFF], html: ({ flight }, widget) => stateLight(widget, flight, flight && flight.gear === "retracting" ? "landing-gear-up" : "landing-gear", (f, a) => f.gear === "deploying" || f.gear === "retracting", COLORS.warn, (f, a) => f.gear != null) },
	st_landed: { label: "Landed", cols: 5, rows: 5, symbol: true, stack: [null, "text"], parts: [TEXT_OFF], html: ({ flight }, widget) => stateLight(widget, flight, "landing-gear-none", (f, a) => f.landed, COLORS.good, (f, a) => true) },
	st_coupled_on: { label: "Coupled", cols: 5, rows: 5, symbol: true, stack: [null, "text"], parts: [TEXT_OFF], html: ({ flight }, widget) => stateLight(widget, flight, "coupled", (f, a) => a.coupled === true, COLORS.good, (f, a) => a.coupled != null) },
	st_decoupled: { label: "Decoupled", cols: 5, rows: 5, symbol: true, stack: [null, "text"], parts: [TEXT_OFF], html: ({ flight }, widget) => stateLight(widget, flight, "coupled", (f, a) => a.coupled === false, COLORS.warn, (f, a) => a.coupled != null) },
	st_esp: { label: "ESP", cols: 5, rows: 5, symbol: true, stack: [null, "text"], parts: [TEXT_OFF], html: ({ flight }, widget) => stateLight(widget, flight, "esp", (f, a) => a.esp, COLORS.good, (f, a) => a.esp != null) },
	st_g_safe: { label: "G-safe", cols: 5, rows: 5, symbol: true, stack: [null, "text"], parts: [TEXT_OFF], html: ({ flight }, widget) => stateLight(widget, flight, "g-limiter", (f, a) => a.g_safe, COLORS.good, (f, a) => a.g_safe != null) },
	st_proximity_assist: { label: "Proximity assist", cols: 5, rows: 5, symbol: true, stack: [null, "text"], parts: [TEXT_OFF], html: ({ flight }, widget) => stateLight(widget, flight, "prox", (f, a) => a.proximity_assist, COLORS.good, (f, a) => a.proximity_assist != null) },
	st_gravity_compensation: { label: "Gravity compensation", cols: 5, rows: 5, symbol: true, stack: [null, "text"], parts: [TEXT_OFF], html: ({ flight }, widget) => stateLight(widget, flight, "gravity-generator", (f, a) => a.gravity_compensation, COLORS.good, (f, a) => a.gravity_compensation != null) },
	st_vtol: { label: "VTOL", cols: 5, rows: 5, symbol: true, stack: [null, "text"], parts: [TEXT_OFF], html: ({ flight }, widget) => stateLight(widget, flight, "vtol", (f, a) => f.vtol != null && f.vtol !== "retracted", COLORS.accent, (f, a) => f.vtol != null) },
	// ---- Ship systems ----
	quantum: { label: "Quantum drive", cols: 11, rows: 5, parts: [P("text", "Destination and labels"), P("value", "Percentages")], html: info => quantumTile(info) },
	mode: { label: "Master mode", cols: 5, rows: 5, stack: [null, "text"], parts: [TEXT_OFF], html: ({ ship }, widget) => {
		if (!ship.name) return noShip("Mode");
		const mode = ship.mode && ship.mode.mode;
		const color = mode === "nav" ? COLORS.accent : mode === "stealth" ? "var(--ink-muted)" : COLORS.good;
		const spooling = ship.mode && !ship.mode.spooled;
		return stacked(widget, [says(mode ? mode.toUpperCase() : DASH, color, spooling ? "blink" : ""), quiet(spooling ? "Spooling" : "Mode")]);
	} },
	weapons: { label: "Weapons", cols: 11, rows: 5, parts: [P("text", "Fire group"), P("count", "Ready count"), P("size", "Size"), P("name", "Names"), P("maker", "Maker", false), P("pips", "Lights")],
		html: ({ ship, weapons }) => weaponsTile(ship, weapons) },
	countermeasures: { label: "Countermeasures", cols: 11, rows: 5, parts: [P("text", "Names"), P("bar", "Bars")], html: ({ ship, weapons }) => {
		if (!ship.name || !weapons) return noShip("Countermeasures");
		const cm = weapons.countermeasures || {};
		const row = (kind, label) => {
			const amount = cm[kind];
			const key = `${ship.name}:${kind}`;
			if (amount != null) CM_FULL[key] = Math.max(CM_FULL[key] || 0, amount);  // the game sends no maximum: the most seen is full
			const full = CM_FULL[key] || 0, fraction = amount == null || !full ? null : amount / full;
			return `<div class="t-cm"><span class="t-sub p-text">${label}</span><span class="t-big">${amount == null ? DASH : amount}</span><div class="meter p-bar"><span style="width:${(fraction || 0) * 100}%;background:${levelColor(fraction, COLORS.good)}"></span></div></div>`;
		};
		return `<span class="t-label">Countermeasures</span><div class="t-row spread">${row("decoy", "Decoy")}${row("noise", "Noise")}</div>`;
	} },
	systems: { label: "Systems power", cols: 11, rows: 8, parts: [P("text", "Names")], html: ({ ship }) => {
		if (!ship.name) return noShip("Systems");
		const power = ship.power || {};
		const chips = POWER_LABELS.map(([key, label]) => {
			const on = power[key];
			return `<div class="t-chip ${on == null ? "" : on ? "on" : "off"}"><span class="t-dot"></span><span class="p-text">${label}</span></div>`;
		}).join("");
		return `<span class="t-label">Systems</span><div class="t-chips">${chips}</div>`;
	} },
	warnings: { label: "Warning panel", cols: 17, rows: 5, html: ({ ship }) => {
		if (!ship.name) return noShip("Warnings");
		return `<span class="t-label">Warnings</span><div class="t-lights">${LIGHTS.map(([id, short]) => lightChip(ship, id, short)).join("")}</div>`;
	} },
	// ---- Performance (needs the game's telemetry debug info) ----
	performance: { label: "Game performance", cols: 11, rows: 5, stack: [null, "text"], parts: [P("text", "Caption"), P("details", "Frame times"), P("graph", "Graph", false), P("high", "Highest", false), P("low", "Lowest", false), P("low1", "1% low", false)],
		html: ({ performance: p, fps_graph }, widget) => {
			if (!p) return debugOff("Performance");
			const on = shows(widget), seconds = fpsSeconds(widget), data = fps_graph || fpsData, wanted = on("graph") || on("high") || on("low") || on("low1");
			if (wanted && !fps_graph) fpsData.want();
			const now = data.now || 0, seen = wanted && fpsStats(data.samples, now - seconds) || {}, ms = value => `${num(value, 1)} ms`;
			const rows = [["high", "High"], ["low", "Low"], ["low1", "1% low"]].filter(([key]) => on(key)).map(([key, name]) => [name, num(seen[key]), key, 3]);
			const asked = rows.length;
			if (on("details")) rows.push(["Frame", ms(p.frame_ms), "details", 7], ["CPU", ms(p.main_ms), "details", 7], ...(p.gpu_ms == null ? [] : [["GPU", ms(p.gpu_ms), "details", 7]]));
			return factTile(widget, num(p.fps), p.fps >= 50 ? COLORS.good : p.fps >= 25 ? COLORS.warn : COLORS.bad, "FPS", rows, on("graph") ? box => fpsLine({ ...box, data: { now, samples: data.samples }, seconds }) : null, asked);
		} },
	network: { label: "Network", cols: 11, rows: 5, stack: [null, "text"], parts: [P("text", "Caption"), P("details", "Details")], html: ({ performance: p }, widget) => !p ? debugOff("Network") :
		factTile(widget, num(p.ping_ms), p.ping_ms == null ? null : p.ping_ms < 60 ? COLORS.good : p.ping_ms < 120 ? COLORS.warn : COLORS.bad, "Ping", shows(widget)("details") ? [["↓", rate(p.in_bps), "details"], ["↑", rate(p.out_bps), "details"], ["Loss", `${num(p.loss_percent, 1)} %`, "details"]] : []) },
	server: { label: "Server", cols: 11, rows: 5, stack: [null, "text"], parts: [P("text", "Caption"), P("details", "Details")], html: ({ performance: p }, widget) => !p ? debugOff("Server") :
		factTile(widget, num(p.server_fps), p.server_fps == null ? null : p.server_fps >= 15 ? COLORS.good : p.server_fps >= 8 ? COLORS.warn : COLORS.bad, "Server", shows(widget)("details") ? [["Hitches", num(p.hitches), "details"], ["Slowest", `${num(p.server_max_ms)} ms`, "details"], ["Shard", esc(p.shard || DASH), "details"]] : []) },
	vram: { label: "Video memory", cols: 5, rows: 5, stack: ["icon", "value", "text"], parts: [SYMBOL, VALUE, P("text", "Budget")], html: ({ performance: p }, widget) => !p ? debugOff("VRAM") :
		small(widget, p.vram_budget_mb ? p.vram_used_mb / p.vram_budget_mb : null, p.vram_budget_mb && p.vram_used_mb / p.vram_budget_mb > 0.9 ? COLORS.bad : COLORS.accent, "power", p.vram_used_mb == null ? DASH : `${num(p.vram_used_mb / 1024, 1)} GB`, { sub: p.vram_budget_mb ? `of ${num(p.vram_budget_mb / 1024, 1)} GB` : "" }) },
	light_pwr: { label: "Warning: Power", cols: 5, rows: 5, symbol: true, stack: [null], html: ({ ship }, widget) => lightTile(widget, ship, "pwr", "PWR", "Power") },
	light_wpn: { label: "Warning: Weapons", cols: 5, rows: 5, symbol: true, stack: [null], html: ({ ship }, widget) => lightTile(widget, ship, "wpn", "WPN", "Weapons") },
	light_thr: { label: "Warning: Thrusters", cols: 5, rows: 5, symbol: true, stack: [null], html: ({ ship }, widget) => lightTile(widget, ship, "thr", "THR", "Thrusters") },
	light_shld: { label: "Warning: Shields", cols: 5, rows: 5, symbol: true, stack: [null], html: ({ ship }, widget) => lightTile(widget, ship, "shld", "SHLD", "Shields") },
	light_cool: { label: "Warning: Cooling", cols: 5, rows: 5, symbol: true, stack: [null], html: ({ ship }, widget) => lightTile(widget, ship, "cool", "COOL", "Cooling") },
	light_qdrv: { label: "Warning: Quantum drive", cols: 5, rows: 5, symbol: true, stack: [null], html: ({ ship }, widget) => lightTile(widget, ship, "qdrv", "QDRV", "Quantum drive") },
	light_radr: { label: "Warning: Radar", cols: 5, rows: 5, symbol: true, stack: [null], html: ({ ship }, widget) => lightTile(widget, ship, "radr", "RADR", "Radar") },
	light_prox: { label: "Warning: Proximity", cols: 5, rows: 5, symbol: true, stack: [null], html: ({ ship }, widget) => lightTile(widget, ship, "prox", "PROX", "Proximity") },
	light_hit: { label: "Warning: Hit", cols: 5, rows: 5, symbol: true, stack: [null], html: ({ ship }, widget) => lightTile(widget, ship, "hit", "HIT", "Hit") },
	light_misl: { label: "Warning: Missile", cols: 5, rows: 5, symbol: true, stack: [null], html: ({ ship }, widget) => lightTile(widget, ship, "misl", "MISL", "Missile") },
	// ---- Panels drawn by the design (gauges.js) ----
	gmeter: { label: "G meter", cols: 8, rows: 8, parts: [VALUE, P("text", "Unit"), P("peak", "Peak"), { ...P("history", "History"), design: "terminal" }], html: ({ flight }) => {
		if (!flight) return noShip("G");
		const g = flight.g;
		if (g != null && Date.now() - G_HISTORY.at > 450) { G_HISTORY.at = Date.now(); G_HISTORY.values = [...G_HISTORY.values, Math.max(0, g) / 10].slice(-20); }
		// g_peak is the peak the game keeps (its own G meter shows it too).
		return dial(g, 10, { zones: G_ZONES, label: num(g, 1), unit: "G", peak: flight.g_peak, history: G_HISTORY.values, time: ringTime() });
	} },
	speed_dial: { label: "Speed dial", cols: 8, rows: 8, parts: [VALUE, P("text", "Unit")], html: ({ flight, ship }) => {
		if (!flight) return noShip("Speed");
		// The scale grows with the speed and keeps its size for this ship and mode, so the needle doesn't jump back.
		const key = `${ship.name}:${ship.mode && ship.mode.mode}`;
		if (SPEED_SCALE.key !== key) Object.assign(SPEED_SCALE, { key, max: 0 });
		SPEED_SCALE.max = dialMax(flight.speed || 0, SPEED_STEPS, SPEED_SCALE.max);
		return dial(flight.speed, SPEED_SCALE.max, { label: num(flight.speed), unit: "m/s", time: ringTime() });
	} },
	// The last half hour comes from the server (graph-data.js); the drawing fills the tile whatever its size.
	graph: { label: "Flight graph", cols: 17, rows: 11, parts: GRAPH_PARTS, html: (info, widget) => {
		const data = info.graph || graphData, options = graphOptions(widget);
		if (!info.graph) graphData.want();
		if (!data.now || !data.samples.length || data.samples.at(-1)[0] < data.now - options.seconds) return noShip("Flight graph");
		const { width, height } = innerSize(widget);
		return drawGraph({ width, height, data, options, icon, hover: GRAPH_HOVER.id === widget.id ? GRAPH_HOVER.at : null,
			show: Object.fromEntries(GRAPH_PARTS.map(part => [part.key, partShown(widget, part)])) });
	} },
	flight_display: { label: "Flight display", cols: 17, rows: 17, parts: DISPLAY_PARTS, html: ({ flight, ship }, widget) => {
		if (!flight) return noShip("Flight display");
		return drawDisplay({ ...innerSize(widget), flight, ship, options: displayOptions(widget), icon, memory: DISPLAY_MEMORY[widget.id] || (DISPLAY_MEMORY[widget.id] = {}),
			show: Object.fromEntries(DISPLAY_PARTS.map(part => [part.key, partShown(widget, part)])) });
	} },
	// Counted by the server (activity.js); as many lines as the tile has room for.
	activity: { label: "Activity", cols: 17, rows: 11, parts: ACTIVITY_PARTS, html: (info, widget) => {
		if (!info.activity) activityData.want();
		return drawActivity({ ...innerSize(widget), data: info.activity || activityData, period: periodOf(widget), icon,
			show: Object.fromEntries(ACTIVITY_PARTS.map(part => [part.key, partShown(widget, part)])) });
	} },
	// The places come from the player's own game (map-data.js). A tap opens the Map page.
	map: { label: "Map", cols: 11, rows: 8, parts: MAP_PARTS, html: (info, widget) => {
		mapData.want();
		return mapTile({ ...innerSize(widget), data: mapData, where: info.map || mapData.where, now: Date.now() / 1000,
			show: Object.fromEntries(MAP_PARTS.map(part => [part.key, partShown(widget, part)])) })
			|| `<span class="t-label">Map</span><span class="t-sub">${mapData.reading ? "Reading the map from your game" : "No map yet: see the Map page"}</span>`;
	} },
	compass: { label: "Compass", cols: 8, rows: 8, parts: [VALUE, P("text", "Unit")], html: ({ flight }) => flight ? heading(flight.heading) : noShip("Compass") },
	altitude: { label: "Altitude and climb", cols: 11, rows: 5, parts: [VALUE, P("text", "Names and units")], html: ({ flight }) => {
		if (!flight) return noShip("Altitude");
		const climb = flight.climb || 0, color = climb > 0.5 ? COLORS.good : climb < -0.5 ? COLORS.warn : "";
		return `<div class="g-box wide" data-grow="2">${number(num(flight.altitude), flight.altitude == null ? "" : "m")}${pair("Above ground", flight.radar_altitude ? `${num(flight.radar_altitude)} m` : "")}${pair("Climb", `${climb > 0.5 ? "▲" : climb < -0.5 ? "▼" : ""} ${num(Math.abs(climb), 1)} m/s`, color)}</div>`;
	} },
	shield_rings: { label: "Shield rings", cols: 8, rows: 8, parts: [VALUE, P("text", "Names")], html: ({ ship }) => {
		if (!ship.name) return noShip("Shields");
		const levels = (ship.shield_faces || []).slice(0, 4), names = SHIELD_FACE_NAMES[levels.length] || [];
		const sides = { 1: [[0, 179]], 2: [[0, 78], [180, 78]], 4: [[0, 36], [180, 36], [270, 36], [90, 36]] }[levels.length] || [];
		const faces = sides.map(([mid, half], i) => [mid, half, names[i], levels[i], hpColor(levels[i])]);
		return shieldRings(faces, ship.shield_level, [ship.health, hpColor(ship.health)], icon(SHIP_ICON, "var(--ink-muted)", 44));
	} },
	fuel_tanks: { label: "Fuel tanks", cols: 8, rows: 8, parts: [VALUE, P("text", "Names")], html: ({ ship }) => noFuel(ship)
		|| tanks([["Hydrogen", ship.hydrogen_fuel, levelColor(ship.hydrogen_fuel)], ["Quantum", ship.quantum_fuel, levelColor(ship.quantum_fuel)]]) },
	boost: { label: "Boost", cols: 11, rows: 5, parts: [P("state", "State"), VALUE, P("text", "Names")], html: ({ ship }) => {
		if (!ship.name || !ship.boost) return noShip("Boost");
		const st = boostLevel(ship.boost), color = COLORS[st.level];
		return `<div class="g-box wide" data-grow="2">${number(st.text, "", color, "state")}${levelBar("Reserve", ship.boost.reserves, color)}</div>`;
	} },
	landing: { label: "Landing", cols: 11, rows: 5, parts: [P("text", "Names")], html: ({ flight, ship }) => {
		if (!flight) return noShip("Landing");
		const g = GEAR[flight.gear] || GEAR.none, ground = flight.radar_altitude, mode = ship.mode && ship.mode.mode;
		// Amber near the ground while the gear is up, and at speed while it is still down.
		const low = !flight.landed && flight.gear === "retracted" && ground > 0 && ground < 150;
		const forgotten = !flight.landed && flight.gear === "deployed" && flight.speed > 120 && !(ground < 500);
		return `<div class="g-cells two">${cellHtml("Gear", flight.landed ? "Landed" : g.short, flight.landed ? COLORS.good : low || forgotten ? COLORS.warn : flight.gear === "retracted" ? "" : g.color)}${cellHtml("Ground", ground ? `${num(ground)} m` : "", low ? COLORS.warn : "")}
			${cellHtml("Mode", mode ? mode.toUpperCase() : "")}${cellHtml("Doors", { open: "Open", closed: "Closed" }[ship.doors] || "", ship.doors === "open" ? COLORS.warn : COLORS.good)}</div>`;
	} },
	zone: { label: "Zone", cols: 11, rows: 5, parts: [P("text", "Names"), P("law", "Jurisdiction"), P("crime", "CrimeStat")], html: ({ you }) => {
		const known = you.armistice != null, crime = you.crime_stat;
		return `<div class="g-box wide" data-grow="2"><div class="g-word" style="color:${!known ? "var(--ink-subtle)" : you.armistice ? COLORS.good : COLORS.warn}">${!known ? "" : you.armistice ? "Armistice zone" : "No armistice"}</div>
			<div class="p-law">${pair("Jurisdiction", esc(you.jurisdiction || ""))}</div><div class="p-crime">${pair("CrimeStat", crime == null ? "" : crime, crime == null ? "" : CRIME_COLORS[Math.max(0, Math.min(5, crime))])}</div></div>`;
	} },
	// A tap opens a window to type the number (scan-entry.js); the empty tile says so.
	scan: { label: "Scan signature", cols: 11, rows: 5, parts: [SYMBOL, VALUE, P("others", "Other matches"), P("text", "Name")], html: ({ scan }) => {
		const { title, main, more } = scan ? scanText(scan) : { title: "", main: "", more: [] };
		return `<div class="t-scan" data-scan-entry><span class="t-label">Scan signature</span><div class="t-row"><span class="p-icon">${icon("scanning", scan ? COLORS.accent : "var(--ink-subtle)", 30)}</span><div class="t-scan-body">
			<div class="t-scan-main p-text"${main ? "" : ' style="color:var(--ink-subtle)"'}>${esc(main || (scan ? "Unknown" : "No scan"))}</div>${scan ? "" : `<div class="t-sub p-text t-scan-hint">Tap to enter a number</div>`}<div class="t-sub p-value">${title}</div><div class="t-sub p-others">${esc(more.join(" · "))}</div></div></div></div>`;
	} },
	rock: { label: "Rock", cols: 11, rows: 5, parts: [P("text", "Names")], html: ({ rock }) => {
		if (!rock) return `<div class="t-row"><span class="p-icon">${icon("mining", "var(--ink-subtle)", 30)}</span><div class="t-scan-main" style="color:var(--ink-subtle)">No rock</div></div>`;
		return `<div class="g-cells two">${cellHtml("Rock", esc(rock.name || ""))}${cellHtml("Mass", rock.mass == null ? "" : rock.mass.toLocaleString("en-US"))}
			${cellHtml("Resistance", rock.resistance == null ? "" : `${rock.resistance}%`)}${cellHtml("Instability", rock.instability == null ? "" : rock.instability.toFixed(2))}</div>`;
	} },
	// One beat per heartbeat: the line slides by one beat length, so its start and end meet.
	heart_monitor: { label: "Heart monitor", cols: 17, rows: 5, parts: [VALUE, P("text", "Text")], html: ({ you }) => {
		const bpm = you.heart_rate;
		return `<div class="g-heart beat" style="--beat:${bpm ? (60 / bpm).toFixed(3) : 1}s;--hr:${heartColor(bpm)}"><svg width="250" height="64" viewBox="0 0 250 64" preserveAspectRatio="xMinYMid slice" aria-hidden="true"><path class="g-pulse${bpm ? "" : " still"}" d="${bpm ? HEART_LINE : "M0 40H360"}" fill="none" stroke="var(--hr)" stroke-width="2.4" stroke-linejoin="round"/></svg><div><div class="t-big p-value" style="color:var(--hr)">${bpm ? Math.round(bpm) : DASH}</div><div class="t-sub p-text">bpm</div></div></div>`;
	} },
	condition: { label: "Condition", cols: 8, rows: 8, parts: [VALUE, P("text", "Names")], html: ({ you }) => `<div class="g-box" data-grow="2">${levelBar("Health", you.health, levelColor(you.health, COLORS.good))}${levelBar("Oxygen", you.oxygen, levelColor(you.oxygen))}${levelBar("Food", you.hunger, levelColor(you.hunger))}${levelBar("Water", you.thirst, levelColor(you.thirst))}</div>` },
	climate: { label: "Temperatures", cols: 11, rows: 5, parts: [VALUE, P("text", "Names and units")], html: ({ you }) => {
		const t = you.body_temperature, off = t != null && (t < 35 || t > 39), hot = you.radiation > 1;
		return `<div class="g-box wide" data-grow="2">${number(num(t, 1), t == null ? "" : "°C", off ? COLORS.bad : "")}${pair("Outside", you.outside_temperature == null ? "" : `${num(you.outside_temperature)} °C`)}${pair("Radiation", you.radiation == null ? "" : `${num(you.radiation, 1)} R/s`, hot ? COLORS.bad : "")}</div>`;
	} },
	air_big: { label: "Air (big)", cols: 11, rows: 5, parts: [P("state", "State"), VALUE, P("text", "Names")], html: ({ you }) => {
		const ok = you.breathable, vacuum = you.pressure != null && you.pressure < 0.05;
		return `<div class="g-box wide" data-grow="2">${number(ok == null ? "" : ok ? "Safe" : vacuum ? "No air" : "Toxic", "", ok ? COLORS.good : COLORS.bad, "state")}${pair("Pressure", you.pressure == null ? "" : `${num(you.pressure, 2)} bar`)}${pair("Gravity", you.gravity == null ? "" : `${num(you.gravity, 2)} G`)}</div>`;
	} },
	// uec_session comes from the server: the change since this play session began (BalanceTracker).
	balance: { label: "Balance", cols: 11, rows: 5, parts: [VALUE, P("session", "This session"), P("text", "Names")], html: ({ you }) => {
		const change = you.uec_session;
		return `<div class="g-box wide" data-grow="2">${number(num(you.uec), you.uec == null ? "" : "aUEC")}<div class="p-session">${pair("This session", change == null ? "" : `${change > 0 ? "+" : change < 0 ? "−" : ""}${num(Math.abs(change))}`, change > 0 ? COLORS.good : change < 0 ? COLORS.warn : "")}</div></div>`;
	} },
};

// ---- Helpers of the ship-system tiles ----

/** The HUD's cruise-control badge: the game's rounded square with a hollow "C" (the HUD writes the letter on it). */
function cruiseBadge(color, size) {
	return `<span class="t-cruise" style="width:${size}px;height:${size}px;font-size:${Math.round(size * 0.72)}px">${icon("cruise", color, size)}<b>C</b></span>`;
}

/** A warning light as large as the main zone (stack.js) lets it be. */
const lightBadge = (short, look, size) => `<span class="t-light big ${look}" style="font-size:${Math.round(size * (getDesign() === "holo" ? 0.23 : 0.27) * 10) / 10}px">${short}</span>`;

/** Proximity assist has no game icon: a PROX badge like the warning lights (green outline on, dim off). */
function proxBadge(on, small, size = 0) {
	return small ? `<span class="t-light ${on ? "nominal" : "off"} tiny">PROX</span>` : lightBadge("PROX", on ? "nominal" : "off", size);
}

/** One flight state as a light: icon and name in colour while the state is on, dim while off. */
function stateLight(widget, flight, iconName, isOn, color, has) {
	const label = TILES[widget.tile].label;
	if (!flight) return noShip(label);
	const assists = flight.assists || {}, available = has(flight, assists), on = available && Boolean(isOn(flight, assists));
	return stacked(widget, [symbol(size => iconName === "prox" ? proxBadge(on, false, size / 0.86) : icon(iconName, on ? color : "var(--surface-3)", size)), quiet(label, on ? color : null, on ? "strong" : "")]);
}

/** Helmet state from the air and blood oxygen (see the helmet tile). */
export function helmetState(you) {
	const st = helmetLevel(you);
	return { color: st.level === "off" ? "var(--ink-subtle)" : COLORS[st.level], text: st.text, alert: st.alert };
}

/** Gear icon by state (user, 2026-12-20): wheel without arrow when down, arrow up when up or raising, arrow down
 * when lowering. landing-gear-none / -up are made from the game's icon by scripts/extract_icons.py. */
function gearIcon(state) {
	return state === "deployed" ? "landing-gear-none" : state === "deploying" ? "landing-gear" : state ? "landing-gear-up" : "landing-gear-none";
}

// Landing gear by deployment state: icon, colour, text. Moving gear blinks.
const GEAR = {
	deployed: { color: "var(--good)", text: "Gear down", short: "down" },
	deploying: { color: "var(--warn)", text: "Lowering", short: "lowering", moving: true },
	retracting: { color: "var(--warn)", text: "Raising", short: "raising", moving: true },
	retracted: { color: "var(--ink-muted)", text: "Gear up", short: "up" },
	none: { color: "var(--ink-subtle)", text: "", short: "" },
};
const G_HISTORY = { at: 0, values: [] };  // the last G values, for the designs that write a history line
export const graphData = new GraphData(() => api("/api/graph"));
export const fpsData = new GraphData(() => api("/api/graph/fps"));
export const activityData = new ActivityData(() => api("/api/activity"));
/** The graph pointed at: its widget and the place across it (0..1). */
export const GRAPH_HOVER = { id: null, at: 0 };
/** The room for a tile's content in px, for drawings that fill it (.tile-fit's edges and the border). */
const innerSize = widget => ({ width: Math.floor(widget.colspan * GRID - 14), height: Math.floor(widget.rowspan * GRID - 14) });
const DISPLAY_MEMORY = {};  // widget id -> the scales in use and the warning (flight-display.js)
const SPEED_STEPS = [250, 500, 1000, 1500, 2000], SPEED_SCALE = { key: null, max: 0 };
const still = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
/** Seconds for the slowly turning rings of the hologram dials; stands still with reduced motion. */
const ringTime = () => still && still.matches ? 0 : Date.now() / 1000 % 3600;
/** Four beats of 90 units: the visible part plus one, which the animation slides through (g-pulse in app.css). */
const HEART_LINE = "M0 40" + [0, 90, 180, 270].map(x => `H${x + 28}l6 0 5 -26 6 44 5 -30 5 12H${x + 90}`).join("");
const cellHtml = (label, value, color = "") => `<div class="g-cell"><span class="p-text">${label}</span><b${color ? ` style="color:${color}"` : ""}>${value}</b></div>`;
/** Tiles whose values move all the time: drawn with every frame the game sends (twenty a second) instead of four times. */
export const FAST_TILES = new Set(["flight_display", "gmeter", "speed_dial", "compass", "altitude", "flight", "quantum", "landing", "boost"]);
const CM_FULL = {};  // "<ship>:<decoy|noise>" -> most charges seen (the game sends no maximum)
const SHIELD_FACE_NAMES = { 1: ["Shields"], 2: ["Front", "Back"], 4: ["Front", "Back", "Left", "Right"] };
const QT_DEST = { name: null };  // last quantum target name seen (see quantumTile)
const QT_START = {};  // destination -> distance left when the travel was first seen (for the progress bar)
const POWER_LABELS = [["powerplants", "Power plant"], ["engines", "Engines"], ["weapons", "Weapons"], ["shield_generators", "Shield gen."],
	["shield_emitters", "Shield emit."], ["coolers", "Coolers"], ["life_support", "Life support"], ["sensors", "Sensors"], ["gravity_generators", "Gravity"]];
const LIGHTS = [["pwr", "PWR"], ["wpn", "WPN"], ["thr", "THR"], ["shld", "SHLD"], ["cool", "COOL"],
	["qdrv", "QDRV"], ["radr", "RADR"], ["prox", "PROX"], ["hit", "HIT"], ["misl", "MISL"]];

/** Red (major) lights stay red at least this long: the game often shows red for a frame or two (weapons powering
 * up goes off -> red -> amber in one second, the hit light flashes briefly), too short to see on a glance. */
const MAJOR_HOLD_MS = 1500;
const MAJOR_UNTIL = {};  // light id -> time until which it stays red
// Not held: HIT stays on for the whole burst plus about 1 s by itself (checked live 2026-12-20).
const NOT_HELD = new Set(["hit"]);

function lightState(ship, id, now = Date.now()) {
	const light = (ship.lights || []).find(item => item.id === id) || { state: null, flashing: false };
	if (NOT_HELD.has(id)) return light;
	if (light.state === "major") MAJOR_UNTIL[id] = now + MAJOR_HOLD_MS;
	else if (MAJOR_UNTIL[id] > now) return { ...light, state: "major" };
	return light;
}

/** One warning light as the game's panel shows it: green OK, grey off, amber minor, red major; flashing blinks. */
function lightChip(ship, id, short) {
	const light = lightState(ship, id);
	return `<div class="t-light ${light.state || "none"}${light.flashing ? " flash" : ""}">${short}</div>`;
}

function lightTile(widget, ship, id, short, label) {
	if (!ship.name) return noShip(label);
	const light = lightState(ship, id);
	return stacked(widget, [drawn(size => lightBadge(short, (light.state || "none") + (light.flashing ? " flash" : ""), size))]);
}

function debugOff(label) {
	return `<span class="t-label">${label}</span><span class="t-sub no-ship">Set “Game Telemetry Debug Info” to Yes in the game's options</span>`;
}

function rate(bps) {
	if (bps == null) return DASH;
	return bps >= 1e6 ? `${num(bps / 1e6, 1)} Mbit/s` : `${num(bps / 1e3)} kbit/s`;
}

function clock(seconds) {
	if (seconds == null) return DASH;
	const s = Math.max(0, Math.round(seconds)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
	return `${h ? h + ":" + String(m).padStart(2, "0") : m}:${String(s % 60).padStart(2, "0")}`;
}

function distance(meters) {
	if (meters == null) return DASH;
	return meters >= 1e9 ? `${num(meters / 1e9, 1)} Gm` : meters >= 1e6 ? `${num(meters / 1e6, 1)} Mm` : meters >= 1e3 ? `${num(meters / 1e3)} km` : `${num(meters)} m`;
}

/** Quantum drive: off, idle/ready, spooling and calibrating, traveling (ETA and progress), cooling down. */
function quantumTile({ ship, quantum: q }) {
	if (!ship.name) return noShip("Quantum");
	if (!q) return `<span class="t-label">Quantum</span><span class="t-sub">No quantum drive</span>`;
	const head = (text, color = "var(--ink)") => `<div class="t-big sm" style="color:${color}">${text}</div>`;
	const meter = (label, fraction, color) => `<div class="t-fuelrow"><span class="t-tag p-text">${label}</span><div class="meter"><span style="width:${(fraction || 0) * 100}%;background:${color}"></span></div><span class="t-value sm p-value">${pct(fraction)}</span></div>`;
	// The game names the target only for visible named locations, and not in every frame: keep the last name seen
	// (while aligning or traveling) until the drive is idle or off again.
	if (q.destination) QT_DEST.name = q.destination;
	else if (q.state === "idle" || q.state === "off") QT_DEST.name = null;
	const target = q.destination || QT_DEST.name;
	const dest = target ? `<span class="t-sub p-text">${esc(target)}</span>` : "";
	if (q.state === "traveling") {
		const key = "trip";  // one jump at a time; reset below when not traveling
		if (q.remaining_m != null) QT_START[key] = Math.max(QT_START[key] || 0, q.remaining_m);
		const progress = q.remaining_m != null && QT_START[key] ? 1 - q.remaining_m / QT_START[key] : null;
		return `<span class="t-label">Quantum</span><div class="t-fuel">${head(target ? `→ ${esc(target)}` : "Quantum travel", COLORS.accent)}<div class="t-row spread"><span class="t-big">${clock(q.eta_seconds)}</span><span class="t-sub">${distance(q.remaining_m)} left</span></div>${meter("TRIP", progress, COLORS.accent)}</div>`;
	}
	for (const key of Object.keys(QT_START)) delete QT_START[key];
	if (q.state === "off") return `<span class="t-label">Quantum</span>${head("Quantum drive off", "var(--ink-subtle)")}`;
	const bars = () => `${meter("SPOOL", q.spool, q.spool >= 1 ? COLORS.good : COLORS.accent)}${meter("CALIB", q.calibration, q.calibration >= 1 ? COLORS.good : COLORS.accent)}`;
	if (q.state === "cooldown") {
		// You can spool and calibrate while the drive cools down: show that progress too.
		if (!(q.spool > 0 || q.calibration > 0)) return `<span class="t-label">Quantum</span>${head("Cooling down", COLORS.warn)}${dest}`;
		const ready = q.spool >= 1 && q.calibration >= 1;
		return `<span class="t-label">Quantum</span><div class="t-fuel">${head(ready ? "Cooling down · ready once cooled" : q.calibration > 0 ? "Cooling down · calibrating" : "Cooling down", COLORS.warn)}${dest}${bars()}</div>`;
	}
	if (q.state === "aligning" || q.spool > 0) {
		const ready = q.spool >= 1 && q.calibration >= 1;
		const text = ready ? "Ready to jump" : q.spool < 1 ? "Spooling" : q.calibration > 0 ? "Calibrating" : "Spooled";
		return `<span class="t-label">Quantum</span><div class="t-fuel">${head(text, ready ? COLORS.good : COLORS.accent)}${dest}${bars()}</div>`;
	}
	return `<span class="t-label">Quantum</span>${head("Quantum drive ready")}<span class="t-sub">Idle · fuel ${pct(ship.quantum_fuel)}</span>`;
}

/** Weapons: the fire group and how many guns are ready, then one row per weapon type: size, name, and one light
 * per gun (green ready, amber powered but not ready, grey off). Rows outside the active fire group are dimmed.
 * The telemetry has no ammo, heat or cooldown. */
const WEAPON_ROWS = 4, WEAPON_PIPS = 8;
function weaponsTile(ship, weapons) {
	if (!ship.name || !weapons) return noShip("Weapons");
	const list = weapons.weapons || [];
	if (!list.length) return `<span class="t-label">Weapons</span><span class="t-sub">No weapons on this seat</span>`;
	const total = list.reduce((n, w) => n + w.count, 0), ready = list.reduce((n, w) => n + w.ready, 0);
	const off = list.every(w => !w.powered);
	const color = off ? "var(--ink-subtle)" : ready === total ? COLORS.good : ready ? COLORS.warn : COLORS.bad;
	const head = `<div class="t-wpn-head">${weapons.group ? `<span class="t-sub p-text">${esc(weapons.group)}</span>` : "<span></span>"}<span class="t-wpn-count p-count" style="color:${color}">${off ? "OFF" : `${ready}/${total}`}</span></div>`;
	const rows = list.slice(0, WEAPON_ROWS).map(w => {
		// Up to WEAPON_PIPS guns: a light each; more: a bar of the ready share and the count.
		const lights = w.count <= WEAPON_PIPS
			? Array.from({ length: w.count }, (_, i) => `<i class="${i < w.ready ? "ready" : i < w.powered ? "charging" : "off"}"></i>`).join("")
			: `<span class="meter"><span style="width:${w.ready / w.count * 100}%;background:${w.ready === w.count ? COLORS.good : COLORS.warn}"></span></span><b>${w.ready}/${w.count}</b>`;
		const more = "";
		const maker = w.maker ? `<span class="t-maker p-maker">${esc(w.maker)}</span>` : "";
		return `<div class="t-wpn${w.in_group ? "" : " dim"}">${w.size != null ? `<span class="t-size p-size">S${w.size}</span>` : "<span></span>"}<span class="t-wname p-name">${maker}${esc(w.type || w.name)}</span><span class="t-wpips p-pips">${lights}${more}</span></div>`;
	}).join("");
	const extra = list.length > WEAPON_ROWS ? `<span class="t-sub">+${list.length - WEAPON_ROWS} more</span>` : "";
	return `<span class="t-label">Weapons</span><div class="t-weapons${off ? " off" : ""}">${head}${rows}${extra}</div>`;
}

/** The tracked contract: what to do next (big), the contract's name, who gave it, progress pips and the time left. */
function contractTile(contract) {
	if (!contract) return `<span class="t-label">Contract</span><div class="t-row"><span class="p-icon">${icon("contract", "var(--ink-subtle)", 30)}</span><span class="t-sub">No tracked contract</span></div>`;
	const total = contract.total || 0, done = Math.min(contract.done || 0, total);
	const pips = total > 1 ? `<span class="t-pips p-progress">${Array.from({ length: Math.min(total, 12) }, (_, i) => `<i class="${i < done ? "on" : ""}"></i>`).join("")}</span>` : "";
	const left = contract.ends_at_unix_ms ? (contract.ends_at_unix_ms - Date.now()) / 1000 : null;
	const timer = left != null && left > 0 ? `<span class="t-timer p-timer${left < 300 ? " low" : ""}">${clock(left)}</span>` : "";
	return `<span class="t-label">Contract</span><div class="t-contract"><span class="p-icon">${icon("contract", COLORS.accent, 30)}</span><div class="t-contract-body">
		<div class="t-objective p-objective">${esc(contract.objective || contract.title || DASH)}</div>
		<div class="t-sub t-contract-title p-title">${esc(contract.title || "")}</div>
		<div class="t-contract-meta">${contract.giver ? `<span class="t-sub p-giver">${esc(contract.giver)}</span>` : ""}${pips}${timer}</div></div></div>`;
}

/** Shield and hull HP colours, the same on every tile: green from 70 %, amber 40-69 %, red under 40 %. */
function hpColor(fraction) {
	const level = hpLevel(fraction);
	return level ? COLORS[level] : "var(--surface-3)";
}

/** One HP cell of the Shields tile: name and percentage on a line, the bar under them. */
function hpCell(label, fraction, extra = "", hull = false) {
	// A small icon says what it is: the game's shield icon for faces and total, the ship outline for the hull.
	const mark = hull
		? `<span class="p-icon">${icon(SHIP_ICON, "var(--ink)", 15)}</span>`
		: `<span class="p-icon">${icon("shields", "var(--ink)", 15)}</span>`;
	return `<div class="t-hp${extra}"><span class="t-hp-name">${mark}<span class="p-text">${label}</span></span><span class="t-hp-value p-value">${pct(fraction)}</span><div class="meter"><span style="width:${(fraction || 0) * 100}%;background:${hpColor(fraction)}"></span></div></div>`;
}

function bar(label, fraction, extra = "") {
	const color = hpColor(fraction);
	return `<div class="t-bar${extra}"><span class="t-sub p-text">${label}</span><div class="meter"><span style="width:${(fraction || 0) * 100}%;background:${color}"></span></div><span class="t-value sm p-value">${pct(fraction)}</span></div>`;
}

/** In a ship whose fuel gauges aren't sent (engines off), or not in a ship: a short note instead of empty bars. */
function noFuel(ship) {
	if (ship.hydrogen_fuel != null || ship.quantum_fuel != null) return null;
	return ship.name
		? `<div class="t-row">${icon("power", "var(--ink-subtle)", 26)}<span class="t-big sm" style="color:var(--ink-muted)">Engines off</span></div>`
		: noShip("Fuel");
}

/** A ship seen from above, crossed out: drawn here (the game icons have no ship). */
/** A real hit stays shown this long after the last shield or hull drop. */
const HIT_SHOW_MS = 2000;

function combatState(ship) {
	const lit = id => { const state = lightState(ship, id).state; return state === "minor" || state === "major"; };
	const damage = ship.damage && ship.damage.age_ms < HIT_SHOW_MS ? ship.damage : null;
	const names = SHIELD_FACE_NAMES[(ship.shield_faces || []).length] || [];
	const sides = damage ? damage.faces.map(i => names[i] || `Face ${i + 1}`) : [];
	const hitText = damage ? [hitSides(sides, names.length), damage.hull ? "Hull" : ""].filter(Boolean).join(" · ") : "";
	// MISL (checked live 2026-12-20): steady red while a missile locks on you, flashing while one is in flight.
	const misl = lightState(ship, "misl"), incoming = lit("misl") && !!misl.flashing;
	return { targeted: lit("radr"), fire: lightState(ship, "hit").state === "major", missile: lit("misl"), incoming, hit: !!damage, damage, hitText };
}

/** Shield ring colours by face HP, as the Shields bars: white from 70 %, amber 40-69 %, red under 40 %; green for
 * 1 s when a damaged face is back to full. */
const RING = { ship: null, prev: [], fullAt: [] };
function ringColor(shipName, i, hp, now = Date.now()) {
	if (RING.ship !== shipName) Object.assign(RING, { ship: shipName, prev: [], fullAt: [] });
	const full = hp >= 0.995;
	if (full && RING.prev[i] != null && RING.prev[i] < 0.995) RING.fullAt[i] = now;
	RING.prev[i] = hp;
	if (full) return now - (RING.fullAt[i] || 0) < 1000 ? COLORS.good : "var(--ink)";
	return hp < 0.4 ? COLORS.bad : hp < 0.7 ? COLORS.warn : "var(--ink)";
}

/** Your state on foot as text and colour: downed and dead first, then a hit ("−20"), bleeding, healing. */
function vitalState(you) {
	const st = you.state || {};
	if (st.down) return { down: true, text: st.down === "dead" ? "Dead" : "Downed", color: COLORS.bad };
	if (st.hit_ms != null) return { hit: true, text: `−${Math.max(1, Math.round(st.hit_amount * 100))}`, color: COLORS.bad };
	if (st.bleeding) return { text: "Bleeding", color: COLORS.warn };
	if (st.healing) return { text: "Healing", color: COLORS.good };
	return { text: "", color: "var(--ink-subtle)" };
}

/** The ship from above, nose up, with an arc for each shield face (Front top, Back bottom, Left, Right); hit faces
 * and a damaged hull light red. */
function hitShip(ship, c, size) {
	const n = (ship.shield_faces || []).length, hit = new Set(c.damage ? c.damage.faces : []);
	const arcs = n === 4 ? [[-45, 45], [135, 225], [225, 315], [45, 135]] : n === 2 ? [[-90, 90], [90, 270]] : n === 1 ? [[-179.9, 179.9]] : [];
	const pt = a => [24 + 21 * Math.sin(a * Math.PI / 180), 24 - 21 * Math.cos(a * Math.PI / 180)].map(v => v.toFixed(2)).join(" ");
	// Each ring's length is its face's HP: full at 100 %, shrinking toward the middle of its side; a faint track
	// shows the full size. Colour by HP (see ringColor); a face just hit flashes in that colour, same size.
	const path = (a, b) => `M${pt(a)} A21 21 0 ${b - a > 180 ? 1 : 0} 1 ${pt(b)}`;
	const arc = ([a, b], i) => {
		const hp = Math.max(0, Math.min(1, ship.shield_faces[i] || 0)), mid = (a + b) / 2, half = (b - a - 12) / 2 * hp;
		const track = `<path d="${path(a + 6, b - 6)}" fill="none" stroke="var(--ink-subtle)" stroke-opacity=".5" stroke-width="3" stroke-linecap="round"/>`;
		const color = ringColor(ship.name, i, hp);
		if (hp <= 0.005) return track;
		return track + `<path d="${path(mid - half, mid + half)}" fill="none" stroke="${color}" stroke-width="3" stroke-linecap="round"${hit.has(i) ? ' class="flash"' : ""}/>`;
	};
	const hull = c.damage && c.damage.hull ? COLORS.bad : "var(--ink)";
	// The game's ship (the SCM mode icon, user 2026-12-20) inside the rings; red when the hull was hit.
	return `<span class="t-hitship p-ship" style="width:${size}px;height:${size}px"><svg width="${size}" height="${size}" viewBox="0 0 48 48" aria-hidden="true">${arcs.map(arc).join("")}</svg>${icon(SHIP_ICON, hull, Math.round(size * 0.7))}</span>`;
}

/** Radar sweep: grey when clear, amber when targeted, red and pulsing under fire. */
function radarSvg(color, pulse, size) {
	return `<svg class="p-icon${pulse ? " flash" : ""}" width="${size}" height="${size}" viewBox="0 0 48 48" aria-hidden="true" fill="none" stroke="${color}" stroke-width="2.6">
		<circle cx="24" cy="24" r="19"/><circle cx="24" cy="24" r="11" stroke-opacity=".6"/><path d="M24 24 L37 11" stroke-linecap="round"/><circle cx="31" cy="15" r="2.6" fill="${color}" stroke="none"/></svg>`;
}

const SHIP_ICON = "mode-scm";  // the game's ship symbol, from the SCM mode icon
// Not in a ship: the game's ship (SCM mode icon), crossed out (user, 2026-12-20).
const SHIP_OFF = `<span class="no-ship t-hitship" role="img" aria-label="Not in a ship" style="width:46px;height:46px">${icon(SHIP_ICON, "var(--ink-subtle)", 40)}<svg width="46" height="46" viewBox="0 0 48 48" aria-hidden="true">
	<line x1="8" y1="42" x2="40" y2="6" stroke="var(--surface-1)" stroke-width="7" stroke-linecap="round"/>
	<line x1="8" y1="42" x2="40" y2="6" stroke="var(--ink-muted)" stroke-width="2.6" stroke-linecap="round"/></svg></span>`;

/** A ship tile while the player isn't in a ship: its heading and the crossed-out ship. */
function noShip(label) {
	return `<span class="t-label">${label}</span>${SHIP_OFF}`;
}

function fuel(label, iconName, fraction, ship = {}) {
	const off = noFuel(ship);
	if (off) return off;
	return `<span class="t-label">${label}</span><div class="t-fuel"><div class="t-row spread"><span class="p-icon">${icon(iconName, COLORS.accent, 26)}</span><span class="t-big sm p-value">${pct(fraction)}</span></div><div class="meter"><span style="width:${(fraction || 0) * 100}%;background:${levelColor(fraction)}"></span></div></div>`;
}

/** Afterburner reserve as a third fuel row: accent while boosting, red when too low to restart. */
function boostRow(boost) {
	if (!boost) return "";
	const color = boost.critical ? COLORS.bad : boost.engaged ? COLORS.accent : levelColor(boost.reserves, COLORS.good);
	return `<div class="t-fuelrow"><span class="t-tag${boost.engaged ? " on" : ""}">BOOST</span><div class="meter"><span style="width:${(boost.reserves || 0) * 100}%;background:${color}"></span></div><span class="t-value sm p-value">${pct(boost.reserves)}</span></div>`;
}

function fuelRow(iconName, fraction) {
	return `<div class="t-fuelrow"><span class="p-icon">${icon(iconName, COLORS.accent, 22)}</span><div class="meter"><span style="width:${(fraction || 0) * 100}%;background:${levelColor(fraction)}"></span></div><span class="t-value sm p-value">${pct(fraction)}</span></div>`;
}

// Hidden parts: the widget gets hide-<key>, the part's elements have p-<key>.
if (typeof document !== "undefined") {
	const keys = new Set(Object.values(TILES).flatMap(tile => (tile.parts || []).map(part => part.key)));
	const style = document.createElement("style");
	style.textContent = [...keys].map(key => `.info.hide-${key} .p-${key} { display: none !important; }`).join("\n");
	document.head.appendChild(style);
}

const EMPTY_INFO = { you: {}, ship: {}, flight: null, contract: null, quantum: null, weapons: null, performance: null, scan: null, rock: null };

/** The inner HTML of a tile, from the telemetry info block (or a placeholder before the first frame). */
/** Library groups for the info tiles; every tile is in exactly one. */
export const TILE_GROUPS = {
	You: ["position", "vitals", "health", "health_big", "heart", "heart_big", "food", "water", "oxygen", "helmet", "intox", "body_temp", "heart_monitor", "condition"],
	Environment: ["outside_temp", "air", "pressure", "gravity", "radiation", "air_big", "climate"],
	Ship: ["combat", "combat_alert", "hit_alert", "hull", "shield_total", "shields", "fuel", "hydrogen_fuel", "quantum_fuel", "quantum", "mode", "weapons", "countermeasures", "systems", "shield_rings", "fuel_tanks", "boost"],
	Flight: ["flight", "flight_display", "graph", "gmeter", "speed_dial", "compass", "altitude", "landing", "gear", "coupled", "cruise", "flight_assists", "st_gear_down", "st_gear_up", "st_gear_moving", "st_landed",
		"st_coupled_on", "st_decoupled", "st_esp", "st_g_safe", "st_proximity_assist", "st_gravity_compensation", "st_vtol"],
	Warnings: ["warnings", "light_pwr", "light_wpn", "light_thr", "light_shld", "light_cool", "light_qdrv", "light_radr", "light_prox", "light_hit", "light_misl"],
	Performance: ["performance", "network", "server", "vram"],
	Travel: ["map", "location", "zone", "contract"],
	Mining: ["scan", "rock"],
	Other: ["activity", "balance", "uec", "crimestat", "crimestat_big"],
};

/** widget: the tile's place and settings, for tiles that draw by them. */
export function tileHtml(id, info, widget = { tile: id, colspan: 11, rowspan: 5, ...sizeOf(id) }) {
	const tile = TILES[id];
	if (!tile) return `<span class="t-sub">Unknown tile</span>`;
	try {
		return tile.html(info ? { ...EMPTY_INFO, ...info, you: info.you || {}, ship: info.ship || {} } : EMPTY_INFO, widget);
	} catch {
		return `<span class="t-label">${tile.label}</span><span class="t-sub">${DASH}</span>`;
	}
}


/** The tiles of a custom tile as they are drawn: those in one row on the same lines. */
export const alignParts = parts => lineUp(parts, TILES);
/** A tile's usual size in cells, for combined tiles (combo.js). */
export const usualSize = id => ({ w: TILES[id] ? TILES[id].cols : 5, h: TILES[id] ? TILES[id].rows : 5 });
export const labelOf = id => TILES[id] ? TILES[id].label : id;
const sizeOf = id => TILES[id] && { colspan: TILES[id].cols, rowspan: TILES[id].rows };

/** Put a tile's new HTML into box. The part of a tile with a running heart-rate line only gets its numbers, colour
 * and ring updated, so the pulse keeps going; the rest of the tile (states, hit flash, other rings) is redrawn.
 * A tile that only got other values keeps its elements, so its bars glide to them.
 * Returns true when the content may need another size. */
export function updateTile(box, html) {
	if (box.dataset.html === html) return false;
	const next = document.createElement("template");
	next.innerHTML = html;
	const holder = root => [...root.children].find(child => child.matches(".ecg, .beat") || child.querySelector(".ecg, .beat"));
	const row = holder(box), newRow = holder(next.content);
	if (row && newRow) {
		for (const selector of [".t-big", ".t-sub", ".t-value"]) {
			const olds = row.querySelectorAll(selector), news = newRow.querySelectorAll(selector);
			if (olds.length === news.length) olds.forEach((node, i) => { node.textContent = news[i].textContent; });
		}
		const beat = row.matches("[style*='--beat']") ? row : row.querySelector("[style*='--beat']");
		const newBeat = newRow.matches("[style*='--beat']") ? newRow : newRow.querySelector("[style*='--beat']");
		if (beat && newBeat) {
			beat.style.setProperty("--hr", newBeat.style.getPropertyValue("--hr"));
			// Change the running animation's speed rather than its duration: the pulse keeps its place on the line.
			const base = parseFloat(beat.style.getPropertyValue("--beat")) || 1.5;
			const wanted = parseFloat(newBeat.style.getPropertyValue("--beat")) || base;
			for (const animation of beat.getAnimations({ subtree: true })) animation.updatePlaybackRate(base / wanted);
		}
		// A heart-rate ring keeps filling with the rate.
		const rings = row.querySelectorAll(".gauge > svg"), newRings = newRow.querySelectorAll(".gauge > svg");
		if (rings.length === newRings.length) rings.forEach((drawn, i) => { if (drawn.innerHTML !== newRings[i].innerHTML) drawn.innerHTML = newRings[i].innerHTML; });
		// Everything around the line is redrawn; the line's own element stays where it is, so its animation runs on.
		const before = [], after = [];
		let seen = false;
		for (const child of [...next.content.childNodes]) {
			if (child === newRow) seen = true;
			else (seen ? after : before).push(child);
		}
		for (const child of [...box.childNodes]) if (child !== row) child.remove();
		row.before(...before);
		row.after(...after);
	} else if (sameShape(box, next.content)) {
		const before = box.textContent.length;
		takeValues(box, next.content);
		box.dataset.html = html;
		return box.textContent.length !== before;
	} else {
		box.innerHTML = html;
	}
	box.dataset.html = html;
	return true;
}

/** The same elements in the same places, whatever their attributes and texts. */
function sameShape(a, b) {
	if (a.childNodes.length !== b.childNodes.length) return false;
	return [...a.childNodes].every((node, i) => node.nodeName === b.childNodes[i].nodeName && sameShape(node, b.childNodes[i]));
}

function takeValues(old, next) {
	old.childNodes.forEach((node, i) => {
		const from = next.childNodes[i];
		if (node.nodeType !== Node.ELEMENT_NODE) {
			if (node.nodeValue !== from.nodeValue) node.nodeValue = from.nodeValue;
			return;
		}
		for (const { name } of [...node.attributes]) if (name !== "data-out" && !from.hasAttribute(name)) node.removeAttribute(name);
		for (const { name, value } of from.attributes) if (node.getAttribute(name) !== value) node.setAttribute(name, value);
		takeValues(node, from);
	});
}

/** An info tile's content box: tileHtml goes inside, fitTile keeps it within the tile. */
export function tileFitHtml(html) {
	return `<div class="tile-fit">${html}</div>`;
}

/** How much larger than normal a tile's content may grow, and how much of the tile it may fill. */
const MAX_GROW = 2, FILL = 0.9;
/** The same for every tile of a height, whatever it says: a short word isn't drawn larger than a long one. */
const growFor = height => Math.min(MAX_GROW, height / 106 * 1.45);

/** What a tile leaves out while it is too small to stay readable, the first of these first: details, further rows, then the
 * symbol beside a value. The same for every tile; a new one built from these pieces needs nothing of its own. */
const EXTRAS = [".p-compass", ".t-cchips", ".t-contract-meta", ".t-contract-title", ".p-others", ":is(.g-num, .g-word) ~ *", ".g-cell ~ .g-cell", ".t-fuelrow > .meter",
	":is(.t-row:not(.spread), .t-contract) > :is(.p-icon, .ecg, .gauge, .t-hitship):not(.no-ship)", ".g-heart > svg", ".g-num small", ".t-row:not(.spread) .t-sub"];
const READABLE = 0.8;  // no smaller than this while there is something to leave out

/** Grids that may use another number of columns in a small tile. */
const GRIDS = ":is(.t-lights, .t-chips, .t-assists, .t-hpgrid, .t-row.spread:has(> :is(.t-cm, .t-mini)))";
function regrid(inner, measure) {
	const grid = inner.querySelector(GRIDS);
	if (!grid) return;
	inner.classList.remove("regrid");
	let best = null, scale = measure();
	inner.classList.add("regrid");
	const use = columns => { inner.style.setProperty("--columns", columns); inner.style.setProperty("--pair", Math.min(2, columns)); };
	const cells = [...grid.children].filter(cell => !cell.matches(".t-hpsum") && cell.getClientRects().length).length;
	for (let columns = Math.min(5, cells); columns; columns--) {
		if (columns > 1 && cells % columns === 1) continue;  // one left over in a row of its own looks lost
		use(columns);
		const now = measure();
		if (now > scale + 0.01) [best, scale] = [columns, now];
	}
	if (best) use(best);
	else inner.classList.remove("regrid");
}

/** The parts of a drawn tile that are switched on but have no room: their keys. For the tile's settings. */
export function leftOut(inner) {
	const drawn = inner.querySelector("[data-left]"), keys = new Set(drawn ? drawn.dataset.left.split(" ") : []);
	const partsOf = node => [...node.classList].filter(name => name.startsWith("p-")).map(name => name.slice(2));
	for (const out of inner.querySelectorAll("[data-out]")) for (const node of [out, ...out.querySelectorAll('[class*="p-"]')]) for (const key of partsOf(node)) {
		if (![...inner.querySelectorAll(`.p-${key}`)].some(one => one.getClientRects().length)) keys.add(key);
	}
	return [...keys];
}

/** Leave out as little as makes the content readable; returns the scale it then has. */
function leaveOut(inner, w, h) {
	const measure = () => Math.min(1, w / inner.scrollWidth, h / inner.scrollHeight);
	let scale = measure();
	if (scale >= READABLE) return scale;
	inner.classList.add("crowded");
	regrid(inner, measure);
	scale = measure();
	const out = [];
	for (const extra of EXTRAS.flatMap(kind => [...inner.querySelectorAll(kind)].reverse())) {
		if (scale >= READABLE) break;
		if (!extra.getClientRects().length) continue;  // switched off, or left out with what is around it
		extra.dataset.out = "";
		out.push(extra);
		scale = measure();
	}
	for (const extra of out.reverse()) {  // back in with what didn't matter, the more important first
		delete extra.dataset.out;
		if (measure() < Math.min(READABLE, scale) - 0.01) extra.dataset.out = "";
	}
	if (out.length && scale < READABLE) regrid(inner, measure);
	return measure();
}

/** Fit a tile's content to its tile: never cut off, and as large as the tile allows. The content is laid out
 * in a box of tile size / scale and scaled, so text and symbols change size together: down when it needs more
 * room than the tile has, up (to MAX_GROW) when it leaves room. Content that stretches to the tile's width
 * (bars, compass) leaves no room, so it keeps its size. */
export function fitTile(tile) {
	const inner = tile.querySelector(":scope > .tile-fit");
	if (!inner) return;
	inner.style.width = inner.style.height = inner.style.transform = "";
	inner.dataset.scale = 1;
	inner.classList.remove("crowded", "regrid");
	for (const extra of inner.querySelectorAll("[data-out]")) delete extra.dataset.out;
	if (inner.querySelector(":scope > .g-stack")) return;  // made for its box (stack.js)
	const grown = inner.querySelector("[data-grow]");  // the design's drawings may grow further
	const w = inner.clientWidth, h = inner.clientHeight;
	if (!w || !h) return;
	let scale = leaveOut(inner, w, h);
	if (scale > 0.995) {
		// Fits: how much room does the content leave?
		const box = inner.getBoundingClientRect();
		let right = 0, bottom = 0, left = Infinity, top = Infinity;
		for (const child of inner.children) {
			const r = child.getBoundingClientRect();
			if (!r.width || !r.height) continue;  // hidden or empty
			left = Math.min(left, r.left); top = Math.min(top, r.top); right = Math.max(right, r.right); bottom = Math.max(bottom, r.bottom);
		}
		if (!(right > left && bottom > top)) return;
		const grow = Math.min(grown ? Number(grown.dataset.grow) : growFor(h), FILL * box.width / (right - left), FILL * box.height / (bottom - top));
		if (grow < 1.03) return;
		scale = grow;
	}
	for (let pass = 0; pass < 3; pass++) {  // a box of another size can wrap differently: check again
		inner.style.width = w / scale + "px";
		inner.style.height = h / scale + "px";
		const again = Math.min(1, (w / scale) / inner.scrollWidth, (h / scale) / inner.scrollHeight);
		if (again > 0.995) break;
		scale *= again;
	}
	inner.style.transform = `scale(${scale})`;
	inner.dataset.scale = scale;
}
