// The Map page: a star system with the player in it, and what is known about the place picked. The places are read from
// the player's own game (src/star_map.py); the drawing and the words are in map-logic.js.
import { api, el, isPhone, onTelemetry } from "./core.js";
import { mapData } from "./map-data.js";
import { SYSTEMS, mapSvg, moved, placeList, placeRows, whereText, zoomed } from "./map-logic.js";

const LAYERS = [["orbits", "Orbits", true], ["gateways", "Gateways", true], ["stations", "Stations", false], ["route", "Today's route", false]];
const KEY = "sb_map_layers", WHOLE = { zoom: 1, x: 0, y: 0 };
// system, picked: null follows the player; picked "": the list of all places.
const ui = { system: null, picked: null, view: WHOLE, layers: readLayers() };
let view = null, box = null, side = null, parts = {}, drawn = "", told = "", route = [], routeKey = null, visit = "", lastDraw = 0, later = 0;

function readLayers() {
	let saved = {};
	try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (error) { /* the defaults */ }
	return Object.fromEntries(LAYERS.map(([key, , on]) => [key, typeof saved[key] === "boolean" ? saved[key] : on]));
}

function button(text, className, action) {
	const node = el("button", className, text);
	node.type = "button";
	node.addEventListener("click", action);
	return node;
}

const where = () => mapData.where;
const system = () => ui.system || (where() && where().system) || "stanton";
/** The place told about: the one picked, or the planet the player is at (in a jump, the one it goes to, or came from when that isn't on the map). */
function picked() {
	if (ui.picked !== null) return ui.picked;
	const { jump, place, system: mine } = where() || {};
	const near = mine === system() && mapData.book.anchor(jump ? jump.to || jump.from : place);
	return near ? near.id : "";
}

function pick(id) {
	const place = mapData.book.byId.get(id);
	ui.picked = id;
	if (place && place.system !== system()) go(place.system, id);
	else draw(true);
}

function go(name, id = null) {
	const mine = where() && where().system === name;
	Object.assign(ui, { system: mine ? null : name, picked: id === null && !mine ? "" : id, view: WHOLE });
	draw(true);
}

function build() {
	const bar = el("div", "pagebar map-tools"), systems = el("div", "segmented"), zoom = el("div", "segmented map-zoom");
	for (const [group, label] of [[systems, "System"], [zoom, "Zoom"]]) {
		group.setAttribute("role", "group");
		group.setAttribute("aria-label", label);
	}
	parts.systems = SYSTEMS.map(([id, name]) => {
		const node = button(name, "", () => go(id));
		node.dataset.system = id;
		return node;
	});
	systems.append(...parts.systems);
	const step = (sign, label, by) => {
		const node = button(sign, "", () => { ui.view = zoomed(ui.view, by, [0, 0], reach()); draw(true); });
		node.setAttribute("aria-label", label);
		node.title = label;
		return node;
	};
	parts.me = button("Find me", "", () => { Object.assign(ui, { system: null, picked: null, view: WHOLE }); draw(true); });
	zoom.append(step("−", "Zoom out", 1 / 1.5), step("+", "Zoom in", 1.5), parts.me);
	bar.append(el("h1", "page-title", "Map"), systems, el("span", "spacer"), zoom);
	const body = el("div", "map-body");
	box = el("div", "map-box");
	side = el("div", "map-side");
	parts.about = el("div", "map-about");
	const layers = el("div", "map-layers"), toggles = el("div", "pop-toggles");
	layers.append(el("span", "map-label", "Show"), toggles);
	for (const [key, label] of LAYERS) {
		const node = button(label, "toggle", () => {
			ui.layers[key] = !ui.layers[key];
			localStorage.setItem(KEY, JSON.stringify(ui.layers));
			node.setAttribute("aria-pressed", String(ui.layers[key]));
			if (key === "route") loadRoute(true);
			draw(true);
		});
		node.setAttribute("aria-pressed", String(ui.layers[key]));
		toggles.append(node);
	}
	side.append(parts.about, layers);
	body.append(box, side);
	view.append(bar, body);
	move();
}

const reach = () => Math.min(box.clientWidth, box.clientHeight) / 2;
/** Drag, wheel and two fingers. The map is drawn anew all the time, so a tap looks for the place under it at its end. */
function move() {
	const fingers = new Map();
	let travelled = 0;
	const middle = () => {
		const all = [...fingers.values()], x = all.reduce((sum, one) => sum + one[0], 0) / all.length, y = all.reduce((sum, one) => sum + one[1], 0) / all.length;
		return { x, y, wide: all.length > 1 ? Math.hypot(all[0][0] - all[1][0], all[0][1] - all[1][1]) : 0 };
	};
	const fromCentre = (x, y) => { const at = box.getBoundingClientRect(); return [x - at.left - at.width / 2, y - at.top - at.height / 2]; };
	box.addEventListener("pointerdown", event => {
		if (event.pointerType === "mouse" && event.button !== 0) return;
		if (!fingers.size) travelled = 0;
		fingers.set(event.pointerId, [event.clientX, event.clientY]);
		box.setPointerCapture(event.pointerId);
	});
	box.addEventListener("pointermove", event => {
		if (!fingers.has(event.pointerId)) return;
		const before = middle();
		fingers.set(event.pointerId, [event.clientX, event.clientY]);
		const after = middle(), dx = after.x - before.x, dy = after.y - before.y;
		travelled += Math.hypot(dx, dy) + Math.abs(after.wide - before.wide);
		if (travelled < 6) return;
		if (before.wide && after.wide) ui.view = zoomed(ui.view, after.wide / before.wide, fromCentre(before.x, before.y), reach());
		ui.view = moved(ui.view, dx, dy, reach());
		draw(true);
	});
	const end = event => {
		if (!fingers.delete(event.pointerId) || fingers.size || event.type !== "pointerup" || travelled >= 6) return;
		const under = document.elementFromPoint(event.clientX, event.clientY), place = under && under.closest(".map-place");
		if (place && box.contains(place)) pick(place.dataset.id);
	};
	for (const name of ["pointerup", "pointercancel"]) box.addEventListener(name, end);
	box.addEventListener("wheel", event => {
		event.preventDefault();
		ui.view = zoomed(ui.view, Math.exp(-event.deltaY / 500), fromCentre(event.clientX, event.clientY), reach());
		draw(true);
	}, { passive: false });
	box.addEventListener("keydown", event => {
		const place = event.target.closest(".map-place");
		if (!place || event.key !== "Enter" && event.key !== " ") return;
		event.preventDefault();
		pick(place.dataset.id);
	});
}

