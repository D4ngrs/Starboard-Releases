// The Overlay tab: set up the in-game overlay
// while the game runs. Status and controls, a page picker, a preview that is the real overlay page (/overlay?preview=1)
// scaled over a screenshot of the game, tiles to add, and the look and grid settings. Every change reaches the running
// overlay through the server's overlay_version within about a second.
import { api, el, settings, toast, withToken } from "./core.js";
import { keyOf, withKey } from "./keys.js";
import { optionsPopover, placeBeside } from "./overlay-options.js";
import { GROUPS, OVERLAY_TILES, tileLabel } from "./overlay-tiles.js";
import { ask } from "./popup.js";
import { NO_PICTURE, takeGamePicture } from "./picture-frame.js";
import { NEW_TILES, newFirst } from "./tour-logic.js";
import { choice, field, fill, formatValue, save, section, slider, toggle } from "./settings.js";

const FALLBACK_VIEWPORT = [3440, 1440];
const GRID_DEFAULTS = { overlay_grid_step_x: 123, overlay_grid_step_y: 158, overlay_grid_origin_x: 110, overlay_grid_origin_y: 1292, overlay_grid_fine: 8 };

const EDIT_NOTE = "Click a panel for its settings. Drag it to place it, or its corner to resize it; Shift places freely. The game follows within a second.";
const DEMO_NOTE = "The demo is playing: panels come and go as they do in the game. Stop the demo to move them.";

const T = {
	visible: false, control: null, pages: [], tiles: [], chosen: null, follow: true,
	shownPage: null, used: [], gamePage: null, viewport: FALLBACK_VIEWPORT, pictureWait: false, pictureStamp: 0, group: "All", search: "",
};
const $ = id => document.getElementById(id);
const frame = () => $("ovt_frame");
const label = id => (T.pages.find(p => p.id === id) || { label: id || "" }).label;

// ---- Building ----------------------------------------------------------------

function button(text, id, className = "") {
	const b = el("button", className, text);
	b.type = "button";
	b.id = id;
	return b;
}

