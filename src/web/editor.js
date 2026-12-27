// Edit mode: move/resize with slot reordering, the action library, the button popover, undo, autosave.
// Phones and the touchscreen window have pages of their own: edited on a PC or tablet with the switch Tablet | Phone | Touchscreen,
// a phone's also on the phone itself.
import { GRID, api, el, iconUrl, isPhone, ownDevice, settings, toast } from "./core.js";
import { editedTouchDevice, hasScreens, isTouchLayout, touchControls } from "./touch-screen.js";
import {
	B, SHIP_TILES, adoptLayout, allScreens, applyPanelSize, currentPage, deviceCols, followPlayer, neededCols, normalizeWidget, render, setDevice, setSurface,
	showPage, showScreen, stateSuppliesIcons, tellEdited, useScreens, widgetIconName, widgetSource, drawTile,
} from "./buttons.js";
import { safetyTaps } from "./safety.js";
import { TILES, TILE_GROUPS, labelOf, leftOut, usualSize } from "./tiles.js";
import { COMBO, EMPTY_NAME, MOST, coveredBy, fill, gripOf, isCombo, kept, moveInner, put, resizeInner, resizeShell, shrinkBack, takeOut, tilesOf, toShell, unitSize, withSize } from "./combo.js";
import { PERIODS, periodOf, setPeriod } from "./activity.js";
import { DISPLAY_CHOICES, displayOptions, setDisplay } from "./flight-display.js";
import { fpsSeconds, setFpsSeconds } from "./performance-tile.js";
import { getDesign } from "./gauges.js";
import { TIMES, VALUES, amount, graphOptions, setGraph, toggleValue } from "./graph.js";
import { freeSpace, guides, sizeMatches, snapPosition, snapSpan } from "./snap.js";
import { NEW_TILES, newFirst } from "./tour-logic.js";
import { AUTO_MODES, partValue, setPart } from "./tile-text.js";
import { inBox, moveGroup } from "./group.js";
import { track } from "./track.js";
import { ask } from "./popup.js";
import { isPractice, keepPractice } from "./practice.js";
import { makeWay } from "./way.js";

const SIZES = { S: [3, 3], M: [4, 4], L: [6, 6], Wide: [8, 4] };
const UNDO_LIMIT = 50;
const INFO_GROUP = "Info tiles";
const ICON_GRID_LIMIT = 60;
const HOLD_MS = 400, STILL_PX = 16;  // a dragged tile held still (within this) over another for this long: the "Combine" field comes up

const E = {
	selected: null,
	inner: null,  // in a selected custom tile: the number of the tile inside that is picked
	marked: new Set(),  // tiles marked with Shift (click or box): moved and deleted together
	drag: null,
	undo: [],
	saveTimer: null,
	saving: null,
	actions: null,
	actionsError: "",
	group: "All",
	tileGroup: "All",
	replaceTarget: null,
	moreOpen: false,
};

const $ = id => document.getElementById(id);

// ---- Unit grid of the Info view ----------------------------------------------
// Info tiles sit on units of 2x2 cells, 1 cell apart, 1 cell from the panel edge (same as src/info_pages.py):
// positions 2 + k*3, spans n*3 - 1, any whole number of units. The Buttons view uses every cell.
const UNIT_GRID = { start: 2, step: 3, gap: 1, maxHeight: 16 };

function unitGrid() {
	return B.surface === "info" ? UNIT_GRID : null;
}

/** The last column a widget may use: the right margin mirrors the left one. */
function lastCol() {
	const grid = unitGrid();
	return deviceCols() - (grid ? grid.start - 1 : 0);
}

/** The last row a widget may use: a phone's or touchscreen's screen has an end, other pages grow. */
function lastRow() {
	const grid = unitGrid();
	return hasScreens(B.device) ? B.layout.rows - (grid ? grid.start - 1 : 0) : Infinity;
}

function snapPos(value, grid) {
	return grid.start + Math.max(0, Math.round((value - grid.start) / grid.step)) * grid.step;
}

const unitsOf = (span, grid) => Math.max(1, Math.round((span + grid.gap) / grid.step));
const spanOf = (units, grid) => units * grid.step - grid.gap;
const maxHigh = (grid, row = grid.start) => Math.min(grid.maxHeight, Math.max(1, Math.floor((lastRow() - row + 1 + grid.gap) / grid.step)));
const maxUnits = grid => Math.max(1, Math.floor((lastCol() - grid.start + 1 + grid.gap) / grid.step));

// ---- Snapping to other tiles (Info view) --------------------------------------

/** The other tiles as boxes with names, for snap.js. Uses where they started the drag, so shuffled tiles don't count. */
function snapBoxes(widget, home = null) {
	return B.layout.widgets.filter(other => other !== widget).map(other => {
		const spot = home && home.get(other) || other;
		return { col: spot.col, row: spot.row, colspan: other.colspan, rowspan: other.rowspan, name: (TILES[other.tile] ? TILES[other.tile].label : other.label || "tile").replace(/\s*\(.*\)$/, "") };
	});
}

/** Guide lines (and an optional size label) over the canvas while a tile is dragged or resized. */
function drawGuides(widget, label = null) {
	const canvas = $("canvas");
	let layer = $("snap_layer");
	if (!layer) {
		layer = el("div", "snap-layer");
		layer.id = "snap_layer";
		canvas.appendChild(layer);
	}
	layer.textContent = "";
	canvas.classList.add("show-units");
	for (const line of guides(widget, snapBoxes(widget))) {
		const guide = el("div", `snap-guide ${line.axis}`);
		if (line.axis === "x") Object.assign(guide.style, { left: line.at * GRID + "px", top: line.from * GRID + "px", height: (line.to - line.from) * GRID + "px" });
		else Object.assign(guide.style, { top: line.at * GRID + "px", left: line.from * GRID + "px", width: (line.to - line.from) * GRID + "px" });
		layer.appendChild(guide);
	}
	// Free units on each side, written into the gap, so a row can be filled evenly.
	const grid = unitGrid();
	const free = freeSpace(widget, snapBoxes(widget), lastCol(), grid);
	const middle = (widget.row - 1 + widget.rowspan / 2) * GRID;
	for (const [units, from] of [[free.left, widget.col - 1 - grid.gap - free.left * grid.step], [free.right, widget.col - 1 + widget.colspan + grid.gap]]) {
		if (!units) continue;
		const gap = el("div", "snap-free", units === 1 ? "1 unit" : `${units} units`);
		Object.assign(gap.style, { left: from * GRID + "px", width: (units * grid.step - grid.gap) * GRID + "px", top: middle + "px" });
		layer.appendChild(gap);
	}
	if (label) {
		const tag = el("div", "snap-label", label);
		tag.style.top = (widget.row - 1 + widget.rowspan) * GRID + "px";
		layer.appendChild(tag);
		// Under the tile's left edge; moved left when it would run past the panel's right side.
		const left = (widget.col - 1) * GRID;
		tag.style.left = Math.max(4, Math.min(left, layer.clientWidth - tag.offsetWidth - 4)) + "px";
	}
}

function clearGuides() {
	const layer = $("snap_layer");
	if (layer) layer.remove();
	$("canvas").classList.remove("show-units");
}

// ---- Geometry (ported from the old page) -----------------------------------

function blocked(widget, col, row, colspan, rowspan, placed = B.layout.widgets) {
	return placed.some(other => other !== widget &&
		col < other.col + other.colspan && other.col < col + colspan &&
		row < other.row + other.rowspan && other.row < row + rowspan);
}

function freeSpot(widget, colspan, rowspan) {
	const grid = unitGrid();
	const air = !grid && hasScreens(B.device) ? 1 : 0;  // a free cell around buttons that are placed by themselves
	const first = grid ? grid.start : 1 + air, step = grid ? grid.step : 1;
	const columns = lastCol() - air;
	const rows = B.layout.widgets.reduce((max, other) => Math.max(max, other.row + other.rowspan), 1) + rowspan + step;
	for (let row = first; row <= rows && row + rowspan - 1 <= lastRow() - air; row += step) {
		for (let col = first; col + colspan - 1 <= columns; col += step) {
			if (!blocked(widget, col - air, row - air, colspan + 2 * air, rowspan + 2 * air)) return { col, row };
		}
	}
	return null;
}

/** A spot for a new widget. On a phone that may be on another of the page's screens, or on a new one: it is shown then. */
function findRoom(widget) {
	const here = freeSpot(widget, widget.colspan, widget.rowspan);
	if (here || !hasScreens(B.device)) return here;
	const screens = allScreens(), shown = B.screen, count = screens.length;
	if (screens[count - 1].length) screens.push([]);
	for (let number = 0; number < screens.length; number++) {
		B.layout.widgets = screens[number];
		const spot = freeSpot(widget, widget.colspan, widget.rowspan);
		B.layout.widgets = screens[shown];
		if (!spot) continue;
		if (number < screens.length - 1 && !screens[screens.length - 1].length && screens.length > count) screens.pop();
		showScreen(number);
		return spot;
	}
	screens.length = count;
	return null;
}

function readingOrder(a, b) {
	return a.row - b.row || a.col - b.col;
}

function restoreHome(home) {
	for (const item of B.layout.widgets) {
		const start = home.get(item);
		if (start) { item.col = start.col; item.row = start.row; }
	}
}

/** Put a dragged tile at col, row; the others make way (way.js), always seen from where they were before the drag. */
function arrangeAround(widget, col, row, drag) {
	restoreHome(drag.home);
	const widgets = B.layout.widgets, grid = unitGrid();
	const places = makeWay(widgets, widgets.indexOf(widget), col, row, { start: grid ? grid.start : 1, step: grid ? grid.step : 1, gap: grid ? grid.gap : 0, lastCol: lastCol(), lastRow: lastRow() });
	if (places) places.forEach((place, i) => { widgets[i].col = place.col; widgets[i].row = place.row; });
	return Boolean(places);
}

function placeAll() {
	for (const item of B.layout.widgets) {
		const element = document.querySelector(`#canvas [data-id="${CSS.escape(item.id)}"]`);
		if (!element) continue;
		element.style.left = (item.col - 1) * GRID + "px";
		element.style.top = (item.row - 1) * GRID + "px";
	}
}

// ---- Undo and autosave -------------------------------------------------------

function snapshot() {
	return JSON.stringify({ screens: allScreens(), screen: B.screen, cols: B.layout.cols });
}

function pushUndo(before = snapshot()) {
	E.undo.push(before);
	if (E.undo.length > UNDO_LIMIT) E.undo.shift();
}

function undo() {
	const before = E.undo.pop();
	if (!before) return;
	const state = JSON.parse(before);
	useScreens(state.screens, state.screen);
	B.layout.cols = state.cols;
	E.selected = null;
	closePopover();
	render();
	renderLibrary();
	queueSave();
}

