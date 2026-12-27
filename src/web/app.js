// Boot: views, the connection chip and the AFK strip. Each view lives in its own module.
import { api, connect, loadSettings, onConnection, onTelemetry, panel, toast } from "./core.js";
import { askToEdit, currentPage, initButtons, initEdited, setSurface } from "./buttons.js";
import { touchControls } from "./touch-screen.js";
import { THEMES, currentDesign, currentTheme, stepFrom } from "./look.js";
import { initEditor } from "./editor.js";
import { initOverlayTab } from "./overlay-tab.js";
import { initSettings } from "./settings.js";
import { initFirstLook } from "./first-look.js";
import { initHelp } from "./help.js";
import { initHistory } from "./history.js";
import { initMap } from "./map.js";
import { openSetup, returnView, startSetup } from "./setup.js";
import { startDueTour, startTour, tourSeen } from "./tour.js";
import { initLook } from "./look.js";
import { initHomeBackground } from "./home-bg.js";
import "./scan-entry.js";
import { withToken } from "./core.js";
import { makerLogo } from "./makers.js";

initLook();  // before anything draws: theme and sidebar

const VIEWS = ["home", "buttons", "info", "overlay", "map", "history", "settings", "help"];
// Buttons and Info share one section: the page panel, switched between button pages and info pages.
const SECTION = { home: "view_home", buttons: "view_buttons", info: "view_buttons", overlay: "view_overlay", map: "view_map", history: "view_history", settings: "view_settings", help: "view_help" };
const viewHandlers = {
	buttons: () => setSurface("buttons"),
	info: () => setSurface("info"),
};

let shownView = "home";
export function showView(name) {
	if (name === "hud") name = "overlay";  // the HUD tab became the Overlay tab (2026-12-21)
	if (!VIEWS.includes(name)) name = "home";
	for (const id of new Set(Object.values(SECTION))) document.getElementById(id).hidden = id !== SECTION[name];
	for (const button of document.querySelectorAll("#view_switch button")) {
		button.setAttribute("aria-pressed", String(button.dataset.view === name));
	}
	shownView = name;
	localStorage.setItem("sc_view", name);
	document.dispatchEvent(new CustomEvent("viewchange", { detail: name }));
	if (viewHandlers[name]) viewHandlers[name]();
}

function initViewSwitch() {
	for (const button of document.querySelectorAll("#view_switch button")) {
		button.addEventListener("click", () => showView(button.dataset.view));
	}
	document.getElementById("brand_home").addEventListener("click", () => showView("home"));
	document.getElementById("view_prev").addEventListener("click", () => showView(stepFrom(VIEWS, shownView, -1)));
	document.getElementById("view_next").addEventListener("click", () => showView(stepFrom(VIEWS, shownView, 1)));
}

// The demo (src/demo.py): offered while the game sends nothing, in every view; it stops by itself when the game comes.
let dataAt = 0;
const gameLive = () => Boolean(lastData) && lastData.game.startsWith("GAME_STATE_") && Date.now() - dataAt < 5000;
function updateDemoButton() {
	const button = document.getElementById("demo_button");
	const on = Boolean(lastData && lastData.demo);
	button.hidden = !socketUp || (!on && gameLive());
	button.textContent = on ? "Stop demo" : "Demo";
	button.classList.toggle("playing", on);
}
async function toggleDemo() {
	try {
		await api("/api/demo", { method: "POST", body: { on: !(lastData && lastData.demo) } });
	} catch (error) {
		toast(error.message);
	}
}