function build() {
	const view = $("view_overlay");
	view.textContent = "";

	// The same bar as in Buttons and Info: title, page tabs, Follow game. The overlay's own controls stand at the right.
	const bar = el("div", "pagebar");
	const title = el("h1", "page-title");
	title.id = "ovt_title";
	const pages = el("div", "segmented page-tabs");
	pages.id = "ovt_pages";
	pages.setAttribute("role", "group");
	pages.setAttribute("aria-label", "Overlay page");
	const select = el("select", "page-select");
	select.id = "ovt_select";
	select.setAttribute("aria-label", "Overlay page");
	select.addEventListener("change", () => pickPage(select.value));
	const follow = button("Follow game", "ovt_follow", "page-follow");
	follow.title = "Switch pages with where you are, as the overlay in the game does";
	follow.addEventListener("click", () => {
		if (T.follow) pickPage(T.shownPage || T.chosen);
		else pickPage(null);
	});
	const status = el("span", "ovt-status");
	status.id = "ovt_status";
	const actions = el("span", "ovt-actions");
	actions.append(status, button("Reset to first person", "ovt_camera", "ghost"), button("Hide", "ovt_visible"), button("Edit in game", "ovt_edit"));
	bar.append(title, pages, select, follow, actions);

	const stage = el("div", "ovt-stage");
	stage.id = "ovt_stage";
	const picture = el("img", "ovt-picture");
	picture.id = "ovt_picture";
	picture.alt = "";
	picture.addEventListener("error", () => { picture.hidden = true; fitPreview(); });
	picture.addEventListener("load", () => { picture.hidden = false; fitPreview(); });
	const iframe = el("iframe", "ovt-frame");
	iframe.id = "ovt_frame";
	iframe.title = "Overlay preview";
	iframe.src = withToken("/overlay") + (withToken("/overlay").includes("?") ? "&" : "?") + "preview=1";
	iframe.addEventListener("load", () => send({ type: "overlay:show", page: T.follow ? null : T.chosen }));
	const caption = el("span", "ovt-caption");
	caption.id = "ovt_caption";
	const take = button("Take picture", "ovt_take", "ghost");
	take.title = "With one monitor the game comes to the front for a moment";
	const top = el("div", "ovt-stage-top");
	top.append(caption, take);
	stage.append(picture, iframe, top);

	const copyWrap = el("span", "copy-wrap");
	const copyMenu = el("div", "copy-menu");
	copyMenu.id = "ovt_copy_menu";
	copyMenu.hidden = true;
	copyWrap.append(button("Copy to…", "ovt_copy", "ghost"), copyMenu);
	const note = el("span", "hint", EDIT_NOTE);
	note.id = "ovt_note";
	// The page's tiles: the library of Buttons and Info, with copy and reset at its right end.
	const library = el("div", "library");
	const head = el("div", "library-top");
	head.append(el("span", "library-title", "Add a tile"), note, el("span", "spacer"), copyWrap, button("Reset page", "ovt_reset", "ghost danger"));
	const search = el("input");
	Object.assign(search, { type: "search", id: "ovt_search", placeholder: "Search tiles" });
	search.setAttribute("aria-label", "Search tiles");
	search.addEventListener("input", () => { T.search = search.value; renderTiles(); });
	head.insertBefore(search, note);
	const chips = el("div", "chips");
	chips.id = "ovt_groups";
	chips.setAttribute("role", "group");
	chips.setAttribute("aria-label", "Tile groups");
	const tiles = el("div", "tiles");
	tiles.id = "ovt_tiles";
	library.append(head, chips, tiles);

	const slant = el("span", "setting-slider");
	const slantInput = el("input", "slider");
	Object.assign(slantInput, { type: "range", min: "0", max: "15", step: "0.5", id: "ovt_slant" });
	const slantShown = el("span", "setting-value", "");
	slantShown.id = "ovt_slant_value";
	slantInput.addEventListener("input", () => { slantShown.textContent = formatValue("deg", Number(slantInput.value)); });
	// Mirrored on purpose: the dead centre of the screen never slants (user, 2026-12-21).
	slantInput.addEventListener("change", () => save({ overlay_slant_bottom: Number(slantInput.value), overlay_slant_top: -Number(slantInput.value) }));
	slant.append(slantInput, slantShown);
	const gridReset = button("Game HUD grid", "ovt_grid_reset", "ghost");
	const lookCard = section("Look",
		field("Size", slider("overlay_scale", 0.6, 2, 0.05, "scale")),
		field("Tint", slider("overlay_tint", 0, 0.5, 0.01, "percent"), "How strongly the panels are tinted"),
		field("Slant", slant, "Like the visor: grows toward the screen's edges, none in the centre"),
		field("Style", choice("overlay_style", [["default", "Default"], ["aegis", "Aegis"], ["anvil", "Anvil"], ["argo", "Argo"], ["drake", "Drake"]]), "The panel base of a ship maker's HUD"),
	);
	const showCard = section("When it shows",
		field("Stay visible when tabbed out", toggle("hud_visible_when_tabbed_out"), "Takes effect when the overlay restarts"),
		field("Hide while the mobiGlas is open", toggle("overlay_hide_mobiglas"), "Looks for the mobiGlas bar at the bottom of the game's picture. The picture isn't saved or sent."),
	);
	const gridCard = section("Editing grid",
		field("Grid while editing", toggle("overlay_grid")),
		field("Snap to the grid", toggle("overlay_snap")),
		field("Fine steps per panel", slider("overlay_grid_fine", 4, 16, 2, "count"), "Snap steps between two of the game's panels"),
		field("Grid columns", slider("overlay_grid_step_x", 40, 400, 1, "px")),
		field("Grid rows", slider("overlay_grid_step_y", 40, 400, 1, "px")),
		field("Grid left edge", slider("overlay_grid_origin_x", 0, 1000, 1, "px")),
		field("Grid bottom row", slider("overlay_grid_origin_y", 0, 1440, 1, "px"), "In px of a 1440 px high screen at size 1"),
		gridReset,
	);
	const cards = el("div", "settings-grid");  // one column, as on the Settings page
	cards.append(lookCard, showCard, gridCard);

	const wrap = el("div", "ovt-wrap");  // the settings of a panel open here, over the preview
	wrap.id = "ovt_wrap";
	wrap.appendChild(stage);
	view.append(bar, wrap, library, cards);
	addEventListener("pointerdown", event => {
		if (T.selected && !event.target.closest("#ovt_wrap .popover")) closeOptions();
	});

	$("ovt_visible").addEventListener("click", () => setControl({ visible: !(T.control && T.control.visible) }));
	$("ovt_camera").addEventListener("click", () => setControl({ camera_reset: true }));
	$("ovt_edit").addEventListener("click", () => setControl({ editing: !(T.control && T.control.editing) }));
	take.addEventListener("click", takePicture);
	$("ovt_copy").addEventListener("click", toggleCopyMenu);
	$("ovt_reset").addEventListener("click", resetPage);
	gridReset.addEventListener("click", () => save({ ...GRID_DEFAULTS }));
	document.addEventListener("settingsfilled", fillSlant);
	addEventListener("message", onPreviewMessage);
	new ResizeObserver(fitPreview).observe(stage.parentElement);
	addEventListener("resize", fitPreview);
}