function setSaved(text) {
	$("edit_saved").textContent = text;
}

function queueSave() {
	clearTimeout(E.saveTimer);
	setSaved("Saving…");
	E.saveTimer = setTimeout(persist, 300);
}

async function persist() {
	clearTimeout(E.saveTimer);
	E.saveTimer = null;
	const body = { view: B.layout.view, widgets: B.layout.widgets, cols: B.layout.cols, rows: B.layout.rows };
	const device = B.device;
	if (hasScreens(device)) {
		body.screens = allScreens().length;
		body.widgets = allScreens().flatMap((widgets, screen) => widgets.map(widget => ({ ...widget, screen })));
	}
	if (isPractice(body.view)) {
		keepPractice(body.view, body);
		return setSaved("Saved");
	}
	const save = api(`/api/layouts/${encodeURIComponent(B.layout.view)}?device=${device}`, { method: "POST", body })
		.then(() => setSaved("Saved"))
		.catch(() => { setSaved(""); toast("Couldn't save the layout"); });
	E.saving = save;
	await save;
}

async function flush() {
	if (E.saveTimer) await persist();
	else if (E.saving) await E.saving;
}

// ---- Moving and resizing -----------------------------------------------------

function cellAt(event) {
	const rect = $("canvas").getBoundingClientRect();
	const cell = GRID * B.scale;
	return { col: Math.floor((event.clientX - rect.left) / cell) + 1, row: Math.floor((event.clientY - rect.top) / cell) + 1 };
}

function startMove(event) {
	if (event.button !== 0 || E.drag || event.target.classList.contains("resize")) return;
	const element = event.currentTarget;
	const widget = B.layout.widgets.find(item => item.id === element.dataset.id);
	if (!widget) return;
	event.preventDefault();
	if (widget === E.selected && E.inner !== null && !event.shiftKey && innerAt(event, widget) === E.inner) return startInner(event, "move");
	const home = new Map(B.layout.widgets.map(item => [item, { col: item.col, row: item.row }]));
	const group = E.marked.has(widget) && E.marked.size > 1 ? markedWidgets() : null;
	E.drag = { mode: "move", widget, element, group, startX: event.clientX, startY: event.clientY, col: widget.col, row: widget.row, home, moved: false, before: snapshot() };
	track(event, element, onMove, stopDrag);
}

function onMove(event) {
	const drag = E.drag;
	if (!drag) return;
	if (!drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 6) return;
	if (!drag.moved) {
		drag.moved = true;
		drag.element.classList.add("dragging");
		closePopover();
	}
	if (drag.group) return moveMarked(event, drag);
	const widget = drag.widget;
	if (widget.kind === "info" && holdOver(event, drag)) return;
	const cell = GRID * B.scale;
	const grid = unitGrid();
	const maxCol = Math.max(1, lastCol() - widget.colspan + 1);
	let col = Math.max(1, Math.min(maxCol, drag.col + Math.round((event.clientX - drag.startX) / cell)));
	const maxRow = Math.max(1, lastRow() - widget.rowspan + 1);
	let row = Math.max(1, Math.min(maxRow, drag.row + Math.round((event.clientY - drag.startY) / cell)));
	if (grid && event.altKey) {  // Alt: the grid only, no pulling to other tiles
		col = snapPos(col, grid);
		if (col > maxCol) col -= grid.step;
		row = snapPos(row, grid);
	} else if (grid) {
		const others = snapBoxes(widget, drag.home);
		col = snapPosition(drag.col + (event.clientX - drag.startX) / cell, widget.colspan, others.map(o => ({ start: o.col, span: o.colspan })), grid, maxCol).value;
		row = snapPosition(drag.row + (event.clientY - drag.startY) / cell, widget.rowspan, others.map(o => ({ start: o.row, span: o.rowspan })), grid, maxRow).value;
	}
	if (col === drag.lastCol && row === drag.lastRow) return;
	drag.lastCol = col;
	drag.lastRow = row;
	if (!arrangeAround(widget, col, row, drag)) {
		if (drag.last) for (const [item, spot] of drag.last) { item.col = spot.col; item.row = spot.row; }
		else restoreHome(drag.home);
	}
	drag.last = new Map(B.layout.widgets.map(item => [item, { col: item.col, row: item.row }]));
	placeAll();
	applyPanelSize();
	if (grid) drawGuides(widget);
}

function startResize(event) {
	event.stopPropagation();
	event.preventDefault();
	if (E.drag) return;
	const element = event.currentTarget.parentElement;
	const widget = B.layout.widgets.find(item => item.id === element.dataset.id);
	E.drag = { mode: "resize", widget, element, startX: event.clientX, startY: event.clientY, colspan: widget.colspan, rowspan: widget.rowspan, tiles: widget.tiles, moved: true, before: snapshot() };
	closePopover();
	track(event, element, onResize, stopDrag);
}

function onResize(event) {
	const drag = E.drag;
	if (!drag) return;
	const widget = drag.widget;
	const maxColspan = deviceCols() - widget.col + 1, maxRowspan = lastRow() - widget.row + 1;
	const dx = Math.round((event.clientX - drag.startX) / (GRID * B.scale));
	const dy = Math.round((event.clientY - drag.startY) / (GRID * B.scale));
	let colspan, rowspan, label = null;
	const grid = unitGrid();
	if (grid && !event.altKey) {
		const fit = spanOf(Math.max(1, Math.floor((lastCol() - widget.col + 1 + grid.gap) / grid.step)), grid);
		const others = snapBoxes(widget);
		const next = freeSpace({ ...widget, colspan: drag.colspan }, others, lastCol(), grid).next;
		const width = snapSpan(drag.colspan + (event.clientX - drag.startX) / (GRID * B.scale), widget.col, others, "colspan", grid, fit, next);
		const height = snapSpan(drag.rowspan + (event.clientY - drag.startY) / (GRID * B.scale), widget.row, others, "rowspan", grid, spanOf(maxHigh(grid, widget.row), grid));
		colspan = width.span;
		rowspan = height.span;
		label = [width.label && `Width ${width.label}`, height.label && `Height ${height.label}`].filter(Boolean).join(" · ") || null;
	} else if (grid) {
		const fit = Math.max(1, Math.floor((lastCol() - widget.col + 1 + grid.gap) / grid.step));
		colspan = spanOf(Math.min(fit, unitsOf(drag.colspan + dx, grid)), grid);
		rowspan = spanOf(Math.min(maxHigh(grid, widget.row), unitsOf(drag.rowspan + dy, grid)), grid);
	} else if (widgetIconName(widget)) {
		colspan = rowspan = Math.max(2, Math.min(maxColspan, maxRowspan, drag.colspan + (Math.abs(dx) >= Math.abs(dy) ? dx : dy)));
	} else {
		colspan = Math.max(2, Math.min(maxColspan, drag.colspan + dx));
		rowspan = Math.max(1, Math.min(maxRowspan, drag.rowspan + dy));
	}
	let tiles = null;
	if (isCombo(widget)) {  // what is in a shell is pushed, then sized with it, down to the smallest a tile can be: each way by itself
		const from = { w: drag.colspan, h: drag.rowspan }, step = grid ? grid.step : 1;
		while (colspan < drag.colspan && !resizeShell(drag.tiles, from, { w: colspan, h: from.h })) colspan += step;
		while (rowspan < drag.rowspan && !resizeShell(drag.tiles, from, { w: from.w, h: rowspan })) rowspan += step;
		while (!(tiles = resizeShell(drag.tiles, from, { w: colspan, h: rowspan }))) {  // each way fits, but not both
			if (rowspan < drag.rowspan) rowspan += step;
			else colspan += step;
		}
	}
	if (blocked(widget, widget.col, widget.row, colspan, rowspan)) return;
	if (tiles) widget.tiles = tiles;
	if (colspan !== widget.colspan || rowspan !== widget.rowspan) delete widget.own;  // sized by hand: nothing to go back to
	widget.colspan = colspan;
	widget.rowspan = rowspan;
	drag.element.style.width = colspan * GRID + "px";
	drag.element.style.height = rowspan * GRID + "px";
	drawTile(drag.element, widget);
	applyPanelSize();
	if (grid) drawGuides(widget, label);
}

function stopDrag(event) {
	const drag = E.drag;
	E.drag = null;
	clearGuides();
	if (!drag) return;
	const element = drag.element;
	element.classList.remove("dragging");
	offerCombine(drag, null);
	element.classList.remove("over-tile");
	if (drag.into) {
		showInto(null);
		if (event.type === "pointerup" && combineTiles(drag.into, [drag.widget], event) !== false) return finish(drag.before, drag.into);
	}
	if (!drag.moved) {
		if (E.replaceTarget || event.type !== "pointerup") return;
		if (event.shiftKey) toggleMark(drag.widget);
		else {
			const inner = E.selected === drag.widget ? innerAt(event, drag.widget) : null;
			if (inner !== null || E.selected === drag.widget && E.inner !== null) pickInner(drag.widget, inner);
			else select(E.selected === drag.widget && popoverOpen() ? null : drag.widget);
		}
		return;
	}
	if (drag.before !== snapshot()) {
		pushUndo(drag.before);
		queueSave();
	}
	render();
	if (E.selected && !drag.group) openPopover(E.selected);
}

// ---- Marking several tiles (Shift-click, Shift-drag a box) ---------------------

function markedWidgets() {
	return B.layout.widgets.filter(item => E.marked.has(item));
}

function showMarks() {
	for (const item of document.querySelectorAll("#canvas .widget")) {
		const widget = B.layout.widgets.find(w => w.id === item.dataset.id);
		item.classList.toggle("marked", Boolean(widget) && E.marked.has(widget));
	}
	const count = markedWidgets().length;
	$("edit_delete_marked").hidden = count === 0;
	$("edit_delete_marked").textContent = `Delete ${count} marked`;
	$("edit_combine_marked").hidden = count < 2 || count > MOST || markedWidgets().some(item => item.kind !== "info");
}

function clearMarks() {
	E.marked.clear();
	showMarks();
}

/** Shift-click: mark or unmark a tile. A tile that was selected (popover open) joins the marked ones. */
function toggleMark(widget) {
	if (E.selected && E.selected !== widget) E.marked.add(E.selected);
	E.selected = null;
	closePopover();
	document.querySelectorAll("#canvas .widget.selected").forEach(item => item.classList.remove("selected"));
	if (E.marked.has(widget)) E.marked.delete(widget); else E.marked.add(widget);
	showMarks();
}

/** Dragging a marked tile moves all marked tiles as one block, in whole units on the Info grid. It stops at
 * other tiles instead of shuffling them. */
