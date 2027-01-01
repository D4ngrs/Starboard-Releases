// The page panel: page tabs, Follow game, the panel, button presses and live state icons.
// It serves two surfaces: the Buttons view (button pages) and the Info view (info pages).
import { GRID, api, el, iconUrl, isPhone, onTelemetry, ownDevice, panel, telemetry, toast, withToken } from "./core.js";
import { hasScreens, isTouchLayout } from "./touch-screen.js";
import { GAME, gameIcon } from "./game-icons.js";
import { SAFETY_DONE_MS, press, safetyTaps, tapsSoFar } from "./safety.js";
import { FAST_TILES, GRAPH_HOVER, TILES, TILE_GROUPS, activityData, alignParts, fitTile, fpsData, graphData, tileFitHtml, tileHtml, updateTile, usualSize } from "./tiles.js";
import { mapData } from "./map-data.js";
import { SAMPLE_WHERE } from "./map-logic.js";
import { initListScroll, keepPlace, sampleActivity } from "./activity.js";
import { withSampleContract, withSamplePerformance, withSampleScan, withSampleShip } from "./sample.js";
import { applyParts } from "./tile-text.js";
import { comboParts, isCombo, settle, tilesOf } from "./combo.js";
import { bindPress, watchSwipe } from "./touch.js";
import { isPractice, practiceLayout, practicePages, practiceStates, practiceView, pressPractice, realView, resetPractice } from "./practice.js";

export const DEFAULT_COLS = 36;
const params = new URLSearchParams(location.search);

/** What differs between the Buttons and the Info view; the panel and editor are shared. */
const SURFACES = {
	buttons: {
		pagesUrl: "/api/button-pages", payloadKey: "page", prefix: "page:", followKey: "sc_page_follow", savedKey: "sc_page",
		followTitle: "Switch pages with where you are (on foot, pilot, crew seat, turret, salvage mode)", editTitle: "Edit buttons",
	},
	info: {
		pagesUrl: "/api/info-pages", payloadKey: "info_page", prefix: "info:", followKey: "sc_info_follow", savedKey: "sc_info_page",
		followTitle: "Switch pages with where you are (on foot, ship SCM, ship NAV)", editTitle: "Edit info tiles",
	},
};
/** Per surface: its pages, the player's page there, its Follow game switch, the page last shown. */
const surfaceState = {};
// The touchscreen window remembers its own page and Follow game, apart from the app's window (they share the storage).
if (panel) for (const surface of Object.values(SURFACES)) for (const key of ["followKey", "savedKey"]) surface[key] += "_touch";
for (const [name, surface] of Object.entries(SURFACES)) {
	surfaceState[name] = { pages: null, playerPage: null, followGame: localStorage.getItem(surface.followKey) !== "false", view: null };
}

/** Shared with the editor. */
export const B = {
	layout: { view: "default", widgets: [] },
	// On a phone or a touchscreen a page has several screens to swipe through; layout.widgets is always the one shown. Else there is one.
	screens: [[]],
	screen: 0,
	surface: null,  // "buttons" or "info", set by setSurface()
	device: ownDevice(),
	editing: false,
	practice: false,  // the tour's copy of the user's pages (practice.js): setPractice()
	pages: [],
	playerPage: null,
	followGame: true,
	states: {},
	sources: [],
	actionSource: {},
	icons: [],
	scale: 1,
	editHooks: null,  // set by the editor: { decorate(element, widget), beforeRender(), afterRender() }
};

/** The page's widgets, screen by screen. The editor replaces layout.widgets, so the shown screen is taken from there. */
export function allScreens() {
	B.screens[B.screen] = B.layout.widgets;
	return B.screens;
}

export function adoptLayout(loaded, view, screen = 0) {
	const screens = Array.from({ length: loaded.screens || 1 }, () => []);
	for (const widget of loaded.widgets) screens[loaded.screens ? widget.screen || 0 : 0].push(widget);
	useScreens(screens, screen, { ...loaded, view });
}

export function useScreens(screens, screen, layout = B.layout) {
	B.screens = screens;
	B.screen = Math.max(0, Math.min(screens.length - 1, screen));
	B.layout = layout;
	B.layout.widgets = screens[B.screen];
}

export function normalizeWidget(widget) {
	if (widget.col == null) widget.col = Math.max(1, Math.round((widget.x || 16) / GRID) + 1);
	if (widget.row == null) widget.row = Math.max(1, Math.round((widget.y || 16) / GRID) + 1);
	if (widget.colspan == null) widget.colspan = Math.max(1, Math.round((widget.w || 160) / GRID));
	if (widget.rowspan == null) widget.rowspan = Math.max(1, Math.round((widget.h || 72) / GRID));
	if (widget.fire_on !== "release") widget.fire_on = "press";
	if (!widget.kind) widget.kind = "button";
	settle(widget, usualSize);
	return widget;
}

