// Custom tiles (user, 2026-12-23): a shell around info tiles, so that several look like one. The widget is
// { kind: "info", tile: "combo", tiles: [{ tile, parts?, graph?, x, y, w, h }, ...] }, places in cells from the shell's
// corner. The player moves and sizes the tiles inside freely; what keeps it tidy: whole cells, inside the shell, never one
// over another. So that separating undoes combining, a tile inside keeps the size it had by itself (`was`), and the shell the
// size it had before it grew (`own`) and whether it was made from an ordinary tile (`merged`). Pure: Node tests import it.

export const COMBO = "combo", MOST = 8, EMPTY_NAME = "Custom tile";
const LEAST = 2;  // cells a tile inside has at least, both ways
export const isCombo = widget => Boolean(widget) && widget.tile === COMBO;
/** The settings of a tile that move with it, into a shell and out again. */
export const kept = ({ tile, parts, text, graph, activity, display }) => ({ tile, ...(parts && { parts }), ...(text && { text }), ...(graph && { graph }), ...(activity && { activity }), ...(display && { display }) });
const boxed = (tile, { x, y, w, h }) => ({ ...kept(tile), x, y, w, h, ...(tile.was && { was: tile.was }) });
/** The tiles a widget holds: its own, or a shell's. */
export const tilesOf = widget => isCombo(widget) ? widget.tiles || [] : [boxed(widget, { x: 0, y: 0, w: widget.colspan, h: widget.rowspan })];
/** The next size on the page's grid of units (2 cells, 1 apart). */
export const unitSize = cells => Math.ceil((cells + 1) / 3) * 3 - 1;

const over = (a, b, air = 0) => a.x < b.x + b.w + air && b.x < a.x + a.w + air && a.y < b.y + b.h + air && b.y < a.y + a.h + air;
const inside = (box, cols, rows) => box.x >= 0 && box.y >= 0 && box.x + box.w <= cols && box.y + box.h <= rows;
/** How far the tiles reach. */
export const extent = tiles => ({ w: Math.max(LEAST, ...tiles.map(t => t.x + t.w)), h: Math.max(LEAST, ...tiles.map(t => t.y + t.h)) });

/** The tiles as widgets of their own for drawing: { id, colspan, rowspan, box, ... } in cells. */
export function comboParts(widget) {
	return tilesOf(widget).map((tile, i) => ({ ...kept(tile), kind: "info", id: `${widget.id}/${i}`, colspan: tile.w, rowspan: tile.h, box: tile }));
}

/** The free place for a tile of w x h nearest to `at` (else the first in reading order), with air around it if possible. */
function freePlace(tiles, w, h, cols, rows, at = null) {
	for (const air of [1, 0]) {
		let best = null, least = Infinity;
		for (let y = 0; y + h <= rows; y++) for (let x = 0; x + w <= cols; x++) {
			const far = at ? Math.hypot(x - at.x, y - at.y) : y * 1000 + x;
			if (far < least && !tiles.some(tile => over({ x, y, w, h }, tile, air))) [best, least] = [{ x, y, w, h }, far];
		}
		if (best) return best;
	}
	return null;
}

/** Every way to put n tiles into rows, in their order: [2, 1] is two above one. */
function rowsOf(n) {
	if (!n) return [[]];
	return Array.from({ length: n }, (_, i) => i + 1).flatMap(first => rowsOf(n - first).map(rest => [first, ...rest]));
}

/** Fill cols x rows with tiles of these usual sizes { w, h }: boxes in whole cells. Rows share the height and the tiles of a
 * row its width by their sizes; the way that draws the smallest one largest wins. null: too small for them. */