function moveMarked(event, drag) {
	const cell = GRID * B.scale;
	const grid = unitGrid();
	const homes = drag.group.map(item => ({ ...drag.home.get(item), colspan: item.colspan, rowspan: item.rowspan }));
	let dCol = Math.round((event.clientX - drag.startX) / cell);
	let dRow = Math.round((event.clientY - drag.startY) / cell);
	if (grid) {
		const left = Math.min(...homes.map(h => h.col)), top = Math.min(...homes.map(h => h.row));
		const right = Math.max(...homes.map(h => h.col + h.colspan - 1));
		const whole = (value, lo, hi) => {
			const units = Math.round(value / grid.step) * grid.step;
			if (units < lo) return Math.ceil(lo / grid.step) * grid.step;
			if (units > hi) return Math.floor(hi / grid.step) * grid.step;
			return units;
		};
		dCol = whole(dCol, grid.start - left, lastCol() - right);
		dRow = whole(dRow, grid.start - top, Infinity);
	}
	if (dCol === drag.lastCol && dRow === drag.lastRow) return;
	drag.lastCol = dCol;
	drag.lastRow = dRow;
	const spots = moveGroup(homes, B.layout.widgets.filter(item => !E.marked.has(item)), dCol, dRow, lastCol());
	if (!spots || drag.group.some((item, index) => spots[index].row + item.rowspan - 1 > lastRow())) return;  // would land on another tile: stay where it last fit
	drag.group.forEach((item, index) => { item.col = spots[index].col; item.row = spots[index].row; });
	document.querySelectorAll("#canvas .widget.marked").forEach(item => item.classList.add("dragging"));
	placeAll();
	applyPanelSize();
}

/** Shift-drag on empty panel space: a selection box that marks every tile it touches (adds to the marked ones). */
function startBox(event) {
	event.preventDefault();
	const canvas = $("canvas");
	const start = cellAt(event);
	const already = new Set(E.marked);
	if (E.selected) { already.add(E.selected); E.selected = null; closePopover(); }
	const rect = el("div", "select-box");
	canvas.appendChild(rect);
	const update = moveEvent => {
		const end = cellAt(moveEvent);
		const box = { col: start.col, row: start.row, col2: end.col, row2: end.row };
		rect.style.left = (Math.min(box.col, box.col2) - 1) * GRID + "px";
		rect.style.top = (Math.min(box.row, box.row2) - 1) * GRID + "px";
		rect.style.width = (Math.abs(box.col2 - box.col) + 1) * GRID + "px";
		rect.style.height = (Math.abs(box.row2 - box.row) + 1) * GRID + "px";
		E.marked = new Set([...already, ...inBox(box, B.layout.widgets)]);
		showMarks();
	};
	track(event, canvas, update, () => rect.remove());
	update(event);
}

function deleteMarked() {
	if (!E.marked.size) return;
	pushUndo();
	B.layout.widgets = B.layout.widgets.filter(item => !E.marked.has(item));
	E.marked.clear();
	E.selected = null;
	closePopover();
	render();
	queueSave();
	renderLibrary();
}

// ---- Panel width (tablet) ----------------------------------------------------

function startWidthDrag(event) {
	event.preventDefault();
	const handle = event.currentTarget;
	const start = { x: event.clientX, cols: deviceCols(), before: snapshot() };
	const move = moveEvent => {
		const maxCols = Math.max(neededCols(), Math.floor(($("canvas_wrap").clientWidth - 2) / GRID));
		let cols = Math.max(neededCols(), Math.min(maxCols, start.cols + Math.round((moveEvent.clientX - start.x) / GRID)));
		const grid = unitGrid();
		if (grid) {
			// whole units plus both margins: 2 * (start - 1) + n * step - gap
			const units = Math.max(1, Math.round((cols - 2 * (grid.start - 1) + grid.gap) / grid.step));
			cols = Math.max(neededCols() + grid.start - 1, 2 * (grid.start - 1) + spanOf(units, grid));
		}
		if (cols !== B.layout.cols) {
			B.layout.cols = cols;
			applyPanelSize();
			positionWidthHandle();
		}
	};
	const up = () => {
		if (start.before !== snapshot()) {
			pushUndo(start.before);
			queueSave();
		}
	};
	track(event, handle, move, up);
}

function positionWidthHandle() {
	const handle = $("width_handle");
	handle.hidden = !(B.editing && B.device === "tablet");
	if (handle.hidden) return;
	const canvas = $("canvas");
	handle.style.left = canvas.offsetLeft + deviceCols() * GRID * B.scale + 2 + "px";
	handle.style.height = Math.round(canvas.offsetHeight * B.scale) + "px";
}

// ---- Selection and the popover ----------------------------------------------

function popoverOpen() {
	return Boolean(document.querySelector("#canvas_wrap .popover"));
}

function select(widget) {
	openLibrary(false);
	E.selected = widget;
	E.inner = null;
	showInner(null);
	if (E.marked.size) clearMarks();
	E.moreOpen = false;
	document.querySelectorAll("#canvas .widget").forEach(item => item.classList.toggle("selected", Boolean(widget) && item.dataset.id === widget.id));
	if (widget) openPopover(widget); else closePopover();
}

function closePopover() {
	document.querySelectorAll("#canvas_wrap .popover").forEach(item => item.remove());
}

/** − value + control for a whole number of units. */
function stepper(value, min, max, onPick, label) {
	const group = el("div", "segmented stepper");
	group.setAttribute("role", "group");
	group.setAttribute("aria-label", label);
	const less = el("button", "", "−");
	less.type = "button";
	less.setAttribute("aria-label", `Smaller ${label.toLowerCase()}`);
	less.disabled = value <= min;
	less.addEventListener("click", () => onPick(value - 1));
	const more = el("button", "", "+");
	more.type = "button";
	more.setAttribute("aria-label", `Larger ${label.toLowerCase()}`);
	more.disabled = value >= max;
	more.addEventListener("click", () => onPick(value + 1));
	group.append(less, el("span", "stepper-value", String(value)), more);
	return group;
}

function segmented(options, current, onPick, label) {
	const group = el("div", "segmented");
	group.setAttribute("role", "group");
	if (label) group.setAttribute("aria-label", label);
	for (const [value, text] of options) {
		const button = el("button", "", text);
		button.type = "button";
		button.setAttribute("aria-pressed", String(value === current));
		button.addEventListener("click", () => onPick(value));
		group.appendChild(button);
	}
	return group;
}

function row(labelText, ...children) {
	const line = el("div", "pop-row");
	line.appendChild(el("span", "pop-label", labelText));
	for (const child of children) line.appendChild(child);
	return line;
}

/** Icon buttons are square tiles: grow to colspan × colspan when that space is free, else shrink to fit. */
function squareIcon(widget) {
	if (!widgetIconName(widget) || widget.rowspan === widget.colspan) return;
	const grow = widget.colspan;
	if (widget.row + grow - 1 <= lastRow() && !blocked(widget, widget.col, widget.row, grow, grow)) widget.rowspan = grow;
	else widget.colspan = widget.rowspan = Math.min(widget.colspan, widget.rowspan);
}

function change(widget, apply) {
	const before = snapshot();
	if (apply() === false) return;
	squareIcon(widget);
	if (before === snapshot()) return;
	pushUndo(before);
	queueSave();
	render();
	openPopover(widget);
}

function currentSize(widget) {
	return Object.keys(SIZES).find(key => SIZES[key][0] === widget.colspan && SIZES[key][1] === widget.rowspan) || null;
}

function setSize(widget, key) {
	const [colspan, rowspan] = SIZES[key];
	return setSpan(widget, colspan, rowspan);
}

function setSpan(widget, colspan, rowspan) {
	const tiles = isCombo(widget) && resizeShell(widget.tiles, { w: widget.colspan, h: widget.rowspan }, { w: colspan, h: rowspan });
	if (isCombo(widget) && !tiles) {
		toast("The tiles in it can't get any smaller");
		return false;
	}
	if (widget.col + colspan - 1 > lastCol() || widget.row + rowspan - 1 > lastRow() || blocked(widget, widget.col, widget.row, colspan, rowspan)) {
		toast("No room for that size here");
		return false;
	}
	delete widget.own;
	if (tiles) widget.tiles = tiles;
	widget.colspan = colspan;
	widget.rowspan = rowspan;
}

function pressMode(widget) {
	if (widget.fire_on === "release") return "release";
	return widget.hold_ms > 0 ? "hold" : "tap";
}

function setPressMode(widget, mode) {
	if (mode === "release") widget.fire_on = "release";
	else widget.fire_on = "press";
	if (mode === "hold" && !(widget.hold_ms > 0)) widget.hold_ms = 500;
	if (mode === "tap") widget.hold_ms = 0;
}

function actionLabelFor(name) {
	const action = (E.actions || []).find(item => item.action_name === name);
	return action ? action.label : name;
}

