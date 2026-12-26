// The flight display: scales for speed, altitude and heading around a climb marker (user, 2026-12-23; sketch approved).
// The info tile (tiles.js "flight_display") has all of it, the overlay's version (overlay-display.js) only the scales and
// the warning, so nothing covers the view. The game sends no pitch and no roll: the middle shows the climb angle of the
// flight path, without bank. Its settings are the widget's `display` ({ unit, warn, range }, only what differs from the
// defaults) and its parts. Pure: Node tests import it.
import { clamp, getDesign } from "./gauges.js";
import { levelOf } from "./tile-logic.js";

const part = (key, label, on = true) => ({ key, label, on });
export const DISPLAY_PARTS = [part("text", "Names and units"), part("speed", "Speed"), part("altitude", "Altitude"), part("heading", "Heading"), part("angle", "Climb angle"),
	part("low", "\"Too low\" warning"), part("ground", "Height above ground"), part("g", "G force"), part("climb", "Climb rate"), part("states", "Assists"), part("fuel", "Fuel")];

/** Its other settings, each a choice: [value, name]. warn: seconds until the ground at this sink rate. */
export const DISPLAY_CHOICES = {
	unit: { label: "Speed", options: [["ms", "m/s"], ["kmh", "km/h"]] },
	warn: { label: "Warn", options: [[4, "4 s"], [8, "8 s"], [15, "15 s"]], unit: "before the ground", when: "low" },
	range: { label: "Climb scale", options: [[30, "±30°"], [60, "±60°"], [90, "±90°"]], when: "angle" },
};
export const DISPLAY_DEFAULTS = { unit: "ms", warn: 8, range: 30 };
export function displayOptions(widget) {
	const stored = (widget && widget.display) || {};
	return Object.fromEntries(Object.entries(DISPLAY_CHOICES).map(([key, { options }]) => [key, options.some(([value]) => value === stored[key]) ? stored[key] : DISPLAY_DEFAULTS[key]]));
}
/** Change one setting; the defaults aren't stored. */
export function setDisplay(widget, key, value) {
	const display = { ...(widget.display || {}), [key]: value };
	if (value === DISPLAY_DEFAULTS[key]) delete display[key];
	if (Object.keys(display).length) widget.display = display;
	else delete widget.display;
}

// ---- What it says ----

const SINKING = 1, LET_GO = 1.3;  // m/s; a warning stays until there is this much more time, so it doesn't flicker
/** Sinking towards the ground with less than `seconds` left. Quiet with the gear out: that is a landing. */
export function tooLow(flight, seconds, memory = {}) {
	const { radar_altitude: ground, climb, gear, landed } = flight, sink = -(climb || 0);
	const quiet = landed || !(ground > 0) || sink <= SINKING || gear === "deployed" || gear === "deploying";
	memory.low = !quiet && ground / sink < seconds * (memory.low ? LET_GO : 1);
	return memory.low;
}

const STANDING = 3;  // m/s: slower than this the direction of flight says nothing
/** The climb angle of the flight path in degrees, or null while (almost) standing. */
export function climbAngle({ speed, climb }) {
	if (!(speed >= STANDING) || climb == null) return null;
	return Math.asin(clamp(climb / speed, -1, 1)) * 180 / Math.PI;
}

// A scale's length in its unit, and up to which value it is used. Longer ones for larger values, so it stays readable.
const SPEED_SPANS = { ms: [[120, 400], [600, Infinity]], kmh: [[400, 1400], [2000, Infinity]] };
// Altitude goes by the height above ground: whenever the ground is near enough it is on the scale.
const HEIGHT_SPANS = [200, 1000, 5000, 20000, 100000, 500000, 2e6, 1e7].map((span, i, all) => [span, i === all.length - 1 ? Infinity : span / 2]);
/** The scale for a value; memory[key] keeps the one in use, so it doesn't switch back and forth at a limit. */
export function spanFor(spans, value, memory = {}, key = "span") {
	let at = spans.findIndex(([, most]) => value <= most);
	const now = memory[key];
	if (now > at && value > spans[now - 1][1] * 0.8) at = now;
	memory[key] = at;
	return spans[at][0];
}

