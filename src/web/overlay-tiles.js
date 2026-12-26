// Every overlay tile: its name, group, width and own settings. Pure: Node tests import it.
// A widget keeps only what differs from the defaults, as opts: { key: value } (like the info tiles' parts).
// Settings: { key, label, type: "toggle" | "range" | "choice", def, ... }. `when` { key: value } shows one only while
// another has that value, `any` [keys] while one of those is on. A `def` may be a function of the app's settings: settings that were shared by all tiles
// before (2026-12-23) stay what the player had chosen.

import { TIMES } from "./graph.js";

const T = (key, label, def = true, more = {}) => ({ key, label, type: "toggle", def, ...more });
const R = (key, label, min, max, step, unit, def, more = {}) => ({ key, label, type: "range", min, max, step, unit, def, ...more });
const C = (key, label, options, def = options[0][0], more = {}) => ({ key, label, type: "choice", options, def, ...more });

const TEXT = T("text", "Names and units", settings => settings.overlay_wide_text !== false);
const SYMBOL = T("icon", "Symbol"), RING = T("ring", "Ring"), VALUE = T("value", "Value");
const CELSIUS = C("unit", "Unit", [["c", "°C"], ["f", "°F"]]);
const stay = (def, label = "Stays", more = {}) => R("stay", label, 1, 60, 1, "s", def, more);

/** A level with a ring: shown always or only when low, with its own colour limits. */
const gauge = (warn, bad, limit = warn, more = []) => [SYMBOL, RING, VALUE, ...more,
	C("show", "Shows", [["always", "Always"], ["low", "When low"]]),
	R("limit", "Low is under", 5, 95, 5, "%", limit, { when: { show: "low" } }),
	R("warn", "Yellow under", 0, 100, 5, "%", warn), R("bad", "Red under", 0, 100, 5, "%", bad),
	T("flash", "Blink when red", false)];

/** Shown always, or when a value passes its yellow limit and a while longer. */
const WHEN_BAD = [C("show", "Shows", [["always", "Always"], ["bad", "When bad"]]), stay(5, "Stays", { when: { show: "bad" } })];

const HIT = [C("show", "Shows", [["always", "Always"], ["low", "When low"], ["hit", "When hit"]]),
	R("limit", "Low is under", 5, 95, 5, "%", 70, { when: { show: "low" } }), stay(10, "Stays after a hit", { when: { show: "hit" } }),
	R("warn", "Yellow under", 0, 100, 5, "%", 70), R("bad", "Red under", 0, 100, 5, "%", 40), T("flash", "Blink when red", false)];

const LIGHTS = [["pwr", "Power"], ["wpn", "Weapons"], ["thr", "Thrusters"], ["shld", "Shields"], ["cool", "Cooling"], ["qdrv", "Quantum drive"], ["radr", "Radar"], ["prox", "Proximity"], ["hit", "Under fire"], ["misl", "Missile"]];

