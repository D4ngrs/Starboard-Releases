// Marked tiles (Shift-click in the editor) move together as one block.

const overlaps = (a, b) => a.col < b.col + b.colspan && b.col < a.col + a.colspan && a.row < b.row + b.rowspan && b.row < a.row + a.rowspan;

/** New spots ({col, row} per group tile, same order) after moving the group by dCol/dRow, or null when a
 * tile would land on one of the others. The move is cut short at the panel edges (column 1..lastCol, row 1+). */
export function moveGroup(group, others, dCol, dRow, lastCol) {
	const left = Math.min(...group.map(t => t.col));
	const right = Math.max(...group.map(t => t.col + t.colspan - 1));
	const top = Math.min(...group.map(t => t.row));
	dCol = Math.max(1 - left, Math.min(lastCol - right, dCol));
	dRow = Math.max(1 - top, dRow);
	const spots = group.map(t => ({ col: t.col + dCol, row: t.row + dRow }));
	const clash = group.some((t, i) => others.some(o => overlaps({ ...t, ...spots[i] }, o)));
	return clash ? null : spots;
}

/** The tiles a selection box touches. The box is two corner cells ({col, row} and {col2, row2}), in any order. */
export function inBox(rect, tiles) {
	const area = {
		col: Math.min(rect.col, rect.col2), row: Math.min(rect.row, rect.row2),
		colspan: Math.abs(rect.col2 - rect.col) + 1, rowspan: Math.abs(rect.row2 - rect.row) + 1,
	};
	return tiles.filter(tile => overlaps(area, tile));
}