// ---- State icons ----------------------------------------------------------

export function widgetSource(widget) {
	const choice = widget.state || "auto";
	if (choice === "none") return null;
	if (choice === "auto") return B.actionSource[widget.action_name] || null;
	return B.sources.find(source => source.id === choice) || null;
}

function offIcon(source) {
	const key = Object.keys(source.icons).find(state => !source.active.includes(state) && source.icons[state]);
	return source.icons[key] || Object.values(source.icons).find(Boolean) || null;
}

/** The icon the button shows now: the state's icon, else the chosen icon, else the state's off icon. */
export function widgetIconName(widget) {
	const source = widgetSource(widget);
	const value = source ? B.states[source.id] : undefined;
	const sck3 = source && B.icons.length ? source.icons[value] || widget.icon || offIcon(source) : widget.icon || null;
	// The game's own icon where there is one (src/web/game-icons.js), once the game icons are extracted.
	const game = B.gameIcons && (sck3 || source) ? gameIcon(sck3, source && source.id, value) : null;
	return game || sck3;
}

/** True when the state supplies the icons, so picking an icon makes no sense. */
export function stateSuppliesIcons(widget) {
	const source = widgetSource(widget);
	return Boolean(source && Object.values(source.icons).some(Boolean));
}

function actionToSend(widget) {
	if (!widget.action_name) return null;
	const source = widgetSource(widget), on = Boolean(source) && source.active.includes(B.states[source.id]);
	return { action_name: widget.action_name, hold_ms: widget.hold_ms || 0, ...on && source.leave && source.actions.includes(widget.action_name) ? { leave: source.id } : {} };
}

function applyWidgetState(element, widget) {
	const source = widgetSource(widget);
	const value = source ? B.states[source.id] : undefined;
	const on = Boolean(source && source.active.includes(value));
	element.classList.toggle("state-on", on);
	element.classList.toggle("has-state", Boolean(source && value !== undefined));
	const oneIcon = Boolean(source && source.icons.on && source.icons.on === source.icons.off) || Boolean(source && !source.icons.on && widget.icon);
	const iconName = widgetIconName(widget);
	element.classList.toggle("state-ring", on && oneIcon && Boolean(iconName) && !iconName.startsWith(GAME));  // game icons show it by colour
	element.title = source && value === undefined ? `${widget.label}: the game doesn't report this here` : widget.label;
	element.classList.toggle("state-moving", Boolean(source && (source.moving || []).includes(value)));
	element.classList.toggle("state-unknown", Boolean(source && value === undefined));
}

let renderedIcons = "";
function updateButtonStates(states) {
	B.states = B.practice ? practiceStates(states) : states || {};
	if (B.editing) return;  // never rebuild the panel under a drag
	const wanted = B.layout.widgets.map(widget => widgetIconName(widget) || "").join("|");
	if (wanted !== renderedIcons) {
		render();
		return;
	}
	for (const widget of B.layout.widgets) {
		const element = document.querySelector(`#canvas .widget[data-id="${CSS.escape(widget.id)}"]`);
		if (element) applyWidgetState(element, widget);
	}
}

// ---- Panel ----------------------------------------------------------------

export function deviceCols() {
	return B.layout.cols || DEFAULT_COLS;
}

export function neededRows() {
	return Math.max(4, ...B.layout.widgets.map(widget => widget.row + widget.rowspan - 1));
}

export function neededCols() {
	return Math.max(4, ...B.layout.widgets.map(widget => widget.col + widget.colspan - 1));
}

/** `label`: what stands there without the picture, "" when the name is under it anyway. */
function iconImage(name, label) {
	if (name.startsWith(GAME)) {
		// A game icon: a single-colour shape that takes the button's state colour (app.css, .game-icon).
		const box = el("span", "icon game-icon");
		const shape = el("i", "sc-ic");
		shape.style.setProperty("--u", `url('${withToken(`/web/sc-icons/${name.slice(GAME.length)}.svg`)}')`);
		box.appendChild(shape);
		return box;
	}
	const image = el("img", "icon");
	image.src = iconUrl(name);
	image.alt = "";
	image.draggable = false;
	image.addEventListener("error", () => {  // icon pack missing: show the label, on a plain button
		image.closest(".widget")?.classList.remove("has-icon");
		image.replaceWith(document.createTextNode(label));
	});
	return image;
}