// ---- Preview -------------------------------------------------------------------

function send(message) {
	if (frame() && frame().contentWindow) frame().contentWindow.postMessage(message, location.origin);
}

/** The preview's size in game pixels: the game's screen, in the shape of the picture taken of it. Without the game
    the overlay reports its idle window (800×600), which would stretch a widescreen picture. */
export function previewSize(viewport, picture) {
	const [w, h] = viewport;
	if (!picture || !picture.width || !picture.height) return [w, h];
	const aspect = picture.width / picture.height;
	if (Math.abs(aspect - w / h) < 0.02) return [w, h];
	const height = h >= 900 ? h : 1440;
	return [Math.round(height * aspect), height];
}

function fitPreview() {
	const stage = $("ovt_stage");
	if (!stage || !stage.parentElement.clientWidth) return;
	const picture = $("ovt_picture");
	const shown = picture && !picture.hidden && picture.naturalWidth ? { width: picture.naturalWidth, height: picture.naturalHeight } : null;
	const [w, h] = previewSize(T.viewport, shown);
	// Keeps its shape: as wide as the page allows, and never taller than the window leaves room for.
	const room = Math.max(240, innerHeight - stage.getBoundingClientRect().top - 24);
	const scale = Math.min(stage.parentElement.clientWidth / w, room / h);
	stage.style.width = `${Math.round(w * scale)}px`;
	stage.style.height = `${Math.round(h * scale)}px`;
	Object.assign(frame().style, { width: `${w}px`, height: `${h}px`, transform: `scale(${scale})` });
	send({ type: "overlay:zoom" });  // its handles keep their size
}

function onPreviewMessage(event) {
	if (event.origin !== location.origin || !frame() || event.source !== frame().contentWindow) return;
	const message = event.data || {};
	if (message.type === "overlay:selected") return showOptions(message);
	if (message.type !== "overlay:state") return;
	const changedPage = message.page !== T.shownPage;
	T.shownPage = message.page;
	T.used = message.tiles || [];
	renderTiles();
	renderPages();
	if (changedPage) loadPicture();
	renderCaption();
}

/** The settings of the panel clicked in the preview, beside it. */
function showOptions({ id, tile, opts, rect }) {
	$("ovt_wrap").querySelectorAll(".popover").forEach(old => old.remove());
	T.selected = id;
	if (!id) return;
	const pop = optionsPopover({ tile, opts, settings, onChange: (key, value) => send({ type: "overlay:option", id, key, value }),
		onReset: () => { send({ type: "overlay:reset-options", id }); showOptions({ id, tile, opts: {}, rect }); },
		onRemove: () => send({ type: "overlay:remove", id }), onClose: closeOptions });
	pop.classList.add("beside");
	$("ovt_wrap").appendChild(pop);
	const stage = $("ovt_stage"), scale = stage.clientWidth / parseFloat(frame().style.width);
	const left = stage.offsetLeft, box = Object.fromEntries(Object.entries(rect).map(([side, value]) => [side, value * scale + (side === "left" || side === "right" ? left : 0)]));
	placeBeside(pop, box, { width: $("ovt_wrap").clientWidth, height: Math.max(stage.clientHeight, 420) });
}