export function arrange(sizes, cols, rows) {
	let best = null, most = 0;
	for (const counts of rowsOf(sizes.length)) {
		let next = 0, y = 0, least = Infinity;
		const lines = counts.map(count => sizes.slice(next, next += count)), highs = lines.map(line => Math.max(...line.map(size => size.h)));
		const total = highs.reduce((a, b) => a + b, 0), boxes = [];
		lines.forEach((line, i) => {
			const bottom = y + rows * highs[i] / total, wide = line.reduce((sum, size) => sum + size.w, 0);
			let x = 0;
			for (const size of line) {
				const right = x + cols * size.w / wide;
				const box = { x: Math.round(x), y: Math.round(y), w: Math.round(right) - Math.round(x), h: Math.round(bottom) - Math.round(y) };
				boxes.push(box);
				least = Math.min(least, box.w < LEAST || box.h < LEAST ? 0 : Math.min(box.w / size.w, box.h / size.h));
				x = right;
			}
			y = bottom;
		});
		if (least > most * 1.001) [best, most] = [boxes, least];
	}
	return best;
}

/** Let the tiles fill the shell. usual(tile): { w, h }. False when it is too small. */
export function fill(widget, usual) {
	const boxes = arrange(widget.tiles.map(tile => usual(tile.tile)), widget.colspan, widget.rowspan);
	if (!boxes) return false;
	widget.tiles = widget.tiles.map((tile, i) => boxed(tile, boxes[i]));
	return true;
}

/** One direction of resizeShell. tiles: { at, size, cross, across }: place and size in this direction and in the other one. */
function resizeAlong(tiles, from, to) {
	const all = tiles.map((_, i) => i), end = i => tiles[i].at + tiles[i].size;
	const beside = (i, j) => tiles[i].cross < tiles[j].cross + tiles[j].across && tiles[j].cross < tiles[i].cross + tiles[i].across;
	const after = all.map(i => all.filter(j => j !== i && beside(i, j) && tiles[j].at >= end(i))), before = all.map(i => all.filter(j => after[j].includes(i)));
	const forth = [...all].sort((i, j) => tiles[i].at - tiles[j].at), back = [...forth].reverse();
	const size = tiles.map(tile => tile.size), at = tiles.map(tile => tile.at);
	if (to > from) {
		// What reaches from edge to edge without a gap still does. A tile at the far edge stays there, the rest where it is.
		const near = [], far = [], edge = value => Math.round(value * to / from);
		for (const i of forth) near[i] = !tiles[i].at || before[i].some(j => near[j] && end(j) === tiles[i].at);
		for (const i of back) far[i] = end(i) === from || after[i].some(j => far[j] && tiles[j].at === end(i));
		for (const i of all) {
			if (near[i] && far[i]) [at[i], size[i]] = [edge(tiles[i].at), edge(end(i)) - edge(tiles[i].at)];
			else if (far[i]) at[i] += to - from;
		}
	}
	// Tiles in a line with no space left between them get smaller, a cell at a time, the one that keeps the largest share first.
	for (;;) {
		const lead = [], rest = [];  // the cells the tiles before and after one need
		for (const i of forth) lead[i] = Math.max(0, ...before[i].map(j => lead[j] + size[j]));
		for (const i of back) rest[i] = Math.max(0, ...after[i].map(j => rest[j] + size[j]));
		const need = i => lead[i] + size[i] + rest[i], most = Math.max(0, ...all.map(need));
		if (most <= to) break;
		const line = [];  // one line of tiles that needs the most
		for (let i = forth.find(j => !lead[j] && need(j) === most); i !== undefined; i = after[i].find(j => size[j] + rest[j] === rest[i])) line.push(i);
		const can = line.filter(i => size[i] > Math.min(LEAST, tiles[i].size));
		if (!can.length) return null;
		const left = i => (size[i] - 1) / tiles[i].size;
		size[can.reduce((best, i) => left(i) > left(best) ? i : best)]--;
	}
	// The edge pushes the tiles, and they push each other.
	for (const i of forth) at[i] = Math.max(at[i], ...before[i].map(j => at[j] + size[j]));
	for (const i of back) at[i] = Math.min(at[i], ...[to, ...after[i].map(j => at[j])].map(limit => limit - size[i]));
	return all.map(i => ({ at: at[i], size: size[i] }));
}

