// The in-game overlay page. src/hud_overlay.py shows it in a see-through Electron window over the game and owns
// the window (place, size, on-top, click-through); this page draws the panels.
// Pages follow the info pages (the telemetry's info_page); each has its own tiles and places ("overlay:<page>",
// x/y = the panel centre as screen fractions). Edit mode comes from the HUD's edit key through /api/hud/control.
// With ?preview=1 the page is the Overlay tab's preview (spec 2026-12-21 part 3): always editable, no edit bar of its
// own, F10 ignored, driven by its parent with postMessage. Both reload when overlay_version moves (part 2).
import { api, connect, onTelemetry, toast, withToken } from "./core.js";
import { draggedShape, editingNow, leastWidth, needsViewport, pageToShow, panelHeight, panelModel, panelSlots, panelWidth, panelZoom, shouldReload, slant, tileShape, trackZone, wideModel } from "./overlay-logic.js";
import { keyOf } from "./keys.js";
import { gameHudGrid, gridLines, snapPoint } from "./overlay-grid.js";
import { optionsPopover, placeBeside } from "./overlay-options.js";
import { COLORS, GROUPS, OVERLAY_TILES, setOption, tileLabel, tileOptions } from "./overlay-tiles.js";
import { GraphData } from "./graph-data.js";
import { updateGraphPanel } from "./overlay-graph.js";
import { displaySvg } from "./overlay-display.js";
import { createPanel, createWidePanel, shapePanel, updatePanel, updateWidePanel } from "./overlay-panel.js";


const PREVIEW = new URLSearchParams(location.search).get("preview") === "1";
const S = {
	pages: [], tiles: [], page: "on_foot", layouts: {}, editing: false, info: null, afk: null, font: null,
	version: null, dragging: false, selected: null, unsaved: 0, reloadAfterDrop: false, pendingPage: null, follow: true, chosen: "on_foot", gamePage: null, demo: false, snap: true,
	settings: {
		overlay_scale: 1, overlay_tint: 0.12, overlay_slant_bottom: 6.5, overlay_slant_top: -6.5, overlay_style: "default",
		overlay_grid: true, overlay_snap: true, overlay_grid_step_x: 123, overlay_grid_step_y: 158, overlay_grid_origin_x: 110, overlay_grid_origin_y: 1292, overlay_grid_fine: 8,
		overlay_quantum_idle: false, overlay_wide_text: true, afk_show_in_hud: true,
	},
};
const host = document.getElementById("panels");
const iconUrl = name => withToken(`/web/sc-icons/${name}.svg`);
const view = page => `overlay:${page}`;
const layout = () => S.layouts[S.page];

// ---- Drawing ---------------------------------------------------------------

/** How much larger the × and the resize corner are drawn: with the screen's height in the game; in the preview so much
 * that they have their size after the tab has shrunk the page. */
function handleZoom() {
	if (!PREVIEW) return Math.max(1, innerHeight / 1440);  // never smaller than a finger or mouse needs
	const shown = frameElement ? frameElement.getBoundingClientRect().width / innerWidth : 1;
	return shown > 0 ? 1 / shown : 1;
}

function place(panel, widget) {
	const scale = panelZoom(S.settings.overlay_scale, innerHeight);
	const shape = tileShape(widget), base = { w: panelWidth(panelSlots(widget.tile)), h: panelHeight(widget.tile) };
	const box = { w: base.w * shape.w, h: base.h * shape.h };
	const look = tileOptions(widget.tile, widget.opts, S.settings);
	panel.contentSize = look.scale / 100;
	panel.style.setProperty("--normal", COLORS[look.color]);
	panel.style.setProperty("--opacity", look.opacity / 100);
	panel.toggleAttribute("data-bare", !look.panel);
	panel.toggleAttribute("data-selected", S.selected === widget.id);
	shapePanel(panel, box, base);
	// zoom (not scale()) draws the panel at its real size, so lines and text stay sharp; left/top are in zoomed px.
	panel.style.zoom = scale;
	panel.style.setProperty("--k", (handleZoom() / scale).toFixed(3));
	panel.style.left = `${(widget.x * innerWidth) / scale - box.w / 2}px`;
	panel.style.top = `${(widget.y * innerHeight) / scale - box.h / 2}px`;
	panel.style.transform = `skewY(${slant(widget.x, widget.y, S.settings.overlay_slant_top, S.settings.overlay_slant_bottom).toFixed(2)}deg)`;
}