function closeOptions() {
	showOptions({ id: null });
	send({ type: "overlay:select" });
}

function loadPicture() {
	if (!T.shownPage) return;
	$("ovt_picture").src = withToken(`/api/overlay/screenshot/${T.shownPage}?small=1&v=${T.pictureStamp}`);
}

function renderCaption() {
	const [w, h] = T.viewport;
	$("ovt_caption").textContent = `${label(T.shownPage)} · ${w}×${h}`;
	const take = $("ovt_take");
	take.textContent = T.gamePage ? `Take picture (${label(T.gamePage)})` : "Take picture";
	take.disabled = !(T.control && T.control.running) || T.pictureWait;
}

// ---- Pages, tiles, copy, reset -----------------------------------------------------

/** Show a page in the preview; null follows the game. Picking the page the player is on keeps following. */
function pickPage(page) {
	T.follow = page === null || (T.follow && page === T.gamePage);
	if (page) T.chosen = page;
	send({ type: "overlay:show", page: T.follow ? null : page });
	renderPages();
}

function renderPages() {
	const tabs = $("ovt_pages"), select = $("ovt_select"), title = $("ovt_title");
	const shown = T.follow ? T.shownPage || T.chosen : T.chosen;
	for (const box of [tabs, select, title]) box.textContent = "";
	for (const page of T.pages) {
		const here = page.id === T.gamePage;
		const tab = el("button", here ? "player-here" : "", page.label);
		tab.type = "button";
		tab.setAttribute("aria-pressed", String(page.id === shown));
		if (here) tab.title = "You are here";
		tab.addEventListener("click", () => pickPage(page.id));
		tabs.appendChild(tab);
		select.add(new Option(here ? `${page.label} •` : page.label, page.id));
		title.appendChild(el("span", page.id === shown ? "current" : "", page.label));  // as wide as the longest name
	}
	select.value = shown;
	$("ovt_follow").setAttribute("aria-pressed", String(T.follow));
}

function renderTiles() {
	const box = $("ovt_tiles");
	box.textContent = "";
	const groups = $("ovt_groups"), known = T.tiles.filter(tile => OVERLAY_TILES[tile]);
	groups.textContent = "";
	for (const group of ["All", ...GROUPS]) {
		const chip = el("button", "chip", group);
		chip.type = "button";
		chip.setAttribute("aria-pressed", String(group === T.group));
		chip.addEventListener("click", () => { T.group = group; renderTiles(); });
		groups.appendChild(chip);
	}
	const words = T.search.toLowerCase().split(/\s+/).filter(Boolean);
	const found = tile => words.every(word => `${tileLabel(tile)} ${OVERLAY_TILES[tile].group}`.toLowerCase().includes(word));
	// A library: every tile is offered on every page. One that is on the shown page already is ticked and can't be added again.
	const shown = newFirst(known, "overlay").filter(tile => (T.group === "All" || OVERLAY_TILES[tile].group === T.group) && found(tile));
	for (const tile of shown) {
		const used = T.used.includes(tile);
		const button = el("button", "tile");
		button.type = "button";
		if (NEW_TILES.overlay.includes(tile)) {
			button.classList.add("new");
			button.appendChild(el("span", "new-mark", "New"));
		}
		button.appendChild(el("span", "tile-label", tileLabel(tile)));
		if (used) {
			button.appendChild(el("span", "placed", "✓"));
			button.disabled = true;
			button.title = "Already on this page";
		}
		button.addEventListener("click", () => send({ type: "overlay:add", tile }));
		box.appendChild(button);
	}
	if (!shown.length && T.tiles.length) box.appendChild(el("span", "hint", "No tile matches."));
}

