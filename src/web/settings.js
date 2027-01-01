// Settings view: one card per section; every control saves as soon as it changes.
import { api, el, onConnection, onTelemetry, settings, toast, updateDevice } from "./core.js";
import { keyRows } from "./keys.js";
import { DESIGNS, THEMES, applyDesign, applyTheme, currentDesign, currentTheme } from "./look.js";
import { openLookWindow } from "./look-window.js";
import { ask } from "./popup.js";
import { qrSvg } from "./qr.js";
import { openScanAreas } from "./scan-areas.js";
import { guideAgain } from "./touch-guide.js";
import { touchControls } from "./touch-screen.js";
import { fillFirewall, initSetup, refreshSetup, restartButton } from "./setup.js";

const $ = id => document.getElementById(id);
let socketUp = false;
let lastData = null;

/** A card with an id, for the tour (tour-logic.js). */
function named(id, card) {
	card.id = id;
	return card;
}

export function section(title, ...children) {
	const box = el("section", "card settings-card");
	box.appendChild(el("h2", "label", title));
	for (const child of children) box.appendChild(child);
	return box;
}

export function field(labelText, control, note) {
	const row = el("label", "setting");
	const text = el("span", "setting-text");
	text.appendChild(el("span", "setting-label", labelText));
	if (note) text.appendChild(el("span", "setting-note", note));
	row.appendChild(text);
	row.appendChild(control);
	return row;
}

export function toggle(key) {
	const input = el("input", "switch");
	input.type = "checkbox";
	input.role = "switch";
	input.dataset.key = key;
	input.addEventListener("change", () => save({ [key]: input.checked }));
	return input;
}

export function number(key, min, max) {
	const input = el("input", "number");
	input.type = "number";
	input.min = String(min);
	input.max = String(max);
	input.dataset.key = key;
	input.addEventListener("change", () => {
		const value = Number(input.value);
		if (!Number.isFinite(value) || value < min || value > max) {
			toast(`Enter a number from ${min} to ${max}`);
			input.value = String(settings[key]);
			return;
		}
		save({ [key]: Math.round(value) });
	});
	return input;
}

/** A slider with its value beside it; saves when let go (dragging only updates the shown value). */
export function slider(key, min, max, step, format) {
	const box = el("span", "setting-slider");
	const input = el("input", "slider");
	input.type = "range";
	input.min = String(min);
	input.max = String(max);
	input.step = String(step);
	input.dataset.key = key;
	const shown = el("span", "setting-value", "");
	shown.dataset.valueFor = key;
	shown.dataset.format = format;
	const show = () => { shown.textContent = formatValue(format, Number(input.value)); };
	input.addEventListener("input", show);
	input.addEventListener("change", () => save({ [key]: Number(input.value) }));
	box.append(input, shown);
	return box;
}

export function formatValue(format, value) {
	if (format === "percent") return Math.round(value * 100) + "%";
	if (format === "deg") return (value > 0 ? "+" : "") + value.toFixed(1) + "°";
	if (format === "px") return Math.round(value) + " px";
	if (format === "count") return String(Math.round(value));
	return value.toFixed(2) + "×";
}

export function choice(key, options) {
	const select = el("select", "setting-select");
	select.dataset.key = key;
	for (const [value, label] of options) select.add(new Option(label, value));
	select.addEventListener("change", () => save({ [key]: select.value }));
	return select;
}

export async function save(changes) {
	try {
		Object.assign(settings, await api("/api/settings", { method: "POST", body: changes }));
		updateDevice();
	} catch (error) {
		toast(error.message);
	}
	fill();
}

function connectionText() {
	if (!socketUp) return "Starboard not reachable";
	if (!lastData) return "Waiting…";
	if (lastData.game === "missing passphrase") return "No passphrase set";
	if (lastData.game === "wrong passphrase") return "Wrong passphrase: compare it with the one in the game";
	if (!lastData.game.startsWith("GAME_STATE_")) return "Not connected";
	if (lastData.demo) return "Demo playing, not connected";
	if (lastData.frozen) return "Connected · no updates from the game";
	return lastData.game === "GAME_STATE_IN_GAME" ? "Connected · in game" : "Connected";
}

