// The gauges' drawings, one per design (glass, clean, terminal, holo). A design changes shapes, fonts and drawings
// (designs.css, look.js); the colour theme (theme.css) stays a separate choice. Pure: Node tests import it.
// Every drawing has a fixed size, so a tile's scale never changes with its numbers (data-grow: see fitTile).

export const DESIGN_IDS = ["glass", "clean", "terminal", "holo"];
let design = "glass";
export const setDesign = id => { design = DESIGN_IDS.includes(id) ? id : "glass"; };
export const getDesign = () => design;

const ACCENT = "var(--accent)", INK = "var(--ink)", MUTED = "var(--ink-muted)", SUBTLE = "var(--ink-subtle)", TRACK = "var(--surface-3)";
export const clamp = (value, low = 0, high = 1) => Math.max(low, Math.min(high, value));
const percent = f => `${Math.round(clamp(f || 0) * 100)}%`;

/** G zones: normal to 4 G, amber to 7, red above. */
export const G_ZONES = [[4, ACCENT], [7, "var(--warn)"], [10, "var(--bad)"]];
export const zoneColor = (value, zones) => (zones.find(zone => value <= zone[0]) || zones[zones.length - 1])[1];

/** The end of a dial's scale: the first step that holds the value, never smaller than the one already in use. */
export function dialMax(value, steps, inUse = 0) {
	return Math.max(inUse, steps.find(step => value <= step) || steps[steps.length - 1]);
}

const point = (r, deg, cx = 100, cy = 100) => [cx + r * Math.sin(deg * Math.PI / 180), cy - r * Math.cos(deg * Math.PI / 180)].map(n => n.toFixed(2)).join(" ");
export const arcPath = (r, from, to, cx, cy) => `M${point(r, from, cx, cy)}A${r} ${r} 0 ${to - from > 180 ? 1 : 0} 1 ${point(r, to, cx, cy)}`;
const ray = (r1, r2, deg, stroke, width = 1.5, extra = "") => `<path d="M${point(r1, deg)}L${point(r2, deg)}" stroke="${stroke}" stroke-width="${width}"${extra}/>`;
const text = (x, y, content, size, fill = INK, extra = "") => `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" text-anchor="middle" ${extra}>${content}</text>`;
const svg = (width, height, box, body, extra = "") => `<svg class="g-svg" data-grow="4" width="${width}" height="${height}" viewBox="${box}" aria-hidden="true"${extra}>${body}</svg>`;

const START = -120, SPAN = 240;
const flat = () => design === "clean" || design === "terminal";

/** A large number with its unit, for the designs that write rather than draw. */
export function number(value, unit = "", color = "", part = "value") {
	return `<div class="g-num p-${part}"${color ? ` style="color:${color}"` : ""}>${value}${unit ? `<small class="p-text">${unit}</small>` : ""}</div>`;
}

/** A level bar; every design restyles .meter in designs.css. */
export const meter = (fraction, color) => `<div class="meter"><span style="width:${percent(fraction)};background:${color}"></span></div>`;

/** Name and value on one line. */
export const pair = (label, value, color = "") => `<div class="g-pair"><span class="p-text">${label}</span><b class="p-value"${color ? ` style="color:${color}"` : ""}>${value}</b></div>`;

/** Name, percentage and bar. */
export const levelBar = (label, fraction, color) => `<div class="g-level">${pair(label, fraction == null ? "" : percent(fraction))}${meter(fraction, color)}</div>`;

const SPARKS = "▁▂▃▄▅▆▇█";
/** The last values (0..1) as a line of block characters. */
export const sparkline = values => values.map(value => SPARKS[Math.round(clamp(value) * 7)]).join("");