/** Fit the panel into the window. On a phone or touchscreen the page fills what the bars leave, so nothing scrolls; others shrink only when too wide. */
export function applyPanelSize() {
	const canvas = document.getElementById("canvas");
	const wrap = document.getElementById("canvas_wrap");
	const ownScreens = hasScreens(B.device), fills = isPhone() || Boolean(panel);
	// The border stays one cell away from the lowest and the rightmost widget.
	const cols = Math.max(deviceCols(), ownScreens ? 1 : neededCols() + 1);
	const dropRoom = B.editing ? (B.surface === "info" ? 6 : 4) : 0;  // room below to drop a widget while editing
	const rows = ownScreens ? B.layout.rows || neededRows() + 1 : neededRows() + 1 + dropRoom;
	const width = cols * GRID;
	const height = rows * GRID;
	canvas.style.width = width + "px";
	canvas.style.height = height + "px";
	if (!wrap.clientWidth) return;  // hidden or not laid out yet: the observer below fits it once it has a width
	const available = Math.max(100, wrap.clientWidth - 2);
	const fit = available / width;
	B.scale = fills ? Math.min(fit, Math.max(100, wrap.clientHeight - 2) / height) : Math.min(1, fit);
	canvas.style.transform = B.scale !== 1 ? `scale(${B.scale})` : "";
	canvas.style.marginLeft = fills ? Math.max(0, (available - width * B.scale) / 2) + "px" : "";
	wrap.style.height = fills ? "" : Math.ceil((height + 2) * B.scale) + "px";
	wrap.classList.toggle("scaled", B.scale !== 1);
	document.getElementById("swipe_bar").style.width = fills ? "" : Math.round(width * B.scale) + "px";
}
window.addEventListener("resize", () => applyPanelSize());
// Fit again whenever the panel's room changes (sidebar hidden or shown, view switched, window resized).
let lastWrapSize = "";
new ResizeObserver(entries => {
	const { width, height } = entries[0].contentRect, size = `${Math.round(width)}x${isPhone() || panel ? Math.round(height) : ""}`;
	if (width && size !== lastWrapSize) { lastWrapSize = size; applyPanelSize(); }
}).observe(document.getElementById("canvas_wrap"));

function flash(button) {
	button.classList.remove("fired");
	void button.offsetWidth;  // restart the flash
	button.classList.add("fired");
}

async function trigger(widget) {
	if (B.practice || isPractice(B.layout.view)) {  // never in the game
		pressPractice(widgetSource(widget), B.states);
		return updateButtonStates(telemetry && telemetry.states);
	}
	const body = actionToSend(widget);
	if (!body) return;
	try {
		await api("/api/actions/trigger", { method: "POST", body });
	} catch (error) {
		toast(error.message);
	}
}

/** Safety press (safety.js): dots for the taps needed, and what is still missing. */
function addSafety(button, widget, taps) {
	button.classList.add("guard");
	const dots = el("span", "taps");
	dots.setAttribute("aria-hidden", "true");
	for (let i = 0; i < taps; i++) dots.appendChild(el("i"));
	const hint = el("span", "tap-hint");
	hint.setAttribute("role", "status");
	button.append(dots, hint);
	showTaps(button, tapsSoFar(widget.id), taps);
	button.title = `${widget.label}: tap ${taps} times`;
}

function showTaps(button, count, taps, text = "") {
	button.querySelectorAll(".taps i").forEach((dot, i) => dot.classList.toggle("hit", i < count));
	button.querySelector(".tap-hint").textContent = text || (count ? `Tap ${taps - count} more` : "");
}

/** Count a tap; true when it was the last one needed. */
function safetyPress(button, widget, taps) {
	const result = press(widget.id, taps, Date.now(), () => {
		// The page may have been rebuilt since the tap: reset the button that is there now.
		const now = document.querySelector(`#canvas .widget[data-id="${CSS.escape(widget.id)}"] button.guard`);
		if (now) showTaps(now, 0, taps);
	});
	showTaps(button, result.count, taps, result.fire ? "Sent" : "");
	if (result.fire) setTimeout(() => showTaps(button, 0, taps), SAFETY_DONE_MS);
	return result.fire;
}

/** The info for a tile. While editing, tiles without values show samples (a ship when the player isn't in one), so they can be sized. */
function infoFor(tile, live) {
	if (B.editing && tile === "activity" && !activityData.events.length) return { info: { ...(live || {}), activity: sampleActivity() }, sample: true };
	if (B.editing && tile === "map" && !(mapData.where && mapData.where.place)) return { info: { ...(live || {}), map: SAMPLE_WHERE }, sample: true };
	if (B.editing && tile === "contract") return withSampleContract(live);
	if (B.editing && TILE_GROUPS.Performance.includes(tile)) return withSamplePerformance(live);
	return B.editing && SHIP_TILES.has(tile) ? withSampleShip(live) : B.editing && TILE_GROUPS.Mining.includes(tile) ? withSampleScan(live) : { info: live, sample: false };
}