/** At most five letters: 999, 9999, 12.3k, 120k, 1.2M. */
export function brief(value) {
	const size = Math.abs(value);
	for (const [from, by, letter] of [[999500, 1e6, "M"], [9999.5, 1e3, "k"]]) if (size >= from) return (value / by).toFixed(size / by >= 99.95 ? 0 : 1) + letter;
	return String(Math.round(value) + 0);
}
/** A number on a scale: 500, 12k, 12.5k. */
const mark = value => Math.abs(value) >= 1e6 ? `${Number((value / 1e6).toFixed(2))}M` : Math.abs(value) >= 1e4 ? `${Number((value / 1e3).toFixed(1))}k` : String(value);

/** The round step nearest above `raw`, and how many small marks divide it. */
function stepOver(raw) {
	const power = 10 ** Math.floor(Math.log10(raw));
	for (const [n, parts] of [[1, 2], [2, 2], [5, 5], [10, 2]]) if (n * power >= raw * 0.999) return [n * power, parts];
	return [10 * power, 2];
}

const POINTS = { 0: "N", 90: "E", 180: "S", 270: "W" };
export const turned = deg => ((Math.round(deg) % 360) + 360) % 360;

// ---- Drawing ----
// A pen writes and says the colours: { text(string, x, y, size, colour, anchor), wide(string, size), colors: { ink, sub,
// line, accent, warn, box }, radius }. y is a text's baseline; capitals are about 0.72 of the size high.

const n1 = value => Number(value.toFixed(1));
const line = (x1, y1, x2, y2, stroke, width = 1) => `<path d="M${n1(x1)} ${n1(y1)}L${n1(x2)} ${n1(y2)}" fill="none" stroke="${stroke}" stroke-width="${width}"/>`;
const rect = (x, y, w, h, fill, stroke = "none", r = 0, more = "") => `<rect x="${n1(x)}" y="${n1(y)}" width="${n1(Math.max(0, w))}" height="${n1(Math.max(0, h))}" rx="${n1(r)}" fill="${fill}" stroke="${stroke}"${more}/>`;
/** Its content in the box's own px, cut off at the box. */
const cut = (x, y, w, h, body) => `<svg x="${n1(x)}" y="${n1(y)}" width="${n1(w)}" height="${n1(h)}" viewBox="0 0 ${n1(w)} ${n1(h)}" style="overflow:hidden">${body}</svg>`;

/** The number in the middle of a scale. */
function valueBox(pen, x, y, w, h, text, size, warn = false) {
	const { colors } = pen, edge = warn ? colors.warn : colors.accent;
	return rect(x, y, w, h, colors.box, edge, pen.radius) + pen.text(text, x + w / 2, y + h / 2 + size * 0.36, size, warn ? colors.warn : colors.ink, "middle");
}

/** An upright scale that slides past its value. side 1: its line on the right, -1: on the left. ground: where it is on the scale. */
export function tape(pen, { x, y, w, h, value, span, side, size, text, ground = null, warn = false, least = -Infinity }) {
	const { colors } = pen, px = h / span, middle = h / 2, edge = side > 0 ? w - 0.5 : 0.5;
	const boxH = Math.min(h, size * 2.1), number = Math.min(size * 1.4, (w - 6) / 2.9);
	const [step, parts] = stepOver(size * 2.4 / px), small = step / parts;
	let body = colors.fill ? rect(0, 0, w, h, colors.fill) : "";
	if (ground != null) {
		const top = middle + (value - ground) * px;
		if (top < h) {
			let hatch = "";
			for (let at = top - w; at < h; at += 7) hatch += `M0 ${n1(at + w)}L${n1(w)} ${n1(at)}`;
			body += cut(0, Math.max(0, top), w, h - Math.max(0, top), `<path transform="translate(0 ${n1(-Math.max(0, top))})" d="${hatch}" fill="none" stroke="${colors.warn}" stroke-width="1.5" stroke-opacity=".45"/>`);
			body += line(0, top, w, top, colors.warn, 2);
		}
	}
	for (let i = Math.ceil((value - span / 2) / small); i * small <= value + span / 2; i++) {
		const at = i * small, ty = middle - (at - value) * px, big = i % parts === 0;
		if (at < least || ground != null && at < ground - small * 0.01) continue;  // nothing to read under the ground
		if (Math.abs(ty - middle) < boxH / 2) continue;  // behind the value
		body += line(edge, ty, edge - side * (big ? 9 : 5), ty, colors.sub);
		// Not behind the value and not cut off at an end.
		if (!big || Math.abs(ty - middle) < boxH / 2 + size * 0.5 || ty < size * 0.5 || ty > h - size * 0.5) continue;
		if (ground != null && at - ground < size * 0.7 / px) continue;  // the ground's line would run through it
		const fits = Math.min(size, size * (w - 14) / Math.max(1, pen.wide(mark(at), size)));
		body += pen.text(mark(at), edge - side * 13, ty + fits * 0.36, fits, colors.sub, side > 0 ? "end" : "start");
	}
	return cut(x, y, w, h, body + line(edge, 0, edge, h, colors.sub)) + valueBox(pen, x, y + middle - boxH / 2, w, boxH, text, number, warn);
}

