// The app's look: the design and the colour theme (kept per device in localStorage), and the menu dock.
import { setDesign } from "./gauges.js";

/** Whole looks (designs.css, gauges.js): shapes, fonts and gauge drawings. Any design goes with any colour theme. */
export const DESIGNS = [
	{ id: "glass", name: "Glass" },
	{ id: "clean", name: "Clean" },
	{ id: "terminal", name: "Terminal" },
	{ id: "holo", name: "Hologram" },
];
const DESIGN_KEY = "sb_design";

export function currentDesign() {
	const id = localStorage.getItem(DESIGN_KEY);
	return DESIGNS.some(design => design.id === id) ? id : "glass";
}

/** Tiles listen for "designchange" and draw themselves again (buttons.js). */
export function applyDesign(id) {
	if (!DESIGNS.some(design => design.id === id)) id = "glass";
	localStorage.setItem(DESIGN_KEY, id);
	if (id === "glass") delete document.documentElement.dataset.design;
	else document.documentElement.dataset.design = id;
	setDesign(id);
	document.dispatchEvent(new CustomEvent("designchange", { detail: id }));
	document.dispatchEvent(new Event("lookchange"));
}

export const THEMES = [
	{ id: "starboard", name: "Starboard (cyan)" },
	{ id: "violet", name: "Violet" },
	{ id: "magenta", name: "Magenta" },
	{ id: "ice", name: "Ice" },
	{ id: "hud-default", name: "Game HUD: Default" },
	{ id: "hud-aegis", name: "Game HUD: Aegis" },
	{ id: "hud-anvil", name: "Game HUD: Anvil" },
	{ id: "hud-argo", name: "Game HUD: Argo" },
	{ id: "hud-drake", name: "Game HUD: Drake" },
];
const THEME_KEY = "sb_theme";

export function currentTheme() {
	const id = localStorage.getItem(THEME_KEY);
	return THEMES.some(theme => theme.id === id) ? id : "starboard";
}

export function applyTheme(id) {
	if (!THEMES.some(theme => theme.id === id)) id = "starboard";
	localStorage.setItem(THEME_KEY, id);
	if (id === "starboard") delete document.documentElement.dataset.theme;
	else document.documentElement.dataset.theme = id;
	document.dispatchEvent(new Event("lookchange"));
}

/** The entry `step` places on in a list, round the end. */
export function stepFrom(ids, current, step) {
	return ids[(Math.max(0, ids.indexOf(current)) + step + ids.length) % ids.length];
}

const VIEW_NAMES = { home: "", buttons: "Buttons", info: "Info", overlay: "Overlay", map: "Map", history: "History", settings: "Settings", help: "Help" };

function setDock(open) {
	document.documentElement.classList.toggle("dock-open", open);
	const button = document.getElementById("nav_open");
	button.setAttribute("aria-expanded", String(open));
	button.setAttribute("aria-label", open ? "Close the menu" : "Open the menu");
}

export function initLook() {
	applyTheme(currentTheme());
	applyDesign(currentDesign());
	// Changed in another window of this device (the touchscreen's and the app's): this one follows.
	addEventListener("storage", event => {
		if (event.key === THEME_KEY && document.documentElement.dataset.theme !== event.newValue) applyTheme(currentTheme());
		if (event.key === DESIGN_KEY) applyDesign(currentDesign());
	});
	localStorage.removeItem("sb_nav_hidden");  // the old fixed sidebar's setting
	const dock = document.getElementById("sidebar");
	const button = document.getElementById("nav_open");
	button.addEventListener("click", () => { document.getElementById("dock_hint").hidden = true; button.classList.remove("pulse"); });
	button.addEventListener("click", () => setDock(!document.documentElement.classList.contains("dock-open")));
	dock.addEventListener("click", event => { if (event.target.closest("[data-view]")) setDock(false); });
	document.addEventListener("pointerdown", event => {
		if (!document.documentElement.classList.contains("dock-open")) return;
		if (!dock.contains(event.target) && !button.contains(event.target)) setDock(false);
	});
	document.addEventListener("keydown", event => { if (event.key === "Escape") setDock(false); });
	document.addEventListener("viewchange", event => { document.getElementById("view_name").textContent = VIEW_NAMES[event.detail] || ""; });
}