function openPopover(widget) {
	closePopover();
	if (!B.editing || !widget) return;
	const element = document.querySelector(`#canvas .widget[data-id="${CSS.escape(widget.id)}"]`);
	if (!element) return;
	const wrap = $("canvas_wrap");
	const pop = el("div", "popover");
	pop.addEventListener("pointerdown", event => event.stopPropagation());

	// Head: the label (edited in place), what the tile is, and Delete.
	const head = el("div", "pop-head");
	const iconName = widgetIconName(widget);
	if (iconName) {
		const image = el("img");
		image.src = iconUrl(iconName);
		image.alt = "";
		head.appendChild(image);
	}
	const names = el("div", "pop-names");
	names.appendChild(labelInput(widget));
	const source = widgetSource(widget);
	const kind = widget.kind === "info" ? (element.classList.contains("sample") ? "Info tile · sample values" + (SHIP_TILES.has(widget.tile) ? " (not in a ship)" : "") : "Info tile") : widget.kind !== "button" ? "Display tile" : source ? `Follows ${source.label.toLowerCase()}` : actionLabelFor(widget.action_name);
	if (kind !== widget.label) names.appendChild(el("div", "pop-sub", kind));  // a button named like its action: said once
	head.appendChild(names);
	if (widget.kind === "button") {
		const swap = el("button", "ghost", "Change action");
		swap.type = "button";
		swap.addEventListener("click", () => startReplace(widget));
		head.appendChild(swap);
	}
	const del = el("button", "ghost icon-only danger-ghost");
	del.type = "button";
	del.title = "Delete";
	del.setAttribute("aria-label", "Delete");
	del.innerHTML = TRASH_SVG;
	del.addEventListener("click", () => {
		if (E.inner === null) deleteWidget(widget);
		else deleteInner(widget);
	});
	head.appendChild(del);
	pop.appendChild(head);

	const grid = unitGrid();
	if (!isCombo(widget) || !widget.tiles[E.inner]) E.inner = null;
	showInner(widget);
	if (widget.kind === "info") comboRows(pop, widget);
	if (E.inner !== null) {
		const box = widget.tiles[E.inner], size = (w, h) => change(widget, () => { widget.tiles = resizeInner(widget.tiles, E.inner, w, h, widget.colspan, widget.rowspan); });
		pop.appendChild(row("Size",
			stepper(box.w, 2, widget.colspan, n => size(n, box.h), "Width in the custom tile"),
			el("span", "pop-times", "×"),
			stepper(box.h, 2, widget.rowspan, n => size(box.w, n), "Height in the custom tile"),
			el("span", "pop-unit", "cells")));
	} else if (grid) {
		// Info view: any whole number of units, so tiles stay on the grid.
		const setUnits = (colspan, rowspan) => change(widget, () => setSpan(widget, colspan, rowspan));
		pop.appendChild(row("Size",
			stepper(unitsOf(widget.colspan, grid), 1, maxUnits(grid), n => setUnits(spanOf(n, grid), widget.rowspan), "Width"),
			el("span", "pop-times", "×"),
			stepper(unitsOf(widget.rowspan, grid), 1, maxHigh(grid), n => setUnits(widget.colspan, spanOf(n, grid)), "Height"),
			el("span", "pop-unit", "units")));
		const matches = sizeMatches(widget, snapBoxes(widget), grid);
		if (matches.length) pop.appendChild(el("div", "pop-matches", matches.join(" · ")));
	} else {
		const square = Boolean(iconName);
		const sizeOptions = Object.keys(SIZES).filter(key => !square || key !== "Wide").map(key => [key, key]);
		pop.appendChild(row("Size", segmented(sizeOptions, currentSize(widget), key => change(widget, () => setSize(widget, key)), "Size")));
	}

	if (hasScreens(B.device) && E.inner === null) {
		const pages = allScreens().map((_, number) => [number, String(number + 1)]);
		if (B.screens[B.screens.length - 1].length > (B.screen === B.screens.length - 1 ? 1 : 0)) pages.push([pages.length, "New"]);
		if (pages.length > 1) pop.appendChild(row("Page", segmented(pages, B.screen, number => moveToScreen(widget, number), "Move to page")));
	}

	// What the tile shows: one toggle per part; parts with Auto get their own Auto / Show / Hide row.
	// In a custom tile these are the settings of the tile picked in it.
	const target = E.inner === null ? widget : widget.tiles[E.inner];
	const parts = widget.kind === "info" ? ((TILES[target.tile] && TILES[target.tile].parts) || []).filter(part => !part.design || part.design === getDesign()) : [];
	const toggles = parts.filter(part => part.on !== "auto");
	if (toggles.length) {
		const group = el("div", "pop-toggles");
		group.setAttribute("role", "group");
		group.setAttribute("aria-label", "Show");
		for (const part of toggles) {
			const on = partValue(target, part) === true;
			const button = el("button", "toggle", part.label);
			button.type = "button";
			button.setAttribute("aria-pressed", String(on));
			button.addEventListener("click", () => change(widget, () => setPart(target, part, !on)));
			group.appendChild(button);
		}
		pop.appendChild(row("Show", group));
		const drawn = element.querySelectorAll(".tile-fit")[E.inner || 0], left = drawn ? leftOut(drawn) : [];
		const names = toggles.filter(part => left.includes(part.key) && partValue(target, part) === true).map(part => part.label);
		if (names.length) pop.appendChild(el("div", "pop-matches", `No room for: ${names.join(", ")}. Make the tile larger.`));
	}
	for (const part of parts.filter(part => part.on === "auto")) {
		pop.appendChild(row(part.label, segmented(AUTO_MODES, partValue(target, part) === "auto" ? "auto" : partValue(target, part) ? "show" : "hide",
			mode => change(widget, () => setPart(target, part, mode === "auto" ? "auto" : mode === "show")), part.label)));
	}
	if (target.tile === "graph") graphRows(pop, widget, target);
	if (target.tile === "flight_display") displayRows(pop, widget, target);
	if (target.tile === "performance" && ["graph", "high", "low", "low1"].some(key => partValue(target, TILES.performance.parts.find(part => part.key === key)))) {
		pop.appendChild(row("Time", timeChoice(fpsSeconds(target), seconds => change(widget, () => setFpsSeconds(target, seconds)))));
	}
	if (target.tile === "activity") pop.appendChild(row("Period", segmented(PERIODS, periodOf(target), period => change(widget, () => setPeriod(target, period)), "Period")));
	if (widget.kind === "info" && !parts.length && target.tile !== COMBO) pop.appendChild(el("div", "pop-matches", "Nothing to set on this tile."));

	if (widget.kind === "button") {
		pop.appendChild(row("Press", segmented([["tap", "Tap"], ["hold", "Hold"], ["release", "On release"]], pressMode(widget), mode => change(widget, () => setPressMode(widget, mode)), "Press")));
		pop.appendChild(row("Safety", segmented([["1", "Off"], ["2", "2 taps"], ["3", "3 taps"]], String(safetyTaps(widget)), taps => change(widget, () => { widget.taps = Number(taps); }), "Safety press")));
		if (iconName) pop.appendChild(row("Text", segmented([["hide", "Icon only"], ["show", "Icon and text"]], widget.show_label ? "show" : "hide", mode => change(widget, () => { if (mode === "show") widget.show_label = true; else delete widget.show_label; }), "Text")));
		const moreToggle = el("button", "ghost", E.moreOpen ? "Hold time, state, icon ▴" : "Hold time, state, icon ▾");
		moreToggle.type = "button";
		moreToggle.addEventListener("click", () => { E.moreOpen = !E.moreOpen; openPopover(widget); });
		moreToggle.classList.add("pop-more-toggle");
		pop.appendChild(moreToggle);
		if (E.moreOpen) pop.appendChild(moreOptions(widget));
	}

	wrap.appendChild(pop);
	if (isPhone()) {  // a sheet there (app.css), on the half of the screen its tile isn't in
		const box = element.getBoundingClientRect();
		pop.classList.toggle("up", (box.top + box.bottom) / 2 > innerHeight / 2);
		return;
	}
	// Above the button when there is room, else below; kept inside the panel's width.
	const wrapRect = wrap.getBoundingClientRect();
	const rect = element.getBoundingClientRect();
	const width = pop.offsetWidth;
	const left = Math.max(0, Math.min(wrapRect.width - width, rect.left - wrapRect.left + rect.width / 2 - width / 2));
	let top = rect.top - wrapRect.top - pop.offsetHeight - 10;
	pop.classList.toggle("below", top < -wrapRect.top + 8 && rect.top - pop.offsetHeight < 8);
	if (pop.classList.contains("below")) top = rect.bottom - wrapRect.top + 10;
	pop.style.left = left + "px";
	pop.style.top = top + "px";
	pop.style.setProperty("--arrow", Math.max(16, Math.min(width - 16, rect.left - wrapRect.left + rect.width / 2 - left)) + "px");
}

// ---- Custom tiles (combo.js) ------------------------------------------------------
// A shell with info tiles in it. Like a group in a drawing program: dragging moves the shell; a tap picks a tile in the
// selected shell, and then dragging that one or its corner moves or sizes it alone. Dragged out, it is its own tile again.

/** After a change made outside of change(): keep it, draw, and show the tile's window. */
function finish(before, widget) {
	clearMarks();
	pushUndo(before);
	queueSave();
	render();
	renderLibrary();
	select(widget);
}

function hasRoom(widget, col, row, colspan, rowspan) {
	return col + colspan - 1 <= lastCol() && row + rowspan - 1 <= lastRow() && !blocked(widget, col, row, colspan, rowspan);
}

/** Put other tiles into this one, which becomes a shell: tiles on the page, or new ones ({ tile }). Neighbours keep their
 * places, others go where they are dropped (event) or where there is room. False (and nothing changed) if it can't be. */
function combineTiles(widget, others, event = null) {
	const list = B.layout.widgets, before = structuredClone(widget), placed = others.filter(other => list.includes(other));
	B.layout.widgets = list.filter(item => !placed.includes(item));
	const wrong = joinPlaces(widget, others, placed, event) ? null : putAll(widget, others, event);
	if (!wrong) return true;
	B.layout.widgets = list;
	for (const key of Object.keys(widget)) delete widget[key];
	Object.assign(widget, before);
	toast(wrong);
	return false;
}

function putAll(widget, others, event) {
	toShell(widget, labelOf);
	const pointer = event && cellAt(event);
	for (const other of others) {
		const items = isCombo(other) || other.colspan ? tilesOf(other) : [{ ...other, ...usualSize(other.tile) }];
		for (const item of items) {
			const at = pointer && { x: pointer.col - widget.col - item.w / 2, y: pointer.row - widget.row - item.h / 2 };
			const wrong = put(widget, item, labelOf, { at, room: (cols, rows) => growTo(widget, cols, rows) });
			if (wrong) return wrong;
		}
	}
	return null;
}

/** Room on the page for a larger shell: to the right and down, else to the left or up. Moves its corner and tells by how much. */
function growTo(widget, cols, rows) {
	const x = cols - widget.colspan, y = rows - widget.rowspan, first = unitGrid() ? unitGrid().start : 1;
	for (const shift of [{ x: 0, y: 0 }, { x, y: 0 }, { x: 0, y }, { x, y }]) {
		const col = widget.col - shift.x, row = widget.row - shift.y;
		if (col < first || row < first || !hasRoom(widget, col, row, cols, rows)) continue;
		Object.assign(widget, { col, row });
		return shift;
	}
	return null;
}

/** Tiles standing together: one shell over all of them, everything stays where it is. */
function joinPlaces(widget, others, placed, event) {
	const all = [widget, ...placed], area = item => item.colspan * item.rowspan;
	if (event && isCombo(widget) || placed.length < others.length || all.flatMap(tilesOf).length > MOST) return false;
	const col = Math.min(...all.map(item => item.col)), row = Math.min(...all.map(item => item.row));
	const colspan = Math.max(...all.map(item => item.col + item.colspan)) - col, rowspan = Math.max(...all.map(item => item.row + item.rowspan)) - row;
	if (colspan * rowspan > 1.6 * all.reduce((sum, item) => sum + area(item), 0) || !hasRoom(widget, col, row, colspan, rowspan)) return false;
	const tiles = all.flatMap(item => tilesOf(item).map(tile => ({ ...withSize(tile), x: tile.x + item.col - col, y: tile.y + item.row - row })));
	toShell(widget, labelOf);
	const wide = { ...widget, tiles: [], colspan, rowspan };
	for (const tile of tiles) put(wide, tile, labelOf, { at: tile });
	Object.assign(widget, { col, row, colspan, rowspan, tiles, label: widget.label === labelOf(tiles[0].tile).replace(/\s*\(.*\)$/, "") ? wide.label : widget.label });
	return true;
}