/** A dial for a value from 0 to max. zones: [upper end, colour] in order; peak: a marker; history: 0..1 values. */
export function dial(value, max, { zones = [[max, ACCENT]], label, unit = "", peak = null, history = [], time = 0 } = {}) {
	const v = clamp(value || 0, 0, max), color = zoneColor(v, zones), at = f => START + SPAN * clamp(f);
	const ink = color === ACCENT ? INK : color, shown = value == null ? "" : label;
	const hasPeak = peak != null && peak > 0, peakAt = clamp(peak || 0, 0, max) / max;
	if (design === "terminal") {
		return `<div class="g-box" data-grow="4">${number(shown, unit, color === ACCENT ? "" : color)}${meter(v / max, color)}<div class="g-ends"><span>0</span><span>${max}</span></div>${history.length ? `<pre class="g-pre p-history">${sparkline(history).padStart(20)}</pre>` : ""}${hasPeak ? `<div class="g-note p-peak">peak ${peak.toLocaleString(undefined, { minimumFractionDigits: 1, maximumFractionDigits: 1 })}</div>` : ""}</div>`;
	}
	if (design === "clean") {
		let from = 0, scale = "";
		for (const [limit, tone] of zones) {
			const x = from / max * 200, width = (Math.min(limit, max) - from) / max * 200 - (limit < max ? 1.5 : 0);
			scale += `<rect x="${x}" y="12" width="${width}" height="5" fill="${TRACK}"/>`;
			if (v > from) scale += `<rect x="${x}" y="12" width="${Math.min(width, (v - from) / max * 200)}" height="5" fill="${tone}"/>`;
			from = limit;
		}
		const x = v / max * 200;
		return `<div class="g-box" data-grow="4">${number(shown, unit, color === ACCENT ? "" : color)}<svg class="g-svg" width="150" height="25" viewBox="-6 0 212 35" aria-hidden="true">${scale}<path d="M${x} 10l-5-9h10z" fill="${INK}"/>${hasPeak ? `<rect class="p-peak" x="${peakAt * 200 - 1}" y="8" width="2" height="13" fill="${INK}"/>` : ""}<text x="0" y="33" font-size="13" fill="${SUBTLE}">0</text><text x="200" y="33" font-size="13" fill="${SUBTLE}" text-anchor="end">${max}</text></svg></div>`;
	}
	if (design === "holo") {
		let marks = "";
		for (let i = 0; i <= 60; i++) {
			const f = i / 60, on = value != null && v > 0 && f <= v / max;
			marks += ray(on ? 66 : 73, 80, at(f), on ? zoneColor(f * max, zones) : SUBTLE, on ? 2 : 1);
		}
		return svg(150, 124, "6 8 188 156", `<g fill="none" stroke="${ACCENT}"><circle cx="100" cy="100" r="88" stroke-width=".6" stroke-dasharray="60 12 4 12" transform="rotate(${(time * 9 % 360).toFixed(1)} 100 100)" opacity=".7"/><circle cx="100" cy="100" r="57" stroke-width=".6" stroke-dasharray="2 5" transform="rotate(${(-time * 14 % 360).toFixed(1)} 100 100)" opacity=".8"/></g><g style="filter:drop-shadow(0 0 4px ${color})">${marks}</g>${hasPeak ? ray(60, 86, at(peakAt), "#fff", 1.4, ' class="p-peak"') : ""}${text(100, 110, shown, 31, ink, 'class="p-value"')}${text(100, 129, unit, 13, MUTED, 'class="p-text"')}`);
	}
	let from = 0, fill = "";
	for (const [limit, tone] of zones) {
		const a = from / max, b = Math.min(v, limit) / max;
		if (b > a) fill += `<path d="${arcPath(74, at(a) + (from ? 1.5 : 0), Math.max(at(b), at(a) + 2))}" stroke="${tone}"/>`;
		from = limit;
	}
	return svg(150, 117, "10 14 180 140", `<g fill="none" stroke-width="9"><path d="${arcPath(74, START, -START)}" stroke="${TRACK}" stroke-linecap="round"/><g style="filter:drop-shadow(0 0 5px color-mix(in srgb, ${color} 60%, transparent))">${fill}</g></g>${hasPeak ? ray(63, 85, at(peakAt), INK, 2, ' class="p-peak"') : ""}${text(100, 110, shown, 40, ink, 'font-weight="600" class="p-value"')}${text(100, 130, unit, 14, MUTED, 'class="p-text"')}${text(42, 152, 0, 12, SUBTLE)}${text(158, 152, max, 12, SUBTLE)}`);
}