function build() {
	const view = $("view_settings");
	view.textContent = "";
	const head = el("div", "settings-head");
	const help = el("button", "", "Help");  // on a phone, whose bar has no room for it (app.css); app.js opens it
	help.type = "button";
	help.id = "settings_help";
	head.append(el("h1", "page-title view-title", "Settings"), help);
	view.appendChild(head);
	// Two columns with room, one below the other without (app.css). Each card stays in its column.
	const grid = el("div", "settings-grid"), left = el("div", "settings-column"), right = el("div", "settings-column");
	grid.append(left, right);

	// 1. Game connection
	const status = el("p", "setting-status", "");
	status.id = "settings_connection";
	const passphrase = el("input");
	passphrase.type = "password";
	passphrase.id = "settings_passphrase";
	passphrase.autocomplete = "off";
	passphrase.placeholder = "Telemetry passphrase";
	passphrase.setAttribute("aria-label", "Telemetry passphrase");
	const show = el("button", "ghost", "Show");
	show.type = "button";
	show.id = "settings_passphrase_show";
	show.addEventListener("click", async () => {
		if (passphrase.type === "text") {
			passphrase.type = "password";
			show.textContent = "Show";
			return;
		}
		try {
			if (!passphrase.value) passphrase.value = (await api("/api/settings/passphrase")).passphrase;
			passphrase.type = "text";
			show.textContent = "Hide";
		} catch (error) {
			toast(error.message);
		}
	});
	const reconnect = el("button", "primary", "Save and reconnect");
	reconnect.type = "button";
	reconnect.id = "settings_reconnect";
	reconnect.addEventListener("click", async () => {
		try {
			if (!settings.passphrase_from_env) {
				const value = passphrase.value.trim();
				if (!value && !settings.passphrase_set) {
					toast("Enter the telemetry passphrase first");
					return;
				}
				if (value) await api("/api/settings", { method: "POST", body: { passphrase: value } });
			}
			await api("/api/telemetry/reconnect", { method: "POST" });
			Object.assign(settings, await api("/api/settings"));
			status.textContent = "Reconnecting…";
			refreshSetup();
		} catch (error) {
			toast(error.message);
		}
	});
	const passRow = el("div", "setting-inline");
	passRow.append(passphrase, show);
	const envNote = el("p", "setting-note", "Set by the SC_PASSPHRASE environment variable");
	envNote.id = "settings_env_note";
	const hint = el("p", "setting-note", "In the game: Options, last tab, at the very end; a click there copies it. Nothing there yet? Click “Regenerate” there once. Enter the new one here when it changes.");
	const theme = el("select", "theme-select");
	for (const t of THEMES) theme.add(new Option(t.name, t.id));
	theme.value = currentTheme();
	theme.addEventListener("change", () => applyTheme(theme.value));
	const design = el("select", "theme-select");
	for (const d of DESIGNS) design.add(new Option(d.name, d.id));
	design.value = currentDesign();
	design.addEventListener("change", () => applyDesign(design.value));
	document.addEventListener("lookchange", () => { theme.value = currentTheme(); design.value = currentDesign(); });
	const float = el("button", "", "Open as a window");
	float.type = "button";
	float.addEventListener("click", openLookWindow);
	const passField = el("div", "setting setting-block");
	passField.append(passRow, envNote, hint);
	const actions = el("div", "setting-actions");
	actions.append(reconnect);
	left.appendChild(named("settings_game", section("Game connection", status, passField, actions)));
	left.appendChild(named("settings_look", section("Look",
		field("Design", design, "Shapes, fonts and gauges, only on this device. The in-game overlay keeps its own look."),
		field("Colour theme", theme, "Only this device. The on, moving and alarm colours stay the same in every theme."),
		field("Look window", float, "Stays open over every view, so you can switch and compare"),
	)));

	// 2. AFK timer
	right.appendChild(section("AFK timer",
		field("Warn after (seconds)", number("afk_warning_seconds", 0, 900), "Idle time before the countdown shows. Only your keyboard and mouse count."),
		field("Show in web app", toggle("afk_show_in_web")),
	));

	left.appendChild(named("settings_keys", section("Keys", ...keyRows(field))));

	const areas = el("button", "", "Set areas");
	areas.type = "button";
	areas.id = "settings_scan_areas";
	areas.addEventListener("click", openScanAreas);
	left.appendChild(section("Screen reading (experimental)",
		field("Read scans and rocks", toggle("screen_reading"), "Reads a scan's number and the rock's results from the game's picture, for the tiles “Scan signature” and “Rock”. The picture isn't saved or sent."),
		field("Read the VTOL symbol", toggle("screen_reading_vtol"), "For ships whose telemetry leaves VTOL out. Switch VTOL on once in each of them."),
		field("Search areas", areas, "If something isn't found by itself, drag a frame where Starboard should look"),
	));

	const saved = el("p", "setting-status", "");
	saved.id = "settings_history_state";
	const wipe = el("button", "ghost danger", "Delete");
	wipe.type = "button";
	wipe.id = "settings_history_delete";
	wipe.addEventListener("click", async () => {
		if (!await ask("Delete your history?", "Everything saved from your play sessions is deleted. This can't be undone. Your blueprint list stays.", "Delete", { danger: true })) return;
		try {
			showHistory(await api("/api/history", { method: "DELETE" }));
		} catch (error) {
			toast(error.message);
		}
	});
	right.appendChild(named("settings_history", section("History", saved,
		field("Save play sessions", toggle("history"), "Flight values and events, for graphs and lists. They stay on this PC. Names of other players are only saved for destroyed ships."),
		field("Use at most (MB)", number("history_limit_mb", 50, 5000), "When it's full, the oldest flight values are deleted. Events stay."),
		field("Delete all saved sessions", wipe),
	)));

	// The in-game overlay's settings live in the Overlay tab (spec 2026-12-21-overlay-setup-tab-design.md, part 5).

	const touchState = el("p", "setting-status", "");
	touchState.id = "settings_touch_state";
	const touchScreen = el("select", "setting-select");
	touchScreen.id = "settings_touch_screen";
	touchScreen.dataset.key = "touch_screen";
	touchScreen.addEventListener("change", () => save({ touch_screen: touchScreen.value }));
	const previews = el("div", "setting-inline");
	for (const [shape, label] of [["wide", "Wide"], ["tall", "Upright"]]) {
		const button = el("button", "", label);
		button.type = "button";
		button.dataset.preview = shape;
		button.addEventListener("click", () => previewTouch(settings.touch_preview === shape ? "" : shape));
		previews.append(button);
	}
	const guide = el("button", "", "Show the guide again");
	guide.type = "button";
	guide.id = "settings_touch_guide";
	guide.addEventListener("click", async () => {
		guideAgain();
		const { open, preview } = await touchControls().state();
		toast(open ? "The guide is open on your touchscreen" : preview ? "The guide is open in the preview" : "The guide appears the next time you open this window", true);
	});
	const touchCard = named("settings_touch", section("Touchscreen window", touchState,
		field("Open on a touchscreen", toggle("touch_window"), "Fills a second screen, such as the Corsair Xeneon Edge. The game keeps your keyboard and mouse when you tap."),
		field("Show", choice("touch_show", [["both", "Buttons and info"], ["buttons", "Only buttons"], ["info", "Only info"]]), "Side by side and alone each keep their own layout. To change one: edit a page and pick Touchscreen."),
		field("Screen", touchScreen),
		field("Preview", previews, "Shows a Xeneon Edge in a window on this screen, with the demo while the game isn't running"),
		field("Guide", guide, "Explains the touchscreen window step by step, right on that screen"),
	));
	touchCard.hidden = !touchControls();  // only the app on this PC can open it
	right.appendChild(touchCard);
	if (!touchCard.hidden) touchControls().onState(fillTouch);

	const lanState = el("p", "setting-status", "");
	lanState.id = "settings_lan_state";
	const lanCode = el("div", "lan-code");
	lanCode.id = "settings_lan_code";
	lanCode.hidden = true;
	const lanLink = el("div", "setting-inline");
	lanLink.id = "settings_lan_link";
	const lanBox = el("div", "setting setting-block");
	const lanWall = el("div", "setting-inline");
	lanWall.id = "settings_lan_firewall";
	lanWall.hidden = true;
	lanBox.append(lanState, lanCode, lanLink, lanWall);
	right.appendChild(named("settings_lan", section("Tablet and phone",
		field("Access from tablet/phone", toggle("lan_enabled"), "Only devices in your home network can connect"),
		lanBox,
		field("Phone layout below (px)", number("phone_max_width", 360, 1200), "Screens narrower than this use the phone arrangement"),
	)));

	view.appendChild(grid);
	initSetup(left, right);
}

