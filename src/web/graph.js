// The flight graph: one lane per value over a common time axis, drawn as large as its tile (tiles.js "graph").
// Its settings are the widget's `graph` ({ values, seconds, scale: { speed: 500 } }, only what differs from the
// defaults) and its parts. Pure: Node tests import it.
import { getDesign } from "./gauges.js";

const INK = "var(--ink)", MUTED = "var(--ink-muted)", SUBTLE = "var(--ink-subtle)", ACCENT = "var(--accent)";
/** at: the column in a sample; scales: the fixed ends to choose from; least: the smallest automatic scale. */
export const VALUES = [
	{ key: "speed", label: "Speed", unit: "m/s", at: 1, least: 20, scales: [250, 500, 1000, 1500, 2000] },
	{ key: "altitude", label: "Altitude", unit: "m", at: 2, least: 100, scales: [1000, 5000, 10000, 50000, 100000] },
	{ key: "ground", label: "Above ground", brief: "Ground", unit: "m", at: 3, least: 20, scales: [100, 500, 1000, 5000, 10000] },
	{ key: "climb", label: "Climb", unit: "m/s", at: 4, least: 5, both: true, scales: [25, 50, 100, 250, 500] },
	{ key: "g", label: "G force", brief: "G", unit: "G", at: 5, least: 2, digits: 1, scales: [2, 5, 10] },
];
/** The same for the info tile and the overlay's. Shorter is gone before it is read; longer hardly moves, and is in History. */
export const TIMES = [[15, "15 s"], [30, "30 s"], [60, "1 min"], [120, "2 min"], [300, "5 min"], [600, "10 min"]];
const TICKS = { 15: 5, 30: 10, 60: 15, 120: 30, 300: 60, 600: 120 };
export const GRAPH_DEFAULTS = { values: ["speed", "altitude", "ground"], seconds: 30, scale: {} };
export function graphOptions(widget) {
	const options = { ...GRAPH_DEFAULTS, ...((widget && widget.graph) || {}) };
	if (!TICKS[options.seconds]) options.seconds = options.seconds > 600 ? 600 : GRAPH_DEFAULTS.seconds;  // 30 min was offered before
	return options;
}

/** Change one setting; the defaults aren't stored. */
export function setGraph(widget, key, value) {
	const graph = { ...(widget.graph || {}), [key]: value };
	if (JSON.stringify(value) === JSON.stringify(GRAPH_DEFAULTS[key])) delete graph[key];
	if (Object.keys(graph).length) widget.graph = graph;
	else delete widget.graph;
}

/** Show or hide a value: in the fixed order, and never none. */
export function toggleValue(widget, key) {
	const shown = graphOptions(widget).values;
	const next = VALUES.map(value => value.key).filter(one => one === key ? !shown.includes(one) : shown.includes(one));
	if (!next.length) return false;
	setGraph(widget, "values", next);
	return true;
}

/** The tile's parts (tile-text.js). */
const part = (key, label, on = true) => ({ key, label, on });
// Quiet unless asked for more (user, 2026-12-23: "noisy"): the line, its name, the value now and the highest one.
export const GRAPH_PARTS = [part("value", "Value now"), part("text", "Names and units"), part("high", "Highest"), part("low", "Lowest", false), part("line", "Line"),
	part("area", "Area"), part("average", "Average", false), part("grid", "Grid and scale", false), part("time", "Time axis"), part("marks", "Event marks", false)];

/** Events shown as marks: their name and game icon. */
export const EVENTS = {
	ship: ["Boarded", "mode-scm"], ship_left: ["Left the ship", "exit"], take_off: ["Take-off", "landing-gear-up"], landed: ["Landed", "ship-landing"],
	quantum: ["Quantum travel", "quantum-travel"], quantum_end: ["Quantum travel ended", "quantum"], kill: ["Ship destroyed", "guns"], kill_likely: ["Likely your kill", "guns"], ship_lost: ["Ship lost", "mode-scm"], contract_done: ["Contract completed", "contract"], contract_failed: ["Contract failed", "contract"],
	downed: ["Downed", "health"], dead: ["Dead", "health"],
};

const short = (value, digits) => Number(value.toFixed(digits)).toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits });
/** "186 m/s", "12.3 km": large ones in a larger unit, so every number stays short. Returns [number, unit]. */
export function amount(value, { unit, digits = 0 }) {
	if (value == null) return ["", unit];
	const size = Math.abs(value);
	if (unit !== "G") for (const [from, prefix] of [[1e10, "G"], [1e7, "M"], [1e4, "k"]]) {
		if (size >= from) return [short(value / { G: 1e9, M: 1e6, k: 1e3 }[prefix], 1), prefix + unit];
	}
	return [short(value, digits).replace(/^-(?=0([.,]0)?$)/, ""), unit];
}
const said = (value, kind) => amount(value, kind).join(" ");