/** The small gauge around a symbol: a ring (glass, holo) or a bar under it (clean, terminal). fraction null: track only.
 * The caller puts the symbol in the middle; `flat` tells it to leave room for the bar. */
export function ring(fraction, color) {
	const f = fraction == null ? 0 : clamp(fraction);
	if (design === "clean") return { flat: true, svg: `<svg viewBox="0 0 100 100"><rect x="12" y="91" width="76" height="4" fill="${TRACK}"/><rect x="12" y="91" width="${76 * f}" height="4" fill="${color}"/></svg>` };
	if (design === "terminal") {
		return { flat: true, svg: `<svg viewBox="0 0 100 100">${Array.from({ length: 10 }, (_, i) => `<rect x="${6 + i * 9}" y="87" width="7" height="10" fill="${i < Math.round(f * 10) ? color : TRACK}"/>`).join("")}</svg>` };
	}
	if (design === "holo") {
		return { flat: false, svg: `<svg viewBox="0 0 100 100">${Array.from({ length: 31 }, (_, i) => {
			const on = f > 0 && i / 30 <= f + 0.001, deg = -135 + 270 * i / 30;
			return `<path d="M${point(on ? 37 : 41, deg, 50, 50)}L${point(46, deg, 50, 50)}" stroke="${on ? color : SUBTLE}" stroke-width="${on ? 2.6 : 1}"/>`;
		}).join("")}</svg>` };
	}
	const c = 2 * Math.PI * 40, circle = (extra, length) => `<circle ${extra} cx="50" cy="50" r="40" fill="none" stroke-width="7" stroke-linecap="round" stroke-dasharray="${length} ${c}" transform="rotate(135 50 50)"/>`;
	return { flat: false, svg: `<svg viewBox="0 0 100 100">${circle(`stroke="${TRACK}"`, c * 0.75)}${fraction == null ? "" : circle(`stroke="${color}"`, c * 0.75 * f)}</svg>` };
}

/** Upright tanks: [name, level 0..1 or null, colour]. */
export function tanks(list) {
	if (flat()) return `<div class="g-box" data-grow="4">${list.map(([name, f, color]) => levelBar(name, f, color)).join("")}</div>`;
	return svg(150, 122, "0 0 160 130", list.map(([name, level, color], i) => {
		const x = 30 + i * 66, f = clamp(level || 0), h = 88 * f;
		const tube = design === "holo"
			? Array.from({ length: 16 }, (_, k) => { const on = k / 16 < f; return `<path d="M${x} ${92 - k * 5.7}h30" stroke="${on ? color : SUBTLE}" stroke-width="${on ? 2.6 : 0.7}"/>`; }).join("")
			: `<rect x="${x}" y="6" width="30" height="88" rx="15" fill="${TRACK}"/>${h > 0.5 ? `<rect x="${x}" y="${94 - h}" width="30" height="${h}" rx="${Math.min(15, h / 2)}" fill="${color}"/>` : ""}`;
		return tube + text(x + 15, 112, level == null ? "" : percent(f), 14, INK, 'font-weight="600" class="p-value"') + text(x + 15, 127, name, 11, MUTED, 'class="p-text"');
	}).join(""));
}

/** Shield faces around the ship: [middle of the side in degrees, half its width, name, level, colour]; hull under it.
 * ship: the symbol for the middle. */