/** An info tile's parts: itself, or in a combined tile (combo.js) each of its tiles with its own box. */
function partsOf(element, widget) {
	if (!isCombo(widget)) return [[element, widget]];
	const parts = alignParts(comboParts(widget));
	while (element.querySelectorAll(":scope > .combo-part").length < parts.length) {
		const box = el("div", "info combo-part");
		box.innerHTML = tileFitHtml("");
		element.appendChild(box);
	}
	return parts.map((part, i) => [element.querySelectorAll(":scope > .combo-part")[i], part]);
}

/** Draw an info tile's content anew. */
export function drawTile(element, widget) {
	if (widget.kind !== "info") return;
	const live = telemetry && telemetry.info;
	let sample = false;
	for (const [box, part] of partsOf(element, widget)) {
		const shown = infoFor(part.tile, live);
		sample ||= shown.sample;
		if (part.box) Object.assign(box.style, { left: part.box.x * GRID + "px", top: part.box.y * GRID + "px", width: part.box.w * GRID + "px", height: part.box.h * GRID + "px" });
		if (part.box) box.dataset.part = part.id;
		applyParts(box, part, TILES[part.tile]);
		const fit = box.querySelector(":scope > .tile-fit"), html = tileHtml(part.tile, shown.info, part);
		fit.innerHTML = html;
		fit.dataset.html = html;
		if (box.isConnected) fitTile(box);
	}
	element.classList.toggle("sample", sample);
	quietParts(element, widget);
}

/** One tile outside a page, as the tour shows it: {element, draw}. The element must be in the document when it is drawn. */
export function liveTile(tile) {
	const { w } = usualSize(tile), widget = normalizeWidget({ id: `live-${tile}`, kind: "info", tile, col: 1, row: 1, colspan: Math.min(w, 13), rowspan: 9 });
	const element = el("div", "widget info");
	Object.assign(element.style, { width: widget.colspan * GRID + "px", height: widget.rowspan * GRID + "px" });
	element.innerHTML = tileFitHtml("");
	return { element, draw: () => {
		drawTile(element, widget);
		element.classList.remove("sample");  // its dashed frame belongs to the editor
	} };
}

/** When all tiles of a combined tile say "not in a ship", once is enough. Their text sizes stay their own: matching tiles of
 * the same size made one change while its neighbour was sized (user, 2026-12-24). */
function quietParts(element, widget) {
	if (!isCombo(widget)) return;
	const boxes = [...element.querySelectorAll(":scope > .combo-part")], off = boxes.length > 0 && boxes.every(box => box.querySelector(".no-ship"));
	if (element.classList.toggle("all-off", off) === (element.dataset.off === "true")) return;
	element.dataset.off = off;
	if (element.isConnected) boxes.forEach(box => fitTile(box));
}

export const SHIP_TILES = new Set([...TILE_GROUPS.Ship, ...TILE_GROUPS.Flight, ...TILE_GROUPS.Warnings]);

