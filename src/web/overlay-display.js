// The overlay's flight display: only the scales, the height above ground and the warning, so the middle stays free.
// The same scales and rules as the info tile (flight-display.js), written with the HUD's font. overlay-logic.js
// displayModel() says what it shows; displaySvg() is pure: Node tests import it.
import { headingTape, tape } from "./flight-display.js";
import { widthOf, write } from "./overlay-graph.js";

const INK = "#eef4fb", SOFT = "rgba(222, 232, 247, .75)", WARN = "#f3c25b";
const n1 = value => Number(value.toFixed(1));

/** The drawing for a panel of width x height px. grow: how much larger than its normal size its texts are. */
export function displaySvg({ width, height, model, font = null, grow = 1 }) {
	const { show, values, heading, low } = model;
	const pen = {
		radius: 0, colors: { ink: INK, sub: SOFT, accent: "var(--c)", warn: WARN, box: "rgba(8, 14, 22, .35)", fill: null },
		wide: (text, size) => widthOf(text.toUpperCase(), font, size),
		text: (text, x, y, size, color, anchor = "start") => {
			const said = text.toUpperCase(), left = x - (anchor === "middle" ? widthOf(said, font, size) / 2 : anchor === "end" ? widthOf(said, font, size) : 0);
			return `<g fill="${color}">${write(said, left, y, size, font, "said")}</g>`;
		},
	};
	const side = 6, inner = width - side * 2, size = Math.max(7, Math.min(15 * grow, height * 0.075, inner * 0.075)), gap = size * 0.6;
	const altitude = show.altitude && values.altitude != null, tapes = (show.speed ? 1 : 0) + (altitude ? 1 : 0);
	const headH = show.heading && height >= size * 9 ? size * 2.6 : 0;
	const words = [show.low && low ? ["TOO LOW", size * 1.35, WARN] : null,
		show.ground && values.ground != null ? [`${model.height}${show.text ? " M ABOVE GROUND" : ""}`, size, low ? WARN : INK] : null];
	const room = [show.low && size * 1.9, show.ground && size * 1.6].map(Number);  // kept while there is nothing to say, or the scales would jump
	const wide = Math.min(size * 5.2, tapes ? (inner - (tapes - 1) * gap) / tapes : 0);
	const between = inner - wide * tapes - gap * tapes, least = pen.wide("TOO LOW", size * 1.35);
	const beside = tapes && between >= least + gap, foot = beside ? 0 : room[0] + room[1];  // the words between the scales, or under them
	const top = 5 + (headH ? headH + gap : 0), label = show.text ? size * 1.4 : 0, h = height - top - label - foot - 7;
	let drawn = headH ? headingTape(pen, { x: side + inner * 0.08, y: 5, w: inner * 0.84, h: headH, value: heading, size }) : "";
	if (h > size * 2) {
		if (show.speed) drawn += (label ? pen.text(values.unit, side + wide / 2, top + size * 0.8, size * 0.85, INK, "middle") : "")
			+ tape(pen, { x: side, y: top + label, w: wide, h, value: values.speed, span: values.span, side: 1, size, text: model.speed, least: 0 });
		if (altitude) drawn += (label ? pen.text("ALT M", side + inner - wide / 2, top + size * 0.8, size * 0.85, INK, "middle") : "")
			+ tape(pen, { x: side + inner - wide, y: top + label, w: wide, h, value: values.altitude, span: values.heightSpan, side: -1, size, text: model.altitude,
				ground: values.ground == null ? null : values.altitude - values.ground, warn: show.low && low });
	}
	const from = show.speed ? side + wide + gap : side, to = side + inner - (altitude ? wide + gap : 0), [x, space] = beside ? [(from + to) / 2, to - from] : [width / 2, inner];
	let y = height - 7;
	[...words].reverse().forEach((word, i) => {
		if (word) {
			const [text, wanted, color] = word, short = pen.wide(text, wanted) > space && text.endsWith("GROUND") ? text.replace(" ABOVE GROUND", "") : text;
			const drawnSize = Math.min(wanted, wanted * space / Math.max(1, pen.wide(short, wanted)));
			drawn += pen.text(short, x, y - drawnSize * 0.2, drawnSize, color, "middle");
		}
		y -= room[1 - i];
	});
	const spoken = [`${model.speed} ${values.unit}`, altitude && `altitude ${model.altitude} m`, show.low && low && "too low"].filter(Boolean).join(", ");
	return `<svg class="ov-graph ov-display" width="${n1(width)}" height="${n1(height)}" viewBox="0 0 ${n1(width)} ${n1(height)}" role="img" aria-label="${spoken}">${drawn}</svg>`;
}
