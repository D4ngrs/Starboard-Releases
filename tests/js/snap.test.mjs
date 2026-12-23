// Run by tests/test_snap_js.py with Node. Units of 2x2 cells, 1 cell apart: positions 2 + 3k, spans 3n - 1.
import assert from "node:assert/strict";
import { snapPosition, snapSpan, guides, freeSpace, sizeMatches } from "../../src/web/snap.js";

const G = { start: 2, step: 3, gap: 1 };
const flight = { col: 14, row: 2, colspan: 20, rowspan: 5, name: "Flight" };  // 7 units wide
const gauge = { col: 2, row: 2, colspan: 5, rowspan: 5, name: "Health" };     // 2x2 units

// Moving: plain grid when nothing lines up nearby.
assert.equal(snapPosition(5.4, 5, [], G, 30).value, 5);
// Left edge pulls to Flight's left edge from 2 cells away (nearest grid spot is 11).
assert.equal(snapPosition(12.0, 11, [{ start: 14, span: 20 }], G, 30).value, 14);
// Right edge pulls to Flight's right edge (34 - 11 = 23).
assert.equal(snapPosition(21.2, 11, [{ start: 14, span: 20 }], G, 30).value, 23);
// Too far away: the grid wins.
assert.equal(snapPosition(8.1, 11, [{ start: 14, span: 20 }], G, 30).value, 8);
// Never off the grid, never past the last column.
for (let raw = 1; raw < 40; raw += 0.37) {
	const { value } = snapPosition(raw, 8, [{ start: 14, span: 20 }, { start: 2, span: 5 }], G, 26);
	assert.ok((value - 2) % 3 === 0 && value >= 2 && value <= 26, `pos ${raw} -> ${value}`);
}

// Resizing: same width as another tile.
let s = snapSpan(19.0, 2, [flight], "colspan", G, 35);
assert.deepEqual([s.span, s.label], [20, "= Flight"]);
// Half of a 4-unit tile is exact; half of a 7-unit tile is approximate.
const loc = { col: 2, row: 9, colspan: 11, rowspan: 5, name: "Location" };
s = snapSpan(5.5, 14, [loc], "colspan", G, 23);
assert.deepEqual([s.span, s.label], [5, "½ Location"]);
s = snapSpan(10.5, 2, [{ ...flight, col: 30 }], "colspan", G, 35);
assert.equal(s.label, "≈ ½ Flight");
assert.ok((s.span + 1) % 3 === 0);
// Height: double a gauge.
s = snapSpan(10.0, 2, [gauge], "rowspan", G, 47);
assert.deepEqual([s.span, s.label], [11, "2× Health"]);
// Edge: right edge reaches Flight's right edge.
s = snapSpan(30.5, 2, [flight], "colspan", G, 35);
assert.equal(s.span, 32);  // 2 + 32 = 34 = Flight's right edge
// Nothing near: whole units, no label.
s = snapSpan(13.8, 2, [], "colspan", G, 35);
assert.deepEqual([s.span, s.label], [14, null]);
// Max is respected.
assert.ok(snapSpan(50, 2, [flight], "colspan", G, 17).span <= 17);

// Guides: left edges line up -> one vertical line spanning both tiles.
const lines = guides({ col: 14, row: 9, colspan: 11, rowspan: 5 }, [flight]);
assert.ok(lines.some(l => l.axis === "x" && l.at === 13 && l.from === 1 && l.to === 13), JSON.stringify(lines));
assert.equal(guides({ col: 5, row: 20, colspan: 2, rowspan: 2 }, [flight]).length, 0);
// Free space beside a tile, in units: to the next tile in its rows, or to the panel edge (last col 36).
const fuel = { col: 2, row: 8, colspan: 11, rowspan: 5 }, heart = { col: 29, row: 8, colspan: 5, rowspan: 5 };
const mid = { col: 17, row: 8, colspan: 8, rowspan: 5 };  // 3 units at unit 5
assert.deepEqual(freeSpace(mid, [fuel, heart, flight], 36, G), { left: 1, right: 1, next: 29 });
assert.deepEqual(freeSpace({ col: 2, row: 30, colspan: 5, rowspan: 5 }, [fuel], 36, G), { left: 0, right: 10, next: 38 });

// Resizing pulls to widths that leave room for whole small tiles (an even number of units free).
s = snapSpan(9.6, 14, [], "colspan", G, 23, 29);  // 3.5 units; 3 units leaves 2 free -> preferred over 4 (1 free)
assert.deepEqual([s.span, s.label], [8, "2 units free"]);
s = snapSpan(14.0, 14, [], "colspan", G, 23, 29);  // 5 units: fills up to the next tile, nothing free
assert.deepEqual([s.span, s.label], [14, null]);
// The popover says in words which tiles this one matches.
const box = { col: 1, row: 1, colspan: 5, rowspan: 11, name: "Me" };
assert.deepEqual(sizeMatches(box, [loc, { ...gauge, name: "Health" }], G),
	["Half as wide as Location", "Twice as tall as Location"]);
assert.deepEqual(sizeMatches({ ...box, rowspan: 5 }, [{ ...gauge, name: "Health" }], G),
	["Same width as Health", "Same height as Health"]);
console.log("snap ok");