export function render() {
	const canvas = document.getElementById("canvas");
	if (B.editHooks) B.editHooks.beforeRender();
	canvas.textContent = "";
	for (const widget of B.layout.widgets) normalizeWidget(widget);
	applyPanelSize();
	renderedIcons = B.layout.widgets.map(widget => widgetIconName(widget) || "").join("|");
	for (const widget of B.layout.widgets) {
		const element = el("div", "widget");
		element.dataset.id = widget.id;
		const iconName = widget.kind === "button" ? widgetIconName(widget) : null;
		element.style.left = (widget.col - 1) * GRID + "px";
		element.style.top = (widget.row - 1) * GRID + "px";
		element.style.width = widget.colspan * GRID + "px";
		element.style.height = widget.rowspan * GRID + "px";
		if (iconName) element.classList.add("has-icon");
		if (iconName && widget.show_label) element.classList.add("with-label");
		if (widget.kind === "info") {
			element.classList.add("info");
		}
		else if (widget.kind !== "button") element.classList.add("tile");
		applyWidgetState(element, widget);
		if (widget.kind === "info") {
			if (isCombo(widget) && !tilesOf(widget).length) {  // a custom tile without tiles: only there while editing
				element.classList.add("empty");
				element.appendChild(el("span", "combo-hint", "Drop tiles here"));
			}
			if (isCombo(widget)) partsOf(element, widget);  // the boxes come first, so the resize corner stays on top
			else element.innerHTML = tileFitHtml("");
			if (B.editing) B.editHooks.decorate(element, widget);
		} else if (B.editing) {
			if (iconName) {
				element.appendChild(iconImage(iconName, widget.show_label ? "" : widget.label));
				if (widget.show_label) element.appendChild(el("span", "widget-label", widget.label));
			}
			else element.appendChild(el("span", "widget-label", widget.label));
			B.editHooks.decorate(element, widget);
		} else if (widget.kind !== "button") {
			element.appendChild(el("span", "widget-label", widget.label));
		} else {
			const button = el("button");
			button.type = "button";
			if (iconName) {
				button.setAttribute("aria-label", widget.label);
				button.appendChild(iconImage(iconName, widget.show_label ? "" : widget.label));
				if (widget.show_label) button.appendChild(el("span", "widget-label", widget.label));  // popover: Icon and text
			} else {
				button.textContent = widget.label;
			}
			const taps = safetyTaps(widget);
			if (taps > 1) addSafety(button, widget, taps);
			const fire = () => {
				if (taps > 1 && !safetyPress(button, widget, taps)) return;
				flash(button);
				trigger(widget);
			};
			bindPress(button, widget.fire_on === "release", fire);
			element.appendChild(button);
		}
		canvas.appendChild(element);
		drawTile(element, widget);  // measured, so once it is in the page
	}
	renderSwipeBar();
	if (B.editHooks) B.editHooks.afterRender();
}

// ---- A phone's and a touchscreen's screens ------------------------------------------------------

const lastScreen = new Map();  // page -> the screen last shown there

/** Another screen of the page. It slides in from the side it lies on. */
export function showScreen(number) {
	const from = B.screen, canvas = document.getElementById("canvas");
	canvas.style.translate = "";
	if (number === from || number < 0 || number >= B.screens.length) return;
	useScreens(allScreens(), number);
	lastScreen.set(B.layout.view, number);
	if (B.editHooks) B.editHooks.screenShown();
	if (!panel) tellEdited();
	render();
	if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
	canvas.animate([{ translate: `${(number > from ? 1 : -1) * 60}% 0`, opacity: 0 }, { translate: "0 0", opacity: 1 }], { duration: 170, easing: "ease-out" });
}

function renderSwipeBar() {
	const bar = document.getElementById("swipe_bar");
	bar.hidden = !hasScreens(B.device);
	bar.classList.toggle("single", B.screens.length < 2);
	const dots = document.getElementById("swipe_dots");
	dots.textContent = "";
	document.getElementById("swipe_text").textContent = panel ? `Page ${B.screen + 1} of ${B.screens.length}` : "";
	B.screens.forEach((_, number) => {
		const dot = el("button");
		dot.type = "button";
		dot.setAttribute("aria-label", `Page ${number + 1} of ${B.screens.length}`);
		dot.setAttribute("aria-pressed", String(number === B.screen));
		dot.addEventListener("click", () => showScreen(number));
		dots.appendChild(dot);
	});
}

function initSwipe() {
	const canvas = document.getElementById("canvas");
	const watch = (area, allowed) => watchSwipe(area, {
		allowed: event => hasScreens(B.device) && B.screens.length > 1 && allowed(event),
		drag(dx) {
			const end = dx < 0 ? B.screen === B.screens.length - 1 : B.screen === 0;
			canvas.style.translate = `${end ? dx / 5 : dx}px 0`;  // nothing further that way: it only gives a little
		},
		done(step) {
			canvas.style.translate = "";
			if (step) showScreen(B.screen + step);
		},
	});
	watch(document.getElementById("swipe_bar"), () => true);
	watch(document.getElementById("canvas_wrap"), event => !B.editing && event.pointerType !== "mouse");
}

// A new design draws the gauges differently: build the page again.
// While another view is open the tiles can't be measured, so that waits until this one shows.
let designStale = false;
document.addEventListener("designchange", () => {
	designStale = Boolean(B.surface) && !document.getElementById("canvas").offsetWidth;
	if (B.surface && !designStale) render();
});
document.addEventListener("viewchange", () => requestAnimationFrame(() => {
	if (!designStale || !document.getElementById("canvas").offsetWidth) return;
	designStale = false;
	render();
}));

// ---- Pages ----------------------------------------------------------------

