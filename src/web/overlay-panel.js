// One overlay panel: the game's visor status panel with a ring gauge, a game icon and the value in the game's font.
// overlay-logic.js decides what it shows (panelModel); this only draws it. Look values: overlay.css.
import { compassMarks, compassShift, bestFit, cellRows, contentScale, graphRoom } from "./overlay-logic.js";
import { fpsRuns } from "./performance-tile.js";

const SVG = "http://www.w3.org/2000/svg";
const R = 66, C = 2 * Math.PI * R;  // ring radius in its 152 viewBox
const VALUE_SIZE = 26.6;  // px: the game's value size (matched side by side, 2026-12-20)
const LABEL_SIZE = 22;  // px: a word inside the ring, such as "AFK" (user, 2026-12-21)
const UNIT_SIZE = 13;  // px: units and compass names on the Flight panel
const DEGREE = 4.8;  // px a compass degree takes, about 92 degrees across the strip
const LINE_SIZE = 18;  // px: longer texts, such as a contract's objective
const FACE_COLORS = { good: "var(--normal)", warn: "#f3c25b", bad: "#ff6b5e" };

const point = (deg, r = R) => [76 + r * Math.sin(deg * Math.PI / 180), 76 - r * Math.cos(deg * Math.PI / 180)];

/** An arc of the ring from `from` to `to` degrees, clockwise from the top. */
function arcPath(from, to) {
	const [x1, y1] = point(from), [x2, y2] = point(to);
	return `M${x1.toFixed(2)} ${y1.toFixed(2)}A${R} ${R} 0 ${to - from > 180 ? 1 : 0} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

// Shield faces on the ring, in the protocol's order (checked live 2026-12-20): Front, Back, Left, Right.
const FACE_ARCS = {
	1: [[0.5, 359.5]],
	2: [[-75, 75], [105, 255]],
	4: [[-35, 35], [145, 215], [235, 305], [55, 125]],
};

export function createPanel(widget) {
	const panel = document.createElement("div");
	panel.className = "ov-panel";
	panel.dataset.id = widget.id;
	panel.dataset.tile = widget.tile;
	panel.innerHTML = `<div class="ov-body">
		<svg class="ov-ring" viewBox="0 0 152 152" aria-hidden="true">
			<circle class="track" cx="76" cy="76" r="${R}"/>
			<g transform="translate(76 76) scale(-1 1) rotate(-90)"><circle class="fill" r="${R}" stroke-dasharray="0 ${C}"/></g>
			<g class="faces"></g>
			<line class="start" x1="76" y1="0" x2="76" y2="22"/>
			<line class="end"/>
		</svg>
		<div class="ov-icon"></div>
		<svg class="ov-noship" viewBox="0 0 48 48" aria-hidden="true"><line x1="6" y1="42" x2="42" y2="6" stroke="#8a99a8" stroke-width="3" stroke-linecap="round"/></svg>
		<div class="ov-label"></div>
		<div class="ov-value"></div></div>
		<button type="button" class="ov-remove" title="Remove" aria-label="Remove"></button>
		<div class="ov-size" title="Drag to resize, double-click for the normal size"></div>`;
	return panel;
}

/** Draw a model from panelModel(). `iconUrl(name)` gives an icon's address, `font` the HUD font (or null). */
export function updatePanel(panel, model, iconUrl, font) {
	const level = model.empty ? "off" : model.level || "normal";
	panel.className = `ov-panel level-${level}${model.empty ? " empty" : ""}${model.alert ? " alert" : ""}${model.hidden ? " hidden" : ""}${model.noShip ? " no-ship" : ""}${model.icon ? "" : " no-icon"}${model.fraction == null || model.faces ? " no-ring" : ""}${model.ring === false ? " hide-ring" : ""}`;
	if (panel.dataset.icon !== (model.icon || "")) {
		panel.dataset.icon = model.icon || "";
		panel.style.setProperty("--icon", model.icon ? `url("${iconUrl(model.icon)}")` : "none");
	}
	const f = model.fraction == null ? 0 : Math.max(0, Math.min(1, model.fraction));
	panel.querySelector(".fill").setAttribute("stroke-dasharray", `${(C * f).toFixed(2)} ${C.toFixed(2)}`);
	const end = panel.querySelector(".end");
	if (f > 0 && f < 1) {
		const deg = (1 - f) * 360;  // the fill runs anticlockwise from the top, so it ends here (clockwise degrees)
		const [x1, y1] = point(deg, 52), [x2, y2] = point(deg, 80);
		Object.entries({ x1, y1, x2, y2 }).forEach(([k, v]) => end.setAttribute(k, v.toFixed(2)));
		end.style.display = "";
	} else {
		end.style.display = "none";
	}
	drawFaces(panel.querySelector(".faces"), model.faces, model.faceLevels);
	drawText(panel.querySelector(".ov-label"), model.label || "", font, LABEL_SIZE);
	drawText(panel.querySelector(".ov-value"), model.value || "", font);
	fitPanel(panel);
}

const textWidth = host => Number(host.dataset.width) || 0;
const RING_W = 75, BESIDE = 12;
/** A ring panel's content in panel px, the ways it can be arranged: the ring (or its symbol) over the value, or in a flat
 * panel the value beside it. `up`: how far it moves up to be centred. */
function ringNeeds(panel) {
	const value = panel.querySelector(".ov-value"), has = name => panel.classList.contains(name);
	const drawn = !has("hide-ring") || !has("no-icon") || Boolean(panel.querySelector(".ov-label").dataset.text);
	if (!value.dataset.text) return [{ w: 84, h: 80, up: -20 }];
	if (!drawn) return [{ w: Math.max(50, textWidth(value)), h: 30, up: 35 }];
	const room = Math.max(60, textWidth(value));
	return [{ w: Math.max(84, textWidth(value)), h: 105, up: 0 }, { w: 84 + BESIDE + room, h: 80, up: -20, beside: room }];
}

/** The rows of a wide panel from top to bottom: their height, and the gap between them. */
const ROWS = { compass: 42, title: 18, line: 15, main: 22, bar: 5, cells: 42, values: 24 };
const GAP = 15, CELL_GAP = 18, ROW_GAP = 14, ARROW = 17;
const COMPASS = 150;  // px it needs at least, about 30 degrees; it always reaches from side to side

/** A wide panel's content, the ways it can be arranged: its values in one row or several, and the main line's two
 * texts beside or below each other. */
function wideNeeds(panel) {
	const { rows, h, side, spare, text } = panel.stack, has = name => panel.classList.contains(name);
	const width = selector => Math.max(0, ...[...panel.querySelectorAll(selector)].map(textWidth));
	const margin = has("values") || has("centered") ? 0 : 32;
	const words = Math.max(width(".ov-w-title"), width(".ov-w-line"), rows.includes("compass") ? COMPASS : 0);
	const need = (w, height, more) => ({ w: Math.max(words, w) && Math.max(words, w) + margin, h: height, ...more });
	if (rows.includes("cells")) {
		const cells = [...panel.querySelectorAll(".ov-f-cell")], row = text ? ROWS.cells : ROWS.values;
		const texts = cells.map(cell => Math.max(Number(cell.dataset.widest) || 0, ...[...cell.querySelectorAll(text ? ".ov-f-value, .ov-f-unit" : ".ov-f-value")].map(textWidth)));
		// Values that may still come keep their room, but not a row of the panel while they are away.
		return cellRows([...texts, ...spare], row, has("snug") ? CELL_GAP : 28, ROW_GAP).map(({ w, h: high, columns }) => ({
			w: Math.max(words && words + margin, w), h: h - row + high, columns,
			drawn: h - row + Math.ceil(cells.length / columns) * (row + ROW_GAP) - ROW_GAP }));
	}
	if (!rows.includes("main")) return [need(0, h)];
	// Values that change all the time have a fixed width, or the text would keep changing its size.
	const main = width(".ov-w-main");
	if (!side) return [need(main, h)];
	return [need(200, h), need(Math.max(main, width(".ov-w-side"), has("quantum") ? 165 : 0), h + ROWS.main + 8, { below: true })];
}

/** Give the panel a size: box { w, h } and its normal size, in panel px. */
export function shapePanel(panel, box, base) {
	Object.assign(panel, { box, base });
	panel.style.width = `${box.w}px`;
	panel.style.height = `${box.h}px`;
	panel.toggleAttribute("data-shaped", box.w !== base.w || box.h !== base.h);
	fitPanel(panel);
}

/** Draw the content as large as the panel allows. The body is laid out in a box of panel size / scale and zoomed, so
 * bars and the compass still reach from side to side. */
function fitPanel(panel) {
	if (!panel.box) return;
	if (panel.redraw) return panel.redraw();  // overlay-graph.js
	const ring = !panel.classList.contains("wide");
	if (!ring && !panel.stack) return;  // nothing written yet
	const needs = ring ? ringNeeds(panel) : wideNeeds(panel), nothing = !needs[0].w || !(needs[0].h > 0);
	const parted = !panel.graph ? null : nothing ? { graph: { x: 12, y: panel.box.h * 0.1, w: panel.box.w - 24, h: panel.box.h * 0.8 } } : graphRoom(panel.box, panel.base, needs);
	if (!ring) drawFps(panel, parted && parted.graph);
	if (nothing) return;
	const box = parted ? parted.content : panel.box, larger = Math.max(1, Math.min(panel.box.w / panel.base.w, panel.box.h / panel.base.h));
	const base = parted ? { w: box.w / larger, h: box.h / larger } : panel.base;  // the text grows with the whole panel
	const size = `${box.w} ${box.h} ${needs.length} ${panel.dataset.rows || ""}`;  // another size or content: arranged afresh
	const best = bestFit(box, base, needs, ring, panel.arranged === size ? panel.way : null), need = needs[best];
	Object.assign(panel, { arranged: size, way: best });
	arrange(panel, need);
	const scale = contentScale(box, base, need, ring) * (panel.contentSize || 1);
	const key = `${scale.toFixed(3)} ${box.w} ${box.h} ${need.drawn || need.h} ${need.up || 0}`;
	if (panel.dataset.fit === key) return;
	panel.dataset.fit = key;
	const body = panel.querySelector(".ov-body"), w = box.w / scale, h = box.h / scale;
	body.style.zoom = scale;
	body.style.width = ring ? "" : `${w}px`;
	const drawn = need.drawn || need.h;
	body.style.height = ring ? "" : `${drawn}px`;
	body.style.left = ring ? `${(w - panel.base.w) / 2}px` : "0";
	// The ring's drawing sits a little high in its panel, over the lit base; with little room left it is centred.
	body.style.top = ring ? `${(h - panel.base.h) / 2 - need.up + (need.up ? 0 : 1) * Math.max(0, Math.min(6, (panel.base.h - h) / 4))}px` : `${(h - drawn) / 2}px`;
}

/** The frame rate's line in its part of the panel, or none. Not in the zoomed body: its line keeps its width. */
function drawFps(panel, room) {
	const svg = panel.querySelector(".ov-fps");
	svg.toggleAttribute("hidden", !room);
	if (!room) return;
	const { data, seconds } = panel.graph;
	Object.assign(svg.style, { left: `${room.x}px`, top: `${room.y}px`, width: `${room.w}px`, height: `${room.h}px` });
	svg.setAttribute("viewBox", `0 0 ${room.w} ${room.h}`);
	const foot = (room.h - 1).toFixed(1);  // 0 FPS
	svg.innerHTML = `<path class="grid" d="M0 ${foot}H${room.w}"/>` + fpsRuns({ width: room.w, height: room.h, data, seconds }).map(run => {
		const line = run.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join("") + (run.length < 2 ? "h1" : "");
		return `<path class="area" d="${line}V${foot}H${run[0][0]}Z"/><path class="line" d="${line}"/>`;
	}).join("");
}

/** Put the parts where the chosen arrangement wants them. */
function arrange(panel, need) {
	panel.toggleAttribute("data-beside", Boolean(need.beside));
	panel.toggleAttribute("data-below", Boolean(need.below));
	if (need.beside) {
		panel.style.setProperty("--shift", `${(BESIDE + need.beside) / 2}px`);
		panel.style.setProperty("--value-left", `${(103 + RING_W + BESIDE - need.beside) / 2}px`);
		panel.style.setProperty("--value-w", `${need.beside}px`);
	}
	if (!need.columns) return;
	const host = panel.querySelector(".ov-f-cells"), n = host.children.length, columns = Math.min(n, need.columns);
	const key = `${n} ${columns}`;
	if (host.dataset.columns === key) return;
	host.dataset.columns = key;
	host.classList.toggle("rows", columns < n);
	host.style.setProperty("--cells", columns);
	// In several rows each value spans two half columns, so a last row with fewer of them stands in the middle.
	const last = n % columns;
	[...host.children].forEach((cell, i) => { cell.style.gridColumn = columns < n ? last && i === n - last ? `${1 + columns - last} / span 2` : "span 2" : ""; });
}

/** Shield faces as arcs on the ring, thicker and coloured by their HP. */
function drawFaces(group, faces, levels) {
	const key = faces ? faces.map((v, i) => (v == null ? "x" : v.toFixed(2) + levels[i])).join(",") : "";
	if (group.dataset.key === key) return;
	group.dataset.key = key;
	group.textContent = "";
	const arcs = faces && FACE_ARCS[faces.length];
	if (!arcs) return;
	faces.forEach((hp, i) => {
		const path = document.createElementNS(SVG, "path");
		path.setAttribute("class", "face");
		path.setAttribute("d", arcPath(...arcs[i]));
		path.style.stroke = hp == null ? "#8a99a8" : FACE_COLORS[levels[i]];
		path.setAttribute("stroke-width", (5 + 9 * Math.max(0, Math.min(1, hp || 0))).toFixed(1));
		group.appendChild(path);
	});
}

/** A text's width in panel px; about, without the font. */
function measure(text, font, size) {
	if (!font) return text.length * size * 0.56;
	return [...text].reduce((sum, ch) => sum + (font.glyphs[ch] || font.glyphs["?"] || [0, 0])[1], 0) * size / font.em;
}

/** The room a cell always keeps: its longest usual value with its arrow, or its unit. */
const cellRoom = (cell, font, unit = false) => Math.max(measure(cell.widest, font, VALUE_SIZE) + (cell.arrow ? ARROW : 0), unit ? measure(cell.widestUnit || cell.unit, font, UNIT_SIZE) : 0);

/** Text in the game's HUD font, as SVG paths from its outlines ({em, glyphs: {char: [path, advance]}}). Without
 * the font (never extracted) the text is plain HTML in a fallback font. */
export function drawText(host, text, font, size = VALUE_SIZE) {
	if (host.dataset.text === text && host.dataset.font === String(!!font)) return;
	host.dataset.text = text;
	host.dataset.font = String(!!font);
	host.dataset.width = text.length * size * 0.56;  // about, without the font
	if (!font) {
		host.textContent = text;
		return;
	}
	let x = 0, paths = "";
	for (const ch of text) {
		const glyph = font.glyphs[ch] || font.glyphs["?"];
		if (!glyph) continue;
		paths += `<path transform="translate(${x} 0)" d="${glyph[0]}"/>`;
		x += glyph[1];
	}
	host.dataset.width = x * size / font.em;
	const k = size / font.em, top = -0.78 * font.em, h = 0.8 * font.em;
	host.innerHTML = text ? `<svg width="${(x * k).toFixed(1)}" height="${(h * k).toFixed(1)}" viewBox="0 ${top} ${x} ${h}">${paths}</svg>` : "";
}

// ---- Wide panels (spec 2026-12-21-wide-overlay-panels): the same visor panel, stretched sideways ------------------
// Every wide panel is a stack of rows; each shows only the rows its model has, so what is switched off leaves no gap.

const WIDE_BODY = `
		<div class="ov-row" data-row="compass"><div class="ov-f-compass"><div class="ov-f-strip"></div></div>
			<svg class="ov-f-marker" viewBox="0 0 12 8" aria-hidden="true"><path d="M0 8L6 0L12 8Z"/></svg></div>
		<div class="ov-row" data-row="title"><div class="ov-w-title"></div></div>
		<div class="ov-row" data-row="lines"></div>
		<div class="ov-row" data-row="main"><div class="ov-w-main"></div><div class="ov-w-side"></div></div>
		<div class="ov-row" data-row="bar"><div class="ov-w-bar"><span></span></div></div>
		<div class="ov-row ov-f-cells" data-row="cells"></div>`;
/** Notices: their words stand in the middle. */
const CENTERED = ["zone", "scan", "warnings", "changes"];

export function createWidePanel(widget) {
	const panel = document.createElement("div");
	panel.className = "ov-panel wide";
	panel.dataset.id = widget.id;
	panel.dataset.tile = widget.tile;
	panel.innerHTML = `<div class="ov-body">${WIDE_BODY}</div><svg class="ov-graph ov-fps" aria-hidden="true" hidden></svg>
		<svg class="ov-noship" viewBox="0 0 48 48" aria-hidden="true"><line x1="6" y1="42" x2="42" y2="6" stroke="#8a99a8" stroke-width="3" stroke-linecap="round"/></svg>
		<button type="button" class="ov-remove" title="Remove" aria-label="Remove"></button>
		<div class="ov-size" title="Drag to resize, double-click for the normal size"></div>`;
	return panel;
}

/** Draw a model from wideModel(). `text` false (the tile's "Names and units") hides the units; warnings stay. */
export function updateWidePanel(panel, model, font, text = true) {
	const quantum = model.kind === "quantum", traveling = model.state === "traveling";
	const level = model.empty ? "off" : model.status === "READY" ? "good" : model.status === "COOLDOWN" ? "warn" : "normal";
	const is = (name, on) => on ? ` ${name}` : "";
	panel.className = `ov-panel wide ${model.kind} level-${level}${is("values", model.values)}${is("snug", model.cells && model.cells.length && model.cells.every(cell => cell.widest))}${is("centered", CENTERED.includes(model.kind))}${is("empty", model.empty)}${is("hidden", model.hidden)}${is("no-ship", model.noShip)}${is("warns", model.alert)}${is("no-text", !text)}`;
	panel.dataset.tone = model.tone || "";
	const title = !text && model.kind === "landing" && !model.tone ? "" : model.title || "";
	const main = quantum ? traveling ? model.eta : model.status : model.main, side = quantum ? model.distance : model.side;
	const cells = model.cells || [], lines = model.lines || [];
	drawText(panel.querySelector(".ov-w-title"), title, font, LABEL_SIZE);
	drawText(panel.querySelector(".ov-w-main"), main || "", font);
	const sideHost = panel.querySelector(".ov-w-side");
	drawText(sideHost, side || "", font, LABEL_SIZE);
	sideHost.dataset.tone = model.sideTone || "";
	drawLines(panel.querySelector('[data-row="lines"]'), lines, font);
	const bar = panel.querySelector(".ov-w-bar span");
	bar.style.width = `${Math.max(0, Math.min(1, model.bar || 0)) * 100}%`;
	drawCells(panel.querySelector(".ov-f-cells"), cells, font, text);
	if (model.compass) updateCompass(panel, model.heading, font);

	const rows = [["compass", model.compass], ["title", title], ["lines", lines.length], ["main", main || side], ["bar", model.bar != null], ["cells", cells.length]].filter(([, on]) => on).map(([name]) => name);
	const height = { ...ROWS, lines: lines.length * ROWS.line + (lines.length - 1) * 5, cells: text ? ROWS.cells : ROWS.values };
	const gap = quantum || CENTERED.includes(model.kind) ? 21 : GAP;
	panel.stack = { rows, side: quantum || side, text, spare: (model.spare || []).map(cell => cellRoom(cell, font, text)), h: rows.reduce((sum, name) => sum + height[name], 0) + gap * (rows.length - 1) };
	if (rows.length === 2 && gap > GAP) panel.stack.h = Math.max(69, panel.stack.h);  // two lines alone don't grow too large
	const key = rows.join();
	if (panel.dataset.rows !== key) {
		panel.dataset.rows = key;
		for (const row of panel.querySelectorAll(".ov-row")) row.hidden = !rows.includes(row.dataset.row);
	}
	panel.style.setProperty("--gap", `${gap}px`);
	panel.graph = model.graph || null;
	fitPanel(panel);
}

function drawLines(host, lines, font) {
	while (host.children.length > lines.length) host.lastElementChild.remove();
	while (host.children.length < lines.length) host.appendChild(document.createElement("div")).className = "ov-w-line";
	lines.forEach((line, i) => drawText(host.children[i], line, font, LINE_SIZE));
}

/** Values side by side, each over its unit. */
function drawCells(host, cells, font, text) {
	const ids = cells.map(cell => cell.id).join();
	if (host.dataset.ids !== ids) {
		host.dataset.ids = ids;
		delete host.dataset.columns;
		host.innerHTML = cells.map(cell => `<div class="ov-f-cell" data-cell="${cell.id}"><div class="ov-f-row"><svg class="ov-f-dir" viewBox="0 0 12 10" aria-hidden="true"><path d="M0 10L6 0L12 10Z"/></svg><div class="ov-f-value"></div></div><div class="ov-f-unit"></div></div>`).join("");
	}
	cells.forEach((cell, i) => {
		const one = host.children[i];
		one.classList.toggle("blank", !cell.value);
		one.dataset.dir = cell.dir || "";
		one.dataset.tone = cell.tone || "";
		if (cell.widest) {  // its room stays the same whatever it shows
			one.dataset.widest = cellRoom(cell, font, text);
			one.style.minWidth = `${one.dataset.widest}px`;
		}
		drawText(one.querySelector(".ov-f-value"), cell.value, font);
		drawText(one.querySelector(".ov-f-unit"), cell.unit, font, UNIT_SIZE);
	});
}

function updateCompass(panel, heading, font) {
	const strip = panel.querySelector(".ov-f-strip");
	panel.classList.toggle("no-heading", heading == null);
	if (strip.dataset.font !== String(!!font)) drawCompass(strip, font);
	if (heading == null) {
		delete strip.dataset.deg;
		return;
	}
	const { deg, jump } = compassShift(heading, strip.dataset.deg == null ? null : Number(strip.dataset.deg));
	strip.dataset.deg = deg;
	strip.classList.toggle("jump", jump);
	strip.style.transform = `translateX(${(-deg * DEGREE).toFixed(1)}px)`;
}

/** The whole strip once; a new heading only moves it. 0 degrees sits at the strip's left edge. */
function drawCompass(strip, font) {
	strip.dataset.font = String(!!font);
	strip.textContent = "";
	for (const { deg, label } of compassMarks()) {
		const mark = document.createElement("div");
		mark.className = `ov-f-mark${label ? " major" : ""}`;
		mark.style.left = `${(deg * DEGREE).toFixed(1)}px`;
		if (label) {
			const name = document.createElement("div");
			name.className = "ov-f-name";
			drawText(name, label, font, UNIT_SIZE);
			mark.appendChild(name);
		}
		strip.appendChild(mark);
	}
}
