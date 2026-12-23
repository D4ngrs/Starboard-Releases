// Run by tests/test_snap_js.py with Node.
import assert from "node:assert/strict";
import { moveGroup, inBox } from "../../src/web/group.js";

const box = (col, row, colspan = 5, rowspan = 5) => ({ col, row, colspan, rowspan });
const group = [box(2, 2), box(8, 2)];  // two 2x2 gauges side by side
const others = [box(2, 11, 11, 5)];    // a wide tile below them
const LAST = 36;

// Moves every marked tile by the same amount.
assert.deepEqual(moveGroup(group, others, 3, 0, LAST), [{ col: 5, row: 2 }, { col: 11, row: 2 }]);
// Kept inside the panel: the move is cut short at the edges instead of refused.
assert.deepEqual(moveGroup(group, others, -9, -9, LAST), [{ col: 1, row: 1 }, { col: 7, row: 1 }]);
assert.deepEqual(moveGroup(group, others, 40, 0, LAST), [{ col: 26, row: 2 }, { col: 32, row: 2 }]);  // right edge 36
// Landing on a tile that isn't marked: refused (null), the group stays where it last fit.
assert.equal(moveGroup(group, others, 0, 9, LAST), null);
// Below the other tile is free again.
assert.deepEqual(moveGroup(group, others, 0, 15, LAST), [{ col: 2, row: 17 }, { col: 8, row: 17 }]);
// Selection box (cells, any corner first): every tile it touches, like the Windows desktop.
const tiles = [box(2, 2), box(8, 2), box(2, 11, 11, 5)];
assert.deepEqual(inBox({ col: 1, row: 1, col2: 3, row2: 3 }, tiles), [tiles[0]]);
assert.deepEqual(inBox({ col: 10, row: 3, col2: 3, row2: 3 }, tiles), [tiles[0], tiles[1]]);  // dragged right to left
assert.deepEqual(inBox({ col: 7, row: 7, col2: 7, row2: 10 }, tiles), []);  // the gap between them
assert.deepEqual(inBox({ col: 12, row: 15, col2: 12, row2: 15 }, tiles), [tiles[2]]);
console.log("group ok");