/** The round step that divides a span into at most `parts`. */
function step(span, parts) {
	const raw = span / parts, power = 10 ** Math.floor(Math.log10(raw));
	return [1, 2, 2.5, 5, 10].map(n => n * power).find(n => n >= raw * 0.999);
}

/** A lane's scale: { low, high, ticks }. Fixed: from 0 (climb: both ways) to `fixed`. Automatic: around what is seen;
 * altitude need not begin at 0, or level flight high up would be a line at the top. */
export function scaleOf(kind, low, high, fixed = null, parts = 3) {
	let from, to;
	if (fixed) [from, to] = [kind.both ? -fixed : 0, fixed];
	else {
		[from, to] = [low ?? 0, high ?? 0];
		if (kind.key !== "altitude") [from, to] = [Math.min(0, from), Math.max(0, to)];
		if (to - from < kind.least) {
			if (kind.key === "altitude") { const middle = (from + to) / 2; [from, to] = [middle - kind.least / 2, middle + kind.least / 2]; }
			else if (kind.both) [from, to] = [Math.min(from, -kind.least / 2), Math.max(to, kind.least / 2)];
			else to = from + kind.least;
		}
	}
	const by = step(to - from, parts);
	if (!fixed) [from, to] = [Math.floor(from / by + 1e-9) * by, Math.ceil(to / by - 1e-9) * by];
	const ticks = [];
	for (let i = Math.ceil(from / by - 1e-9); i * by <= to + by * 1e-6; i++) ticks.push(i * by + 0);  // + 0: never -0
	return { low: from + 0, high: to + 0, ticks };
}

const GAP_S = 1.5;  // longer without a sample: not in a ship, and the line has a gap
/** The samples of one column as runs of [t, value], at most two points (lowest and highest) for each `bucket` seconds.
 * Buckets sit at fixed times, so the line's shape doesn't shimmer while it moves. */
export function runsOf(samples, at, from, bucket) {
	const runs = [];
	let run = null, last = -Infinity, cell = null, low, high;
	const close = () => {
		if (cell === null) return;
		run.push(...(low === high ? [low] : low[0] < high[0] ? [low, high] : [high, low]));
		cell = null;
	};
	for (const sample of samples) {
		const t = sample[0], value = sample[at];
		if (t < from) continue;
		if (value == null) continue;
		if (t - last > GAP_S) { close(); runs.push(run = []); }
		last = t;
		const own = Math.floor(t / bucket);
		if (own !== cell) { close(); cell = own; low = high = [t, value]; }
		else if (value < low[1]) low = [t, value];
		else if (value > high[1]) high = [t, value];
	}
	close();
	return runs;
}

/** The sample nearest to a time, or null when none is near. */
function nearest(samples, t) {
	let found = null;
	for (const sample of samples) if (!found || Math.abs(sample[0] - t) <= Math.abs(found[0] - t)) found = sample;
	return found && Math.abs(found[0] - t) <= GAP_S ? found : null;
}