/** The heading's scale, 70 degrees of it. */
export function headingTape(pen, { x, y, w, h, value, size }) {
	const { colors } = pen, px = w / Math.max(70, Math.min(140, w / size * 2.2)), boxW = Math.min(w, size * 3.4), reach = w / 2 / px;
	const every = [10, 15, 30, 45].find(step => step * px >= size * 2.6) || 90;
	let body = "";
	for (let at = Math.ceil((value - reach) / 5) * 5; at <= value + reach; at += 5) {
		const tx = w / 2 + (at - value) * px, big = at % every === 0, name = POINTS[turned(at)] || String(turned(at)).padStart(3, "0");
		if (Math.abs(tx - w / 2) < boxW / 2) continue;
		body += line(tx, 0, tx, big ? 8 : 4, colors.sub);
		const half = pen.wide(name, size) / 2;
		if (big && Math.abs(tx - w / 2) > boxW / 2 + half + 3 && tx - half >= 0 && tx + half <= w) body += pen.text(name, tx, 11 + size * 0.8, size, POINTS[turned(at)] ? colors.ink : colors.sub, "middle");
	}
	return cut(x, y, w, h, body) + valueBox(pen, x + (w - boxW) / 2, y + 3, boxW, h - 4, String(turned(value)).padStart(3, "0"), Math.min(size * 1.25, (h - 4) * 0.8));
}

/** A thin upright level. from, to: 0 (bottom) to 1 (top). */
function column(pen, x, y, w, h, from, to, color) {
	const [low, high] = [Math.min(from, to), Math.max(from, to)];
	return rect(x, y, w, h, pen.colors.track, "none", pen.radius) + rect(x, y + h * (1 - high), w, h * (high - low), color, "none", pen.radius);
}

/** The scales' values: { speed, unit, span, altitude, ground, heightSpan, low }. */
export function displayValues(flight, { unit, warn }, memory = {}) {
	const speed = (flight.speed || 0) * (unit === "kmh" ? 3.6 : 1), { altitude, radar_altitude: ground } = flight;
	return {
		speed, unit: unit === "kmh" ? "km/h" : "m/s", span: spanFor(SPEED_SPANS[unit], speed, memory, "speed"),
		altitude, ground: ground > 0 ? ground : null, heightSpan: altitude == null ? null : spanFor(HEIGHT_SPANS, ground > 0 ? ground : Math.abs(altitude), memory, "height"),
		low: tooLow(flight, warn, memory),
	};
}

const STATES = [["coupled", "Coupled", "coupled"], ["esp", "ESP", "esp"], ["g_safe", "G-safe", "g-limiter"], ["speed_limiter", "Limiter", "speed-limiter"]];
const G_FULL = 10, CLIMB_FULL = 500;  // the ends of the two levels; the climb's is a root scale, so a gentle one shows too
const DECIMAL = (1.5).toLocaleString().charAt(1);  // as on the other info tiles; the overlay keeps the game's point
const signed = value => (value > 0 ? "+" : value < 0 ? "−" : "") + brief(Math.abs(value));

/** What a tile of this size has room for: { size, states, heading, fuel, g, climb, middle, ... } in px. Pieces go one after the
 * other when it gets small, the scales last. */