export const OVERLAY_TILES = {
	// You
	health: { label: "Health", group: "You", options: gauge(40, 20) },
	medical: { label: "Injury alert", group: "You", slots: 3, options: [TEXT, T("bar", "Bar"), T("health", "Health"), T("heart", "Heart rate"), T("temp", "Body temperature"),
		C("show", "Shows", [["hurt", "When hurt"], ["always", "Always"]]), stay(8, "Stays", { when: { show: "hurt" } }), R("limit", "Also under", 0, 95, 5, "%", 50, { when: { show: "hurt" } }), T("flash", "Blink while bleeding")] },
	heart: { label: "Heart rate", group: "You", options: [SYMBOL, RING, VALUE, C("show", "Shows", [["always", "Always"], ["high", "When high"]]), R("limit", "High is over", 80, 200, 5, "bpm", 120), R("bad", "Red over", 80, 220, 5, "bpm", 160)] },
	food: { label: "Food", group: "You", options: gauge(40, 20, 40, [C("unit", "Value as", [["pct", "Percent"], ["time", "Time left"]])]) },
	water: { label: "Water", group: "You", options: gauge(40, 20, 40, [C("unit", "Value as", [["pct", "Percent"], ["time", "Time left"]])]) },
	supplies: { label: "Food and water left", group: "You", slots: 3, options: [TEXT, T("food", "Food"), T("water", "Water"), C("show", "Shows", [["always", "Always"], ["low", "When low"]]),
		R("limit", "Low is under", 5, 180, 5, "min", 45), R("bad", "Red under", 5, 60, 5, "min", 15)] },
	oxygen: { label: "Oxygen", group: "You", options: gauge(40, 20) },
	helmet: { label: "Helmet", group: "You", options: [SYMBOL, RING, T("value", "Text"), C("show", "Shows", [["always", "Always"], ["air", "Without air"], ["off", "When missing"]]), T("flash", "Blink when missing")] },
	body_temp: { label: "Body temperature", group: "You", options: [SYMBOL, RING, VALUE, CELSIUS, C("show", "Shows", [["always", "Always"], ["odd", "Outside the limits"]]), R("cold", "Too cold under", 30, 37, 0.5, "°C", 35), R("hot", "Too hot over", 37, 44, 0.5, "°C", 39)] },
	afk: { label: "AFK timer", group: "You", options: [T("label", "\"AFK\" in the ring"), RING, VALUE,
		C("show", "Shows", [["warning", "With the warning"], ["300", "Last 5 min"], ["120", "Last 2 min"], ["never", "Never"]], settings => settings.afk_show_in_hud === false ? "never" : "warning"), R("bad", "Blinks under", 0, 180, 10, "s", 60)] },
	// Surroundings
	environment: { label: "Surroundings", group: "Surroundings", slots: 4, options: [TEXT, T("temp", "Temperature"), T("pressure", "Pressure"), T("radiation", "Radiation"), T("gravity", "Gravity"), CELSIUS,
		C("show", "Shows", [["danger", "When dangerous"], ["always", "Always"]]), R("cold", "Too cold under", -200, 10, 5, "°C", -30), R("hot", "Too hot over", 20, 200, 5, "°C", 50), T("onfoot", "Only on foot")] },
	outside_temp: { label: "Outside temperature", group: "Surroundings", options: [SYMBOL, RING, VALUE, CELSIUS, C("show", "Shows", [["always", "Always"], ["odd", "Outside the limits"]]), R("cold", "Too cold under", -200, 10, 5, "°C", -30), R("hot", "Too hot over", 20, 200, 5, "°C", 50)] },
	air: { label: "Air", group: "Surroundings", options: [SYMBOL, RING, T("value", "Text"), C("show", "Shows", [["always", "Always"], ["bad", "When unsafe"]]), T("flash", "Blink when unsafe")] },
	zone: { label: "Zone notice", group: "Surroundings", slots: 4, options: [T("title", "First line"), T("armistice", "Armistice"), T("law", "Jurisdiction"), C("show", "Shows", [["change", "On a change"], ["always", "Always"]]), stay(6, "Stays", { when: { show: "change" } })] },
	// Combat
	combat: { label: "Combat", group: "Combat", slots: 4, options: [TEXT, T("title", "What happened"), T("sides", "Shield sides"), T("hull", "Hull"), T("missile", "Missile warning"),
		C("show", "Shows", [["hit", "Under fire"], ["always", "Always"]]), stay(10, "Stays", { when: { show: "hit" } }), T("flash", "Blink")] },
	hull: { label: "Hull", group: "Combat", options: [SYMBOL, RING, VALUE, ...HIT] },
	shields: { label: "Shields", group: "Combat", options: [SYMBOL, RING, VALUE, ...HIT] },
	weapons: { label: "Weapons and decoys", group: "Combat", slots: 4, options: [TEXT, T("ready", "Weapons ready"), T("decoy", "Decoys"), T("noise", "Noise"), C("show", "Shows", [["always", "Always"], ["low", "Few decoys left"]]), R("limit", "Few is under", 1, 50, 1, "", 10)] },
	warnings: { label: "Ship warnings", group: "Combat", slots: 3, options: [T("title", "First line"), C("level", "From", [["major", "Red"], ["minor", "Yellow"]]), T("flash", "Blink"), ...LIGHTS.map(([key, label]) => T(key, label, key !== "hit"))] },
	// Flight
	flight: { label: "Flight", group: "Flight", slots: 4, options: [TEXT, T("compass", "Compass"), T("speed", "Speed"), T("altitude", "Above sea level"), T("ground", "Above ground"), T("climb", "Climb"), T("g", "G"),
		C("unit", "Speed in", [["ms", "m/s"], ["kmh", "km/h"]]), T("landed", "Also while landed")] },
	graph: { label: "Flight graph", group: "Flight", slots: 2, options: [TEXT, T("speed", "Speed"), T("altitude", "Altitude", false), T("ground", "Above ground", false), T("value", "Value now"),
		T("high", "Highest", false), T("average", "Average", false), T("grid", "Grid", false), T("marks", "Event marks", false),
		C("seconds", "Time", TIMES.map(([seconds, name]) => [String(seconds), name]), "30"), C("unit", "Speed in", [["ms", "m/s"], ["kmh", "km/h"]]), T("landed", "Also while landed")] },
	// `high`: times the usual height. Without a panel behind it, so nothing covers the middle.
	flight_display: { label: "Flight display", group: "Flight", slots: 3, high: 2, bare: true, options: [TEXT, T("speed", "Speed"), T("altitude", "Altitude"), T("heading", "Heading"), T("ground", "Height above ground"), T("low", "\"Too low\" warning"),
		C("unit", "Speed in", [["ms", "m/s"], ["kmh", "km/h"]]), R("warn", "Warns", 3, 20, 1, "s before", 8, { when: { low: true } }), T("landed", "Also while landed")] },
	landing: { label: "Landing", group: "Flight", slots: 3, options: [TEXT, T("bar", "Height bar"), T("ground", "Height"), T("sink", "Sink rate"), T("gear", "Gear"),
		R("below", "Shows under", 50, 2000, 50, "m", 500), R("slower", "and slower than", 30, 500, 10, "m/s", 150), R("stay", "Stays after landing", 0, 60, 1, "s", 5),
		T("gearwarn", "Gear warning"), R("gearbelow", "Gear warning under", 20, 500, 10, "m", 150, { when: { gearwarn: true } }), R("fast", "\"Too fast\" from", 1, 10, 1, "s before", 3), T("geardown", "Gear left down")] },
	changes: { label: "Ship changes", group: "Flight", slots: 3, options: [T("title", "First line"), stay(3), T("gear", "Gear"), T("coupled", "Coupled"), T("mode", "SCM / NAV"), T("cruise", "Cruise control"), T("vtol", "VTOL"), T("esp", "ESP"), T("g_safe", "G-safe"), T("doors", "Doors")] },
	gforce: { label: "G force", group: "Flight", options: [T("label", "\"G\" in the ring"), RING, VALUE, C("unit", "Value", [["now", "Now"], ["peak", "Peak"]]), C("show", "Shows", [["always", "Always"], ["high", "When high"]]), R("limit", "Yellow over", 2, 15, 0.5, "G", 6), R("bad", "Red over", 2, 20, 0.5, "G", 9)] },
	boost: { label: "Boost", group: "Flight", slots: 2, options: [TEXT, T("bar", "Bar"), VALUE, C("show", "Shows", [["use", "In use"], ["always", "Always"]]), stay(2, "Stays", { when: { show: "use" } }), R("warn", "Yellow under", 0, 100, 5, "%", 40), R("bad", "Red under", 0, 100, 5, "%", 20)] },
	// Travel
	quantum: { label: "Quantum travel", group: "Travel", slots: 3, options: [T("title", "Destination"), T("distance", "Distance", settings => settings.overlay_wide_text !== false), T("bar", "Bar"), T("cooldown", "Cooldown"), T("idle", "While the drive is idle", settings => Boolean(settings.overlay_quantum_idle))] },
	fuel: { label: "Fuel", group: "Travel", options: gauge(40, 20, 40, [C("tank", "Tank", [["hydrogen", "Hydrogen"], ["quantum", "Quantum"]])]) },
	range: { label: "Fuel and time left", group: "Travel", slots: 4, options: [TEXT, T("hydrogen", "Hydrogen"), T("time", "Hydrogen time left"), T("quantum", "Quantum fuel"), C("show", "Shows", [["always", "Always"], ["low", "When low"]]), R("limit", "Low is under", 5, 95, 5, "%", 40), R("bad", "Red under", 5, 95, 5, "%", 20)] },
	contract: { label: "Contract", group: "Travel", slots: 4, options: [T("title", "Contract name"), T("objective", "Objective"), T("progress", "Progress"), T("timer", "Time left"), C("show", "Shows", [["always", "Always"], ["change", "On a change"]]), stay(15, "Stays", { when: { show: "change" } })] },
	// Mining
	scan: { label: "Scan signature", group: "Mining", slots: 3, options: [T("value", "Number"), T("name", "Rock"), T("others", "Other matches", false), R("stay", "Stays longer", 0, 60, 5, "s", 0)] },
	// Other
	balance: { label: "Balance", group: "Other", slots: 4, options: [TEXT, T("balance", "Balance"), T("session", "This session"), C("show", "Shows", [["always", "Always"], ["change", "On a change"]]), stay(10, "Stays", { when: { show: "change" } })] },
	crime: { label: "CrimeStat", group: "Other", options: [SYMBOL, RING, VALUE, C("show", "Shows", [["wanted", "When wanted"], ["always", "Always"]])] },
	time: { label: "Time", group: "Other", slots: 3, options: [TEXT, T("clock", "Clock"), T("played", "Time played"), C("hours", "Clock", [["24", "24 h"], ["12", "12 h"]]), T("seconds", "Seconds", false)] },
	// Performance (sent only while the game's telemetry debug info is on)
	performance: { label: "Game performance", group: "Performance", slots: 3, options: [TEXT, T("fps", "FPS"), T("frame", "Frame time"), T("slowest", "Slowest part"),
		T("high", "Highest", false), T("low", "Lowest", false), T("low1", "1% low", false), T("graph", "Graph", false),
		C("seconds", "Time", TIMES.map(([seconds, name]) => [String(seconds), name]), "60", { any: ["graph", "high", "low", "low1"] }), ...WHEN_BAD,
		R("warn", "Yellow under", 10, 240, 5, "FPS", 50), R("bad", "Red under", 5, 240, 5, "FPS", 25)] },
	network: { label: "Network", group: "Performance", slots: 4, options: [TEXT, T("ping", "Ping"), T("loss", "Packet loss"), T("down", "Received"), T("up", "Sent"), ...WHEN_BAD,
		R("warn", "Ping yellow over", 20, 400, 10, "ms", 60), R("bad", "Ping red over", 20, 600, 10, "ms", 120), R("losswarn", "Loss yellow over", 0, 20, 1, "%", 1), R("lossbad", "Loss red over", 0, 50, 1, "%", 5)] },
	server: { label: "Server", group: "Performance", slots: 3, options: [TEXT, T("fps", "Server FPS"), T("ping", "Ping"), T("loss", "Packet loss", false), T("hitches", "Hitches", false), T("slowest", "Slowest frame", false), T("shard", "Shard name", false),
		C("show", "Shows", [["always", "Always"], ["bad", "When bad"]]), R("limit", "Bad FPS under", 5, 30, 1, "", 20), R("slow", "Bad ping over", 40, 400, 10, "ms", 100)] },
	vram: { label: "Video memory", group: "Performance", slots: 2, options: [TEXT, T("bar", "Bar"), VALUE, C("unit", "Value as", [["gb", "GB"], ["pct", "Percent"]]), ...WHEN_BAD,
		R("warn", "Yellow over", 5, 100, 5, "%", 80), R("bad", "Red over", 5, 100, 5, "%", 90)] },
};