/** The info tile the dragged one is over: by the pointer, else by what the dragged tile covers. drag: a move on the page;
 * its `home` has where the tiles were before they made way. A tile from the list has only the pointer. */
function tileUnder(event, drag = null) {
	const { col, row } = cellAt(event), widget = drag && drag.widget, cell = GRID * B.scale;
	const at = (spot, { colspan, rowspan }) => ({ x: spot.col, y: spot.row, w: colspan, h: rowspan });
	const spots = B.layout.widgets.filter(other => other !== widget && other.kind === "info").map(other => ({ item: other, home: at(drag && drag.home.get(other) || other, other), now: at(other, other) }));
	const box = drag ? { x: drag.col + (event.clientX - drag.startX) / cell, y: drag.row + (event.clientY - drag.startY) / cell, w: widget.colspan, h: widget.rowspan } : { x: col, y: row, w: 1, h: 1 };
	return coveredBy({ x: col, y: row }, box, spots);
}

function showInto(target) {
	document.querySelectorAll("#canvas .drop-into").forEach(item => item.classList.remove("drop-into"));
	if (target) document.querySelector(`#canvas .widget[data-id="${CSS.escape(target.id)}"]`).classList.add("drop-into");
}

/** Dragging a tile over another moves it, and the others make way, as ever; combining is a drop on the field "Combine".
 * True while the dragged tile would go into another one. */
function holdOver(event, drag) {
	const count = tilesOf(drag.widget).length, into = combineTarget(event, drag, count, count ? tileUnder(event, drag) : null);
	if (drag.into && drag.into !== into) {
		drag.into = null;
		drag.lastCol = null;  // arrange again from here
		drag.element.classList.remove("over-tile");
		showInto(null);
	}
	if (!into) return false;
	if (drag.into) followPointer(event, drag);
	else goInto(event, drag, into);
	return true;
}

/** The tile that would take the dragged one(s) now, or null. The same for every tile, with one inside or many, and for tiles
 * from the list: held still over it a moment, the field "Combine" comes up, and the pointer has to be on that. Only an
 * empty custom tile, which says "Drop tiles here", takes them at once. drag: keeps the field and the timer. */
function combineTarget(event, drag, count, under) {
	const onField = drag.offer && inside(event, drag.offer.field, 8), target = onField ? drag.offer.target : under;
	const room = target && tilesOf(target).length + count <= MOST;
	if (onField) {
		clearTimeout(drag.timer);
		return target;
	}
	if (room && !tilesOf(target).length) {
		offerCombine(drag, null);
		return target;
	}
	if (drag.offer && drag.offer.target !== target && !nearField(event, drag.offer.field)) offerCombine(drag, null);
	// Still there. Also when the tile has just made way from under the pointer: it was the one meant.
	if (drag.rest && (drag.rest.target === target || !target) && Math.hypot(event.clientX - drag.rest.x, event.clientY - drag.rest.y) < STILL_PX) return null;
	clearTimeout(drag.timer);
	drag.rest = { target, x: event.clientX, y: event.clientY };
	const { clientX, clientY } = event;
	if (room && !(drag.offer && drag.offer.target === target)) drag.timer = setTimeout(() => offerCombine(drag, target, { clientX, clientY }), HOLD_MS);
	return null;
}

function inside(event, element, air = 0) {
	const box = element.getBoundingClientRect();
	return event.clientX >= box.left - air && event.clientX <= box.right + air && event.clientY >= box.top - air && event.clientY <= box.bottom + air;
}
const nearField = (event, field) => inside(event, field, 40);  // on the way to it, it stays

/** Show the field to drop on for combining with target, above or below the pointer and never under it. null: take it away. */
function offerCombine(drag, target, at = null) {
	clearTimeout(drag.timer);
	if (drag.offer) drag.offer.field.remove();
	drag.offer = null;
	document.querySelectorAll("#canvas .offered").forEach(item => item.classList.remove("offered"));
	if (!target) return;
	document.querySelector(`#canvas .widget[data-id="${CSS.escape(target.id)}"]`).classList.add("offered");
	const canvas = $("canvas"), rect = canvas.getBoundingClientRect(), field = el("div", "combine-field", `Combine with ${target.label || labelOf(target.tile)}`);
	const x = (at.clientX - rect.left) / B.scale, y = (at.clientY - rect.top) / B.scale;
	canvas.appendChild(field);
	const wide = field.offsetWidth, high = field.offsetHeight, away = drag.away || 34;
	field.style.left = Math.max(4, Math.min(canvas.offsetWidth - wide - 4, x - wide / 2)) + "px";
	field.style.top = (y - away - high >= 4 ? y - away - high : y + away) + "px";
	drag.offer = { target, field };
}

function goInto(at, drag, target) {
	drag.into = target;
	restoreHome(drag.home);
	drag.last = null;
	placeAll();
	applyPanelSize();
	clearGuides();
	drag.element.classList.add("over-tile");
	showInto(target);
	followPointer(at, drag);
}

function followPointer(at, drag) {
	drag.element.style.left = (drag.col - 1) * GRID + (at.clientX - drag.startX) / B.scale + "px";
	drag.element.style.top = (drag.row - 1) * GRID + (at.clientY - drag.startY) / B.scale + "px";
}

/** The number of the tile inside a custom tile that is under the pointer, or null. */
function innerAt(event, widget) {
	if (!isCombo(widget)) return null;
	const { col, row } = cellAt(event), x = col - widget.col, y = row - widget.row;
	const i = widget.tiles.findIndex(tile => x >= tile.x && x < tile.x + tile.w && y >= tile.y && y < tile.y + tile.h);
	return i < 0 ? null : i;
}

function pickInner(widget, i) {
	E.inner = i;
	openPopover(widget);
}

/** Outline the picked tile inside the selected custom tile, with a corner to size it. */
function showInner(widget) {
	document.querySelectorAll("#canvas .combo-part.picked").forEach(item => { item.classList.remove("picked"); item.querySelector(":scope > .resize").remove(); });
	if (!widget || E.inner === null) return;
	const box = document.querySelector(`#canvas .combo-part[data-part="${CSS.escape(`${widget.id}/${E.inner}`)}"]`);
	if (!box) return;
	box.classList.add("picked");
	const corner = el("span", `resize ${gripOf(widget.tiles[E.inner], widget.colspan, widget.rowspan)}`);
	corner.addEventListener("pointerdown", event => { event.stopPropagation(); event.preventDefault(); if (!E.drag) startInner(event, "size"); });
	box.appendChild(corner);
}

function startInner(event, mode) {
	const widget = E.selected, element = document.querySelector(`#canvas .widget[data-id="${CSS.escape(widget.id)}"]`);
	E.drag = { mode, widget, element, box: element.querySelector(".combo-part.picked"), home: widget.tiles, grip: gripOf(widget.tiles[E.inner], widget.colspan, widget.rowspan), startX: event.clientX, startY: event.clientY, moved: false, before: snapshot() };
	track(event, element, onInner, stopInner);
}

function onInner(event) {
	const drag = E.drag;
	if (!drag || !drag.moved && Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 6) return;
	if (!drag.moved) closePopover();
	drag.moved = true;
	const { widget, home } = drag, cell = GRID * B.scale, own = home[E.inner], { col, row } = cellAt(event);
	const dx = (event.clientX - drag.startX) / cell, dy = (event.clientY - drag.startY) / cell;
	drag.out = drag.mode === "move" && (col < widget.col || row < widget.row || col >= widget.col + widget.colspan || row >= widget.row + widget.rowspan);
	drag.box.classList.toggle("out", drag.out);
	const next = drag.out ? home : drag.mode === "move" ? moveInner(home, E.inner, Math.round(own.x + dx), Math.round(own.y + dy), widget.colspan, widget.rowspan)
		: resizeInner(home, E.inner, Math.round(own.w + (drag.grip === "nw" ? -dx : dx)), Math.round(own.h + (drag.grip === "nw" ? -dy : dy)), widget.colspan, widget.rowspan, drag.grip);
	if (next && JSON.stringify(next) !== JSON.stringify(widget.tiles)) {
		widget.tiles = next;
		drawTile(drag.element, widget);
	}
	if (drag.out) Object.assign(drag.box.style, { left: (own.x + dx) * GRID + "px", top: (own.y + dy) * GRID + "px" });
	else Object.assign(drag.box.style, { left: widget.tiles[E.inner].x * GRID + "px", top: widget.tiles[E.inner].y * GRID + "px" });
}

function stopInner(event) {
	const drag = E.drag;
	E.drag = null;
	if (!drag) return;
	const { widget } = drag;
	if (!drag.moved) return pickInner(widget, null);
	if (event.type === "pointercancel") widget.tiles = drag.home;
	else if (drag.out && event.type === "pointerup" && separate(widget, E.inner, event)) return finish(drag.before, widget);
	if (drag.before !== snapshot()) {
		pushUndo(drag.before);
		queueSave();
	}
	render();
}

/** The rows of a tile's window about custom tiles: the tiles inside to pick from, and one to add. */
function comboRows(pop, widget) {
	const tiles = tilesOf(widget), tool = (text, onPick) => {
		const button = el("button", "ghost", text);
		button.type = "button";
		button.addEventListener("click", onPick);
		return button;
	};
	if (isCombo(widget) && tiles.length) {
		const names = segmented([["all", "All"], ...tiles.map((one, i) => [String(i), labelOf(one.tile).replace(/\s*\(.*\)$/, "")])], E.inner === null ? "all" : String(E.inner),
			i => pickInner(widget, i === "all" ? null : Number(i)), "Tile to set");
		names.classList.add("wrap");
		pop.appendChild(row("Tiles", names));
		if (E.inner !== null) {
			pop.appendChild(row("Place", tool("Take out", () => change(widget, () => separate(widget, E.inner) && void (E.inner = null)))));
			return;
		}
		pop.appendChild(row("Place", tool("Fill the tile", () => change(widget, () => fill(widget, usualSize) ? undefined : false))));
	}
	if (tiles.length >= MOST) return;
	const choice = el("select"), options = (name, entries) => {
		if (!entries.length) return;
		const group = el("optgroup");
		group.label = name;
		for (const [value, text] of entries) group.appendChild(new Option(text, value));
		choice.appendChild(group);
	};
	choice.setAttribute("aria-label", "Combine with");
	choice.appendChild(new Option("Choose a tile…", ""));
	const near = B.layout.widgets.filter(other => other !== widget && other.kind === "info" && tilesOf(other).length && tilesOf(other).length + tiles.length <= MOST);
	options("On this page", near.map(other => [`#${other.id}`, other.label]));
	for (const [name, ids] of Object.entries(TILE_GROUPS)) options(name, ids.filter(id => TILES[id]).map(id => [id, TILES[id].label]));
	choice.addEventListener("change", () => {
		const value = choice.value, other = value.startsWith("#") ? near.find(one => `#${one.id}` === value) : { tile: value };
		if (value) change(widget, () => combineTiles(widget, [other]));
		renderLibrary();
	});
	pop.appendChild(row(isCombo(widget) ? "Add" : "Combine", choice));
	if (isCombo(widget) && tiles.length) pop.appendChild(el("div", "pop-matches", "Tap a tile in it to move or size it. Drag it out to take it out."));
}

