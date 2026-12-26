// The overlay's flight graph: a small live line each for speed, altitude and height above ground, with the value now
// beside it (in a narrow panel over it). The same data and rules as the info tile (graph.js), drawn with the HUD's font.
// overlay-logic.js graphModel() says what it shows; graphSvg() is pure: Node tests import it.
import { runsOf, scaleOf, VALUES } from "./graph.js";

const VALUE_SIZE = 26.6, UNIT_SIZE = 13;  // px, as on the other panels (overlay-panel.js)
const SIDE = 12, GAP = 9, LEAST_PLOT = 70, LOW = 18;  // px: the margins, between lanes or line and value, the shortest line beside a value, a lane too low for a heading
const n1 = value => Number(value.toFixed(1));

export function widthOf(text, font, size) {
	if (!font) return text.length * size * 0.56;
	return [...text].reduce((sum, ch) => sum + (font.glyphs[ch] || font.glyphs["?"] || [0, 0])[1], 0) * size / font.em;
}

/** Text from the HUD font's outlines, its baseline at y. x: its left end, or its right one with `end`. */
export function write(text, x, y, size, font, look, end = false) {
	if (!text) return "";
	let left = end ? x - widthOf(text, font, size) : x;
	if (!font) return `<text class="${look}" x="${n1(left)}" y="${n1(y)}" font-size="${n1(size)}">${text}</text>`;
	const k = size / font.em;
	let paths = "";
	for (const ch of text) {
		const glyph = font.glyphs[ch] || font.glyphs["?"];
		if (!glyph) continue;
		paths += `<path transform="translate(${n1(left)} ${n1(y)}) scale(${k.toFixed(5)})" d="${glyph[0]}"/>`;
		left += glyph[1] * k;
	}
	return `<g class="${look}">${paths}</g>`;
}