function placeAll() {
	const current = layout();
	if (!current) return;
	for (const widget of current.widgets) {
		const panel = host.querySelector(`.ov-panel[data-id="${CSS.escape(widget.id)}"]`);
		if (panel) place(panel, widget);
	}
}

const spot = widget => `${widget.tile}${JSON.stringify(widget.opts || {})}@${widget.x},${widget.y},${Object.values(tileShape(widget))}`;

/** Another page: panels in the same place just stay; the others fade in, and the old page's fade out. */
function fadePage(old) {
	if (S.editing) return;
	const shown = new Map([...host.children].filter(panel => !panel.classList.contains("hidden")).map(panel => [panel.dataset.spot, panel]));
	for (const [key, panel] of shown) if (!old.has(key)) panel.animate([{ opacity: 0 }, {}], { duration: 350, easing: "ease-out" });
	for (const [key, panel] of old) {
		if (shown.has(key)) continue;
		delete panel.dataset.id;  // updates no longer find it
		panel.classList.add("leaving");
		host.appendChild(panel);
		panel.animate([{}, { opacity: 0 }], { duration: 600, easing: "ease-in", fill: "forwards" }).finished.then(() => panel.remove(), () => panel.remove());
	}
}

function render() {
	const old = new Map([...host.children].filter(panel => !panel.matches(".hidden, .leaving")).map(panel => [panel.dataset.spot, panel]));
	host.textContent = "";
	const current = layout();
	if (!current) return;
	for (const widget of current.widgets) {
		const slots = panelSlots(widget.tile);
		const panel = slots > 1 ? createWidePanel(widget) : createPanel(widget);
		panel.querySelector(".ov-remove").addEventListener("click", () => removeWidget(widget.id));
		panel.addEventListener("pointerdown", event => startDrag(event, panel, widget));
		panel.addEventListener("dblclick", () => {  // the panel has the pointer, so it gets the corner's double-click too
			if (!S.editing || !panel.dataset.sizing) return;
			for (const key of ["size", "w", "h"]) delete widget[key];
			place(panel, widget);
			save();
		});
		place(panel, widget);
		panel.dataset.spot = spot(widget);
		host.appendChild(panel);
	}
	update(true);
	fadePage(old);
	drawGrid();
	tellParent();
}

// ---- Grid (spec part 8) -------------------------------------------------------

const grid = () => gameHudGrid(innerWidth, innerHeight, S.settings);