function plan(width, height, show, has) {
	const size = Math.round(Math.max(9, Math.min(24, 12 * Math.min(width / 390, height / 390))) * 2) / 2;
	const on = { ...show, altitude: show.altitude && has.altitude, ground: show.ground && has.ground, g: show.g && has.g, fuel: show.fuel && has.fuel };
	const gap = size * 0.7, head = on.text ? size * 1.5 : 0;
	const rows = { states: size * 2.1, heading: size * 2.7, fuel: size * 1.9 };
	const room = () => height - head - ["states", "heading", "fuel"].reduce((sum, key) => sum + (on[key] ? rows[key] : 0), 0);
	const scales = on.speed || on.altitude || on.g || on.climb || on.angle || on.low || on.ground;
	if (scales) for (const key of ["fuel", "states", "heading"]) if (room() < size * 9) on[key] = false;
	const columns = { g: size * 3, speed: size * 4.8, altitude: size * 5.2, climb: size * 3 }, least = size * 9;
	const wanted = () => ["g", "speed", "altitude", "climb"].reduce((sum, key) => sum + (on[key] ? columns[key] + gap : 0), 0);
	let middle = on.angle || on.low || on.ground;
	for (const key of ["climb", "g"]) if (wanted() + (middle ? least : 0) > width) on[key] = false;
	if (middle && wanted() + least > width) middle = false;
	const free = width - wanted();
	if (!middle && free > 0) {  // the scales share the room
		const tapes = ["speed", "altitude"].filter(key => on[key]);
		for (const key of tapes) columns[key] += Math.min(free / tapes.length, columns[key]);
	} else if (!middle && wanted() - gap > width) {
		const by = width / (wanted() - gap);
		for (const key of Object.keys(columns)) columns[key] *= by;
	}
	return { size, on, gap, head, rows, columns, middle };
}