/** Refresh the info tiles on the page from a telemetry frame: four times a second, moving gauges with every frame. */
let lastTileUpdate = 0, lastFastUpdate = 0;
function updateInfoTiles(data) {
	graphData.follow(data && data.graph);
	fpsData.follow(data && data.fps);
	activityData.follow(data && data.activity);
	mapData.follow(data && data.map);
	const now = Date.now(), all = now - lastTileUpdate >= 240;
	if (B.editing || (!all && now - lastFastUpdate < 40)) return;
	if (all) lastTileUpdate = now;
	lastFastUpdate = now;
	for (const widget of B.layout.widgets) {
		if (widget.kind !== "info" || (!all && !tilesOf(widget).some(one => FAST_TILES.has(one.tile)))) continue;
		const element = document.querySelector(`#canvas .widget[data-id="${CSS.escape(widget.id)}"]`);
		if (element) refreshTile(element, widget, data && data.info, all);
	}
}

const FIXED = ":scope > :is(.g-svg, .g-graph, .g-flight, .g-activity, .g-map, .g-stack)";  // a drawing of one size: nothing to fit again
function refreshTile(element, widget, info, all = true) {
	let fitted = false;
	for (const [box, part] of partsOf(element, widget)) {
		const fit = box.querySelector(":scope > .tile-fit");
		if (!fit || !all && !FAST_TILES.has(part.tile)) continue;
		const html = tileHtml(part.tile, info, part), fixed = Boolean(fit.querySelector(FIXED));
		if (keepPlace(fit, () => updateTile(fit, html)) && !(fixed && fit.querySelector(FIXED))) {
			fitTile(box);
			fitted = true;
		}
	}
	if (fitted) quietParts(element, widget);
}

/** Point at a graph (or touch it): a line there, with the values of that moment. */
function initGraphHover() {
	const canvas = document.getElementById("canvas");
	const point = (id, at) => {
		const before = GRAPH_HOVER.id;
		if (before === id && at === GRAPH_HOVER.at) return;
		Object.assign(GRAPH_HOVER, { id, at });
		for (const one of new Set([before, id])) {
			const own = one && one.split("/")[0];  // "<widget>/<part>" in a combined tile
			const widget = own && B.layout.widgets.find(item => item.id === own), element = widget && canvas.querySelector(`.widget[data-id="${CSS.escape(own)}"]`);
			if (element) refreshTile(element, widget, telemetry && telemetry.info);
		}
	};
	const move = event => {
		const graph = !B.editing && event.target.closest(".g-graph"), element = graph && graph.closest(".combo-part, .widget");
		if (!element) return point(null, 0);
		const box = graph.getBoundingClientRect(), [, left, width] = graph.dataset.plot.split(" ").map(Number);
		const x = (event.clientX - box.left) / box.width * parseFloat(graph.style.width);
		point(element.dataset.part || element.dataset.id, Math.max(0, Math.min(1, (x - left) / width)));
	};
	canvas.addEventListener("pointermove", move);
	canvas.addEventListener("pointerdown", move);
	for (const end of ["pointerleave", "pointercancel"]) canvas.addEventListener(end, () => point(null, 0));
}

export function currentPage() {
	return B.pages.find(page => page.view === B.layout.view) || null;
}

function renderPageBar() {
	const tabs = document.getElementById("page_tabs");
	const select = document.getElementById("page_select");
	tabs.textContent = "";
	select.textContent = "";
	for (const page of B.pages) {
		const here = page.id === B.playerPage;
		const button = el("button", here ? "player-here" : "", page.label);
		button.type = "button";
		button.dataset.page = page.id;
		button.setAttribute("aria-pressed", String(page.view === B.layout.view));
		if (here) button.title = "You are here";
		button.addEventListener("click", () => pickPage(page));
		tabs.appendChild(button);
		const option = new Option(here ? `${page.label} •` : page.label, page.view);
		select.add(option);
	}
	select.value = B.layout.view;
	// Every page's name lies in the same place and only this page's shows, so the title is always as wide as the longest
	// one and the tabs behind it never move.
	const title = document.getElementById("page_title");
	title.textContent = "";
	for (const page of B.pages) title.appendChild(el("span", page.view === B.layout.view ? "current" : "", page.label));
	const follow = document.getElementById("page_follow");
	follow.setAttribute("aria-pressed", String(B.practice ? surfaceState[B.surface].followGame : B.followGame));  // looks as always
}

function pickPage(page) {
	if (B.practice) return showPage(page.view);
	if (page.id !== B.playerPage) setFollow(false);  // picking a page by hand stops following, until switched back on
	showPage(page.view);
}

function setFollow(value) {
	B.followGame = value;
	surfaceState[B.surface].followGame = value;
	localStorage.setItem(SURFACES[B.surface].followKey, String(value));
	renderPageBar();
	if (value) followPlayer();
}