function drawGrid() {
	const svg = document.getElementById("grid");
	const show = S.editing && S.settings.overlay_grid;
	svg.toggleAttribute("hidden", !show);  // SVG elements have no hidden property
	if (!show) return;
	svg.setAttribute("viewBox", `0 0 ${innerWidth} ${innerHeight}`);
	const { columns, rows, center } = gridLines(grid(), innerWidth, innerHeight, S.settings.overlay_slant_top, S.settings.overlay_slant_bottom);
	const path = major => [
		...columns.filter(c => c.major === major).map(c => `M${c.x.toFixed(1)} 0V${innerHeight}`),
		...rows.filter(r => r.major === major).map(r => "M" + r.points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")),
	].join("");
	const middle = `M${center.x} 0V${innerHeight}M0 ${center.y}H${innerWidth}`;
	svg.innerHTML = `<path class="fine" d="${path(false)}"/><path class="major" d="${path(true)}"/><path class="center" d="${middle}"/>`;
}

/** A dropped panel's centre on the grid (fractions), unless snapping is off or Shift is held. */
function snapped(widget, free) {
	if (free || !S.snap || !S.settings.overlay_snap) return widget;
	const p = snapPoint(widget.x * innerWidth, widget.y * innerHeight, grid(), innerWidth, innerHeight,
		S.settings.overlay_slant_top, S.settings.overlay_slant_bottom);
	return { x: Math.max(0, Math.min(1, p.x / innerWidth)), y: Math.max(0, Math.min(1, p.y / innerHeight)) };
}

function tellParent() {
	if (!PREVIEW || parent === window) return;
	const current = layout();
	parent.postMessage({ type: "overlay:state", page: S.page, tiles: current ? current.widgets.map(w => w.tile) : [] }, location.origin);
}

/** A panel with nothing to show fades out with its last values (overlay.css), so it is not drawn again. */
function fadesOut(panel, model) {
	if (!model.hidden || S.editing) return false;
	panel.classList.add("hidden");
	return true;
}

const graphData = new GraphData(() => api("/api/graph"));  // follows every message, loaded once a graph is shown
const fpsData = new GraphData(() => api("/api/graph/fps"));
const MEMORY = {};  // per tile, one for all pages: getting into a ship changes the page, not what was seen before
const ZONE_MEMORY = {};  // kept up to date on every page
/** What a tile remembers between updates. After a while off the screen it starts afresh: old values are not news. */
function memoryOf(tile) {
	if (tile === "zone") return ZONE_MEMORY;
	if (!MEMORY[tile] || lastUpdate - MEMORY[tile].drawn > 2000) MEMORY[tile] = {};
	MEMORY[tile].drawn = lastUpdate;
	return MEMORY[tile];
}
let lastUpdate = 0;
function update(force = false) {
	if (!force && Date.now() - lastUpdate < 95) return;
	lastUpdate = Date.now();
	trackZone(ZONE_MEMORY, S.info && S.info.you, lastUpdate);
	const current = layout();
	if (!current) return;
	for (const widget of current.widgets) {
		const panel = host.querySelector(`.ov-panel[data-id="${CSS.escape(widget.id)}"]`);
		if (!panel) continue;
		const options = tileOptions(widget.tile, widget.opts, S.settings), memory = memoryOf(widget.tile);
		if (panelSlots(widget.tile) > 1) {
			const model = wideModel(widget.tile, S.info, { editing: S.editing, options, memory, graph: widget.tile === "performance" ? fpsData : graphData });
			if (widget.tile === "graph") graphData.want();
			if (widget.tile === "performance" && ["graph", "high", "low", "low1"].some(key => options[key])) fpsData.want();
			if (fadesOut(panel, model)) continue;
			if (widget.tile === "graph") updateGraphPanel(panel, model, S.font);
			else if (widget.tile === "flight_display") updateGraphPanel(panel, model, S.font, displaySvg);
			else updateWidePanel(panel, model, S.font, options.text !== false);
		} else {
			const model = panelModel(widget.tile, S.info, S.afk, options, memory);
			if (!fadesOut(panel, model)) updatePanel(panel, model, iconUrl, S.font);
		}
	}
}

function applySettings() {
	const style = document.documentElement.style;
	style.setProperty("--fill", `url("${withToken("/web/sc-icons/visor/fill.svg")}")`);
	style.setProperty("--base", `url("${withToken(`/web/sc-icons/visor/base-${S.settings.overlay_style}.png`)}")`);
	document.querySelectorAll(".ov-panel").forEach(panel => panel.style.setProperty("--tint", S.settings.overlay_tint));
}

// ---- Data ------------------------------------------------------------------

async function loadLayout(page) {
	if (!S.layouts[page]) S.layouts[page] = await api(`/api/layouts/${view(page)}`);
	return S.layouts[page];
}

async function showPage(page) {
	if (!page || !S.pages.some(p => p.id === page)) return;
	if (S.page !== page) select(null);
	S.page = page;
	try {
		await loadLayout(page);
	} catch (error) {
		toast(error.message);
		return;
	}
	if (S.page !== page) return;  // another switch came in meanwhile
	render();
	applySettings();
	renderEditBar();
}

async function loadSettings() {
	try {
		const all = await api("/api/settings");
		const changed = Object.keys(S.settings).some(key => all[key] !== undefined && all[key] !== S.settings[key]);
		for (const key of Object.keys(S.settings)) if (all[key] !== undefined) S.settings[key] = all[key];
		if (changed && S.dragging) S.reloadAfterDrop = true;  // a redraw now would drop the panel being dragged
		else if (changed) {
			render();
			applySettings();
		}
		drawGrid();
	} catch (error) { /* the server may be restarting: keep the last settings */ }
}

async function loadAfk() {
	try {
		S.afk = await api("/api/afk");
		update();
	} catch (error) { S.afk = null; }
}

async function loadFont() {
	try {
		const response = await fetch(withToken("/web/sc-icons/hud-font.json"));
		if (response.ok) S.font = await response.json();
	} catch (error) { S.font = null; }  // not extracted: text in the fallback font
	update(true);
}

async function pollControl() {
	try {
		const control = await api("/api/hud/control");
		const editing = editingNow(PREVIEW, control.editing, S.demo);
		if (editing !== S.editing) setEditing(editing);
		const hint = `Click a panel for its settings. ${keyOf("edit", control.keys) || "“Edit in game” in Starboard's Overlay view"} to finish`;
		const shown = document.getElementById("edit_hint");
		if (shown.textContent !== hint) shown.textContent = hint;
		if (needsViewport(PREVIEW, control.viewport, viewportSent, Date.now())) sendViewport();
		if (S.version === null) S.version = control.overlay_version;
		else if (shouldReload(S.version, control.overlay_version, S.dragging || S.unsaved)) {
			S.version = control.overlay_version;
			reload();
		}
	} catch (error) { /* keep the last state */ }
}

/** Fresh settings and layouts. During a drag it waits for the drop: clearing the layouts then would make the drop's
 * save send an empty page. */
async function reload() {
	if (S.dragging) {
		S.reloadAfterDrop = true;
		return;
	}
	await loadSettings();
	if (S.dragging) {  // a drag started while the settings loaded
		S.reloadAfterDrop = true;
		return;
	}
	S.layouts = {};
	await showPage(S.page);
}

/** Switch to the page the game (or the tab) wants; during a drag it waits for the drop. */
function followPage() {
	const page = pageToShow(PREVIEW, S.follow, S.chosen, S.gamePage);
	if (!page || page === S.page) return;
	if (S.dragging) S.pendingPage = page;
	else showPage(page);
}

let viewportTimer = 0, viewportSent = -1e9;
function sendViewport() {
	viewportSent = Date.now();
	api("/api/overlay/viewport", { method: "POST", body: { width: innerWidth, height: innerHeight } }).catch(() => {});
}

/** After a resize: once it settles. */
function reportViewport() {
	if (PREVIEW) return;
	clearTimeout(viewportTimer);
	viewportTimer = setTimeout(sendViewport, 500);
}

function onParentMessage(event) {
	if (event.origin !== location.origin || !event.data) return;
	const message = event.data;
	if (message.type === "overlay:show") {
		S.follow = !message.page;
		if (message.page) S.chosen = message.page;
		followPage();
		tellParent();
	} else if (message.type === "overlay:add") {
		addWidget(message.tile);
	} else if (message.type === "overlay:option") {
		changeOption(message.id, message.key, message.value);
	} else if (message.type === "overlay:reset-options") {
		resetOptions(message.id);
	} else if (message.type === "overlay:remove") {
		removeWidget(message.id);
	} else if (message.type === "overlay:select") {
		select(null);
	} else if (message.type === "overlay:zoom") {
		placeAll();
	} else if (message.type === "overlay:snap") {
		S.snap = Boolean(message.on);
	}
}

// ---- Edit mode ---------------------------------------------------------------

function setEditing(on) {
	S.editing = on;
	document.body.classList.toggle("editing", on);
	document.getElementById("edit_bar").hidden = !on || PREVIEW;
	if (!on) {
		closeMenus();
		select(null);
	}
	drawGrid();
	renderEditBar();
	update(true);
}

function renderEditBar() {
	const page = S.pages.find(p => p.id === S.page);
	document.getElementById("edit_page").textContent = page ? page.label : "";
	const menu = document.getElementById("edit_add_menu");
	menu.textContent = "";
	// Every tile that isn't on this page yet (each page follows the game on its own), under its group's name.
	const used = new Set((layout() || { widgets: [] }).widgets.map(widget => widget.tile));
	for (const group of GROUPS) {
		const tiles = S.tiles.filter(tile => !used.has(tile) && OVERLAY_TILES[tile] && OVERLAY_TILES[tile].group === group);
		if (!tiles.length) continue;
		const box = menu.appendChild(document.createElement("div"));
		box.className = "ov-menu-group";
		box.appendChild(document.createElement("b")).textContent = group;
		for (const tile of tiles) {
			const item = box.appendChild(document.createElement("button"));
			item.type = "button";
			item.textContent = tileLabel(tile);
			item.addEventListener("click", () => {
				menu.hidden = true;
				addWidget(tile);
			});
		}
	}
	document.getElementById("edit_add").disabled = !menu.children.length;
}

// ---- A tile's own settings: a click on its panel (overlay-options.js) ----

const widgetOf = id => (layout() || { widgets: [] }).widgets.find(widget => widget.id === id);
const panelOf = id => host.querySelector(`.ov-panel[data-id="${CSS.escape(id)}"]`);

/** Show a panel's settings, or none (null). The Overlay tab shows them itself, next to its preview. */
function select(id) {
	S.selected = id;
	closeMenus();
	for (const panel of host.children) panel.toggleAttribute("data-selected", Boolean(id) && panel.dataset.id === id);
	document.querySelectorAll(".popover").forEach(old => old.remove());
	const widget = id && widgetOf(id);
	if (!widget) {
		if (PREVIEW && parent !== window) parent.postMessage({ type: "overlay:selected", id: null }, location.origin);
		return;
	}
	const { left, right, top, bottom } = panelOf(id).getBoundingClientRect();
	if (PREVIEW && parent !== window) {
		parent.postMessage({ type: "overlay:selected", id, tile: widget.tile, opts: widget.opts || {}, rect: { left, right, top, bottom } }, location.origin);
		return;
	}
	const pop = optionsPopover({ tile: widget.tile, opts: widget.opts, settings: S.settings, onChange: (key, value) => changeOption(id, key, value),
		onReset: () => { resetOptions(id); select(id); }, onRemove: () => removeWidget(id), onClose: () => select(null) });
	const zoom = Math.max(1, innerHeight / 1440);
	pop.style.setProperty("--ui", zoom);
	document.body.appendChild(pop);
	placeBeside(pop, { left, right, top, bottom }, { width: innerWidth, height: innerHeight }, zoom);
}

function changeOption(id, key, value) {
	const widget = widgetOf(id);
	if (!widget) return;
	setOption(widget, key, value, S.settings);
	redraw(widget);
}

function resetOptions(id) {
	const widget = widgetOf(id);
	if (!widget) return;
	delete widget.opts;
	redraw(widget);
}

let saveTimer = 0;
function redraw(widget) {
	place(panelOf(widget.id), widget);
	update(true);
	clearTimeout(saveTimer);  // a slider sends many values: only the last is saved
	S.unsaved = 1;
	saveTimer = setTimeout(async () => {
		await save();
		S.unsaved = 0;
	}, 400);
}

async function save() {
	// The page keeps its own layout object: the panels' drag handlers hold its widgets, so swapping in the server's
	// copy here would leave later drags outside what gets saved (and a redraw would show the stale places).
	try {
		await api(`/api/layouts/${view(S.page)}`, { method: "POST", body: layout() });
	} catch (error) {
		toast(error.message);
	}
}

function addWidget(tile) {
	const current = layout();
	if (!current || !tile || current.widgets.some(w => w.tile === tile)) return;
	current.widgets.push({ id: `${S.page}_${tile}`, tile, x: 0.5, y: 0.5 });
	render();
	renderEditBar();
	save();
}

function removeWidget(id) {
	const current = layout();
	current.widgets = current.widgets.filter(w => w.id !== id);
	if (S.selected === id) select(null);
	render();
	renderEditBar();
	save();
}

function startDrag(event, panel, widget) {
	if (!S.editing || event.target.closest(".ov-remove")) return;
	panel.setPointerCapture(event.pointerId);
	S.dragging = true;
	const handle = event.target.closest(".ov-size"), shape = tileShape(widget);
	const lean = Math.tan(slant(widget.x, widget.y, S.settings.overlay_slant_top, S.settings.overlay_slant_bottom) * Math.PI / 180);
	const fromCentre = e => {  // as if the panel weren't slanted
		const x = e.clientX - widget.x * innerWidth;
		return { x, y: e.clientY - widget.y * innerHeight - x * lean };
	};
	const corner = fromCentre(event);
	panel.dataset.sizing = handle ? "1" : "";
	const grab = { dx: event.clientX - widget.x * innerWidth, dy: event.clientY - widget.y * innerHeight };
	let moved = false;
	const move = e => {
		if (!moved && Math.hypot(e.clientX - event.clientX, e.clientY - event.clientY) < 5 * handleZoom()) return;  // still a click
		if (!moved) select(null);
		moved = true;
		if (handle) {  // the centre stays where it is
			Object.assign(widget, draggedShape(shape, corner, fromCentre(e), leastWidth(widget.tile)));
			delete widget.size;
			handle.dataset.size = `${Math.round(widget.w * 100)} × ${Math.round(widget.h * 100)}%`;
			place(panel, widget);
			return;
		}
		widget.x = Math.max(0, Math.min(1, (e.clientX - grab.dx) / innerWidth));
		widget.y = Math.max(0, Math.min(1, (e.clientY - grab.dy) / innerHeight));
		place(panel, widget);  // the slant follows live
	};
	let done = false;
	// pointerup ends a drag; so do pointercancel (a tablet browser taking the touch) and a lost capture (the panel was
	// redrawn), or the overlay would stay "dragging" and ignore every change until it restarts (review 2026-12-21).
	const drop = e => {
		if (done) return;
		done = true;
		for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) panel.removeEventListener(type, drop);
		panel.removeEventListener("pointermove", move);
		S.dragging = false;
		if (!moved) {
			if (e.type === "pointerup" && !handle) select(S.selected === widget.id ? null : widget.id);
			afterDrop(Promise.resolve());
			return;
		}
		if (handle) {
			delete handle.dataset.size;
			for (const key of ["w", "h"]) if (widget[key] === 1) delete widget[key];
		} else {
			Object.assign(widget, snapped(widget, e.shiftKey));
		}
		place(panel, widget);
		widget.x = Math.round(widget.x * 10000) / 10000;
		widget.y = Math.round(widget.y * 10000) / 10000;
		afterDrop(save());
	};
	const afterDrop = saved => {
		if (S.pendingPage) {
			const page = S.pendingPage;
			S.pendingPage = null;
			showPage(page);
		} else if (S.reloadAfterDrop) {
			S.reloadAfterDrop = false;
			saved.then(reload);
		}
	};
	panel.addEventListener("pointermove", move);
	for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) panel.addEventListener(type, drop);
}

