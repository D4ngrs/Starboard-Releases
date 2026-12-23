// Run by tests/test_snap_js.py with Node. The overlay's snap grid (spec 2026-12-21 part 8, and the user's changes of
// 2026-12-21: fine snap steps, bold cell borders around the game's panels, dotted centre lines on bold borders, columns
// that grow toward the screen edges like the slant).
import assert from "node:assert/strict";
import { columnIndex, columnX, gameHudGrid, gridLines, rowOffset, rowY, snapPoint } from "../../src/web/overlay-grid.js";

const S = { overlay_scale: 1, overlay_grid_step_x: 123, overlay_grid_step_y: 158, overlay_grid_origin_x: 110, overlay_grid_origin_y: 1292, overlay_grid_fine: 8 };
const near = (a, b, tolerance = 1e-6) => Math.abs(a - b) < tolerance;
const whole = v => near(v, Math.round(v), 1e-6);

// "Game HUD" default at 3440x1440, size 1: the centre of the game's panel, measured in a full screenshot.
const grid = gameHudGrid(3440, 1440, S);
assert.equal(grid.fine, 8);
assert.equal(grid.originX, 110); assert.equal(grid.originY, 1292);
assert.equal(grid.centerX, 1720); assert.equal(grid.centerY, 720);
assert.equal(gameHudGrid(3440, 1440, { ...S, overlay_grid_fine: undefined }).fine, 8);  // older settings

// Columns are counted from the centre line (a bold border, 0) outward, mirrored left and right.
assert.equal(columnIndex(grid, 1720), 0);
assert.ok(near(columnIndex(grid, 110), -13.5));           // the game's panel sits exactly in the middle of a cell
assert.ok(near(columnX(grid, -13.5), 110));
assert.ok(near(columnX(grid, 5) - 1720, 1720 - columnX(grid, -5)));
assert.ok([-20, -13.5, -3.25, 0, 7, 13.5].every(c => near(columnIndex(grid, columnX(grid, c)), c)));
// They grow toward the edges: the game's own 123 px at its panels, narrower at the centre.
const width = c => columnX(grid, c + 1) - columnX(grid, c);
assert.ok(near(width(-14), 123, 0.5), String(width(-14)));
assert.ok(width(-1) < 118 && width(-1) > 110, String(width(-1)));
assert.ok(width(-14) > width(-8) && width(-8) > width(-1));
// The game's other panel spots (it reorders its panels), 123 px apart, land within 1.5 px of a cell middle.
assert.ok(near(columnX(grid, -12.5), 110 + 123, 1.5) && near(columnX(grid, -11.5), 110 + 246, 1.5));
// Other screens: still exact at the game's panel and the centre.
const g = gameHudGrid(1920, 1080, S);
assert.equal(g.originX, 82.5); assert.equal(g.originY, 1080 - (1440 - 1292) * 0.75); assert.equal(g.centerX, 960);
assert.ok(whole(columnIndex(g, 82.5) - 0.5));
assert.ok(near(columnX(g, Math.round(columnIndex(g, 82.5) - 0.5) + 0.5) - columnX(g, Math.round(columnIndex(g, 82.5) - 0.5) - 0.5), 92.25, 0.5));
// Size 1.5: the cells grow with the panels, but the anchor stays on the game's panel, which our Size doesn't move
// (spec part 8; review 2026-12-21).
const big = gameHudGrid(3440, 1440, { ...S, overlay_scale: 1.5 });
assert.equal(big.originX, 110); assert.equal(big.originY, 1292);
assert.ok(whole(columnIndex(big, 110) - 0.5));
assert.ok(near(columnX(big, columnIndex(big, 110) + 0.5) - columnX(big, columnIndex(big, 110) - 0.5), 184.5, 1));
// Rows: even, whole rows plus a half from the game's row to the centre (the game shows one row).
assert.ok(near(grid.stepY, 158, 6) && whole((grid.originY - grid.centerY) / grid.stepY - 0.5));

// Rows follow the slant: flat at the screen centre and on the vertical centre line, lower toward the lower-left edge.
assert.equal(rowOffset(1720, 1292, 3440, 1440, -6.5, 6.5), 0);
assert.ok(rowOffset(110, 1292, 3440, 1440, -6.5, 6.5) > 60);
assert.ok(Math.abs(rowOffset(110, 720, 3440, 1440, -6.5, 6.5)) < 1);
assert.ok(rowOffset(110, 100, 3440, 1440, -6.5, 6.5) < 0);
assert.equal(rowY(110, 1292, grid, 3440, 1440, -6.5, 6.5), 1292);
assert.ok([0, 500, 1720, 3440].every(x => near(rowY(x, 720, grid, 3440, 1440, -6.5, 6.5), 720)));

// Fine snapping: the nearest fine column (an eighth of a cell), then the nearest fine row there.
const dy = grid.stepY / 8;
const at = (q, x, y) => near(q.x, x) && near(q.y, y);
assert.ok(at(snapPoint(112, 1295, grid, 3440, 1440, 0, 0), 110, 1292));
assert.ok(at(snapPoint(1718, 723, grid, 3440, 1440, -6.5, 6.5), 1720, 720));
const p = snapPoint(240, 1290, grid, 3440, 1440, -6.5, 6.5);
assert.ok(whole(columnIndex(grid, p.x) * 8) && Math.abs(p.x - 240) < 9);
const fineRows = [...Array(80).keys()].map(r => rowY(p.x, 1292 - (r - 10) * dy, grid, 3440, 1440, -6.5, 6.5));
assert.ok(fineRows.some(y => near(y, p.y)) && Math.abs(p.y - 1290) <= dy);

// Steep slant and many fine steps: rows near the centre sit far from their flat height; a drop still lands on the
// fine row nearest to where it was dropped (review 2026-12-21).
const steep = gameHudGrid(3440, 1440, { ...S, overlay_grid_fine: 16 });
const steepDy = steep.stepY / 16;
for (const [x, y] of [[1500, 1100], [1700, 300], [600, 1250]]) {
	const q = snapPoint(x, y, steep, 3440, 1440, -15, 15);
	assert.ok(Math.abs(q.y - y) <= steepDy, `${x},${y} -> ${q.y}`);
}

// Lines: fine on every snap step, bold on cell borders, the centre lines on bold borders.
const lines = gridLines(grid, 3440, 1440, -6.5, 6.5);
assert.deepEqual(lines.center, { x: 1720, y: 720 });
const colAt = x => lines.columns.find(col => near(col.x, x, 1e-6));
assert.equal(colAt(1720).major, true);
assert.equal(colAt(110).major, false);
assert.equal(colAt(columnX(grid, -13)).major, true);
assert.equal(colAt(columnX(grid, -13.125)).major, false);
assert.ok(lines.columns.every(col => col.x >= 0 && col.x <= 3440));
assert.ok(lines.rows.every(row => row.points.length === 101));
const rowWith = b => lines.rows.find(row => row.points.every(([x, y]) => near(y, rowY(x, b, grid, 3440, 1440, -6.5, 6.5))));
assert.equal(rowWith(1292).major, false);
assert.equal(rowWith(1292 - grid.stepY / 2).major, true);
assert.equal(rowWith(720).major, true);

console.log("overlay grid ok");