// ---- The touchscreen window shows the page being edited for it ------------------------------------

const editing = new BroadcastChannel("starboard-touch-edit");  // between this PC's windows only
let told = "null", before = null;  // told: the last message sent; before: the part's own page while it shows the edited one

/** The app's window tells what is being edited for the touchscreen: surface, page and screen, or null when that ends. */
function tellEdited(again = false) {
	const now = JSON.stringify(B.editing && isTouchLayout(B.device) ? { surface: B.surface, view: B.layout.view, screen: B.screen } : null);
	if (now === told && !(again && now !== "null")) return;
	told = now;
	editing.postMessage(JSON.parse(now));
}

/** A part of the touchscreen window: show what is being edited, and its own page again afterwards. */
async function showEdited(edited) {
	const mine = edited && edited.surface === panel;
	document.documentElement.classList.toggle("edited", Boolean(mine));
	if (mine) {
		if (before === null) before = B.layout.view;
		lastScreen.set(edited.view, edited.screen);
		if (B.layout.view !== edited.view) await showPage(edited.view, false);
		else if (edited.screen < B.screens.length) showScreen(edited.screen);
		else await showPage(edited.view, false);  // a new screen, not loaded yet
	} else if (before !== null) {
		const own = before;
		before = null;
		if (B.followGame && B.playerPage) followPlayer();
		else if (own !== B.layout.view) showPage(own);
	}
}

/** The touchscreen's Edit button: the app's window opens this page in edit mode. */
function askToEdit() {
	editing.postMessage({ edit: { surface: B.surface, view: B.layout.view, screen: B.screen } });
}

function initEdited() {
	if (!panel) {
		editing.onmessage = ({ data }) => {
			if (data === "what") tellEdited(true);
			else if (data && data.edit) document.dispatchEvent(new CustomEvent("edittouch", { detail: data.edit }));  // app.js
		};
		addEventListener("pagehide", () => { if (told !== "null") editing.postMessage(null); });
		return;
	}
	let chain = Promise.resolve();  // one after the other: a page still loading must not win over a newer one
	editing.onmessage = ({ data }) => { if (data !== "what" && !(data && data.edit)) chain = chain.then(() => showEdited(data)).catch(error => toast(error.message)); };
	editing.postMessage("what");
}

function followPlayer() {
	if (!B.followGame || B.editing || before !== null || !B.playerPage) return;
	const page = B.pages.find(item => item.id === B.playerPage);
	if (page && page.view !== B.layout.view) showPage(page.view);
}

let pageRequest = 0;
export async function showPage(view, remember = before === null) {
	const surface = B.surface;
	if (B.editHooks) await B.editHooks.flush();  // never lose an edit on the old page
	if (surface !== B.surface) return;  // the view changed meanwhile: this page belongs to the other one
	const request = ++pageRequest;
	let loaded;
	try {
		loaded = isPractice(view) && practiceLayout(view) || await api(`/api/layouts/${encodeURIComponent(realView(view))}?device=${B.device}`);
	} catch (error) {
		toast(error.message);
		return;
	}
	if (request !== pageRequest || surface !== B.surface) return;  // a newer switch, or a view switch, won
	adoptLayout(loaded, view, lastScreen.get(view) || 0);
	if (surface && remember && !isPractice(view)) {
		surfaceState[surface].view = view;
		localStorage.setItem(SURFACES[surface].savedKey, view);
	}
	if (B.editHooks) B.editHooks.pageLoaded();
	if (!panel) tellEdited();
	renderPageBar();
	render();
}

async function loadPages(name) {
	try {
		surfaceState[name].pages = (await api(SURFACES[name].pagesUrl)).pages || [];
	} catch (error) {
		toast(error.message);
	}
}

/** The page to open on a surface: the player's page when following, else the one last shown, else the first. */
function startView(name) {
	const state = surfaceState[name];
	const pages = state.pages || [];
	const has = view => pages.some(page => page.view === view);
	const asked = params.get("view");
	// A ?view= link wins on the first open: info pages in Info, any other layout in Buttons (as before Info had pages).
	if (asked && !state.view && (name === "info" ? asked.startsWith("info:") && has(asked) : !asked.startsWith("info:"))) return asked;
	const following = state.followGame && pages.find(page => page.id === state.playerPage);
	if (following) return following.view;
	for (const view of [state.view, localStorage.getItem(SURFACES[name].savedKey)]) if (view && has(view)) return view;
	return pages.length ? pages[0].view : "default";
}