/** The touchscreen card: the connected screens to choose from, and why the window isn't there. */
function fillTouch(state) {
	const select = $("settings_touch_screen");
	if (!select || !state) return;
	settings.touch_preview = state.preview;  // while it is open the pages can be edited for it (editor.js)
	for (const button of document.querySelectorAll("#settings_touch [data-preview]")) button.setAttribute("aria-pressed", String(button.dataset.preview === state.preview));
	if (!state.preview && previewDemo) {
		previewDemo = false;
		if (lastData && lastData.demo) playDemo(false);
	}
	select.textContent = "";
	select.add(new Option("Xeneon Edge (found by itself)", "auto"));
	for (const { id, name, width, height } of state.screens) select.add(new Option(`${name}, ${width} × ${height}`, id));
	const chosen = settings.touch_screen || "auto";
	if (![...select.options].some(option => option.value === chosen)) select.add(new Option("Screen not connected", chosen));
	select.value = chosen;
	const missing = chosen === "auto" ? state.screens.length ? "No Xeneon Edge found. Pick a screen below." : "No second screen found" : "The chosen screen isn't connected";
	$("settings_touch_state").textContent = state.open ? "Open" : state.on && !state.size ? missing : state.edge ? "Off · Xeneon Edge found" : "Off";
}

let previewDemo = false;  // the demo was started for the preview, so it ends with it
const playDemo = on => api("/api/demo", { method: "POST", body: { on } }).catch(error => toast(error.message));