/** Settings every tile has. */
export const LOOK_OPTIONS = [
	C("color", "Colour", [["blue", "Blue"], ["white", "White"], ["green", "Green"], ["amber", "Amber"]]),
	R("scale", "Content size", 40, 100, 5, "%", 100),
	R("opacity", "Opacity", 20, 100, 5, "%", 100),
	T("panel", "Panel behind it"),
];
export const COLORS = { blue: "#a5baf2", white: "#eef4fb", green: "#8fe0a8", amber: "#f3c25b" };

export const GROUPS = [...new Set(Object.values(OVERLAY_TILES).map(tile => tile.group))];
export const tileLabel = tile => (OVERLAY_TILES[tile] || { label: tile }).label;
const BARE_LOOK = LOOK_OPTIONS.map(option => option.key === "panel" ? { ...option, def: false } : option);
export const isLook = option => LOOK_OPTIONS.includes(option) || BARE_LOOK.includes(option);
export const optionsOf = tile => [...(OVERLAY_TILES[tile] ? OVERLAY_TILES[tile].options : []), ...(OVERLAY_TILES[tile] && OVERLAY_TILES[tile].bare ? BARE_LOOK : LOOK_OPTIONS)];
export const defaultOf = (option, settings = {}) => typeof option.def === "function" ? option.def(settings) : option.def;