/** The shell leads, sized from `from` to `to` ({ w, h } in cells): its edges push the tiles through the free space; only where
 * none is left they get smaller (user, 2026-12-24). null: a tile would get too small. */
export function resizeShell(tiles, from, to) {
	const wide = resizeAlong(tiles.map(tile => ({ at: tile.x, size: tile.w, cross: tile.y, across: tile.h })), from.w, to.w);
	const next = wide && tiles.map((tile, i) => ({ ...tile, x: wide[i].at, w: wide[i].size }));
	const high = next && resizeAlong(next.map(tile => ({ at: tile.y, size: tile.h, cross: tile.x, across: tile.w })), from.h, to.h);
	return high && next.map((tile, i) => ({ ...tile, y: high[i].at, h: high[i].size }));
}

/** A shell the page made smaller than its tiles need (a phone is narrow): they share what is left. */
export function settle(widget, usual) {
	// Left over from the first version, which kept the shell when tiles were separated: one tile that fills it, and no `was`.
	if (isCombo(widget) && widget.tiles && widget.tiles.length === 1) {
		const [tile] = widget.tiles;
		if (!tile.was && tile.w === widget.colspan && tile.h === widget.rowspan) {
			for (const key of ["tiles", "own", "merged"]) delete widget[key];
			Object.assign(widget, kept(tile));
		}
	}
	if (isCombo(widget) && !(widget.tiles || (widget.tiles = [])).every(tile => inside(tile, widget.colspan, widget.rowspan))) fill(widget, usual);
}

const nameOf = (tiles, labelOf) => tiles.map(tile => labelOf(tile.tile).replace(/\s*\(.*\)$/, "")).join(" + ") || EMPTY_NAME;

/** Change a widget's tiles; its name follows them unless the player gave it one. */
function renamed(widget, labelOf, apply) {
	const own = [nameOf(tilesOf(widget), labelOf), labelOf(widget.tile), "", undefined].includes(widget.label), result = apply();
	if (own) widget.label = nameOf(tilesOf(widget), labelOf);
	return result;
}

/** The tile with its present size kept as its size by itself, unless it knows that already. */
export const withSize = tile => ({ ...tile, was: tile.was || { w: tile.w, h: tile.h } });

/** Make an ordinary tile a shell with that tile in it, looking the same. */
export function toShell(widget, labelOf) {
	if (isCombo(widget)) return;
	renamed(widget, labelOf, () => {
		const tiles = tilesOf(widget).map(withSize);
		for (const key of ["parts", "text", "graph", "activity", "display"]) delete widget[key];
		Object.assign(widget, { tile: COMBO, tiles, merged: true, own: { colspan: widget.colspan, rowspan: widget.rowspan } });
	});
}

/** After a tile was taken out: the last one in a shell made by combining is an ordinary tile again, with its size from
 * before; any other shell gives back what it grew, as far as its tiles let it. fits(col, row, colspan, rowspan): room on the page. */