/** A Xeneon Edge in a window, for those without one. Nothing from the game: the demo plays in it. */
async function previewTouch(shape) {
	try {
		if (shape && lastData && !lastData.demo && !lastData.game.startsWith("GAME_STATE_")) {
			await playDemo(true);
			previewDemo = true;
		}
		fillTouch(await touchControls().preview(shape));
	} catch (error) {
		toast(error.message);
	}
}

async function applyTouch() {
	if (!touchControls()) return;
	try {
		fillTouch(await touchControls().apply());
	} catch (error) { /* an older app around this page */ }
}

/** The link as a QR code, on the PC only: a device that shows this page has the link already. */
function fillLanCode() {
	const box = $("settings_lan_code"), here = ["127.0.0.1", "localhost"].includes(location.hostname);
	const drawing = here && settings.lan_active && settings.lan_url && !settings.lan_url.includes("//127.") ? qrSvg(settings.lan_url) : "";
	box.hidden = !drawing;
	box.innerHTML = drawing;
	if (!drawing) return;
	const text = el("div", "lan-code-text");
	text.append(el("p", "setting-label", "Scan this code with the camera of your phone or tablet"),
		el("p", "setting-note", "The device has to be in the same home network as this PC. Only show the code to people who may use your Starboard."));
	box.append(text);
}

