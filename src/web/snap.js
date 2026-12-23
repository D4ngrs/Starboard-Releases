// Snapping for the Info editor: tiles stay on the unit grid, and within reach they pull to the
// edges and sizes of the other tiles. Pure functions in cells; the editor draws the result.
// grid = { start, step, gap }: positions start + k*step, spans n*step - gap.

const onGrid = (value, grid) => value >= grid.start && (value - grid.start) % grid.step === 0;
const isSpan = (span, grid) => span >= grid.step - grid.gap && (span + grid.gap) % grid.step === 0;
const unitsOf = (span, grid) => (span + grid.gap) / grid.step;
const spanOf = (units, grid) => units * grid.step - grid.gap;

/** How far (in cells) a tile is pulled toward an edge or size: less than one unit. */
const reach = grid => grid.step - 1;

/** The candidate closest to raw within reach (approximate ones count a cell further away), or null. */
function closest(raw, candidates, grid) {
	let best = null;
	for (const candidate of candidates) {
		const distance = Math.abs(candidate.value - raw);
		if (distance > reach(grid)) continue;
		const score = distance + (candidate.approx ? 1 : 0);
		if (!best || score < best.score) best = { ...candidate, score };
	}
	return best;
}

/** Where a tile's start (col or row) goes when it is dragged to raw (a fraction of cells).
 * others: [{ start, span }] on the same axis. Aligns the tile's start, end or centre with theirs. */
export function snapPosition(raw, span, others, grid, max = Infinity) {
	const candidates = [];
	for (const other of others) {
		const ends = [other.start, other.start + other.span, other.start + other.span / 2];
		const offsets = [0, span, span / 2];
		for (let i = 0; i < 3; i++) {
			const value = ends[i] - offsets[i];  // start-start, end-end, centre-centre
			if (onGrid(value, grid) && value <= max) candidates.push({ value });
		}
	}
	const best = closest(raw, candidates, grid);
	if (best) return { value: best.value, aligned: true };
	let value = grid.start + Math.max(0, Math.round((raw - grid.start) / grid.step)) * grid.step;
	while (value > max && value - grid.step >= grid.start) value -= grid.step;
	return { value, aligned: false };
}

const WIDTH_PARTS = [[1, "="], [1 / 2, "½"], [1 / 4, "¼"], [3 / 4, "¾"]];
const HEIGHT_PARTS = [[1, "="], [1 / 2, "½"], [2, "2×"]];

/** A tile's span when resized to raw (a fraction of cells), starting at start.
 * axis "colspan" or "rowspan"; others: the other tiles ({ col, row, colspan, rowspan, name }).
 * next: for widths, the column where the next tile in its rows starts (see freeSpace); widths that leave
 * room for whole small tiles there (an even number of units free) pull too.
 * Returns { span, label }: label names the size it matched ("= Flight", "½ Location", "≈ ½ Flight",
 * "2 units free"), or null. */
export function snapSpan(raw, start, others, axis, grid, max, next = null) {
	const pos = axis === "colspan" ? "col" : "row";
	const parts = axis === "colspan" ? WIDTH_PARTS : HEIGHT_PARTS;
	const candidates = [];
	for (const other of others) {
		const edge = other[pos] + other[axis] - start;  // end lines up with the other tile's end
		if (isSpan(edge, grid)) candidates.push({ value: edge, label: null });
		for (const [part, word] of parts) {
			const units = unitsOf(other[axis], grid) * part;
			const whole = Math.max(1, Math.round(units));
			const approx = Math.abs(whole - units) > 1e-9;
			candidates.push({ value: spanOf(whole, grid), approx, label: `${approx ? "≈ " : ""}${word} ${other.name}` });
		}
	}
	if (next != null) {
		for (let units = 1; spanOf(units, grid) <= max; units++) {
			const free = (next - start - spanOf(units, grid) - grid.gap) / grid.step;
			if (free >= 0 && free % 2 === 0) candidates.push({ value: spanOf(units, grid), label: free ? `${free} units free` : null });
		}
	}
	const best = closest(raw, candidates.filter(c => c.value <= max), grid);
	if (best) return { span: best.value, label: best.label };
	const maxUnits = Math.max(1, Math.floor(unitsOf(max, grid)));
	return { span: spanOf(Math.min(maxUnits, Math.max(1, Math.round(unitsOf(raw, grid)))), grid), label: null };
}

/** The sizes of box that match the other tiles exactly, for the popover: ["Width = Flight", "Height ½ Vitals"]. */
/** How the popover says a size match in words; # is the other tile's name. */
const MATCH_WORDS = {
	Width: { "=": "Same width as #", "½": "Half as wide as #", "¼": "A quarter as wide as #", "¾": "Three quarters as wide as #" },
	Height: { "=": "Same height as #", "½": "Half as tall as #", "2×": "Twice as tall as #" },
};

export function sizeMatches(box, others, grid) {
	const found = [];
	for (const [axis, word, parts] of [["colspan", "Width", WIDTH_PARTS], ["rowspan", "Height", HEIGHT_PARTS]]) {
		const units = unitsOf(box[axis], grid);
		const match = others.flatMap(other => parts.map(([part, sign]) => ({ other, part, sign })))
			.find(({ other, part }) => Math.abs(unitsOf(other[axis], grid) * part - units) < 1e-9);
		if (match) found.push(MATCH_WORDS[word][match.sign].replace("#", match.other.name));
	}
	return found;
}

/** Guide lines where box's edges or centre line up with another tile's, in cells from the panel's top left.
 * [{ axis: "x" | "y", at, from, to }]: a vertical line (x) at `at` from `from` to `to`, and so on. */
export function guides(box, others) {
	const lines = new Map();
	const edges = (start, span) => [start - 1, start - 1 + span, start - 1 + span / 2];
	for (const other of others) {
		for (const [axis, pos, span, across, acrossSpan] of [["x", "col", "colspan", "row", "rowspan"], ["y", "row", "rowspan", "col", "colspan"]]) {
			const mine = edges(box[pos], box[span]), theirs = edges(other[pos], other[span]);
			for (let i = 0; i < 3; i++) {
				if (mine[i] !== theirs[i]) continue;
				const from = Math.min(box[across], other[across]) - 1;
				const to = Math.max(box[across] + box[acrossSpan], other[across] + other[acrossSpan]) - 1;
				const key = `${axis}${mine[i]}`, line = lines.get(key);
				lines.set(key, line ? { ...line, from: Math.min(line.from, from), to: Math.max(line.to, to) } : { axis, at: mine[i], from, to });
			}
		}
	}
	return [...lines.values()];
}

/** Whole units free beside box in its rows: to the nearest tile or the panel edge (lastCol is the last
 * usable column). next is the column where the next tile (or the panel edge) starts on the right. */
export function freeSpace(box, others, lastCol, grid) {
	const sameRows = others.filter(o => o.row < box.row + box.rowspan && box.row < o.row + o.rowspan);
	const end = box.col + box.colspan;
	const next = Math.min(lastCol + 1 + grid.gap, ...sameRows.filter(o => o.col >= end).map(o => o.col));
	const before = Math.max(grid.start - grid.gap, ...sameRows.filter(o => o.col + o.colspan <= box.col).map(o => o.col + o.colspan));
	return { left: Math.max(0, (box.col - before - grid.gap) / grid.step), right: Math.max(0, (next - end - grid.gap) / grid.step), next };
}