/** "−1:24", "now" */
export function ago(seconds) {
	const s = Math.round(seconds);
	return s <= 0 ? "now" : s < 60 ? `−${s} s` : s % 60 ? `−${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : `−${s / 60} min`;
}

const n1 = value => Number(value.toFixed(1));
const label = (x, y, text, size, fill, anchor = "start", extra = "") => `<text x="${n1(x)}" y="${n1(y)}" font-size="${size}" fill="${fill}" text-anchor="${anchor}"${extra}>${text}</text>`;
const wide = (text, size) => text.length * size * (getDesign() === "terminal" ? 0.6 : 0.55);

/** The drawing. data: { samples, events, now }; options: graphOptions(); show: which GRAPH_PARTS; hover: a place across the plot (0..1) or null; icon(name): an icon's HTML. */
export function drawGraph({ width, height, data, options, show, hover = null, icon = () => "" }) {
	const kinds = VALUES.filter(kind => options.values.includes(kind.key)), design = getDesign();
	const seconds = options.seconds, now = data.now, start = now - seconds;
	const axis = show.time && height >= 60 && width >= 90 ? 15 : 0;
	const marks = show.marks ? data.events.filter(([t, kind]) => EVENTS[kind] && t >= start) : [];
	const top = show.marks && height >= 90 ? 18 : 0;  // the marks' icons; kept free, or the lanes would jump with the first mark
	const gap = kinds.length > 1 ? Math.min(14, height * 0.05) : 0, laneH = (height - axis - top - gap * (kinds.length - 1)) / kinds.length;
	// Name and value stand over the lane; in a low lane beside it; in a tiny one there is only the line.
	const heads = show.value || show.text || show.high || show.low;
	const over = heads && laneH >= 46 && width >= 90, beside = heads && !over && laneH >= 13 && width >= 200;
	const size = over ? Math.round(Math.max(12, Math.min(26, laneH * 0.2, width * 0.07))) : Math.round(Math.max(10, Math.min(14, laneH * 0.55)));
	const small = over ? Math.round(Math.max(10, Math.min(14, size * 0.72))) : Math.min(11, size);
	// The value keeps its room when there is none, so the name doesn't come and go with it. Too little room: short names,
	// then no units, then no names; the same for all lanes.
	const room = show.value ? wide("00,000", size) + 10 : 0, unitW = show.value && show.text ? wide("km/s", small) + 3 : 0;
	const longest = short => Math.max(...kinds.map(kind => wide(short && kind.brief || kind.label, small)));
	const sideNeed = 10 + room + unitW + (show.text ? longest(true) : 0);
	const head = over ? size + 5 : 0, side = beside ? Math.round(Math.min(width * 0.5, 170, sideNeed)) : 0;
	const left = show.grid && laneH - head >= 28 && width >= 150 ? 38 : 0, plotX = left + side, plotW = width - plotX - 3, plotH = laneH - head;
	const x = t => plotX + (t - start) / seconds * plotW, seen = data.samples.filter(sample => sample[0] >= start);
	const at = hover == null ? null : start + hover * seconds, held = at == null ? null : nearest(seen, at);
	const current = at != null ? held : seen.length && now - seen.at(-1)[0] <= GAP_S * 2 ? seen.at(-1) : null;
	let drawn = `<defs><linearGradient id="g-fade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${ACCENT}" stop-opacity=".26"/><stop offset="1" stop-color="${ACCENT}" stop-opacity="0"/></linearGradient></defs>`;
	// Upright lines stop at each lane's heading, so they never run through its text.
	const upright = (px, look) => kinds.map((_, i) => `<path d="M${n1(px)} ${n1(top + i * (laneH + gap) + head)}v${n1(plotH)}" ${look}/>`).join("");

	const every = TICKS[seconds] * (wide("−30 min", 10) * 1.5 * seconds / TICKS[seconds] > plotW ? 2 : 1);
	for (let s = 0; s <= seconds; s += show.grid ? every : seconds) {
		const tx = n1(plotX + plotW * (1 - s / seconds));
		if (show.grid) drawn += upright(tx, 'stroke="var(--line)"');
		if (axis && at == null && (show.grid || s === 0 || s === seconds)) drawn += label(tx, height - 2, ago(s), 10, SUBTLE, s === 0 ? "end" : s === seconds ? "start" : "middle");
	}

	kinds.forEach((kind, i) => {
		const y0 = top + i * (laneH + gap), plotY = y0 + head, runs = runsOf(seen, kind.at, start, Math.max(0.25, seconds / plotW * 2));
		let low = null, high = null, sum = 0, count = 0;
		for (const sample of seen) {
			const value = sample[kind.at];
			if (value == null) continue;
			if (!low || value < low[1]) low = [sample[0], value];
			if (!high || value > high[1]) high = [sample[0], value];
			sum += value;
			count++;
		}
		const scale = scaleOf(kind, low && low[1], high && high[1], options.scale[kind.key], plotH >= 60 ? 3 : 2);
		const y = value => plotY + plotH * (1 - Math.max(0, Math.min(1, (value - scale.low) / (scale.high - scale.low))));
		if (show.grid) for (const tick of scale.ticks) {
			drawn += `<path d="M${plotX} ${n1(y(tick))}h${n1(plotW)}" stroke="var(--line${tick === 0 ? "-control" : ""})"${design === "terminal" ? ' stroke-dasharray="2 4"' : ""}/>`;
			if (left) drawn += label(plotX - 4, Math.max(plotY + 8, Math.min(plotY + plotH, y(tick) + 3.5)), amount(tick, { ...kind, digits: tick % 1 ? 1 : 0 })[0].replace(/[.,]0$/, "") + (Math.abs(tick) < 1e4 || kind.unit === "G" ? "" : amount(tick, kind)[1][0]), 10, SUBTLE, "end");
		}
		const base = n1(y(Math.max(scale.low, Math.min(scale.high, 0))));
		if (!show.grid) drawn += `<path d="M${plotX} ${base}h${n1(plotW)}" stroke="var(--line)"/>`;
		for (const run of runs) {
			const points = run.map(([t, value]) => [n1(x(t)), n1(y(value))]);
			const line = points.map(([px, py], j) => !j ? `M${px} ${py}` : design === "terminal" ? `H${px}V${py}` : `L${px} ${py}`).join("") + (points.length < 2 ? "h1" : "");
			if (show.area) drawn += `<path d="${line}V${base}H${points[0][0]}Z" ${kind.both ? `fill="${ACCENT}" fill-opacity=".1"` : 'fill="url(#g-fade)"'}/>`;
			if (show.line) drawn += `<path d="${line}" fill="none" stroke="${ACCENT}" stroke-width="${design === "clean" ? 1.5 : 1.75}" stroke-linejoin="round"/>`;
		}
		if (show.average && count) {
			const mean = sum / count, my = y(mean), text = `avg ${said(mean, kind)}`;
			drawn += `<path d="M${plotX} ${n1(my)}h${n1(plotW)}" stroke="${MUTED}" stroke-dasharray="6 4"/>`;
			if (plotH >= 24 && plotW > wide(text, 10) + 30) drawn += label(plotX + 4, my < plotY + 14 ? my + 11 : my - 4, text, 10, MUTED, "start", HALO);
		}
		if (held && held[kind.at] != null) drawn += `<circle cx="${n1(x(held[0]))}" cy="${n1(y(held[kind.at]))}" r="4" fill="${ACCENT}" stroke="var(--surface-1)" stroke-width="2"/>`;

		if (!heads || !over && !beside) return;
		const [number, unit] = amount(current && current[kind.at], kind), textY = over ? y0 + size : y0 + laneH / 2 + size * 0.36;
		const right = over ? width - 3 : side - 10;
		let free = right, name = 0;
		const [brief, units] = [[false, true], [true, true], [true, false]].find(([short, unit]) => longest(short) <= right - room - (unit ? unitW : 0) + 0.5) || [null, true];
		const called = show.text && brief !== null && (brief && kind.brief || kind.label);
		if (show.value) {
			const thousands = !(units && unitW) && number && /^[kMG]m/.test(unit) ? unit[0] : "";  // without its unit "12.3" could be metres
			if (number) drawn += label(right, textY, `<tspan font-weight="600">${number}${thousands}</tspan>${units && unitW ? `<tspan dx="3" font-size="${small}" fill="${MUTED}">${unit}</tspan>` : ""}`, size, INK, "end");
			free -= room + (units ? unitW : 0);
		}
		if (called) { drawn += label(0, textY, called, small, MUTED); name = wide(called, small) + 12; }
		if (over && low) {
			const most = show.high ? `max ${said(high[1], kind)}` : "", least = show.low ? `min ${said(low[1], kind)}` : "";
			const shown = [[most, least].filter(Boolean).join("\u2003"), most || least].find(text => text && name + wide(text, small) <= free);
			if (shown) drawn += label(name, textY, shown, small, SUBTLE);
		}
	});

	// Marks: a line through all lanes; the icon only where there is room for one more.
	let icons = "", free = -Infinity;
	for (const [t, kind] of marks) {
		const mx = x(t), bad = ["downed", "dead", "ship_lost"].includes(kind);
		drawn += upright(mx, `stroke="${bad ? "var(--bad)" : MUTED}" stroke-opacity=".4"`);
		if (!top || mx - 7 < free) continue;
		free = mx + 9;
		icons += `<span style="left:${n1(Math.max(0, Math.min(width - 14, mx - 7)))}px" title="${EVENTS[kind][0]}">${icon(EVENTS[kind][1], bad ? "var(--bad)" : MUTED, 14)}</span>`;
	}
	if (at != null) {
		const hx = plotX + hover * plotW, mark = marks.filter(([t]) => Math.abs(x(t) - hx) < 10).at(-1), text = `${ago(now - at)}${mark ? ` · ${EVENTS[mark[1]][0]}` : ""}`;
		drawn += upright(hx, `stroke="${INK}" stroke-opacity=".7"`);
		const half = wide(text, 10) / 2;
		if (axis) drawn += label(Math.max(half, Math.min(width - half, hx)), height - 2, text, 10, INK, "middle");
	}
	const spoken = kinds.map(kind => `${kind.label} ${said(current && current[kind.at], kind)}`).join(", ");
	return `<div class="g-graph" style="width:${width}px;height:${height}px" data-plot="${n1(plotX / width)} ${plotX} ${n1(plotW)}"><svg class="g-svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${spoken}">${drawn}</svg>${icons}</div>`;
}
const HALO = ' stroke="var(--surface-1)" stroke-width="3" paint-order="stroke"';

/** Made-up values for edit mode, while the player isn't in a ship. */
export function sampleGraph(now = 1e9) {
	const samples = [];
	for (let s = -1800; s <= 0; s += 0.5) {
		const wave = (a, b) => Math.sin(s / a) + 0.5 * Math.sin(s / b + 1);
		samples.push([now + s, 260 + 90 * wave(17, 6), 1400 + 260 * wave(40, 13), 420 + 200 * wave(40, 13), 14 * wave(23, 7), 1.4 + 0.8 * wave(9, 4)]);
	}
	return { now, samples, events: [[now - 75, "take_off"], [now - 28, "quantum_end"]] };
}