function fillLanLink() {
	const box = $("settings_lan_link");
	box.textContent = "";
	if (!settings.lan_active || !settings.lan_url) return;
	const url = el("input");
	url.readOnly = true;
	url.value = settings.lan_url;
	url.setAttribute("aria-label", "Link for other devices");
	const copy = el("button", "ghost", "Copy");
	copy.type = "button";
	copy.addEventListener("click", async () => {
		try {
			await navigator.clipboard.writeText(settings.lan_url);
			copy.textContent = "Copied";
			setTimeout(() => { copy.textContent = "Copy"; }, 1500);
		} catch (error) {
			url.select();  // no clipboard access (plain http on another device): select it for copying by hand
		}
	});
	const renew = el("button", "ghost danger", "New link");
	renew.type = "button";
	renew.addEventListener("click", async () => {
		if (!await ask("Make a new link?", "Devices using the old link stop working until you give them the new one.", "New link")) return;
		try {
			const { token } = await api("/api/settings/new-token", { method: "POST" });
			// This page's address still carries the old token: reload with the new one.
			const url = new URL(location.href);
			url.searchParams.set("token", token);
			location.replace(url.toString());
		} catch (error) {
			toast(error.message);
		}
	});
	box.append(url, copy, renew);
}

/** Show the current settings in every control: this view and the Overlay tab's Look card. */
export function fill() {
	for (const input of document.querySelectorAll("#view_settings [data-key], #view_overlay [data-key]")) {
		const value = settings[input.dataset.key];
		if (input.type === "checkbox") input.checked = Boolean(value);
		else if (document.activeElement !== input) input.value = value == null ? "" : String(value);
	}
	for (const shown of document.querySelectorAll("#view_settings [data-value-for], #view_overlay [data-value-for]")) {
		const value = settings[shown.dataset.valueFor];
		shown.textContent = value == null ? "" : formatValue(shown.dataset.format, Number(value));
	}
	document.dispatchEvent(new CustomEvent("settingsfilled"));
	if (!$("settings_passphrase")) return;
	const fromEnv = Boolean(settings.passphrase_from_env);
	$("settings_passphrase").disabled = fromEnv;
	$("settings_passphrase_show").disabled = fromEnv;
	$("settings_env_note").hidden = !fromEnv;
	if (!fromEnv && !$("settings_passphrase").value) {
		$("settings_passphrase").placeholder = settings.passphrase_set ? "Passphrase saved (Show to see it)" : "Telemetry passphrase";
	}
	let lan = settings.lan_active ? "On now" : "Off now";
	if (settings.lan_env) lan += " · turned on by SC_LAN_ENABLED";
	const waiting = !settings.lan_env && Boolean(settings.lan_enabled) !== Boolean(settings.lan_active);
	if (waiting) lan = settings.lan_enabled ? "Restart Starboard to turn it on" : "Stays on until Starboard restarts";
	const again = waiting && restartButton();
	$("settings_lan_state").replaceChildren(lan, ...(again ? [again] : []));
	fillLanCode();
	fillLanLink();
	fillFirewall();
	applyTouch();
	fillHistory();
	fillConnection();
}

/** What GET /api/history says, in words. */
function showHistory({ on, available, error, sessions, since, size_mb: size }) {
	const state = $("settings_history_state");
	if (!state) return;
	const count = `${sessions} ${sessions === 1 ? "session" : "sessions"}`;
	const kept = sessions ? `${count} since ${new Date(since * 1000).toLocaleDateString()} · ${size || "under 0.1"} MB` : "Nothing saved yet";
	state.textContent = error ? `Not saving: ${error}` : on ? kept : `Off · ${kept}`;
	$("settings_history_delete").disabled = !available || !sessions;
}

async function fillHistory() {
	try {
		showHistory(await api("/api/history"));
	} catch (error) { /* not reachable: the connection line says so */ }
}

function fillConnection() {
	const status = $("settings_connection");
	if (status) status.textContent = connectionText();
}

export function initSettings() {
	build();
	onConnection(up => { socketUp = up; fillConnection(); });
	let lastText = "";
	onTelemetry(data => {
		lastData = data;
		const text = connectionText();
		if (text !== lastText) {
			lastText = text;
			fillConnection();
		}
	});
	return async () => {
		try {
			Object.assign(settings, await api("/api/settings"));
		} catch (error) {
			toast(error.message);
		}
		fill();
		refreshSetup();
	};
}