/** The info tile's drawing. show: which DISPLAY_PARTS; icon(name, colour, size): a game icon's HTML; memory: the caller's object per tile. */
export function drawDisplay({ width, height, flight, ship = {}, options, show, memory = {}, icon = () => "" }) {
	const design = getDesign(), wide = (text, size) => text.length * size * ({ terminal: 0.6, holo: 0.68 }[design] || 0.54);
	const colors = { ink: "var(--ink)", sub: "var(--ink-muted)", line: "var(--line-control)", accent: "var(--accent)", warn: "var(--warn)", bad: "var(--bad)",
		box: "var(--surface-2)", track: "var(--surface-3)", fill: design === "clean" ? null : "color-mix(in srgb, var(--surface-3) 45%, transparent)" };
	const pen = { colors, wide, radius: design === "glass" ? 3 : 0,
		text: (text, x, y, size, color, anchor = "start") => `<text x="${n1(x)}" y="${n1(y)}" font-size="${n1(size)}" fill="${color}" text-anchor="${anchor}">${text.replace(/(\d)\.(?=\d)/, `$1${DECIMAL}`)}</text>` };
	const values = displayValues(flight, options, memory), low = show.low && values.low, tone = low ? colors.warn : colors.accent;
	const has = { altitude: values.altitude != null, ground: values.ground != null, g: flight.g != null, fuel: ship.hydrogen_fuel != null || ship.quantum_fuel != null };
	const { size, on, gap, head, rows, columns, middle } = plan(width, height, show, has);
	let drawn = "", icons = "", top = 0, bottom = height;
	const label = (text, x, w) => on.text && w >= wide(text, size * 0.9) ? pen.text(text, x + w / 2, top - size * 0.45, size * 0.9, colors.sub, "middle") : "";

	if (on.states) {
		const list = STATES.map(([key, name, picture]) => [name, picture, (flight.assists || {})[key]]).filter(([, , state]) => state != null);
		list.push([flight.landed ? "Landed" : "Airborne", "ship-landing", true, flight.landed]);  // as a symbol it only lights when landed
		const y = size * 0.75, dot = size * 0.32, full = list.reduce((sum, [name]) => sum + wide(name, size) + size * 1.1, 0), words = on.text && full + (list.length - 1) * size * 0.6 <= width;
		const between = words ? Math.min(size * 1.8, (width - full) / Math.max(1, list.length - 1)) : Math.min(size * 1.6, (width - list.length * size * 1.5) / Math.max(1, list.length - 1));
		let x = Math.max(0, (width - (words ? full : list.length * size * 1.5) - between * (list.length - 1)) / 2);
		for (const [name, picture, state, lit = state] of list) {
			if (words) {
				drawn += `<circle cx="${n1(x + dot)}" cy="${n1(y)}" r="${n1(dot)}" fill="${state ? "var(--good)" : "none"}" stroke="${state ? "var(--good)" : "var(--ink-subtle)"}"/>` + pen.text(name, x + size, y + size * 0.36, size, state ? colors.ink : "var(--ink-subtle)");
				x += wide(name, size) + size * 1.1 + between;
			} else {
				icons += `<span style="left:${n1(x)}px;top:0" title="${name}">${icon(picture, lit ? "var(--good)" : "var(--ink-subtle)", Math.round(size * 1.5))}</span>`;
				x += size * 1.5 + between;
			}
		}
		top += rows.states;
	}
	if (on.fuel) {
		bottom -= rows.fuel;
		const tanks = [["Hydrogen", ship.hydrogen_fuel], ["Quantum", ship.quantum_fuel]].filter(([, level]) => level != null), each = (width - gap * 2 * (tanks.length - 1)) / tanks.length, y = height - size * 0.35;
		tanks.forEach(([name, level], i) => {
			const x = i * (each + gap * 2), number = wide("100%", size) + 6, names = on.text && each - number - wide(name, size) - 10 >= size * 3, from = names ? wide(name, size) + 8 : 0, state = levelOf(level);
			if (names) drawn += pen.text(name, x, y, size, colors.sub);
			drawn += rect(x + from, y - size * 0.6, each - from - number, size * 0.5, colors.track, "none", pen.radius) + rect(x + from, y - size * 0.6, (each - from - number) * clamp(level), size * 0.5, state ? colors[state] : colors.accent, "none", pen.radius);
			drawn += pen.text(`${Math.round(level * 100)}%`, x + each, y, size, colors.ink, "end");
		});
	}
	if (on.heading) bottom -= rows.heading;
	top += head;
	const under = on.g || on.climb ? size * 1.5 : 0, y0 = top, high = bottom - top - (on.heading ? gap * 0.6 : 0), zero = y0 + high / 2;
	let left = 0, right = width;
	const levelW = Math.max(5, size * 0.65);
	if (high > size * 2) {
		if (on.g) {
			const x = left + (columns.g - levelW) / 2, h = high - under, g = flight.g, peak = flight.g_peak, color = g > 7 ? colors.bad : g > 4 ? colors.warn : colors.accent;
			drawn += label("G", left, columns.g) + column(pen, x, y0, levelW, h, 0, clamp(g / G_FULL), color);
			if (peak > 0) { const py = y0 + h * (1 - clamp(peak / G_FULL)); drawn += line(x - 4, py, x + levelW + 4, py, colors.ink, 1.5); }
			drawn += pen.text(g.toFixed(1), left + columns.g / 2, bottom - (on.heading ? gap * 0.6 : 0) - size * 0.2, size, colors.ink, "middle");
			left += columns.g + gap;
		}
		if (on.climb) {
			right -= columns.climb;
			const x = right + (columns.climb - levelW) / 2, h = high - under, climb = flight.climb || 0, reach = Math.sign(climb) * Math.sqrt(clamp(Math.abs(climb) / CLIMB_FULL)) / 2;
			drawn += label("Climb", right - size * 0.3, columns.climb + size * 0.6) + column(pen, x, y0, levelW, h, 0.5, 0.5 + reach, low ? colors.warn : colors.accent) + line(x - 4, y0 + h / 2, x + levelW + 4, y0 + h / 2, colors.sub);
			drawn += pen.text(signed(climb), right + columns.climb / 2, bottom - (on.heading ? gap * 0.6 : 0) - size * 0.2, size, colors.ink, "middle");
			right -= gap;
		}
		if (on.speed) {
			drawn += label(values.unit, left, columns.speed) + tape(pen, { x: left, y: y0, w: columns.speed, h: high, value: values.speed, span: values.span, side: 1, size, text: brief(values.speed), least: 0 });
			left += columns.speed + gap;
		}
		if (on.altitude) {
			right -= columns.altitude;
			drawn += label(wide("Altitude m", size * 0.9) <= columns.altitude ? "Altitude m" : "Alt. m", right, columns.altitude) + tape(pen, { x: right, y: y0, w: columns.altitude, h: high, value: values.altitude, span: values.heightSpan, side: -1, size, text: brief(values.altitude), ground: values.ground == null ? null : values.altitude - values.ground, warn: low });
			right -= gap;
		}
		if (middle) drawn += centre(pen, { x: left, w: right - left, y: y0, h: high, zero, size, on, flight, values, low, tone, range: options.range });
	}
	if (on.heading) {
		const reach = Math.min(width, Math.max(size * 22, right - left)), x = middle ? Math.max(0, Math.min(width - reach, (left + right - reach) / 2)) : (width - reach) / 2;
		drawn += headingTape(pen, { x, y: bottom, w: reach, h: rows.heading - size * 0.4, value: flight.heading || 0, size });
	}
	const spoken = [`Speed ${brief(values.speed)} ${values.unit}`, has.altitude && `altitude ${brief(values.altitude)} m`, `heading ${turned(flight.heading || 0)}`, low && "too low"].filter(Boolean).join(", ");
	return `<div class="g-flight" style="width:${width}px;height:${height}px"><svg class="g-svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${spoken}">${drawn}</svg>${icons}</div>`;
}