function toggleCopyMenu() {
	const menu = $("ovt_copy_menu");
	if (!menu.hidden) {
		menu.hidden = true;
		return;
	}
	menu.textContent = "";
	for (const page of T.pages) {
		if (page.id === T.shownPage) continue;
		const row = el("label", "");
		const box = el("input");
		box.type = "checkbox";
		box.value = page.view;
		row.append(box, " " + page.label);
		menu.appendChild(row);
	}
	const go = el("button", "primary", "Copy");
	go.type = "button";
	go.addEventListener("click", async () => {
		const to = [...menu.querySelectorAll("input:checked")].map(input => input.value);
		menu.hidden = true;
		if (!to.length || !T.shownPage) return;
		try {
			const result = await api(`/api/layouts/overlay:${T.shownPage}/copy`, { method: "POST", body: { to } });
			toast(`Copied to ${result.copied.length} page${result.copied.length === 1 ? "" : "s"}`, true);
		} catch (error) {
			toast(error.message);
		}
	});
	menu.appendChild(go);
	menu.hidden = false;
}

async function resetPage() {
	const page = T.shownPage;  // the game can switch the page while the question is open
	if (!page || !await ask(`Reset the ${label(page)} page?`, "The overlay gets its default panels again on this page.", "Reset")) return;
	try {
		await api(`/api/layouts/overlay:${page}/reset`, { method: "POST" });
	} catch (error) {
		toast(error.message);
	}
}

// ---- Status and control ---------------------------------------------------------------

async function setControl(change) {
	try {
		T.control = await api("/api/hud/control", { method: "POST", body: change });
		renderStatus();
	} catch (error) {
		toast(error.message);
	}
}

async function takePicture() {
	T.pictureWait = true;
	renderCaption();
	try {
		if (await takeGamePicture()) {
			T.pictureStamp = Date.now();
			loadPicture();
		} else {
			toast(NO_PICTURE);
		}
	} catch (error) {
		toast(error.message);
	}
	T.pictureWait = false;
	renderCaption();
}

function renderStatus() {
	const c = T.control;
	const running = Boolean(c && c.running);
	$("ovt_status").textContent = !c ? "Checking…" : running ? c.editing ? "Editing in game" : c.visible ? "Shown in game" : "Hidden in game" : "Starts with the game";
	$("ovt_status").classList.toggle("running", running);
	$("ovt_visible").textContent = withKey(c && !c.visible ? "Show" : "Hide", "toggle");
	$("ovt_edit").textContent = withKey("Edit in game", "edit");
	$("ovt_edit").classList.toggle("primary", Boolean(c && c.editing));
	$("ovt_visible").disabled = !running;
	$("ovt_camera").disabled = !running;
	$("ovt_camera").title = `Use when the overlay shows in third person and hides in first (${keyOf("camera") || "the camera key"} got out of step)`;
	$("ovt_edit").disabled = !running;
	renderCaption();
}

async function poll() {
	if (!T.visible) return;
	try {
		T.control = await api("/api/hud/control");
	} catch (error) {
		T.control = null;
	}
	const viewport = (T.control && T.control.viewport) || FALLBACK_VIEWPORT;
	if (viewport[0] !== T.viewport[0] || viewport[1] !== T.viewport[1]) {
		T.viewport = viewport;
		fitPreview();
	}
	renderStatus();
}

function fillSlant() {
	const input = $("ovt_slant");
	if (!input || document.activeElement === input) return;
	input.value = String(Math.abs(Number(settings.overlay_slant_bottom) || 0));
	$("ovt_slant_value").textContent = formatValue("deg", Number(input.value));
}

export function initOverlayTab(onTelemetry) {
	build();
	onTelemetry(data => {
		const note = data && data.demo ? DEMO_NOTE : EDIT_NOTE;
		if ($("ovt_note").textContent !== note) $("ovt_note").textContent = note;
		const page = data && data.info_page;
		if (page !== T.gamePage) {
			T.gamePage = page;
			if (T.visible) { renderPages(); renderCaption(); }
		}
	});
	setInterval(poll, 1000);
	document.addEventListener("viewchange", event => { T.visible = event.detail === "overlay"; });
	return async () => {
		T.group = "All";  // the whole list, not the search from last time
		T.search = document.getElementById("ovt_search").value = "";
		T.visible = true;
		try {
			const data = await api("/api/overlay-pages");
			T.pages = data.pages;
			T.tiles = data.tiles;
			if (!T.chosen && T.pages.length) T.chosen = T.pages[0].id;
			Object.assign(settings, await api("/api/settings"));
		} catch (error) {
			toast(error.message);
		}
		renderPages();
		renderTiles();
		fill();
		fitPreview();
		poll();
	};
}