let surfaceChain = Promise.resolve();
/** Show the panel as the Buttons or the Info view. Edit mode ends first, so nothing is saved to the other view's page. */
export function setSurface(name) {
	surfaceChain = surfaceChain.then(() => switchSurface(name)).catch(error => toast(error.message));
	return surfaceChain;
}

/** A copy of the user's pages to practise on, or the pages themselves again. Buttons and Info open anew after it. */
export function setPractice(on) {
	surfaceChain = surfaceChain.then(async () => {
		if (B.practice === on) return;
		if (B.editHooks) await (B.editing ? B.editHooks.stop({ follow: false }) : B.editHooks.flush());
		B.practice = on;
		B.surface = null;
		resetPractice();
		updateButtonStates(telemetry && telemetry.states);
		document.documentElement.classList.toggle("practicing", on);
	}).catch(error => toast(error.message));
	return surfaceChain;
}

async function switchSurface(name) {
	if (name === B.surface) return;
	if (B.editHooks) await (B.editing ? B.editHooks.stop({ follow: false }) : B.editHooks.flush());
	pageRequest++;  // a page load of the old view still in flight is dropped
	const state = surfaceState[name];
	if (!state.pages) await loadPages(name);
	// Everything about the view changes at once, after the waits: no page load or follow sees a half-switched view.
	B.surface = name;
	B.pages = B.practice ? practicePages(state.pages || []) : state.pages || [];
	B.playerPage = state.playerPage;
	B.followGame = !B.practice && state.followGame;
	const section = document.getElementById("view_buttons");
	section.dataset.surface = name;
	document.getElementById("page_follow").title = SURFACES[name].followTitle;
	const edit = document.getElementById("edit_start");
	edit.title = SURFACES[name].editTitle;
	edit.setAttribute("aria-label", SURFACES[name].editTitle);
	for (const id of ["page_tabs", "page_select"]) document.getElementById(id).setAttribute("aria-label", name === "info" ? "Info page" : "Button page");
	await showPage(B.practice ? practiceView(startView(name)) : startView(name));
}

async function loadStateSources() {
	try {
		B.icons = (await api("/api/icons")).icons || [];
		B.gameIcons = await fetch(withToken("/web/sc-icons/thrust.svg")).then(response => response.ok, () => false);  // the server allows no HEAD
		B.sources = (await api("/api/button-states")).sources || [];
	} catch (error) {
		return;
	}
	B.actionSource = {};
	for (const source of B.sources) for (const action of source.actions) B.actionSource[action] = source;
	if (!B.editing) render();
}

export function setDevice(device) {
	B.device = device;
	document.getElementById("view_buttons").dataset.device = device;
	return showPage(B.layout.view);
}

let layoutsSeen;
export function initButtons() {
	initSwipe();
	initGraphHover();
	initListScroll(document.getElementById("canvas"), () => B.editing);
	// A tap on a Map tile opens the Map page; a swipe over it doesn't.
	let pressed = null;
	document.getElementById("canvas").addEventListener("pointerdown", event => { pressed = [event.clientX, event.clientY]; });
	document.getElementById("canvas").addEventListener("click", event => {
		if (B.editing || panel || !event.target.closest(".g-map") || pressed && Math.hypot(event.clientX - pressed[0], event.clientY - pressed[1]) > 8) return;
		document.dispatchEvent(new CustomEvent("openmap"));
	});
	B.device = ownDevice();  // settings (phone width) are loaded by now
	document.getElementById("page_follow").addEventListener("click", () => setFollow(!B.followGame));
	document.getElementById("page_select").addEventListener("change", event => {
		const page = B.pages.find(item => item.view === event.target.value);
		if (page) pickPage(page);
	});
	window.addEventListener("devicechange", () => {
		if (!B.editing) setDevice(ownDevice());
	});
	document.getElementById("view_buttons").dataset.device = B.device;
	onTelemetry(data => {
		// Edited in the app's window or on another device: the touchscreen shows it at once.
		if (panel && B.surface && layoutsSeen !== undefined && data.layouts !== layoutsSeen) showPage(B.layout.view);
		layoutsSeen = data.layouts;
		updateButtonStates(data.states);
		updateInfoTiles(data);
		for (const [name, surface] of Object.entries(SURFACES)) {
			const page = data[surface.payloadKey];
			if (page) surfaceState[name].playerPage = page;
		}
		const page = B.surface && data[SURFACES[B.surface].payloadKey];
		if (page && page !== B.playerPage) {
			B.playerPage = page;
			renderPageBar();
			followPlayer();
		}
	});
	loadStateSources();
}

export { askToEdit, followPlayer, initEdited, renderPageBar, tellEdited };