/** A stored value that still makes sense for its setting, or undefined. */
function valid(option, value) {
	if (option.type === "toggle") return typeof value === "boolean" ? value : undefined;
	if (option.type === "choice") return option.options.some(([key]) => key === value) ? value : undefined;
	const n = Number(value);
	return value == null || !Number.isFinite(n) ? undefined : Math.max(option.min, Math.min(option.max, n));
}

/** All settings of a tile with their values: what the widget changed over the defaults. */
export function tileOptions(tile, opts = {}, settings = {}) {
	return Object.fromEntries(optionsOf(tile).map(option => [option.key, valid(option, (opts || {})[option.key]) ?? defaultOf(option, settings)]));
}

/** Set one setting on a widget; a default isn't stored. */
export function setOption(widget, key, value, settings = {}) {
	const option = optionsOf(widget.tile).find(item => item.key === key);
	if (!option) return;
	const opts = { ...(widget.opts || {}), [key]: value };
	if (valid(option, value) === undefined || value === defaultOf(option, settings)) delete opts[key];
	if (Object.keys(opts).length) widget.opts = opts;
	else delete widget.opts;
}

/** The settings to offer now: those that depend on another one only while it has the right value. */
export function offeredOptions(tile, values) {
	return optionsOf(tile).filter(option => (!option.when || Object.entries(option.when).every(([key, value]) => values[key] === value)) && (!option.any || option.any.some(key => values[key])));
}