// Home: every view as a large card. Opening one from here points at the menu button, the way to the others.
const HOME_NOTES = {
	buttons: "Your button panels, one page per seat",
	info: "Live readouts of you and your ship",
	overlay: "The in-game overlay: tiles, places and look",
	map: "The star systems, and where you are in them",
	history: "Your play sessions: flights, contracts, kills and money",
	settings: "Game connection, theme and your other devices",
};
function initHome() {
	const box = document.getElementById("home_cards");
	document.getElementById("home_setup").addEventListener("click", () => {
		if (openSetup()) return;  // the app window; elsewhere the Setup card
		showView("settings");
		document.getElementById("settings_setup").scrollIntoView({ block: "start" });
	});
	document.addEventListener("viewchange", event => { if (event.detail === "home") { fillHomeLive(); fillHomeHistory(); } });
	for (const source of document.querySelectorAll("#view_switch button")) {
		const view = source.dataset.view;
		if (view === "home" || view === "help") continue;
		const card = document.createElement("button");
		card.type = "button";
		card.className = "home-card";
		card.dataset.home = view;
		card.append(source.querySelector("svg").cloneNode(true));
		const name = document.createElement("span");
		name.className = "home-name";
		name.textContent = source.textContent.trim();
		const note = document.createElement("span");
		note.className = "home-note";
		note.textContent = HOME_NOTES[view] || "";
		const live = document.createElement("span");
		live.className = "home-live";
		live.id = `home_live_${view}`;
		card.append(name, note, live);
		card.addEventListener("click", () => { showView(view); pointAtMenu(); });
		box.appendChild(card);
	}
}

// The Home wordmark's font: Orbitron (SIL Open Font License, src/web/fonts), loaded with the token like every web file.
async function loadWordmarkFont() {
	try {
		const face = new FontFace("Orbitron", `url(${withToken("/web/fonts/Orbitron.ttf")})`, { weight: "400 900" });
		document.fonts.add(await face.load());
		if (currentDesign() === "holo") document.dispatchEvent(new CustomEvent("designchange", { detail: "holo" }));  // its numbers use this font: measure again
	} catch (error) { /* the fallback font in app.css */ }
	drawBrackets();
}

/** BOARD's two brackets, fitted to its box. Each runs along one edge, both ends angled outward toward the text with
 *  only slightly softened bends. It tapers from a transparent hairline to a thick bright end (top: left, bottom: right),
 *  which is bevelled level with the line. Ruler ticks along the thin half are exactly as bright as the line there. */
