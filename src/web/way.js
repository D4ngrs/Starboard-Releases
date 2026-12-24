// How tiles make way for one that is dragged. Boxes are { col, row, colspan, rowspan }. Pure: Node tests import it.

const over = (a, b) => a.col < b.col + b.colspan && b.col < a.col + a.colspan && a.row < b.row + b.rowspan && b.row < a.row + a.rowspan;
const holdsMiddle = (a, b) => {  // is b's middle in a?
	const col = b.col + b.colspan / 2, row = b.row + b.rowspan / 2;
	return col >= a.col && col < a.col + a.colspan && row >= a.row && row < a.row + a.rowspan;
};
const clear = (boxes, page) => boxes.every((a, i) => a.col + a.colspan - 1 <= page.lastCol && a.row + a.rowspan - 1 <= page.lastRow && boxes.every((b, j) => j <= i || !over(a, b)));

/** Phone home screen (One UI) style: it takes the target's slot, those between move one slot toward the gap it left. */
function shift(boxes, i, target, page) {
	const order = boxes.map((_, n) => n).sort((a, b) => boxes[a].row - boxes[b].row || boxes[a].col - boxes[b].col), slots = order.map(n => boxes[n]);
	const to = order.indexOf(target);
	order.splice(order.indexOf(i), 1);
	order.splice(to, 0, i);
	const next = [];
	order.forEach((n, at) => { next[n] = { ...boxes[n], col: slots[at].col, row: slots[at].row }; });
	return clear(next, page) ? next : null;
}

/** Those under it go to the nearest free place, which may be the one it left; all others stay. Works for any sizes. */
function push(boxes, i, spot, hit, page) {
	const next = [...boxes], placed = boxes.map((_, n) => n).filter(n => n !== i && !hit.includes(n)).map(n => boxes[n]);
	next[i] = spot;
	placed.push(spot);
	const end = Math.max(...boxes.map(box => box.row + box.rowspan)) + spot.rowspan + 1;
	for (const n of [...hit].sort((a, b) => boxes[b].colspan * boxes[b].rowspan - boxes[a].colspan * boxes[a].rowspan)) {  // large ones first
		const home = boxes[n];
		let best = null, least = Infinity;
		for (let row = page.start; row <= end && row + home.rowspan - 1 <= page.lastRow; row += page.step) for (let col = page.start; col + home.colspan - 1 <= page.lastCol; col += page.step) {
			const far = Math.hypot(col - home.col, row - home.row), box = { ...home, col, row };
			if (far < least && !placed.some(other => over(box, other))) [best, least] = [box, far];
		}
		if (!best) return null;
		next[n] = best;
		placed.push(best);
	}
	return next;
}

const end = box => box.col + box.colspan, middle = box => box.col + box.colspan / 2;

/** Dragged along its own row: those it has passed close the gap it left, whatever their widths. */
function slide(boxes, i, spot, row, page) {
	const home = boxes[i], right = spot.col > home.col, at = middle(spot);
	const passed = boxes.map((_, n) => n).filter(n => n !== i && boxes[n].row === row && (right ? boxes[n].col > home.col && at >= boxes[n].col : boxes[n].col < home.col && at < end(boxes[n])));
	if (!passed.length) return null;
	const by = (home.colspan + page.gap) * (right ? -1 : 1), next = [...boxes];
	for (const n of passed) next[n] = { ...boxes[n], col: boxes[n].col + by };
	next[i] = { ...home, col: right ? Math.max(...passed.map(n => end(boxes[n]))) - home.colspan : Math.min(...passed.map(n => boxes[n].col)) };
	return clear(next, page) ? next : null;
}

/** Put in between: it stands after those left of its middle, and those to the right slide on as far as needed. */
function insert(boxes, i, spot, beside, page) {
	const left = beside.filter(n => middle(boxes[n]) < middle(spot)), right = beside.filter(n => !left.includes(n));
	const row = boxes[(right.length ? right : left)[0]].row;
	const col = left.length ? Math.max(...left.map(n => end(boxes[n]) + page.gap)) : right.length ? Math.min(spot.col, ...right.map(n => boxes[n].col)) : spot.col;
	const next = [...boxes], fixed = [i];
	next[i] = { ...spot, col, row };
	// From left to right, so that each has reached its place before it moves the next one.
	for (const n of boxes.map((_, n) => n).filter(n => n !== i && !left.includes(n) && end(boxes[n]) > col).sort((a, b) => boxes[a].col - boxes[b].col)) {
		const pushers = fixed.map(m => next[m]).filter(m => over({ ...next[n], col: m.col, colspan: 1 }, m) && end(m) + page.gap > next[n].col && end(next[n]) + page.gap > m.col);
		if (pushers.length) {
			next[n] = { ...next[n], col: Math.max(...pushers.map(m => end(m) + page.gap)) };
			fixed.push(n);
		}
	}
	return clear(next, page) ? next : null;
}

/** Where all boxes go when box i is dragged to col, row. page: { start, step, gap, lastCol, lastRow }; without a gap
 * (the button pages) nothing is put in between. null: it can't go there,
 * or it only touches others (its middle isn't over one, nor the middle of one under it). */
export function makeWay(boxes, i, col, row, page) {
	const spot = { ...boxes[i], col, row }, hit = boxes.map((_, n) => n).filter(n => n !== i && over(spot, boxes[n]));
	if (!hit.length) return boxes.map((box, n) => n === i ? spot : box);
	const height = row + spot.rowspan / 2, level = air => page.gap ? hit.filter(n => height >= boxes[n].row - air && height < boxes[n].row + boxes[n].rowspan + air) : [];
	let beside = level(0);
	if (!beside.length) beside = level(page.gap).filter((n, _, all) => boxes[n].row === boxes[all[0]].row);  // half a row off: the first row counts
	if (beside.length) {
		if (!hit.some(n => holdsMiddle(boxes[n], spot) || holdsMiddle(spot, boxes[n]))) {  // only touching: right next to it, if that is free
			for (const n of beside) {
				const next = [...boxes];
				next[i] = { ...spot, row: boxes[n].row, col: middle(boxes[n]) < middle(spot) ? end(boxes[n]) + page.gap : boxes[n].col - page.gap - spot.colspan };
				if (next[i].col >= page.start && clear(next, page)) return next;
			}
		}
		const same = beside.find(n => boxes[n].row === boxes[i].row), moved = same !== undefined && slide(boxes, i, spot, boxes[same].row, page) || insert(boxes, i, spot, beside, page);
		if (moved) return moved;
	}
	const target = hit.find(n => holdsMiddle(boxes[n], spot));
	const shifted = target === undefined ? null : shift(boxes, i, target, page);
	if (shifted) return shifted;
	return hit.some(n => holdsMiddle(boxes[n], spot) || holdsMiddle(spot, boxes[n])) ? push(boxes, i, spot, hit, page) : null;
}
