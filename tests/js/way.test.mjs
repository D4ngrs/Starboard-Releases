// Run by tests/test_snap_js.py with Node.
import assert from "node:assert/strict";
import { makeWay } from "../../src/web/way.js";

const page = { start: 2, step: 3, gap: 1, lastCol: 36, lastRow: Infinity }, box = (col, row, colspan = 5, rowspan = 5) => ({ col, row, colspan, rowspan });
const at = boxes => boxes && boxes.map(b => [b.col, b.row]);
// Free: only it moves. Same sizes: the ones between move up one slot, as on a phone.
assert.deepEqual(at(makeWay([box(2, 2), box(8, 2)], 0, 20, 2, page)), [[20, 2], [8, 2]]);
assert.deepEqual(at(makeWay([box(2, 2), box(8, 2), box(14, 2)], 0, 14, 2, page)), [[14, 2], [2, 2], [8, 2]]);
// Along its row, also past a tile of another size, and back.
assert.deepEqual(at(makeWay([box(2, 2), box(8, 2, 11), box(20, 2)], 0, 20, 2, page)), [[20, 2], [2, 2], [14, 2]]);
assert.deepEqual(at(makeWay([box(2, 2), box(8, 2, 11), box(20, 2)], 2, 2, 2, page)), [[8, 2], [14, 2], [2, 2]]);
// In between two (the user's case: contract from below, between shields and fuel): the ones to the right slide on.
const wide = { ...page, lastCol: 60 }, bars = [box(2, 32, 14), box(17, 32, 14), box(11, 41, 11)];
for (const col of [8, 11, 14, 17]) for (const row of [32, 35]) assert.deepEqual(at(makeWay(bars, 2, col, row, wide)), [[2, 32], [29, 32], [17, 32]], `${col} ${row}`);
assert.deepEqual(at(makeWay([...bars, box(32, 32), box(50, 32)], 2, 17, 32, wide)), [[2, 32], [29, 32], [17, 32], [44, 32], [50, 32]]);
// No room to slide: the one under it goes to the nearest free place.
assert.deepEqual(at(makeWay(bars, 2, 17, 32, { ...page, lastCol: 34 }))[0], [2, 32]);
// Only touching one with room beside it: right next to it, nothing else moves.
assert.deepEqual(at(makeWay([box(20, 2), box(2, 8)], 1, 17, 2, page)), [[20, 2], [14, 2]]);
// A large one over small ones: all of them make way; the page may grow down, a phone's screen has an end.
const crowd = [box(2, 8, 29, 11), box(2, 2), box(8, 2), box(14, 2)], moved = makeWay(crowd, 0, 2, 2, page);
assert.deepEqual(at(moved)[0], [2, 2]);
const phone = { ...page, lastCol: 18, lastRow: 12 };
assert.deepEqual(at(makeWay([box(2, 2, 11, 11), box(14, 2, 5, 11)], 1, 5, 2, phone)), [[8, 2], [2, 2]]);
assert.equal(makeWay([box(2, 2, 17), box(2, 8), box(8, 8)], 1, 8, 2, phone), null);
assert.deepEqual(at(makeWay([box(2, 2), box(8, 2, 11)], 0, 5, 2, page)), [[2, 2], [8, 2]]);
// Buttons (no gap): only touching another one moves nothing.
assert.equal(makeWay([box(2, 2), box(8, 2, 11)], 0, 5, 2, { ...page, gap: 0 }), null);
// Over one and touching two more: all three make way.
const three = makeWay([box(8, 2, 17), box(5, 8), box(11, 8, 11), box(23, 8)], 0, 8, 8, page);
assert.deepEqual([three[0].col, three[0].row], [8, 8]);
// Never one over another, never off the page.
let seed = 5;
const any = n => (seed = seed * 16807 % 2147483647) % n;
let boxes = [box(2, 2), box(8, 2, 11), box(20, 2, 5, 11), box(2, 8, 17, 11), box(26, 2, 11), box(2, 20), box(8, 20), box(14, 20, 23, 5)], moves = 0;
for (let n = 0; n < 3000; n++) {
	const i = any(boxes.length), next = makeWay(boxes, i, 2 + 3 * any(Math.floor((36 - boxes[i].colspan) / 3) + 1), 2 + 3 * any(12), page);
	if (!next) continue;
	moves++;
	for (const [k, a] of next.entries()) {
		assert.ok(a.col >= 2 && a.row >= 2 && a.col + a.colspan - 1 <= 36 && a.colspan === boxes[k].colspan);
		for (const b of next.slice(k + 1)) assert.ok(a.col >= b.col + b.colspan || b.col >= a.col + a.colspan || a.row >= b.row + b.rowspan || b.row >= a.row + a.rowspan);
	}
	boxes = next;
}
assert.ok(moves > 1000);
console.log("way ok");