/** What stands in place of a map that isn't there. */
function missing() {
	const note = el("div", "map-empty"), { reading, error, failed } = mapData;
	if (reading) note.append(el("b", "", "Reading the map from your game"), el("span", "", "This takes a few seconds."));
	else if (failed || mapData.triedAt === -Infinity || mapData.loading) note.append(el("span", "", failed ? "The map can't be loaded right now." : "Loading"));
	else if (error) note.append(el("b", "", "The map couldn't be read from your game"), el("span", "", error));
	else note.append(el("b", "", "No map yet"), el("span", "", "The places come from your own game files. Choose the game in Settings, Setup, and press Extract."));
	return note;
}

/** now: drawn at once; otherwise at most ten times a second. */
function draw(now = false) {
	if (!view || view.hidden) return;
	clearTimeout(later);
	const wait = lastDraw + 100 - performance.now();
	if (!now && wait > 0) return void (later = setTimeout(draw, wait));
	lastDraw = performance.now();
	const here = system();
	for (const node of parts.systems) {
		node.setAttribute("aria-pressed", String(node.dataset.system === here));
		node.classList.toggle("player-here", Boolean(where() && where().system === node.dataset.system));
	}
	const width = box.clientWidth, height = box.clientHeight;
	if (!mapData.book.places.length) {
		drawn = told = "";
		box.replaceChildren(missing());
		parts.about.replaceChildren();
		return;
	}
	if (!width || !height) return;
	const html = mapSvg({ width, height, atlas: mapData.book, system: here, where: where(), route, selected: picked(), view: ui.view, buttons: true, options: { ...ui.layers, names: true } });
	if (html !== drawn) {
		const focused = box.contains(document.activeElement) && document.activeElement.dataset.id;
		box.innerHTML = drawn = html;
		if (focused) box.querySelector(`[data-id="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
	}
	about();
}

const link = place => button(place.name, "map-link", () => pick(place.id));
function about() {
	const id = picked(), place = mapData.book.byId.get(id), said = whereText(where(), mapData.book, Date.now() / 1000), rows = place ? placeRows(id, mapData.book, where()) : [];
	const next = JSON.stringify([system(), id, said, rows.map(row => [row.label, row.text])]);
	if (next === told) return;
	const focused = parts.about.contains(document.activeElement) ? document.activeElement.textContent : null;
	told = next;
	const mine = el("div", "map-mine");
	mine.append(el("b", "", said.title), el("span", "", said.note));
	const box = el("div", "map-place-info");
	if (place) {
		box.append(el("h2", "", place.name));
		for (const row of rows) {
			const value = el("div", "map-value");
			if (row.places) value.append(...row.places.map(link));
			else if (row.system) value.append(button(SYSTEMS.find(([key]) => key === row.system)[1], "map-link", () => go(row.system)));
			else value.textContent = row.text;
			box.append(el("span", "map-label", row.label), value);
		}
		box.append(button("All places", "map-link map-all", () => pick("")));
	} else {
		for (const [heading, places] of placeList(mapData.book, system())) {
			const value = el("div", "map-value");
			value.append(...places.map(link));
			box.append(el("span", "map-label", heading), value);
		}
	}
	parts.about.replaceChildren(mine, box);
	if (focused) [...parts.about.querySelectorAll("button")].find(node => node.textContent === focused)?.focus({ preventScroll: true });
}

async function loadRoute(now = false) {
	if (!ui.layers.route || !now && routeKey === visit) return;
	const mine = routeKey = visit;
	try {
		const got = await api("/api/map/route");
		if (mine !== routeKey) return;
		route = got.route;
		draw(true);
	} catch (error) {
		routeKey = null;  // with the next message
	}
}

async function load() {
	await mapData.want();
	draw(true);
}

/** Returns what to do when the page is opened. */
export function initMap() {
	view = document.getElementById("view_map");
	build();
	onTelemetry(message => {
		mapData.follow(message.map);
		// A new place makes the route longer.
		visit = `${message.demo} ${message.map && message.map.place}`;
		if (view.hidden) return;
		loadRoute();
		draw();
	});
	setInterval(() => { if (!view.hidden && !document.hidden) { if (mapData.book.places.length) draw(); else load(); } }, 1000);
	new ResizeObserver(() => draw(true)).observe(box);
	return () => {
		Object.assign(ui, { system: null, picked: null, view: WHOLE });
		if (isPhone()) window.scrollTo(0, 0);
		draw(true);
		load();
		loadRoute(true);
	};
}