function closeMenus() {
	document.getElementById("edit_copy_menu").hidden = true;
	document.getElementById("edit_add_menu").hidden = true;
}

function openCopyMenu() {
	const menu = document.getElementById("edit_copy_menu");
	menu.textContent = "";
	for (const page of S.pages) {
		if (page.id === S.page) continue;
		const label = document.createElement("label");
		label.innerHTML = `<input type="checkbox" value="${page.view}"> `;
		label.append(page.label);
		menu.appendChild(label);
	}
	const go = document.createElement("button");
	go.type = "button";
	go.textContent = "Copy";
	go.addEventListener("click", copyLayout);
	menu.appendChild(go);
	menu.hidden = false;
}

async function copyLayout() {
	const to = [...document.querySelectorAll("#edit_copy_menu input:checked")].map(input => input.value);
	closeMenus();
	if (!to.length) return;
	try {
		await save();
		const result = await api(`/api/layouts/${view(S.page)}/copy`, { method: "POST", body: { to } });
		for (const target of result.copied) delete S.layouts[target.slice("overlay:".length)];
		toast(`Copied to ${result.copied.length} page${result.copied.length === 1 ? "" : "s"}`);
	} catch (error) {
		toast(error.message);
	}
}

async function resetPage() {
	try {
		S.layouts[S.page] = await api(`/api/layouts/${view(S.page)}/reset`, { method: "POST" });
		render();
		renderEditBar();
	} catch (error) {
		toast(error.message);
	}
}