/** What combining made larger goes back to its size from before. */
const giveBack = widget => shrinkBack(widget, labelOf, (col, row, colspan, rowspan) => hasRoom(widget, col, row, colspan, rowspan));

/** Take one tile out of a custom one, onto the page as its own again: where it is dropped, or where there is room. */
function separate(widget, i, event = null) {
	const before = structuredClone(widget), out = widget.tiles[i], size = out.was || out;
	takeOut(widget, i, labelOf);
	giveBack(widget);
	const single = { id: "info_" + Date.now() + "_" + Math.floor(Math.random() * 1000), kind: "info", label: labelOf(out.tile), colspan: Math.min(unitSize(size.w), maxUnits(unitGrid()) * 3 - 1), rowspan: unitSize(size.h), ...kept(out) };
	const spot = freeSpot(single, single.colspan, single.rowspan);
	if (!spot) {
		for (const key of Object.keys(widget)) delete widget[key];
		Object.assign(widget, before);
		toast("No room for it on this page: make some, or delete a tile");
		return false;
	}
	B.layout.widgets.push(Object.assign(single, spot));
	if (event) placeNear(single, event);
	return true;
}

function deleteInner(widget) {
	change(widget, () => { takeOut(widget, E.inner, labelOf); giveBack(widget); E.inner = null; });
	renderLibrary();
}

/** Move a tile that has just been added to where it was dropped; the others make way as when moving one. */
function placeNear(widget, event) {
	const cell = cellAt(event), grid = unitGrid(), home = new Map(B.layout.widgets.map(item => [item, { col: item.col, row: item.row }]));
	const place = (at, span, last) => {
		const start = Math.max(1, Math.min(last - span + 1, at - Math.floor(span / 2))), snapped = grid ? snapPos(start, grid) : start;
		return snapped + span - 1 > last ? snapped - grid.step : snapped;
	};
	if (!arrangeAround(widget, place(cell.col, widget.colspan, lastCol()), place(cell.row, widget.rowspan, lastRow()), { home })) restoreHome(home);
}

function combineMarked() {
	const [first, ...rest] = markedWidgets().sort(readingOrder), before = snapshot();
	if (combineTiles(first, rest)) finish(before, first);
}

/** The flight display's own settings; those of a part only while it is shown. */
function displayRows(pop, widget, target) {
	const options = displayOptions(target), shown = key => partValue(target, TILES.flight_display.parts.find(part => part.key === key));
	for (const [key, { label, options: choices, unit, when }] of Object.entries(DISPLAY_CHOICES)) {
		if (when && !shown(when)) continue;
		const control = segmented(choices.map(([value, name]) => [String(value), name]), String(options[key]), value => change(widget, () => setDisplay(target, key, choices.find(([one]) => String(one) === value)[0])), label);
		pop.appendChild(unit ? row(label, control, el("span", "pop-unit", unit)) : row(label, control));
	}
}

function timeChoice(now, onPick) {
	const time = el("select");
	time.setAttribute("aria-label", "Time shown");
	for (const [seconds, name] of TIMES) time.appendChild(new Option(`Last ${name}`, seconds));
	time.value = now;
	time.addEventListener("change", () => onPick(Number(time.value)));
	return time;
}

/** The graph's own settings: which values, how long, and each value's scale. */
function graphRows(pop, widget, target) {
	const options = graphOptions(target), group = el("div", "pop-toggles");
	group.setAttribute("role", "group");
	group.setAttribute("aria-label", "Values");
	for (const value of VALUES) {
		const button = el("button", "toggle", value.label);
		button.type = "button";
		button.setAttribute("aria-pressed", String(options.values.includes(value.key)));
		button.addEventListener("click", () => change(widget, () => toggleValue(target, value.key)));
		group.appendChild(button);
	}
	pop.appendChild(row("Values", group));
	pop.appendChild(row("Time", timeChoice(options.seconds, seconds => change(widget, () => setGraph(target, "seconds", seconds)))));
	const scales = el("div", "pop-scales");
	for (const value of VALUES.filter(one => options.values.includes(one.key))) {
		const choice = el("select"), line = el("label", "", value.label);
		for (const end of [0, ...value.scales]) choice.appendChild(new Option(end ? `${value.both ? "±" : ""}${amount(end, { ...value, digits: 0 }).join(" ").replace(".0 ", " ")}` : "Automatic", end));
		choice.value = options.scale[value.key] || 0;
		choice.addEventListener("change", () => change(widget, () => {
			const scale = { ...options.scale, [value.key]: Number(choice.value) };
			if (!scale[value.key]) delete scale[value.key];
			setGraph(target, "scale", scale);
		}));
		line.appendChild(choice);
		scales.appendChild(line);
	}
	pop.appendChild(row("Scale", scales));
}

/** Move a widget to another of the phone page's screens, to its first free spot there. */
function moveToScreen(widget, number) {
	if (number === B.screen) return;
	const before = snapshot(), shown = B.screen, screens = allScreens();
	if (number === screens.length) screens.push([]);
	B.layout.widgets = screens[number];
	const spot = freeSpot(widget, widget.colspan, widget.rowspan);
	B.layout.widgets = screens[shown];
	if (!spot) {
		toast(`Page ${number + 1} has no room for it`);
		return;
	}
	B.layout.widgets = screens[shown].filter(item => item !== widget);
	screens[number].push(Object.assign(widget, spot));
	pushUndo(before);
	showScreen(number);
	queueSave();
	select(widget);
}

/** Take the shown screen off the phone page, with what is on it. */
function deleteScreen() {
	if (B.screens.length < 2) return;
	pushUndo();
	const screens = allScreens().filter((_, number) => number !== B.screen);
	useScreens(screens, B.screen);
	select(null);
	render();
	renderLibrary();
	queueSave();
}

function addScreen() {
	pushUndo();
	allScreens().push([]);
	showScreen(B.screens.length - 1);
	queueSave();
}

/** The label, edited in place at the top of the popover. */
function labelInput(widget) {
	const label = el("input", "pop-name");
	label.value = widget.label;
	label.setAttribute("aria-label", "Label");
	label.spellcheck = false;
	let labelBefore = null;
	label.addEventListener("focus", () => { labelBefore = snapshot(); });
	label.addEventListener("input", () => { widget.label = label.value; queueSave(); });
	label.addEventListener("change", () => { if (labelBefore && labelBefore !== snapshot()) pushUndo(labelBefore); render(); openPopover(widget); });
	label.addEventListener("keydown", event => { if (event.key === "Enter") label.blur(); });
	return label;
}