export function shrinkBack(widget, labelOf, fits) {
	const { tiles, own, col, row, colspan, rowspan } = widget;
	if (widget.merged && tiles.length === 1) {
		const [tile] = tiles, size = tile.was || tile, w = unitSize(size.w), h = unitSize(size.h), named = widget.label !== nameOf(tiles, labelOf);
		const near = (at, span, all) => Math.max(0, Math.min(Math.round(at / 3) * 3, all - span));  // where it stands now, inside the shell
		const spot = [[col + near(tile.x, w, colspan), row + near(tile.y, h, rowspan)], [col, row]].find(([c, r]) => fits(c, r, w, h));
		if (spot) {
			for (const key of ["tiles", "own", "merged"]) delete widget[key];
			Object.assign(widget, kept(tile), { col: spot[0], row: spot[1], colspan: w, rowspan: h }, named ? {} : { label: labelOf(tile.tile) });
			return;
		}
	}
	if (!own) return;
	const reach = tiles.length ? extent(tiles) : { w: 0, h: 0 };
	const trim = (now, before, end, start) => {  // off the end first, then off the empty start, in whole units
		const size = Math.min(now, Math.max(before, unitSize(end))), off = Math.min(Math.floor(start / 3) * 3, Math.max(0, size - before));
		return [size - off, off];
	};
	const [w, x] = trim(colspan, own.colspan, reach.w, Math.min(...tiles.map(t => t.x), reach.w)), [h, y] = trim(rowspan, own.rowspan, reach.h, Math.min(...tiles.map(t => t.y), reach.h));
	Object.assign(widget, { col: col + x, row: row + y, colspan: w, rowspan: h, tiles: tiles.map(tile => ({ ...tile, x: tile.x - x, y: tile.y - y })) });
}

/** Put a tile { tile, w, h, ... } into a shell, at `at` when that is free. With no free place the shell grows if
 * room(cols, rows) allows it (it returns how many cells are added before the tiles, { x, y }, or null), else the tile gets smaller, else all of them share the shell. Returns why not, or null. */
export function put(widget, item, labelOf, { at = null, room = () => null } = {}) {
	const { colspan: cols, rowspan: rows } = widget, tiles = [...widget.tiles];
	item = withSize(item);
	if (tiles.length >= MOST) return `At most ${MOST} tiles fit into one`;
	const add = place => renamed(widget, labelOf, () => { widget.tiles = [...tiles, boxed(item, place)]; return null; });
	const reach = extent(tiles), air = 1;
	for (const part of [1, 0.85, 0.7, 0.55]) {  // as large as it can stay: in the free space, else with a larger shell
		const w = Math.max(LEAST, Math.round(item.w * part)), h = Math.max(LEAST, Math.round(item.h * part)), place = freePlace(tiles, w, h, cols, rows, at);
		if (place) return add(place);
		const larger = (tiles.length ? [[reach.w + air + w, h], [w, reach.h + air + h]] : [[w, h]])
			.map(([c, r]) => [Math.max(cols, unitSize(c)), Math.max(rows, unitSize(r))]).sort((a, b) => a[0] * a[1] - b[0] * b[1]);
		for (const [c, r] of larger) {
			const shift = room(c, r);
			if (!shift) continue;
			Object.assign(widget, { own: widget.own || { colspan: cols, rowspan: rows }, colspan: c, rowspan: r });
			const moved = tiles.map(tile => ({ ...tile, x: tile.x + shift.x, y: tile.y + shift.y }));
			const free = freePlace(moved, w, h, c, r, at && { x: at.x + shift.x, y: at.y + shift.y });
			if (free) tiles.splice(0, tiles.length, ...moved);  // else the room is on both sides of them: they stay in their corner
			return add(free || freePlace(tiles, w, h, c, r));
		}
	}
	const boxes = arrange([...tiles, item], cols, rows);
	if (!boxes) return "No room in it: make the custom tile larger first";
	return renamed(widget, labelOf, () => { widget.tiles = [...tiles, item].map((tile, i) => boxed(tile, boxes[i])); return null; });
}

/** Take tile i out. Returns it. */
export function takeOut(widget, i, labelOf) {
	return renamed(widget, labelOf, () => {
		const out = widget.tiles[i];
		widget.tiles = widget.tiles.filter((_, at) => at !== i);
		return out;
	});
}

/** Which tile a dragged one is over. pointer: { x, y }; box: the dragged tile; spots: [{ item, home, now }], where each was
 * before the drag and where it stands since it made way (all in cells). The one under the pointer, else the one the
 * dragged tile covers most, by half of the smaller of the two at least. */