/** Between the scales: the climb marker against a level line, the warning and the height above ground. */
function centre(pen, { x, w, y, h, zero, size, on, flight, values, low, tone, range }) {
	const { colors } = pen, middle = x + w / 2, angle = climbAngle(flight);
	const heightRow = on.ground ? size * 1.7 : 0, warnRow = on.low ? size * 2.6 : 0, wordRow = on.angle && on.text ? size * 1.8 : 0;
	let drawn = "";
	if (on.angle) {
		const reach = Math.min(zero - y - wordRow, y + h - zero - heightRow - warnRow) - size * 0.5, px = reach / range, arm = Math.min(w * 0.18, size * 2.4);
		if (wordRow && angle != null) {
			const degrees = `${angle > 0.5 ? "+" : angle < -0.5 ? "−" : ""}${Math.abs(Math.round(angle))}°`, long = `Climb angle ${degrees}`;
			drawn += pen.text(pen.wide(long, size) <= w ? long : degrees, middle, y + size, size, colors.ink, "middle");
		}
		if (reach > size * 2) {
			const small = range / 6;
			for (let i = -6; i <= 6; i++) {
				const ty = zero - i * small * px, big = i % 2 === 0;
				if (!i) continue;
				drawn += line(middle - (big ? arm : arm / 2), ty, middle + (big ? arm : arm / 2), ty, colors.line, 1.5);
				if (big && w > size * 8) drawn += pen.text(String(Math.abs(i * small)), middle + arm + size * 0.6, ty + size * 0.33, size * 0.9, "var(--ink-subtle)");
			}
		}
		drawn += line(x, zero, x + w, zero, colors.sub, 1.5);
		if (angle != null) {
			const my = zero - clamp(angle, -range, range) * Math.max(0, px), r = size * 0.55;
			drawn += `<circle cx="${n1(middle)}" cy="${n1(my)}" r="${n1(r)}" fill="none" stroke="${tone}" stroke-width="2.5"/>` + line(middle - arm, my, middle - r, my, tone, 2.5) + line(middle + r, my, middle + arm, my, tone, 2.5);
		}
	}
	if (low) {
		const boxW = Math.min(w, size * 8), by = y + h - heightRow - size * 2.3;
		drawn += rect(middle - boxW / 2, by, boxW, size * 2.1, "color-mix(in srgb, var(--warn) 18%, var(--surface-1))", colors.warn, pen.radius) + pen.text("Too low", middle, by + size * 1.47, Math.min(size * 1.2, boxW / 4.4), colors.warn, "middle");
	}
	if (on.ground) {
		const number = `${brief(values.ground)} m`, words = [`${number} above ground`, `${number} up`, number].find(text => pen.wide(text, size) <= w);
		if (words) drawn += pen.text(on.text ? words : brief(values.ground), middle, y + h - size * 0.25, size, low ? colors.warn : colors.sub, "middle");
	}
	return drawn;
}