function drawBrackets() {
	const board = document.querySelector(".t-board");
	if (!board || !board.offsetWidth) return;
	const w = board.offsetWidth + 8, h = board.offsetHeight, thin = 0.5, thick = 3.4, soft = 2.2;
	// A line through the given corners, each corner softened by a short curve, with points close together.
	const centreLine = (...corners) => {
		const out = [corners[0]];
		const along = (p, q, d) => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [p[0] + (q[0] - p[0]) * d / l, p[1] + (q[1] - p[1]) * d / l]; };
		const line = (p, q) => { const n = Math.max(2, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 2)); for (let i = 1; i <= n; i++) out.push([p[0] + (q[0] - p[0]) * i / n, p[1] + (q[1] - p[1]) * i / n]); };
		let from = corners[0];
		for (let i = 1; i < corners.length - 1; i++) {
			const c = corners[i], before = along(c, corners[i - 1], soft), after = along(c, corners[i + 1], soft);
			line(from, before);
			for (let k = 1; k <= 6; k++) { const t = k / 6, u = 1 - t; out.push([u * u * before[0] + 2 * u * t * c[0] + t * t * after[0], u * u * before[1] + 2 * u * t * c[1] + t * t * after[1]]); }
			from = after;
		}
		line(from, corners[corners.length - 1]);
		return out;
	};
	// The outline of a line whose width goes from `from` to `to`; the thick end is cut level (a bevel).
	const taper = (points, from, to) => {
		const lengths = [0];
		for (let i = 1; i < points.length; i++) lengths.push(lengths[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
		const total = lengths[lengths.length - 1], thickAt = from > to ? 0 : points.length - 1, left = [], right = [];
		points.forEach((p, i) => {
			const q = points[Math.min(i + 1, points.length - 1)], o = points[Math.max(i - 1, 0)];
			const dx = q[0] - o[0], dy = q[1] - o[1], len = Math.hypot(dx, dy) || 1, tx = dx / len, ty = dy / len;
			const half = (from + (to - from) * lengths[i] / total) / 2;
			let l = [p[0] - ty * half, p[1] + tx * half], r = [p[0] + ty * half, p[1] - tx * half];
			if (i === thickAt && Math.abs(ty) > 0.2) {  // slide both corners along the line onto the level through p
				l = [l[0] - tx * (l[1] - p[1]) / ty, p[1]];
				r = [r[0] - tx * (r[1] - p[1]) / ty, p[1]];
			}
			left.push(l);
			right.push(r);
		});
		return "M " + [...left, ...right.reverse()].map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`).join(" L ") + " Z";
	};
	const e = thick / 2 + 0.5, top = e, bottom = h - e, drop = 8, run = 5;
	const topLine = centreLine([e, top + drop], [e + run, top], [w - e - run, top], [w - e, top + drop]);
	const bottomLine = centreLine([e, bottom - drop], [e + run, bottom], [w - e - run, bottom], [w - e, bottom - drop]);
	// Each bracket and its ruler ticks are one solid shape; the fade is a mask over the whole shape, so a tick grows out
	// of the line with no seam and no doubled brightness where they meet. Ticks run along the thin half and grow from
	// 1.5 px at the faint end to 6 px where the line is bright. Only their left and right edges land on whole screen
	// pixels, so they stay crisp; their length is left smooth.
	board.querySelector(".brackets")?.remove();
	board.insertAdjacentHTML("beforeend", `<svg class="brackets" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"></svg>`);
	const svg = board.querySelector(".brackets"), box = svg.getBoundingClientRect(), dpr = devicePixelRatio || 1;
	const x0 = e - thick / 2, x1 = w - x0, span = x1 - x0, tick = Math.max(1, Math.round(dpr)) / dpr;
	const snapX = x => (Math.round((box.left + x) * dpr - tick * dpr / 2) + tick * dpr / 2) / dpr - box.left;
	const half = x => (thick + (thin - thick) * (x - x0) / span) / 2;  // half the top line's width at x (bottom mirrored)
	let topTicks = "", bottomTicks = "";
	for (let x = w * 0.42; x < w - e - run - 3; x += 7) {
		const shine = 1 - (x - x0) / span, length = 1.5 + 4.5 * shine, xt = snapX(x) - tick / 2, xb = snapX(w - x) - tick / 2;
		// From the line's middle (hidden inside the line) to its edge plus the tick's length.
		topTicks += `<rect x="${xt.toFixed(3)}" y="${top.toFixed(3)}" width="${tick.toFixed(3)}" height="${(half(x) + length).toFixed(3)}"/>`;
		bottomTicks += `<rect x="${xb.toFixed(3)}" y="${(bottom - half(x) - length).toFixed(3)}" width="${tick.toFixed(3)}" height="${(half(x) + length).toFixed(3)}"/>`;
	}
	svg.innerHTML = `<defs>
			<linearGradient id="br_top_fade" gradientUnits="userSpaceOnUse" x1="${x0}" x2="${x1}"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
			<linearGradient id="br_bottom_fade" gradientUnits="userSpaceOnUse" x1="${x0}" x2="${x1}"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#fff"/></linearGradient>
			<mask id="br_top_mask" maskUnits="userSpaceOnUse" x="-10" y="-10" width="${w + 20}" height="${h + 20}"><rect x="-10" y="-10" width="${w + 20}" height="${h + 20}" fill="url(#br_top_fade)"/></mask>
			<mask id="br_bottom_mask" maskUnits="userSpaceOnUse" x="-10" y="-10" width="${w + 20}" height="${h + 20}"><rect x="-10" y="-10" width="${w + 20}" height="${h + 20}" fill="url(#br_bottom_fade)"/></mask>
		</defs>
		<g class="bracket-line" fill="currentColor" mask="url(#br_top_mask)"><path d="${taper(topLine, thick, thin)}"/>${topTicks}</g>
		<g class="bracket-line" fill="currentColor" mask="url(#br_bottom_mask)"><path d="${taper(bottomLine, thin, thick)}"/>${bottomTicks}</g>`;
	measureWordmark();
}

/** Font measures for the wordmark: where the capitals sit in each word (for the slice), and each word's place in the
 *  title (so the light sweep is one band across both words). */
function measureWordmark() {
	const title = document.querySelector(".hero-title");
	if (!title || !title.offsetWidth) return;
	const ctx = document.createElement("canvas").getContext("2d"), left = title.getBoundingClientRect().left;
	for (const word of title.querySelectorAll(".t-word")) {
		const style = getComputedStyle(word);
		ctx.font = `${style.fontWeight} ${style.fontSize} Orbitron`;
		const m = ctx.measureText("STARBOD"), baseline = (word.offsetHeight - m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2 + m.fontBoundingBoxAscent;
		word.style.setProperty("--base", `${baseline.toFixed(2)}px`);
		word.style.setProperty("--cap", `${m.actualBoundingBoxAscent.toFixed(2)}px`);
		word.style.setProperty("--ox", `${(word.getBoundingClientRect().left - left).toFixed(1)}px`);
		word.style.setProperty("--tw", `${title.offsetWidth}px`);
		word.style.setProperty("--bw", `${Math.round(title.offsetWidth * 1.25)}px`);
	}
}
addEventListener("resize", () => requestAnimationFrame(drawBrackets));
document.addEventListener("viewchange", event => { if (event.detail === "home") requestAnimationFrame(drawBrackets); });

const HINT_KEY = "sb_dock_hint_seen";
let hintTimer = null;
function pointAtMenu() {
	const button = document.getElementById("nav_open");
	button.classList.remove("pulse");
	void button.offsetWidth;  // restart the pulse
	button.classList.add("pulse");
	// The words only the first few times; the pulse every time.
	const seen = Number(localStorage.getItem(HINT_KEY) || 0);
	if (seen >= 3 || document.documentElement.classList.contains("phone")) return;
	localStorage.setItem(HINT_KEY, String(seen + 1));
	const hint = document.getElementById("dock_hint");
	hint.hidden = false;
	clearTimeout(hintTimer);
	hintTimer = setTimeout(() => { hint.hidden = true; }, 4000);
}

// Status chip: only says something when something is wrong.
let socketUp = false;
let lastData = null;
function updateStatusChip() {
	const chip = document.getElementById("status_chip");
	let text = "";
	if (!socketUp) text = "Starboard not reachable";
	else if (lastData && lastData.game === "missing passphrase") text = "No telemetry passphrase";
	else if (lastData && lastData.game === "wrong passphrase") text = "Wrong passphrase";
	else if (lastData && lastData.frozen && lastData.game === "GAME_STATE_IN_GAME") text = "No updates from the game";
	else if (lastData && !lastData.game.startsWith("GAME_STATE_")) text = "Game not connected";
	chip.textContent = text;
	chip.hidden = !text;
	// The game light: green in game, amber with the reason otherwise, red when Starboard itself is gone.
	const demo = socketUp && lastData && lastData.demo;
	const inGame = !demo && socketUp && lastData && lastData.game === "GAME_STATE_IN_GAME" && !lastData.frozen;
	if (demo) return setLight("game", "idle", "Demo");
	setLight("game", !socketUp ? "bad" : inGame ? "good" : lastData ? "warn" : "idle", text || (inGame ? "In game" : "Game"));
}

function setLight(name, state, text) {
	const light = document.getElementById(`light_${name}`);
	light.dataset.state = state;
	document.getElementById(`light_${name}_text`).textContent = text;
	light.title = text;
	if (panel) return;  // no Home there
	const chip = document.getElementById(`home_${name}`);
	chip.dataset.state = state;
	chip.textContent = text;
	if (name === "overlay") document.getElementById("home_live_overlay").textContent = text;
	if (name === "game") fillHomeLive();
}

// Home: a live line on each card and the ship you sit in.
function fillHomeLive() {
	const ship = document.getElementById("home_ship");
	const name = lastData && lastData.vehicle && lastData.vehicle_name;
	ship.hidden = !name;
	ship.textContent = name || "";
	ship.dataset.state = name ? "good" : "idle";
	showMaker(name ? lastData.info.ship : null);
	const page = currentPage();
	document.getElementById("home_live_buttons").textContent = page ? `Showing ${page.label}` : "Follows where you sit";
	document.getElementById("home_live_info").textContent = lastData && lastData.demo ? "Showing the demo" : lastData && lastData.game === "GAME_STATE_IN_GAME" ? "Live from the game" : "Waiting for the game";
	const where = lastData && lastData.map;
	document.getElementById("home_live_map").textContent = where && where.name ? where.jump && where.jump.on ? "In quantum travel" : `${where.here ? "At" : "Last at"} ${where.name}` : "Position not known yet";
	const theme = THEMES.find(t => t.id === currentTheme());
	document.getElementById("home_live_settings").textContent = theme ? `Theme: ${theme.name}` : "";
}

async function fillHomeHistory() {
	try {
		const { sessions } = await api("/api/history");
		document.getElementById("home_live_history").textContent = sessions ? `${sessions} ${sessions === 1 ? "session" : "sessions"} saved` : "Nothing saved yet";
	} catch (error) { /* the status chip says it */ }
}

// The logo of your ship's maker, where this copy has the pictures (makers.js).
const makerFiles = new Map();  // name -> false once its picture turned out to be missing
function showMaker(ship) {
	const image = document.getElementById("home_maker");
	const logo = makerLogo(ship);
	if (!logo || makerFiles.get(logo) === false) {
		image.hidden = true;
		image.dataset.maker = "";
		return;
	}
	if (image.dataset.maker === logo) return;
	image.dataset.maker = logo;
	image.hidden = true;
	image.onload = () => { image.hidden = false; };
	image.onerror = () => { makerFiles.set(logo, false); image.hidden = true; };
	image.alt = ship.manufacturer || "";
	image.src = withToken(`/web/makers/${logo}.png`);
}

// The overlay light: asks the server whether the in-game overlay is running (read only).
async function pollOverlay() {
	if (!socketUp) return setLight("overlay", "idle", "Overlay");
	try {
		const control = await api("/api/hud/control");
		document.dispatchEvent(new CustomEvent("overlayrunning", { detail: Boolean(control.running) }));
		setLight("overlay", control.running ? "good" : "idle", control.running ? "Overlay running" : "Overlay off");
	} catch (error) {
		setLight("overlay", "idle", "Overlay");
	}
}

// AFK strip: shown on every view once the warning is active (Settings → AFK timer → web app).
async function pollAfk() {
	const strip = document.getElementById("afk_strip");
	try {
		const afk = await api("/api/afk");
		const show = afk.warning_active && !afk.in_menu && afk.show_in_web !== false;
		strip.hidden = !show;
		if (show) {
			const left = Math.max(0, Math.floor(afk.kicking_seconds_remaining));
			strip.textContent = `AFK kick in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
			strip.classList.toggle("urgent", left < 60);
		}
	} catch (error) {
		strip.hidden = true;  // the status chip already says the server is gone
	}
}

/** A part of the touchscreen window (touch-page.js): only its view, without the bars, the menu and the other sections. */
/** "Edit" on the touchscreen opens the page on the PC. While the game runs it takes two taps, as that leaves the game. */
function panelEdit() {
	const button = document.createElement("button"), label = document.createElement("span");
	let timer = null;
	const ask = on => {
		clearTimeout(timer);
		button.classList.toggle("sure", on);
		label.textContent = on ? "Leaves the game: tap again" : "Edit";
		if (on) timer = setTimeout(() => ask(false), 3000);
	};
	button.type = "button";
	button.id = "touch_edit";
	button.title = "Edit this page on your PC";
	button.append(label);
	ask(false);
	button.addEventListener("click", () => {
		if (gameLive() && !lastData.demo && !button.classList.contains("sure")) return ask(true);
		ask(false);
		askToEdit();
	});
	return button;
}

function bootPanel() {
	const bar = document.querySelector("#view_buttons .pagebar");
	const asked = new URLSearchParams(location.search);
	const name = document.createElement("span");
	name.className = "panel-name";
	name.textContent = panel === "info" ? "Info" : "Buttons";
	bar.prepend(name);
	if (asked.has("status")) bar.append(document.getElementById("afk_strip"), document.getElementById("light_game"));
	bar.append(document.getElementById("swipe_bar"));  // in the bar, so it takes no height
	if (asked.has("edit")) bar.append(panelEdit());
	loadWordmarkFont();
	initButtons();
	onConnection(up => { socketUp = up; updateStatusChip(); });
	onTelemetry(data => { lastData = data; dataAt = Date.now(); updateStatusChip(); });
	connect();
	document.getElementById("view_buttons").hidden = false;
	setSurface(panel).then(initEdited);
	pollAfk();
	setInterval(pollAfk, 1000);
}

async function boot() {  // the setup screen, if needed, comes before the first view
	await loadSettings();
	if (panel) return bootPanel();
	initViewSwitch();
	initFirstLook(tourSeen());
	initHome();
	initHomeBackground();
	loadWordmarkFont();
	initButtons();
	initEditor();
	initEdited();
	viewHandlers.overlay = initOverlayTab(onTelemetry);
	viewHandlers.map = initMap();
	document.addEventListener("openmap", () => showView("map"));
	document.addEventListener("edittouch", ({ detail }) => {
		if (touchControls()) touchControls().showApp();
		if (document.querySelector(".welcome, .tour-card")) return;
		showView(detail.surface);
		document.dispatchEvent(new CustomEvent("edittouchpage", { detail }));
	});
	viewHandlers.history = initHistory();
	viewHandlers.settings = initSettings();
	viewHandlers.help = initHelp(showView);
	document.getElementById("settings_help").addEventListener("click", () => showView("help"));
	onConnection(up => { socketUp = up; updateStatusChip(); updateDemoButton(); });
	onTelemetry(data => { lastData = data; dataAt = Date.now(); updateStatusChip(); updateDemoButton(); });
	setInterval(updateDemoButton, 1000);
	document.getElementById("demo_button").addEventListener("click", toggleDemo);
	connect();
	// A ?view= link opens its own view: info pages in Info, any other layout in Buttons.
	const asked = new URLSearchParams(location.search).get("view");
	// The app opens on Home; a ?view= link opens its own view.
	const back = returnView();
	document.addEventListener("starttour", event => startTour(showView, event.detail === "news"));
	document.addEventListener("setupfinished", event => startDueTour(showView, { setup: true, keepDemo: Boolean(event.detail && event.detail.keepDemo) }));
	await startSetup();
	showView(asked ? (asked.startsWith("info:") ? "info" : "buttons") : back || "home");
	// After an update with big changes: the short tour, once the first values say whether the game runs (then it waits for another start).
	if (!asked && !back) setTimeout(() => { if ((!gameLive() || lastData.demo) && !document.querySelector(".welcome, .popup")) startDueTour(showView); }, 2500);
	pollAfk();
	setInterval(pollAfk, 1000);
	pollOverlay();
	setInterval(pollOverlay, 2000);
}

boot();