const TRASH_SVG = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>`;

function moreOptions(widget) {
	const box = el("div", "pop-more");
	const hold = el("input");
	hold.type = "number";
	hold.min = "0";
	hold.max = "10000";
	hold.value = String(widget.hold_ms || 0);
	hold.setAttribute("aria-label", "Hold time in milliseconds");
	hold.addEventListener("change", () => change(widget, () => { widget.hold_ms = Math.max(0, Math.min(10000, Number(hold.value) || 0)); }));
	box.appendChild(row("Hold", hold, el("span", "pop-unit", "ms")));

	const stateOptions = [["auto", "Automatic"], ["none", "None"], ...B.sources.map(source => [source.id, source.label])];
	const state = el("select");
	state.setAttribute("aria-label", "State");
	for (const [value, text] of stateOptions) state.add(new Option(value === "auto" || value === "none" ? text : `Follows ${text}`, value));
	state.value = widget.state || "auto";
	state.addEventListener("change", () => change(widget, () => { widget.state = state.value; }));
	box.appendChild(row("State", state));

	if (!stateSuppliesIcons(widget) && B.icons.length) {
		const search = el("input");
		search.type = "search";
		search.placeholder = "Search icons";
		search.setAttribute("aria-label", "Search icons");
		const grid = el("div", "icon-grid");
		const fill = () => {
			grid.textContent = "";
			const none = el("button", "", "No icon");
			none.type = "button";
			none.setAttribute("aria-pressed", String(!widget.icon));
			none.addEventListener("click", () => change(widget, () => { delete widget.icon; }));
			grid.appendChild(none);
			const words = search.value.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
			const found = words.length ? B.icons.filter(name => words.every(word => name.toLowerCase().includes(word))) : B.icons;
			for (const name of found.slice(0, ICON_GRID_LIMIT)) {
				const tile = el("button");
				tile.type = "button";
				tile.title = name;
				tile.setAttribute("aria-label", name);
				tile.setAttribute("aria-pressed", String(widget.icon === name));
				const image = el("img");
				image.src = iconUrl(name);
				image.alt = "";
				image.loading = "lazy";
				tile.appendChild(image);
				tile.addEventListener("click", () => change(widget, () => { widget.icon = name; }));
				grid.appendChild(tile);
			}
			if (found.length > ICON_GRID_LIMIT) grid.appendChild(el("span", "hint", `${found.length - ICON_GRID_LIMIT} more: refine the search.`));
		};
		search.addEventListener("input", fill);
		fill();
		box.appendChild(row("Icon", search));
		box.appendChild(grid);
	}
	return box;
}

function deleteWidget(widget) {
	pushUndo();
	B.layout.widgets = B.layout.widgets.filter(item => item !== widget);
	E.selected = null;
	closePopover();
	render();
	queueSave();
	renderLibrary();
}

// ---- Action library ------------------------------------------------------------

async function loadActions() {
	if (E.actions) return;
	try {
		E.actions = (await api("/api/actions")).actions || [];
		E.actionsError = "";
	} catch (error) {
		E.actions = null;
		E.actionsError = error.message;
	}
	renderLibrary();
}

function hasIcon(action) {
	const source = B.actionSource[action.action_name];
	return Boolean((source && Object.values(source.icons).some(Boolean)) || action.icon);
}

function newWidget(action) {
	const iconic = hasIcon(action);
	const [colspan, rowspan] = iconic ? SIZES.M : SIZES.Wide;
	const widget = {
		id: "button_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
		kind: "button",
		label: action.label,
		action_name: action.action_name,
		hold_ms: 0,
		fire_on: "press",
		colspan: Math.min(colspan, deviceCols()),
		rowspan,
	};
	const source = B.actionSource[action.action_name];
	if (action.icon && !(source && Object.values(source.icons).some(Boolean))) widget.icon = action.icon;
	return widget;
}

/** Add the action as a new button: at the first free spot, or moved to `cell` like a drag. */
function addAction(action, cell = null) {
	if (E.replaceTarget) {
		replaceAction(E.replaceTarget, action);
		return;
	}
	const before = snapshot();
	const widget = newWidget(action);
	const spot = findRoom(widget);
	if (!spot) {
		toast("No room for another button on this page");
		return;
	}
	Object.assign(widget, spot);
	B.layout.widgets.push(widget);
	if (cell) {
		const col = Math.max(1, Math.min(deviceCols() - widget.colspan + 1, cell.col - Math.floor(widget.colspan / 2)));
		const row = Math.max(1, cell.row - Math.floor(widget.rowspan / 2));
		const home = new Map(B.layout.widgets.map(item => [item, { col: item.col, row: item.row }]));
		if (!arrangeAround(widget, col, row, { home })) restoreHome(home);
	}
	pushUndo(before);
	queueSave();
	render();
	renderLibrary();
	select(widget);
}

/** Add an info tile (see tiles.js) at the first free spot. */
/** Add an info tile, or an empty custom tile (COMBO). event: where it was dropped; target: the tile it goes into. */
function addInfoTile(id, event = null, target = null) {
	const tile = id === COMBO ? { label: EMPTY_NAME, cols: 11, rows: 5 } : TILES[id];
	if (target) {
		const undo = snapshot();
		if (combineTiles(target, [{ tile: id }], event)) finish(undo, target);
		return;
	}
	const before = snapshot();
	const widget = {
		id: "info_" + Date.now() + "_" + Math.floor(Math.random() * 1000),
		kind: "info", tile: id, label: tile.label,
		colspan: Math.min(tile.cols, unitGrid() ? spanOf(maxUnits(unitGrid()), unitGrid()) : deviceCols()), rowspan: tile.rows,
	};
	const spot = findRoom(widget);
	if (!spot) {
		toast("No room for this tile on this page");
		return;
	}
	Object.assign(widget, spot);
	if (id === COMBO) widget.tiles = [];
	B.layout.widgets.push(widget);
	if (event) placeNear(widget, event);
	pushUndo(before);
	queueSave();
	render();
	renderLibrary();
	select(widget);
}

function startReplace(widget) {
	E.replaceTarget = widget;
	closePopover();
	renderLibrary();
	openLibrary(true);
	$("library").scrollIntoView({ block: "nearest", behavior: "smooth" });
	$("library_search").focus();
}

/** On a phone the library is a sheet over the page; elsewhere it always stands below the panel. */
function openLibrary(open) {
	$("library").classList.toggle("open", open);
	if (open) closePopover();
}

function stopReplace() {
	E.replaceTarget = null;
	renderLibrary();
}

function replaceAction(widget, action) {
	E.replaceTarget = null;
	change(widget, () => {
		const oldLabel = actionLabelFor(widget.action_name);
		if (!widget.label || widget.label === oldLabel || widget.label === widget.action_name) widget.label = action.label;
		widget.action_name = action.action_name;
		const source = B.actionSource[action.action_name];
		if (action.icon && !(source && Object.values(source.icons).some(Boolean))) widget.icon = action.icon;
		else delete widget.icon;
	});
	renderLibrary();
	select(widget);
}

function renderLibrary() {
	const title = $("library_title");
	title.textContent = "";
	if (B.surface === "info") {
		renderTileLibrary();
		return;
	}
	if (E.replaceTarget) {
		title.append(`Pick the new action for “${E.replaceTarget.label}”`);
		const cancel = el("button", "ghost", "Cancel");
		cancel.type = "button";
		cancel.addEventListener("click", stopReplace);
		title.appendChild(cancel);
	} else {
		title.textContent = "Add a button";
	}
	const groupsBox = $("library_groups");
	const tiles = $("library_tiles");
	groupsBox.textContent = "";
	tiles.textContent = "";
	if (!E.actions) {
		tiles.appendChild(el("span", "hint", E.actionsError ? `Can't load the game's actions: ${E.actionsError}` : "Loading the game's actions…"));
		return;
	}
	const groups = ["All", ...new Set(E.actions.map(action => action.group || "Other")), INFO_GROUP];
	for (const group of groups) {
		const chip = el("button", "chip", group);
		chip.type = "button";
		chip.setAttribute("aria-pressed", String(group === E.group));
		chip.addEventListener("click", () => { E.group = group; renderLibrary(); });
		groupsBox.appendChild(chip);
	}
	const words = $("library_search").value.toLowerCase().split(/\s+/).filter(Boolean);
	if (E.group === INFO_GROUP && !E.replaceTarget) {
		const placedTiles = new Set(allScreens().flat().filter(widget => widget.kind === "info").flatMap(tilesOf).map(one => one.tile));
		for (const [id, tile] of Object.entries(TILES)) {
			if (!words.every(word => tile.label.toLowerCase().includes(word))) continue;
			const button = el("button", "tile");
			button.type = "button";
			if (placedTiles.has(id)) button.appendChild(el("span", "placed", ""));
			button.appendChild(el("span", "tile-label", tile.label));
			libraryDrag(button, (event, target) => addInfoTile(id, event, target), true);
			tiles.appendChild(button);
		}
		return;
	}
	const onPage = new Set(allScreens().flat().map(widget => widget.action_name));
	const shown = E.actions
		.filter(action => E.group === "All" || (action.group || "Other") === E.group)
		.filter(action => words.every(word => action.label.toLowerCase().includes(word) || action.action_name.toLowerCase().includes(word)))
		.sort((a, b) => Number(!hasIcon(a)) - Number(!hasIcon(b)) || a.label.localeCompare(b.label));
	for (const action of shown) tiles.appendChild(libraryTile(action, onPage.has(action.action_name)));
	if (!shown.length) tiles.appendChild(el("span", "hint", "No action matches."));
}

/** The Info view's library: info tiles only, in groups. */
function renderTileLibrary() {
	$("library_title").textContent = "Add a tile";
	$("library_search").placeholder = "Search tiles: health, fuel, location…";
	$("library_search").setAttribute("aria-label", "Search tiles");
	$("library_hint").textContent = "Tap to add, or drag onto the panel. To combine tiles, hold one over another and drop it on “Combine”.";
	const groupsBox = $("library_groups");
	const tiles = $("library_tiles");
	groupsBox.textContent = "";
	tiles.textContent = "";
	const groups = ["All", ...Object.keys(TILE_GROUPS)];
	if (!groups.includes(E.tileGroup)) E.tileGroup = "All";
	for (const group of groups) {
		const chip = el("button", "chip", group);
		chip.type = "button";
		chip.setAttribute("aria-pressed", String(group === E.tileGroup));
		chip.addEventListener("click", () => { E.tileGroup = group; renderLibrary(); });
		groupsBox.appendChild(chip);
	}
	const words = $("library_search").value.toLowerCase().split(/\s+/).filter(Boolean);
	const ids = E.tileGroup === "All" ? Object.values(TILE_GROUPS).flat() : TILE_GROUPS[E.tileGroup];
	const placedTiles = new Set(allScreens().flat().filter(widget => widget.kind === "info").flatMap(tilesOf).map(one => one.tile));
	let shown = 0;
	if (words.every(word => "custom tile combine empty".includes(word))) {
		const button = el("button", "tile custom");
		button.type = "button";
		button.title = `An empty tile: drop up to ${MOST} tiles into it`;
		button.appendChild(el("span", "tile-label", "+ " + EMPTY_NAME));
		libraryDrag(button, event => addInfoTile(COMBO, event));
		tiles.appendChild(button);
		shown++;
	}
	for (const id of newFirst(ids, "info")) {
		const tile = TILES[id];
		if (!tile || !words.every(word => tile.label.toLowerCase().includes(word))) continue;
		const button = el("button", "tile");
		button.type = "button";
		if (placedTiles.has(id)) button.appendChild(el("span", "placed", ""));
		if (NEW_TILES.info.includes(id)) {
			button.classList.add("new");
			button.appendChild(el("span", "new-mark", "New"));
		}
		button.appendChild(el("span", "tile-label", tile.label));
		libraryDrag(button, (event, target) => addInfoTile(id, event, target), true);
		tiles.appendChild(button);
		shown++;
	}
	if (!shown) tiles.appendChild(el("span", "hint", "No tile matches."));
}

/** The Buttons view's library texts (the Info view changes them). */
function buttonLibraryTexts() {
	$("library_search").placeholder = "Search actions: gear, shields, quantum…";
	$("library_search").setAttribute("aria-label", "Search actions");
	$("library_hint").textContent = "Tap to add, or drag onto the panel. Icon and on/off state come with the action.";
}

function libraryTile(action, placed) {
	const tile = el("button", "tile");
	tile.type = "button";
	tile.title = action.action_name;
	if (placed) tile.appendChild(el("span", "placed", ""));
	const source = B.actionSource[action.action_name];
	const icon = action.icon || (source && Object.values(source.icons).find(Boolean));
	if (icon) {
		const image = el("img");
		image.src = iconUrl(icon);
		image.alt = "";
		image.loading = "lazy";
		image.draggable = false;
		tile.appendChild(image);
	}
	tile.appendChild(el("span", "tile-label", action.label));
	tile.addEventListener("pointerdown", event => startTileDrag(event, action, tile));
	tile.addEventListener("click", event => { if (event.detail === 0) addAction(action); });  // keyboard
	return tile;
}

// Tap adds at the first free spot; dragging onto the panel adds where it is dropped.
/** An info tile in the library: a tap (or Enter) adds it, dragging drops it on the panel. */
function libraryDrag(tile, add, combines = false) {
	tile.addEventListener("pointerdown", event => startLibraryDrag(event, tile, add, combines));
	tile.addEventListener("click", event => { if (event.detail === 0) add(null); });
}

function startTileDrag(event, action, tile) {
	startLibraryDrag(event, tile, at => addAction(action, at && cellAt(at)));
}

/** add(event, target): dropped there, null for a tap. combines: it can go into a tile (target), as when moving one. */
function startLibraryDrag(event, tile, add, combines = false) {
	if (event.button !== 0) return;
	if (isPhone()) {  // the sheet covers the panel and scrolls: only a tap adds
		tile.addEventListener("click", clicked => { if (clicked.detail) add(null); }, { once: true });
		return;
	}
	const start = { x: event.clientX, y: event.clientY };
	const drag = { away: 56 };  // the field stays clear of the tile under the pointer
	let ghost = null, target = null;
	const move = moveEvent => {
		if (!ghost && Math.hypot(moveEvent.clientX - start.x, moveEvent.clientY - start.y) < 8) return;
		if (!ghost) {
			ghost = tile.cloneNode(true);
			ghost.classList.add("ghost-tile");
			document.body.appendChild(ghost);
		}
		ghost.style.left = moveEvent.clientX - 46 + "px";
		ghost.style.top = moveEvent.clientY - 46 + "px";
		const over = overCanvas(moveEvent);
		$("canvas").classList.toggle("drop-target", over);
		target = combines && over ? combineTarget(moveEvent, drag, 1, tileUnder(moveEvent)) : null;
		if (!over) offerCombine(drag, null);
		showInto(target);
		ghost.classList.toggle("over-tile", Boolean(target));
	};
	const up = upEvent => {
		$("canvas").classList.remove("drop-target");
		offerCombine(drag, null);
		if (!ghost) {
			if (upEvent.type === "pointerup") add(null);
			return;
		}
		ghost.remove();
		showInto(null);
		if (upEvent.type === "pointerup" && overCanvas(upEvent)) add(upEvent, target);
	};
	track(event, tile, move, up);
}

function overCanvas(event) {
	const rect = $("canvas").getBoundingClientRect();
	return event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
}

// ---- Entering and leaving edit mode ------------------------------------------

function realDevice() {
	return ownDevice();
}

/** The touchscreen's size, for the layout that fits it; unknown outside the app: then a Xeneon Edge lying down. */
async function touchSize() {
	const controls = touchControls(), state = controls && await controls.state().catch(() => null);
	return state && state.size || undefined;
}

function updateBar() {
	const editing = B.editing;
	$("edit_bar").hidden = !editing;
	$("edit_start").hidden = editing;
	$("page_follow").hidden = editing;
	$("library").hidden = !editing;
	$("screen_add").hidden = $("screen_delete").hidden = !editing;
	$("edit_copy_wrap").hidden = !editing || B.surface !== "info";  // button pages hold different buttons per seat
	if (!editing) closeCopyMenu();
	for (const button of document.querySelectorAll("#device_switch button")) {
		button.setAttribute("aria-pressed", String((button.dataset.device === "touch" ? isTouchLayout(B.device) : button.dataset.device === B.device)));
		if (button.dataset.device === "touch") button.hidden = !settings.touch_window && !settings.touch_preview;
	}
	$("view_buttons").classList.toggle("editing", editing);
}

async function startEditing() {
	B.editing = true;
	E.undo = [];
	E.selected = null;
	E.group = E.tileGroup = "All";  // the whole list, not the search from last time
	$("library_search").value = "";
	setSaved("");
	updateBar();
	render();
	if (B.surface === "info") {
		renderLibrary();
		return;
	}
	buttonLibraryTexts();
	await loadActions();
}

/** follow: false when the view switches right after (switching opens its own page). */
async function stopEditing({ follow = true } = {}) {
	if (hasScreens(B.device) && allScreens().some(widgets => !widgets.length) && B.screens.length > 1) {  // empty pages go
		const shown = B.layout.widgets, filled = B.screens.filter(widgets => widgets.length);
		useScreens(filled.length ? filled : [[]], filled.indexOf(shown));
		queueSave();
	}
	await flush();
	B.editing = false;
	tellEdited();
	openLibrary(false);
	E.selected = null;
	E.marked.clear();
	E.replaceTarget = null;
	closePopover();
	updateBar();
	if (B.device !== realDevice()) await setDevice(realDevice());
	else render();
	if (follow) followPlayer();
}

async function switchDevice(device) {
	if (device === "touch") device = editedTouchDevice(settings.touch_show, await touchSize());
	if (device === B.device) return;
	await flush();
	E.undo = [];
	E.selected = null;
	closePopover();
	await setDevice(device);
	updateBar();
}

async function resetPage() {
	const page = currentPage();
	if (!page || isPractice(page.view)) return;
	const what = B.surface === "info" ? "tiles" : "buttons";
	const result = B.device === "phone" ? `On phones, it gets the ${what} of the tablet page again.` : hasScreens(B.device) ? "On the touchscreen, it is filled from your other pages again."
		: `It gets its default ${what} again.`;
	if (!await ask(`Reset the ${page.label} page?`, `${result} “Undo” brings yours back.`, "Reset") || currentPage() !== page) return;
	await flush();
	try {
		const layout = await api(`/api/layouts/${encodeURIComponent(page.view)}/reset?device=${B.device}`, { method: "POST" });
		pushUndo();
		adoptLayout(layout, page.view);
		E.selected = null;
		closePopover();
		render();
		renderLibrary();
		setSaved("Saved");
	} catch (error) {
		toast(error.message);
	}
}

// ---- Copying an info page's layout to other pages ----------------------------

function closeCopyMenu() {
	$("edit_copy_menu").hidden = true;
	$("edit_copy").setAttribute("aria-expanded", "false");
}

function openCopyMenu() {
	const menu = $("edit_copy_menu");
	if (!menu.hidden) return closeCopyMenu();
	const page = currentPage();
	if (!page) return;
	menu.textContent = "";
	menu.appendChild(el("div", "copy-title", `Copy the ${page.label} layout to`));
	const boxes = [];
	for (const other of B.pages.filter(item => item.view !== page.view)) {
		const label = el("label", "copy-option");
		const box = document.createElement("input");
		box.type = "checkbox";
		box.value = other.view;
		box.dataset.label = other.label;
		boxes.push(box);
		label.append(box, document.createTextNode(other.label));
		menu.appendChild(label);
	}
	const go = el("button", "primary", "Copy");
	go.type = "button";
	go.disabled = true;
	for (const box of boxes) box.addEventListener("change", () => { go.disabled = !boxes.some(item => item.checked); });
	go.addEventListener("click", () => copyLayout(page, boxes.filter(box => box.checked)));
	menu.appendChild(go);
	menu.hidden = false;
	$("edit_copy").setAttribute("aria-expanded", "true");
}

async function copyLayout(page, boxes) {
	const names = boxes.map(box => box.dataset.label);
	const where = B.device === "phone" ? " on phones" : isTouchLayout(B.device) ? " on the touchscreen" : "";
	if (!await ask(`Copy the ${page.label} layout?`, `It replaces the layout of ${names.join(", ")}${where}.`, "Replace")) return;
	await flush();  // copy what's on screen, including a save still waiting
	try {
		const result = await api(`/api/layouts/${encodeURIComponent(page.view)}/copy?device=${B.device}`, { method: "POST", body: { to: boxes.map(box => box.value) } });
		closeCopyMenu();
		toast(`Copied to ${result.copied.length === names.length ? names.join(", ") : result.copied.length + " pages"}`, true);
	} catch (error) {
		toast(error.message);
	}
}

export function initEditor() {
	B.editHooks = {
		decorate(element, widget) {
			element.classList.add("editing");
			if (widget === E.selected) element.classList.add("selected");
			if (E.marked.has(widget)) element.classList.add("marked");
			element.addEventListener("pointerdown", startMove);
			const resize = el("span", "resize");
			resize.addEventListener("pointerdown", startResize);
			element.appendChild(resize);
		},
		beforeRender() {
			closePopover();
			if (E.drag) {  // the page is drawn anew under a drag (changed on another device): its element is gone
				offerCombine(E.drag, null);
				clearGuides();
				E.drag = null;
			}
		},
		afterRender() {
			positionWidthHandle();
			$("screen_delete").disabled = B.screens.length < 2;
			for (const widget of [...E.marked]) if (!B.layout.widgets.includes(widget)) E.marked.delete(widget);
			showMarks();
			if (B.editing && E.selected && B.layout.widgets.includes(E.selected) && !E.drag) openPopover(E.selected);
		},
		flush,
		stop: stopEditing,
		screenShown() {
			E.selected = null;
			E.marked.clear();
			closePopover();
		},
		deselect: () => select(null),
		pageLoaded() {
			E.undo = [];
			E.selected = null;
			E.marked.clear();
			E.replaceTarget = null;
			for (const widget of B.layout.widgets) normalizeWidget(widget);
			if (B.editing) renderLibrary();
		},
	};
	$("edit_start").addEventListener("click", startEditing);
	let wanted = false;  // the tour's steps about edit mode (tour.js)
	document.addEventListener("touredit", async event => {
		wanted = event.detail;
		if (wanted) {
			await setSurface("info");
		}
		if (wanted && !B.editing) await startEditing();
		else if (!wanted && B.editing) await stopEditing();
	});
	// "Edit" on the touchscreen (app.js has shown the view): this page, as the touchscreen has it.
	document.addEventListener("edittouchpage", async ({ detail }) => {
		await setSurface(detail.surface);
		if (B.layout.view !== detail.view) await showPage(detail.view);
		if (!B.editing) await startEditing();
		await switchDevice("touch");
		showScreen(detail.screen);
	});
	$("edit_done").addEventListener("click", () => stopEditing());
	$("edit_undo").addEventListener("click", undo);
	$("edit_add").addEventListener("click", () => openLibrary(!$("library").classList.contains("open")));
	$("library_close").addEventListener("click", () => openLibrary(false));
	$("screen_add").addEventListener("click", addScreen);
	$("screen_delete").addEventListener("click", deleteScreen);
	$("edit_reset").addEventListener("click", resetPage);
	$("edit_copy").addEventListener("click", openCopyMenu);
	document.addEventListener("pointerdown", event => {
		if (!$("edit_copy_menu").hidden && !$("edit_copy_wrap").contains(event.target)) closeCopyMenu();
	});
	$("width_handle").addEventListener("pointerdown", startWidthDrag);
	for (const button of document.querySelectorAll("#device_switch button")) {
		button.addEventListener("click", () => switchDevice(button.dataset.device));
	}
	$("library_search").addEventListener("input", renderLibrary);
	$("canvas").addEventListener("pointerdown", event => {
		if (!B.editing || event.target !== event.currentTarget || event.button !== 0) return;  // empty panel space only
		if (event.shiftKey) startBox(event);
		else select(null);
	});
	$("edit_delete_marked").addEventListener("click", deleteMarked);
	$("edit_combine_marked").addEventListener("click", combineMarked);
	document.addEventListener("keydown", event => {
		if (!B.editing) return;
		const typing = ["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement?.tagName);
		if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z" && !typing) {
			event.preventDefault();
			undo();
		} else if (event.key === "Escape") {
			if (E.replaceTarget) stopReplace();
			else if (E.selected && E.inner !== null) pickInner(E.selected, null);
			else select(null);
		} else if ((event.key === "Delete" || event.key === "Backspace") && !typing) {
			if (E.marked.size) { event.preventDefault(); deleteMarked(); }
			else if (E.selected) { event.preventDefault(); if (E.inner === null) deleteWidget(E.selected); else deleteInner(E.selected); }
		}
	});
	window.addEventListener("resize", positionWidthHandle);
	window.addEventListener("devicechange", () => { if (B.editing) stopEditing(); });
	updateBar();
}
