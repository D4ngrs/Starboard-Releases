// Edit mode: move/resize with slot reordering, the action library, the button popover, undo, autosave.
// Phones have pages of their own: edited on the phone itself, or on a PC or tablet with the switch Tablet | Phone.
import { GRID, api, el, iconUrl, isPhone, toast } from "./core.js";
import {
	B, adoptLayout, allScreens, applyPanelSize, currentPage, deviceCols, followPlayer, neededCols, normalizeWidget, render, setDevice,
	showScreen, stateSuppliesIcons, useScreens, widgetIconName, widgetSource,
} from "./buttons.js";
import { safetyTaps } from "./safety.js";
import { TILES, TILE_GROUPS, fitTile } from "./tiles.js";
import { freeSpace, guides, sizeMatches, snapPosition, snapSpan } from "./snap.js";
import { AUTO_MODES, applyParts, partValue, setPart } from "./tile-text.js";
import { inBox, moveGroup } from "./group.js";

const SIZES = { S: [3, 3], M: [4, 4], L: [6, 6], Wide: [8, 4] };
const UNDO_LIMIT = 50;
const INFO_GROUP = "Info tiles";
const ICON_GRID_LIMIT = 60;

const E = {
	selected: null,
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

/** The last row a widget may use: a phone's screen has an end, other pages grow. */
function lastRow() {
	const grid = unitGrid();
	return B.device === "phone" ? B.layout.rows - (grid ? grid.start - 1 : 0) : Infinity;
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
	const air = !grid && B.device === "phone" ? 1 : 0;  // a free cell around buttons that are placed by themselves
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
	if (here || B.device !== "phone") return here;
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

function overlapping(a, b) {
	return a.col < b.col + b.colspan && b.col < a.col + a.colspan && a.row < b.row + b.rowspan && b.row < a.row + a.rowspan;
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

// Phone home screen (One UI) style: over empty cells the button just moves; over another button it
// takes that button's slot and the buttons between shift one slot toward the gap it left.
function arrangeAround(widget, col, row, drag) {
	const home = drag.home;
	restoreHome(home);
	if (!blocked(widget, col, row, widget.colspan, widget.rowspan)) {
		widget.col = col;
		widget.row = row;
		return true;
	}
	const centerCol = col + widget.colspan / 2;
	const centerRow = row + widget.rowspan / 2;
	const target = B.layout.widgets.find(other => other !== widget &&
		centerCol >= other.col && centerCol < other.col + other.colspan &&
		centerRow >= other.row && centerRow < other.row + other.rowspan);
	if (!target) return false;
	const order = [...B.layout.widgets].sort((a, b) => readingOrder(home.get(a), home.get(b)));
	const slots = order.map(item => ({ ...home.get(item) }));
	const from = order.indexOf(widget);
	const to = order.indexOf(target);
	order.splice(from, 1);
	order.splice(to, 0, widget);
	order.forEach((item, index) => { item.col = slots[index].col; item.row = slots[index].row; });
	const widgets = B.layout.widgets;
	if (widgets.some((a, i) => widgets.some((b, j) => j > i && overlapping(a, b)))) return false;
	if (widgets.some(item => item.col + item.colspan - 1 > lastCol() || item.row + item.rowspan - 1 > lastRow())) return false;
	return true;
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
	if (device === "phone") {
		body.screens = allScreens().length;
		body.widgets = allScreens().flatMap((widgets, screen) => widgets.map(widget => ({ ...widget, screen })));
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
	if (event.button !== 0 || event.target.classList.contains("resize")) return;
	const element = event.currentTarget;
	const widget = B.layout.widgets.find(item => item.id === element.dataset.id);
	if (!widget) return;
	event.preventDefault();
	const home = new Map(B.layout.widgets.map(item => [item, { col: item.col, row: item.row }]));
	const group = E.marked.has(widget) && E.marked.size > 1 ? markedWidgets() : null;
	E.drag = { mode: "move", widget, element, group, startX: event.clientX, startY: event.clientY, col: widget.col, row: widget.row, home, moved: false, before: snapshot() };
	element.setPointerCapture(event.pointerId);
	element.addEventListener("pointermove", onMove);
	element.addEventListener("pointerup", stopDrag);
	element.addEventListener("pointercancel", stopDrag);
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
	const element = event.currentTarget.parentElement;
	const widget = B.layout.widgets.find(item => item.id === element.dataset.id);
	E.drag = { mode: "resize", widget, element, startX: event.clientX, startY: event.clientY, colspan: widget.colspan, rowspan: widget.rowspan, moved: true, before: snapshot() };
	closePopover();
	element.setPointerCapture(event.pointerId);
	element.addEventListener("pointermove", onResize);
	element.addEventListener("pointerup", stopDrag);
	element.addEventListener("pointercancel", stopDrag);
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
	if (blocked(widget, widget.col, widget.row, colspan, rowspan)) return;
	widget.colspan = colspan;
	widget.rowspan = rowspan;
	drag.element.style.width = colspan * GRID + "px";
	drag.element.style.height = rowspan * GRID + "px";
	if (widget.kind === "info") applyParts(drag.element, widget, TILES[widget.tile]);
	fitTile(drag.element);
	applyPanelSize();
	if (grid) drawGuides(widget, label);
}

function stopDrag(event) {
	const drag = E.drag;
	E.drag = null;
	const element = event.currentTarget;
	element.classList.remove("dragging");
	element.removeEventListener("pointermove", onMove);
	element.removeEventListener("pointermove", onResize);
	element.removeEventListener("pointerup", stopDrag);
	element.removeEventListener("pointercancel", stopDrag);
	clearGuides();
	if (!drag) return;
	if (!drag.moved) {
		if (E.replaceTarget) return;
		if (event.shiftKey) toggleMark(drag.widget);
		else select(E.selected === drag.widget && popoverOpen() ? null : drag.widget);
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
	const done = () => {
		rect.remove();
		canvas.removeEventListener("pointermove", update);
		canvas.removeEventListener("pointerup", done);
		canvas.removeEventListener("pointercancel", done);
	};
	canvas.setPointerCapture(event.pointerId);
	canvas.addEventListener("pointermove", update);
	canvas.addEventListener("pointerup", done);
	canvas.addEventListener("pointercancel", done);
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
	handle.setPointerCapture(event.pointerId);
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
		handle.removeEventListener("pointermove", move);
		handle.removeEventListener("pointerup", up);
		if (start.before !== snapshot()) {
			pushUndo(start.before);
			queueSave();
		}
	};
	handle.addEventListener("pointermove", move);
	handle.addEventListener("pointerup", up);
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
	if (widget.col + colspan - 1 > lastCol() || widget.row + rowspan - 1 > lastRow() || blocked(widget, widget.col, widget.row, colspan, rowspan)) {
		toast("No room for that size here");
		return false;
	}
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
	const kind = widget.kind === "info" ? (element.classList.contains("sample") ? "Info tile · sample values (not in a ship)" : "Info tile") : widget.kind !== "button" ? "Display tile" : source ? `Follows ${source.label.toLowerCase()}` : actionLabelFor(widget.action_name);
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
	del.addEventListener("click", () => deleteWidget(widget));
	head.appendChild(del);
	pop.appendChild(head);

	const grid = unitGrid();
	if (grid) {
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

	if (B.device === "phone") {
		const pages = allScreens().map((_, number) => [number, String(number + 1)]);
		if (B.screens[B.screens.length - 1].length > (B.screen === B.screens.length - 1 ? 1 : 0)) pages.push([pages.length, "New"]);
		if (pages.length > 1) pop.appendChild(row("Page", segmented(pages, B.screen, number => moveToScreen(widget, number), "Move to page")));
	}

	// What the tile shows: one toggle per part; parts with Auto get their own Auto / Show / Hide row.
	const parts = widget.kind === "info" ? (TILES[widget.tile] && TILES[widget.tile].parts) || [] : [];
	const toggles = parts.filter(part => part.on !== "auto");
	if (toggles.length) {
		const group = el("div", "pop-toggles");
		group.setAttribute("role", "group");
		group.setAttribute("aria-label", "Show");
		for (const part of toggles) {
			const on = partValue(widget, part) === true;
			const button = el("button", "toggle", part.label);
			button.type = "button";
			button.setAttribute("aria-pressed", String(on));
			button.addEventListener("click", () => change(widget, () => setPart(widget, part, !on)));
			group.appendChild(button);
		}
		pop.appendChild(row("Show", group));
	}
	for (const part of parts.filter(part => part.on === "auto")) {
		pop.appendChild(row(part.label, segmented(AUTO_MODES, partValue(widget, part) === "auto" ? "auto" : partValue(widget, part) ? "show" : "hide",
			mode => change(widget, () => setPart(widget, part, mode === "auto" ? "auto" : mode === "show")), part.label)));
	}
	if (widget.kind === "info" && !parts.length) pop.appendChild(el("div", "pop-matches", "Nothing to set on this tile."));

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
function addInfoTile(id) {
	const tile = TILES[id];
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
	B.layout.widgets.push(widget);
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
		const placedTiles = new Set(allScreens().flat().filter(widget => widget.kind === "info").map(widget => widget.tile));
		for (const [id, tile] of Object.entries(TILES)) {
			if (!words.every(word => tile.label.toLowerCase().includes(word))) continue;
			const button = el("button", "tile");
			button.type = "button";
			if (placedTiles.has(id)) button.appendChild(el("span", "placed", ""));
			button.appendChild(el("span", "tile-label", tile.label));
			button.addEventListener("click", () => addInfoTile(id));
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
	$("library_hint").textContent = "Tap to add. Drag a tile on the panel to move it, its corner to resize it.";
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
	const placedTiles = new Set(allScreens().flat().filter(widget => widget.kind === "info").map(widget => widget.tile));
	let shown = 0;
	for (const id of ids) {
		const tile = TILES[id];
		if (!tile || !words.every(word => tile.label.toLowerCase().includes(word))) continue;
		const button = el("button", "tile");
		button.type = "button";
		if (placedTiles.has(id)) button.appendChild(el("span", "placed", ""));
		button.appendChild(el("span", "tile-label", tile.label));
		button.addEventListener("click", () => addInfoTile(id));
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
function startTileDrag(event, action, tile) {
	if (event.button !== 0) return;
	if (isPhone()) {  // the sheet covers the panel and scrolls: only a tap adds
		tile.addEventListener("click", () => addAction(action), { once: true });
		return;
	}
	const start = { x: event.clientX, y: event.clientY };
	let ghost = null;
	tile.setPointerCapture(event.pointerId);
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
	};
	const up = upEvent => {
		tile.removeEventListener("pointermove", move);
		tile.removeEventListener("pointerup", up);
		tile.removeEventListener("pointercancel", up);
		$("canvas").classList.remove("drop-target");
		if (!ghost) {
			if (upEvent.type === "pointerup") addAction(action);
			return;
		}
		ghost.remove();
		if (upEvent.type === "pointerup" && overCanvas(upEvent)) addAction(action, cellAt(upEvent));
	};
	tile.addEventListener("pointermove", move);
	tile.addEventListener("pointerup", up);
	tile.addEventListener("pointercancel", up);
}

function overCanvas(event) {
	const rect = $("canvas").getBoundingClientRect();
	return event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
}

// ---- Entering and leaving edit mode ------------------------------------------

function realDevice() {
	return isPhone() ? "phone" : "tablet";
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
		button.setAttribute("aria-pressed", String(button.dataset.device === B.device));
	}
	$("view_buttons").classList.toggle("editing", editing);
}

async function startEditing() {
	B.editing = true;
	E.undo = [];
	E.selected = null;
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
	if (B.device === "phone" && allScreens().some(widgets => !widgets.length) && B.screens.length > 1) {  // empty pages go
		const shown = B.layout.widgets, filled = B.screens.filter(widgets => widgets.length);
		useScreens(filled.length ? filled : [[]], filled.indexOf(shown));
		queueSave();
	}
	await flush();
	B.editing = false;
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
	if (!page) return;
	const what = B.surface === "info" ? "tiles" : "buttons";
	const question = B.device === "phone"
		? `Reset the ${page.label} page on phones? It gets the ${what} of the tablet page again.`
		: `Reset the ${page.label} page to its default ${what}?`;
	if (!confirm(question)) return;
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
	if (!confirm(`Replace the layout of ${names.join(", ")} with the ${page.label} layout${B.device === "phone" ? " on phones" : ""}?`)) return;
	await flush();  // copy what's on screen, including a save still waiting
	try {
		const result = await api(`/api/layouts/${encodeURIComponent(page.view)}/copy?device=${B.device}`, { method: "POST", body: { to: boxes.map(box => box.value) } });
		closeCopyMenu();
		toast(`Copied to ${result.copied.length === names.length ? names.join(", ") : result.copied.length + " pages"}`);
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
	document.addEventListener("keydown", event => {
		if (!B.editing) return;
		const typing = ["INPUT", "SELECT", "TEXTAREA"].includes(document.activeElement?.tagName);
		if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z" && !typing) {
			event.preventDefault();
			undo();
		} else if (event.key === "Escape") {
			if (E.replaceTarget) stopReplace();
			else select(null);
		} else if ((event.key === "Delete" || event.key === "Backspace") && !typing) {
			if (E.marked.size) { event.preventDefault(); deleteMarked(); }
			else if (E.selected) { event.preventDefault(); deleteWidget(E.selected); }
		}
	});
	window.addEventListener("resize", positionWidthHandle);
	window.addEventListener("devicechange", () => { if (B.editing) stopEditing(); });
	updateBar();
}