export function coveredBy(pointer, box, spots) {
	const holds = ({ x, y, w, h }) => pointer.x >= x && pointer.x < x + w && pointer.y >= y && pointer.y < y + h;
	const under = spots.find(spot => holds(spot.home)) || spots.find(spot => holds(spot.now));
	if (under) return under.item;
	const span = (a, wide, b, other) => Math.max(0, Math.min(a + wide, b + other) - Math.max(a, b));
	const share = ({ home }) => span(box.x, box.w, home.x, home.w) * span(box.y, box.h, home.y, home.h) / Math.min(box.w * box.h, home.w * home.h);
	const best = spots.map(spot => [share(spot), spot.item]).sort((a, b) => b[0] - a[0])[0];
	return best && best[0] >= 0.5 ? best[1] : null;
}

/** The tiles with tile i moved to x, y: over another one they swap places if both fit. null: it can't go there. */
export function moveInner(tiles, i, x, y, cols, rows) {
	const box = tiles[i], moved = { ...box, x: Math.max(0, Math.min(cols - box.w, x)), y: Math.max(0, Math.min(rows - box.h, y)) };
	const next = tiles.map((tile, at) => at === i ? moved : tile), hit = tiles.map((_, at) => at).filter(at => at !== i && over(moved, tiles[at]));
	if (!hit.length) return next;
	if (hit.length > 1) return null;
	const other = tiles[hit[0]], mx = moved.x + box.w / 2, my = moved.y + box.h / 2;
	if (mx < other.x || mx > other.x + other.w || my < other.y || my > other.y + other.h) return null;  // only touching it
	// Each takes the other's corner; beside each other, the second starts where the first now ends.
	const spots = [[{ x: other.x, y: other.y }, { x: box.x, y: box.y }]];
	if (other.y === box.y) spots.push(other.x > box.x ? [{ x: other.x + other.w - box.w, y: box.y }, { x: box.x, y: box.y }] : [{ x: other.x, y: box.y }, { x: box.x + box.w - other.w, y: box.y }]);
	if (other.x === box.x) spots.push(other.y > box.y ? [{ x: box.x, y: other.y + other.h - box.h }, { x: box.x, y: box.y }] : [{ x: box.x, y: other.y }, { x: box.x, y: box.y + box.h - other.h }]);
	for (const [mine, its] of spots) {
		const swapped = tiles.map((tile, at) => at === i ? { ...tile, ...mine } : at === hit[0] ? { ...tile, ...its } : tile);
		if (swapped.every((a, m) => inside(a, cols, rows) && swapped.every((b, n) => n <= m || !over(a, b)))) return swapped;
	}
	return null;
}

/** The corner a tile inside is sized by: bottom right, or top left where the shell's own corner is ("nw"): the two never meet. */
export const gripOf = ({ x, y, w, h }, cols, rows) => cols - x - w < 3 && rows - y - h < 3 ? "nw" : "se";

/** The tiles with tile i sized w x h, as far as the shell and the others leave room. grip: the corner that moves, the opposite one stays. */
export function resizeInner(tiles, i, w, h, cols, rows, grip = "se") {
	if (grip === "nw") {
		const turned = all => all.map(tile => ({ ...tile, x: cols - tile.x - tile.w, y: rows - tile.y - tile.h }));
		return turned(resizeInner(turned(tiles), i, w, h, cols, rows));
	}
	const box = { ...tiles[i] }, free = one => inside(one, cols, rows) && !tiles.some((tile, at) => at !== i && over(one, tile));
	for (const [key, want] of [["w", w], ["h", h]]) {
		let size = Math.max(LEAST, want);
		while (size > LEAST && !free({ ...box, [key]: size })) size--;
		if (free({ ...box, [key]: size })) box[key] = size;
	}
	if (box.w !== tiles[i].w || box.h !== tiles[i].h) delete box.was;  // sized by hand: that is its size now
	return tiles.map((tile, at) => at === i ? box : tile);
}
