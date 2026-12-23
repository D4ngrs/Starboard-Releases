// The overlay's snap grid (spec 2026-12-21-overlay-setup-tab-design.md, part 8). Default "Game HUD": cells the size
// and place of the game's own status panels at the lower left, so a panel on the grid lines up with them. Values are
// stored in px of a 1440 px high screen at overlay size 1 and scale with the height and the Size setting. Rows follow
// the visor slant like the game's rows do. Pure: Node tests import it; overlay.js draws and snaps with it.

const rad = degrees => degrees * Math.PI / 180;

/** The grid in viewport px. origin_y counts from the bottom, so the bottom row stays on the game's bottom row.
 * Columns (user, 2026-12-21) are counted from the centre line outward and grow toward the edges like the slant: their
 * count from the centre is c(u) = a·u + b·u² at u px from it, set so the game's panel is exactly in the middle of a cell
 * (a whole number plus a half from the centre, so the centre line is a bold border) and a cell there is the game's
 * own width. Mirrored on the right. Rows are even, whole rows plus a half from the game's row to the centre (the game
 * shows one row, so even rows fit both). fine is even, so a cell's middle is a fine step too. */
export function gameHudGrid(width, height, settings) {
	const h = height / 1440;  // the game's HUD scales with the screen height
	const k = h * settings.overlay_scale;  // cells grow with our panels
	const fine = Math.max(4, 2 * Math.round((settings.overlay_grid_fine || 8) / 2));
	// The anchor is the game's panel, which our Size setting doesn't move (spec part 8; review 2026-12-21).
	const originX = settings.overlay_grid_origin_x * h;
	const originY = height - (1440 - settings.overlay_grid_origin_y) * h;
	const centerX = width / 2, centerY = height / 2;
	const stepX = settings.overlay_grid_step_x * k;
	const halfCells = (span, step) => Math.max(0, Math.round(span / step - 0.5)) + 0.5;  // the nearest whole-plus-a-half
	const span = Math.abs(centerX - originX);
	const cells = halfCells(span, stepX);
	let b = span ? (span / stepX - cells) / (span * span) : 0;
	let a = 1 / stepX - 2 * b * span;
	if (!(a > 0) || a + 2 * b * Math.max(centerX, width - centerX) <= 0) { a = cells / span; b = 0; }  // odd settings: even
	const spanY = Math.abs(originY - centerY);
	const stepY = spanY / halfCells(spanY, settings.overlay_grid_step_y * k);
	return { a, b, stepX, stepY, originX, originY, fine, centerX, centerY };
}

/** Cells from the centre line to screen x: negative on the left. */
export function columnIndex(grid, x) {
	const u = Math.abs(x - grid.centerX);
	return Math.sign(x - grid.centerX) * (grid.a * u + grid.b * u * u);
}

/** Screen x of the column count c (columnIndex's inverse). */
export function columnX(grid, c) {
	const n = Math.abs(c);
	const { a, b } = grid;
	const u = Math.abs(b) < 1e-15 ? n / a : (-a + Math.sqrt(Math.max(0, a * a + 4 * b * n))) / (2 * b);
	return grid.centerX + Math.sign(c) * u;
}

/** How far a row at height rowY is pushed down at screen x so it follows the slant, measured from the screen centre:
 * the integral of tan(slant) along the row, slant = edge * (2u - 1) with edge = top + (bottom - top) * y (small angles). */
export function rowOffset(x, rowY, width, height, top, bottom) {
	const edge = top + (bottom - top) * (rowY / height);
	return width * rad(edge) * (x / width - 0.5) ** 2 || 0;  // || 0: no -0
}

/** A row's height at screen x. The row is base high at the grid's first column (where the game's row was measured). */
export function rowY(x, base, grid, width, height, top, bottom) {
	return base + rowOffset(x, base, width, height, top, bottom) - rowOffset(grid.originX, base, width, height, top, bottom);
}

/** Where a panel dropped with its centre at (x, y) snaps: the nearest fine column, then the fine row nearest there.
 * A cell's middle is a fine step, so a panel can still sit exactly on the game's. */
export function snapPoint(x, y, grid, width, height, top, bottom) {
	const snappedX = columnX(grid, Math.round(columnIndex(grid, x) * grid.fine) / grid.fine);
	const dy = grid.stepY / grid.fine;
	// Start the search at the flat height whose curved row passes (x, y): rows bend far from it at a steep slant.
	let flat = y;
	for (let i = 0; i < 3; i++) flat -= rowY(snappedX, flat, grid, width, height, top, bottom) - y;
	const guess = Math.round((flat - grid.originY) / dy);
	let best = null;
	for (let r = guess - 6; r <= guess + 6; r++) {
		const candidate = rowY(snappedX, grid.originY + r * dy, grid, width, height, top, bottom);
		if (best === null || Math.abs(candidate - y) < Math.abs(best - y)) best = candidate;
	}
	return { x: snappedX, y: best };
}

/** Lines to draw: a fine line on every snap step, bold ("major") lines on the cell borders, so each game panel sits in
 * a box. Columns are x positions; rows are polylines sampled at each 1 % of the width. */
export function gridLines(grid, width, height, top, bottom) {
	const columns = [];
	const first = Math.ceil(columnIndex(grid, 0) * grid.fine), last = Math.floor(columnIndex(grid, width) * grid.fine);
	for (let j = first; j <= last; j++) columns.push({ x: columnX(grid, j / grid.fine), major: j % grid.fine === 0 });
	const dy = grid.stepY / grid.fine;
	const rows = [];
	const margin = grid.stepY * 2;  // rows bend: include ones whose flat height is just off screen
	for (let r = Math.ceil((-margin - grid.originY) / dy); grid.originY + r * dy <= height + margin; r++) {
		const base = grid.originY + r * dy;
		const points = [];
		for (let i = 0; i <= 100; i++) {
			const x = (width * i) / 100;
			points.push([x, rowY(x, base, grid, width, height, top, bottom)]);
		}
		// Borders are half a row from the game's row: r + fine/2 a multiple of fine.
		rows.push({ points, major: ((r + grid.fine / 2) % grid.fine + grid.fine) % grid.fine === 0 });
	}
	return { columns, rows, center: { x: grid.centerX, y: grid.centerY } };
}