/** The drawing for a panel of width x height px. grow: how much larger than its normal size the panel is; model: graphModel(). */
export function graphSvg({ width, height, model, font = null, grow = 1 }) {
	const { lanes, data, seconds, show } = model;
	const top = height * 0.08, room = height * 0.84, start = data.now - seconds;
	const gap = Math.min(GAP, room * 0.06), laneH = (room - gap * (lanes.length - 1)) / lanes.length, inner = width - 2 * SIDE;
	let size = Math.max(6, Math.min(VALUE_SIZE * grow, laneH * (show.text ? 0.56 : 0.8)));
	let small = Math.max(5, Math.min(UNIT_SIZE * grow, size * 0.5));
	// One column for all lanes, as wide as the values can get, so the lines end at the same place and stay there.
	const columnOf = () => Math.max(show.value ? widthOf("00.0K", font, size) : 0, show.text ? Math.max(...lanes.map(lane => widthOf(lane.unit, font, small))) : 0);
	let column = columnOf();
	const beside = column > 0 && inner - column - GAP >= LEAST_PLOT, words = beside || column > 0 && laneH >= LOW;  // otherwise only the line
	const named = lane => beside ? lane.unit : lane.unit.split(" ")[0];  // "SPEED": its unit would make both too small
	if (!beside) {  // name and value in one line over the graph
		size = Math.min(size, laneH * 0.36);
		small = size * 0.62;
		const needed = (show.value ? widthOf("00.0K", font, size) + 6 : 0) + (show.text ? Math.max(...lanes.map(lane => widthOf(named(lane), font, small))) : 0);
		if (needed > inner) { size *= inner / needed; small *= inner / needed; }
		column = 0;
	}
	const head = words && !beside ? size * 0.8 + 6 : 0, note = Math.min(small, 11 * grow), notes = (show.high || show.average) && laneH - head - note >= LOW ? note + 3 : 0;
	const plotW = inner - (beside ? column + GAP : 0), right = SIDE + inner;
	const x = t => SIDE + (t - start) / seconds * plotW, seen = data.samples.filter(sample => sample[0] >= start);
	let drawn = "";
	lanes.forEach((lane, i) => {
		const y0 = top + i * (laneH + gap), plotY = y0 + head + notes, plotH = laneH - head - notes;
		const values = seen.map(sample => sample[lane.at]).filter(value => value != null);
		const high = values.length ? Math.max(...values) : null, low = values.length ? Math.min(...values) : null;
		const scale = scaleOf(VALUES.find(value => value.key === lane.id), low, high, null, 2);
		const y = value => plotY + plotH * (1 - (value - scale.low) / (scale.high - scale.low));
		if (show.grid) {
			for (const tick of scale.ticks) drawn += `<path class="grid" d="M${SIDE} ${n1(y(tick))}h${n1(plotW)}"/>`;
			for (let part = 0; part <= 3; part++) drawn += `<path class="grid" d="M${n1(SIDE + plotW * part / 3)} ${n1(plotY)}v${n1(plotH)}"/>`;
		}
		if (show.marks) for (const [t] of data.events.filter(([t]) => t >= start && t <= data.now)) drawn += `<path class="mark" d="M${n1(x(t))} ${n1(plotY)}v${n1(plotH)}"/>`;
		const mean = values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
		if (show.average && mean != null) drawn += `<path class="average" d="M${SIDE} ${n1(y(mean))}h${n1(plotW)}"/>`;
		for (const run of runsOf(seen, lane.at, start, Math.max(0.25, seconds / plotW * 2))) {
			drawn += `<path class="line" d="${run.map(([t, value], j) => `${j ? "L" : "M"}${n1(x(t))} ${n1(y(value))}`).join("")}${run.length < 2 ? "h1" : ""}"/>`;
		}
		if (notes && values.length) {
			const texts = [show.high && `MAX ${lane.say(high)}`, show.average && `AVG ${lane.say(mean)}`].filter(Boolean);
			while (texts.length > 1 && widthOf(texts.join("   "), font, note) > plotW) texts.pop();
			if (widthOf(texts.join("   "), font, note) <= plotW) drawn += write(texts.join("   "), SIDE, y0 + head + note * 0.75, note, font, "note");
		}
		if (!words) return;
		if (!beside) {
			const base = y0 + size * 0.78;
			drawn += write(show.text ? named(lane) : "", SIDE, base, small, font, "unit") + write(show.value ? lane.value : "", right, base, size, font, "value", true);
			return;
		}
		// Capitals are about 0.72 of their size high: value and unit together stand in the middle of the lane.
		const high1 = show.value ? size * 0.72 : 0, high2 = show.text ? small * 0.72 : 0, between = high1 && high2 ? small * 0.55 : 0;
		const from = y0 + (laneH - high1 - between - high2) / 2;
		if (show.value) drawn += write(lane.value, right, from + high1, size, font, "value", true);
		if (show.text) drawn += write(lane.unit, right, from + high1 + between + high2, small, font, "unit", true);
	});
	const spoken = lanes.map(lane => `${lane.unit} ${lane.value}`).join(", ");
	return `<svg class="ov-graph" width="${n1(width)}" height="${n1(height)}" viewBox="0 0 ${n1(width)} ${n1(height)}" role="img" aria-label="${spoken}">${drawn}</svg>`;
}

/** Draw it (or, with draw: displaySvg, the flight display) into its panel (createWidePanel); a new panel size draws it again. */
export function updateGraphPanel(panel, model, font, draw = graphSvg) {
	panel.className = `ov-panel wide graph level-${model.empty ? "off" : "normal"}${model.empty ? " empty" : ""}${model.hidden ? " hidden" : ""}${model.noShip ? " no-ship" : ""}`;
	panel.redraw = () => {
		const { box, base } = panel, body = panel.querySelector(".ov-body");
		if (!box) return;
		Object.assign(body.style, { width: `${box.w}px`, height: `${box.h}px` });
		const grow = Math.max(1, Math.min(box.w / base.w, box.h / base.h)) * (panel.contentSize || 1);
		body.innerHTML = model.empty ? "" : draw({ width: box.w, height: box.h, model, font, grow });
	};
	panel.redraw();
}