export function shieldRings(faces, total, hull, ship) {
	const hullBar = levelBar("Hull", hull[0], hull[1]);
	if (flat()) return `<div class="g-box" data-grow="4">${faces.map(([, , name, f, color]) => levelBar(name, f, color)).join("")}${hullBar}</div>`;
	const arcs = faces.map(([mid, half, , level, color]) => {
		const f = clamp(level || 0);
		if (design === "holo") return [58, 66, 74, 82].map((r, k) => `<path d="${arcPath(r, mid - half, mid + half)}" stroke="${k / 4 < f ? color : SUBTLE}" stroke-width="${k / 4 < f ? 2.2 : 0.6}"/>`).join("");
		return `<path d="${arcPath(72, mid - half, mid + half)}" stroke="${TRACK}" stroke-width="10" stroke-linecap="round"/>${f > 0.02 ? `<path d="${arcPath(72, mid - half * f, mid + half * f)}" stroke="${color}" stroke-width="10" stroke-linecap="round"/>` : ""}`;
	}).join("");
	return `<div class="g-box g-shields" data-grow="4"><div class="g-ship">${`<svg width="112" height="112" viewBox="12 12 176 176" fill="none" aria-hidden="true">${arcs}</svg>`}${ship}<b class="p-value">${total == null ? "" : percent(total)}</b></div>${hullBar}</div>`;
}

const POINTS = { 0: "N", 45: "NE", 90: "E", 135: "SE", 180: "S", 225: "SW", 270: "W", 315: "NW" };
/** Heading: a number over a sliding scale (glass, clean), a turning rose (holo) or a line of characters (terminal). */
export function heading(value) {
	const known = value != null, deg = (((value || 0) % 360) + 360) % 360, label = known ? String(Math.round(deg) % 360).padStart(3, "0") : "";
	if (design === "terminal") {
		let line = "";
		for (let i = -9; i <= 9; i++) {
			const d = ((Math.round(deg / 5) + i) * 5 + 720) % 360;
			line += d % 45 === 0 ? POINTS[d][0] : d % 15 ? "·" : "|";
		}
		return `<div class="g-box" data-grow="4">${number(label, "deg")}<pre class="g-pre">${line}\n${" ".repeat(9)}^</pre></div>`;
	}
	if (design === "holo") {
		let marks = "";
		for (let d = 0; d < 360; d += 10) marks += ray(d % 30 ? 72 : 66, 79, d, ACCENT, d % 30 ? 0.8 : 1.8) + (d % 30 ? "" : `<g transform="rotate(${d} 100 100)">${text(100, 50, POINTS[d] || d / 10, d % 90 ? 12 : 16, d ? INK : ACCENT)}</g>`);
		return svg(130, 130, "8 8 184 184", `<circle cx="100" cy="100" r="88" fill="none" stroke="${SUBTLE}" stroke-width=".7"/><g transform="rotate(${(-deg).toFixed(1)} 100 100)">${marks}</g><path d="M100 26l-6-13h12z" fill="#fff"/><path d="M100 74l5 17 14 9-14-1-2 10h-6l-2-10-14 1 14-9z" fill="none" stroke="${ACCENT}" stroke-width="1.6"/>${text(100, 136, label && `${label}<tspan class="p-text">°</tspan>`, 18, INK, 'class="p-value"')}`);
	}
	let marks = "";
	for (let d = -60; d <= 420; d += 5) {
		const x = 100 + (d - deg) * 2.1, at = (d + 360) % 360, big = at % 15 === 0;
		if (x < 0 || x > 200) continue;
		marks += `<path d="M${x.toFixed(1)} ${big ? 22 : 26}V32" stroke="${big ? INK : SUBTLE}" stroke-width="1.2"/>${at % 45 === 0 ? text(x.toFixed(1), 15, POINTS[at], 13) : ""}`;
	}
	return `<div class="g-box center" data-grow="4">${number(label, "deg")}<svg class="g-svg g-tape" width="150" height="35" viewBox="0 0 200 46" aria-hidden="true">${marks}<path d="M100 35l-5 9h10z" fill="${ACCENT}"/></svg></div>`;
}