// ---- Start -----------------------------------------------------------------

async function start() {
	try {
		const data = await api("/api/overlay-pages");
		S.pages = data.pages;
		S.tiles = data.tiles;
	} catch (error) {
		toast(error.message);
		setTimeout(start, 3000);  // the server may still be starting
		return;
	}
	document.getElementById("edit_add").addEventListener("click", () => {
		const menu = document.getElementById("edit_add_menu");
		const open = menu.hidden;
		closeMenus();
		menu.hidden = !open;
	});
	document.getElementById("edit_copy").addEventListener("click", () => {
		const open = document.getElementById("edit_copy_menu").hidden;
		closeMenus();
		if (open) openCopyMenu();
	});
	addEventListener("pointerdown", event => {  // beside the panels: close the settings
		if (!event.target.closest(".ov-panel, .popover") && S.selected) select(null);
	});
	document.getElementById("edit_reset").addEventListener("click", resetPage);
	addEventListener("resize", () => {
		reportViewport();
		drawGrid();
		placeAll();
	});
	await loadSettings();
	await showPage(S.page);
	loadFont();
	document.body.classList.toggle("preview", PREVIEW);
	if (PREVIEW) addEventListener("message", onParentMessage);
	reportViewport();
	onTelemetry(data => {
		S.info = data && data.info;
		S.gamePage = data && data.info_page;
		S.demo = Boolean(data && data.demo);
		graphData.follow(data && data.graph);
		fpsData.follow(data && data.fps);
		followPage();
		update();
	});
	connect();
	setInterval(loadAfk, 1000);
	setInterval(pollControl, 300);
	setInterval(loadSettings, 5000);
}

start();
