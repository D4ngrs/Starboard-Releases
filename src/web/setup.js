// Settings: the app itself (server and overlay state, restarts, quit; only in the app window) and the first-run setup
// (game files, passphrase, admin prompt, import). Home shows a "Finish setup" card while a step is open.
import { api, el, settings, toast, withToken } from "./core.js";
import { field, section } from "./settings.js";
import { asksForUpdate, changelog, choices, needsWelcome, noteLines, overlayText, processText, ready, setupSteps, unfinished, updateText, versionText } from "./setup-logic.js";

const app = window.starboard || null;  // the bridge of the app window (app/preload.js)
const LEGAL = "This is an unofficial Star Citizen app, not affiliated with the Cloud Imperium group of companies.";
// The guidelines' own short notice (2b), for Home.
const TRADEMARKS = "Star Citizen®, Roberts Space Industries® and Cloud Imperium® are registered trademarks of Cloud Imperium Rights LLC.";
// Asked for, by the Fankit agreement ("This site" there) the badge comes under (2g); in About.
const FANKIT_NOTICE = "Starboard is not endorsed by or affiliated with the Cloud Imperium or Roberts Space Industries group of companies. All game content and materials are copyright Cloud Imperium Rights LLC and Cloud Imperium Rights Ltd. Star Citizen®, Squadron 42®, Roberts Space Industries®, and Cloud Imperium® are registered trademarks of Cloud Imperium Rights LLC. All rights reserved.";
const RETURN_KEY = "sc_open";
const NOTE_KEY = "sc_import_note";  // what the import has to say, shown after the reload it causes
const FINISHED_KEY = "sc_setup_finished";  // localStorage: the setup screen was finished once
const UPDATE_LATER_KEY = "sc_update_later";  // localStorage: the version put off; the card on Home stays
const LATER_KEY = "sc_setup_later";  // sessionStorage: put off for this start
let status = null;       // /api/setup/status
let tasks = null;        // the app window's own steps
let processes = null;    // the supervisor's state
let update = null;       // app/updater.js; null where nothing updates
let overlayHeard = false;
let picked = "";         // the chosen Data.p4k, not saved until the extraction starts
let pollTimer = null;
const ui = {};

function button(text, className, action) {
	const b = el("button", className, text);
	b.type = "button";
	b.addEventListener("click", async () => {
		b.disabled = true;
		try {
			await action();
		} catch (error) {
			toast(error.message);
		}
		b.disabled = false;
		draw();
	});
	return b;
}

function restart(which) {
	// A new server reloads the page: come back here, not to Home.
	if (which !== "hud") sessionStorage.setItem(RETURN_KEY, "settings");
	return app.restart(which);
}

// Stop while it runs, Start while it doesn't. Without the server this page stays, but shows nothing new.
function startOrStop(which) {
	if (isOff(which)) {
		if (which === "server") sessionStorage.setItem(RETURN_KEY, "settings");
		return app.start(which);
	}
	return app.stop(which);
}

const isOff = which => Boolean(processes) && ["stopped", "crashed"].includes(processes[which].status);

/** The view to open after a restart from Settings (once), or null. */
export function returnView() {
	const view = sessionStorage.getItem(RETURN_KEY);
	sessionStorage.removeItem(RETURN_KEY);
	return view;
}

function processRow(which, label) {
	const row = el("div", "setting");
	const text = el("span", "setting-text");
	const line = el("span", "setting-note process-state");
	text.append(el("span", "setting-label", label), line);
	const box = el("span", "setup-controls");
	const control = { line, toggle: button("Stop", "ghost", () => startOrStop(which)), restart: button("Restart", "ghost", () => restart(which)) };
	box.append(control.restart, control.toggle);
	row.append(text, box);
	ui[which] = control;
	return row;
}

function versionRow() {
	const row = el("div", "setting");
	const text = el("span", "setting-text");
	text.append(el("span", "setting-label", "Version"), ui.updateNote = el("span", "setting-note"));
	const box = el("span", "setup-controls");
	box.append(ui.version = el("span", "app-version"), button("What's new", "ghost", showChangelog), ui.update = button("", "ghost", runUpdate));
	row.append(text, box);
	return row;
}

async function runUpdate() {
	if (update && update.status === "available") return update.error ? app.update.install() : askForUpdate();
	localStorage.removeItem(UPDATE_LATER_KEY);  // asked for by hand: the popup may come again
	return app.update.check();
}

/** A window over the page. `actions`: buttons; Esc closes it. */
function popup(className, title, children, actions) {
	const box = el("dialog", `popup ${className}`);
	const row = el("div", "popup-actions");
	row.append(...actions);
	box.setAttribute("aria-label", title);
	box.append(el("h2", "popup-title", title), ...children, row);
	box.addEventListener("close", () => box.remove());
	document.body.appendChild(box);
	box.showModal();
	return box;
}

function notesList(notes) {
	const list = el("ul", "popup-notes");
	list.append(...notes.map(note => el("li", "", note)));
	return list;
}

function askForUpdate() {
	if (document.querySelector("dialog.popup")) return;
	const later = button("Later", "ghost", () => box.close());
	const now = button("Update now", "primary", () => {
		box.close();
		return app.update.install();
	});
	const { version, missed } = update;
	const news = el("div", "popup-scroll");
	for (const entry of missed) {
		const notes = noteLines(entry.notes);
		if (notes.length) news.append(el("h3", "popup-label", missed.length > 1 ? `What's new in ${entry.version}` : "What's new"), notesList(notes));
	}
	const box = popup("popup-update", "New update available", [
		el("p", "popup-text", `Starboard ${version} is ready, you have ${tasks ? tasks.version : "an older version"}. Update now?`),
		news,
		el("p", "popup-note", "Windows asks for permission, then Starboard closes and opens again by itself. Your settings stay."),
	], [later, now]);
	box.addEventListener("close", () => localStorage.setItem(UPDATE_LATER_KEY, version));
	now.focus();
}

async function showChangelog() {
	const response = await fetch(withToken("/web/CHANGELOG.md"));
	if (!response.ok) throw new Error("Couldn't open the list");
	const list = el("div", "popup-scroll");
	list.tabIndex = 0;
	for (const { version, date, notes } of changelog(await response.text())) {
		const head = el("h3", "popup-label", version);
		head.append(el("span", "popup-date", date));
		list.append(head, notesList(notes));
	}
	const close = button("Close", "ghost", () => box.close());
	const tour = button("Show the new things", "ghost", () => {
		box.close();
		document.dispatchEvent(new CustomEvent("starttour", { detail: "news" }));
	});
	const box = popup("popup-changelog", "What's new", [list], [tour, close]);
}

function drawUpdate() {
	const { note, action } = updateText(update);
	const found = Boolean(update) && ["available", "downloading", "ready"].includes(update.status);
	ui.updateNote.textContent = note;
	ui.update.textContent = action;
	ui.update.hidden = !action;
	ui.update.className = found ? "primary" : "ghost";
	const card = document.getElementById("home_update");
	card.hidden = !found;
	card.disabled = !action;
	document.getElementById("home_update_name").textContent = action || "Updating";
	document.getElementById("home_update_note").textContent = note;
	const state = { later: localStorage.getItem(UPDATE_LATER_KEY), game: !processes || processes.game, welcome: Boolean(ui.welcome) || document.documentElement.classList.contains("touring") };
	if (asksForUpdate(update, state)) askForUpdate();
}

function appCard() {
	const login = el("input", "switch");
	login.type = "checkbox";
	login.role = "switch";
	login.addEventListener("change", async () => {
		try {
			tasks.loginStart = await app.tasks.setLoginStart(login.checked);
		} catch (error) {
			toast(error.message);
		}
		draw();
	});
	ui.login = login;
	const actions = el("div", "setting-actions");
	actions.append(
		button("Open logs", "ghost", () => app.openLogs()),
		button("Test first start", "ghost", () => app.firstStartTest(true)),
		button("Restart everything", "ghost", () => restart("all")),
		button("Quit Starboard", "ghost danger", () => app.quit()),
	);
	const card = section("Starboard",
		processRow("server", "Server"),
		processRow("hud", "In-game overlay"),
		ui.loginRow = field("Start with Windows", login),
		versionRow(),
		actions,
	);
	card.id = "settings_app";
	return card;
}

function stepRow(id, label, note, ...controls) {
	const row = el("div", "setting setup-step");
	row.dataset.step = id;
	const text = el("span", "setting-text");
	const noteLine = el("span", "setting-note", note);
	text.append(el("span", "setting-label", label), noteLine);
	const box = el("span", "setup-controls");
	box.append(...controls);
	row.append(el("span", "setup-mark"), text, box);
	ui[id] = { row, note: noteLine };
	return row;
}

// The setup screen's own passphrase field; in Settings the Game connection card has it.
function passphraseForm() {
	const form = ui.passForm = el("form", "setup-controls");
	const input = el("input");
	input.type = "password";
	input.autocomplete = "off";
	input.placeholder = "Telemetry passphrase";
	input.setAttribute("aria-label", "Telemetry passphrase");
	const saveButton = el("button", "primary", "Save");
	saveButton.type = "submit";
	form.append(input, saveButton);
	form.addEventListener("submit", async event => {
		event.preventDefault();
		const value = input.value.trim();
		if (!value) return toast("Enter the telemetry passphrase first");
		saveButton.disabled = true;
		try {
			await api("/api/settings", { method: "POST", body: { passphrase: value } });
			input.value = "";
			await api("/api/telemetry/reconnect", { method: "POST" });
		} catch (error) {
			toast(error.message);
		}
		saveButton.disabled = false;
		refreshSetup();
	});
	return form;
}

async function extract() {
	if (!picked) throw new Error("Choose the game folder first");
	status = await api("/api/setup/game", { method: "POST", body: { p4k: picked } });
	status = await api("/api/setup/extract", { method: "POST" });
	schedule();
}

async function browse() {
	const file = await app.pickFile({ title: "Choose the game's Data.p4k", name: "Data.p4k" });
	if (!file) return;
	status = await api("/api/setup/game", { method: "POST", body: { p4k: file } });
	picked = file;
}

function setupCard() {
	ui.install = el("select", "setting-select");
	ui.install.setAttribute("aria-label", "Game folder");
	ui.install.addEventListener("change", () => { picked = ui.install.value; });
	ui.extract = button("Extract", "primary", extract);
	const controls = [ui.install];
	if (app) controls.push(button("Browse…", "ghost", browse));
	controls.push(ui.extract);
	ui.bar = el("div", "meter setup-progress");
	ui.bar.appendChild(el("span"));

	const rows = [
		stepRow("assets", "Game icons and font", "", ...controls),
		ui.bar,
		stepRow("passphrase", "Telemetry passphrase", "", passphraseForm(), ui.enter = button("Enter", "ghost", () => {
			const input = document.getElementById("settings_passphrase");
			input.scrollIntoView({ block: "center" });
			input.focus();
		})),
	];
	if (app) {
		ui.register = button("Set up", "ghost", async () => {
			if (!await app.tasks.registerHud()) toast("Not set up: Windows wasn't given permission");
			tasks = await app.tasks.status();
		});
		rows.push(stepRow("hudTask", "Start without the admin prompt", "", ui.register));
		ui.import = stepRow("import", "Bring your old settings", "Copies buttons, overlay, connection and game icons from an old folder. The old folder stays as it is.",
			button("Choose folder…", "ghost", importOld));
		rows.push(ui.import);
	}
	const card = section("Setup", ...rows);
	card.id = "settings_setup";
	return card;
}

async function importOld() {
	const folder = await app.pickFolder({ title: "Choose the old folder" });
	if (!folder) return;
	if (!ui.welcome) sessionStorage.setItem(RETURN_KEY, "settings");
	const result = await app.importFrom(folder);  // restarts the server: the page reloads
	const note = result.error || (result.skipped.length ? "Layouts not copied: you already have some here" : "");
	if (note) sessionStorage.setItem(NOTE_KEY, note);
}

function mark(id, done, note) {
	ui[id].row.dataset.done = String(done);
	ui[id].note.textContent = note;
}

function drawSetup() {
	if (!status) return;
	const steps = setupSteps(status, tasks);
	const open = unfinished(steps);
	document.getElementById("settings_setup").dataset.open = String(open.length > 0);

	const { options, selected } = choices(status);
	if (!options.some(option => option.value === picked)) picked = selected;
	const shown = [...ui.install.options].map(option => option.value).join("\n");
	if (shown !== options.map(option => option.value).join("\n")) {
		ui.install.textContent = "";
		for (const option of options) ui.install.add(new Option(option.label, option.value));
	}
	ui.install.value = picked;
	ui.install.hidden = !options.length;

	const busy = status.assets === "extracting", ok = status.assets === "ok";
	ui.extract.textContent = busy ? "Extracting…" : ok ? "Extract again" : "Extract";
	ui.extract.className = ok ? "ghost" : "primary";
	ui.extract.disabled = busy || !picked;
	ui.install.disabled = busy;
	ui.bar.hidden = !busy;
	const [count, total] = status.progress || [0, 1];
	ui.bar.firstChild.style.width = `${Math.round(100 * count / (total || 1))}%`;
	let note = ok ? "Copied from your game. Extract again after a game patch." : "Copied from your own game files: about a hundred small pictures and the star map.";
	if (!options.length) note = app ? "Game not found: choose its Data.p4k with Browse." : "Game not found: choose its folder in the Starboard window on your PC.";
	if (ok && status.missing.length) note = `${status.missing.length} files weren't in this game version. The rest is ready.`;
	if (status.error) note = `Didn't work: ${status.error}`;
	mark("assets", ok, note);

	mark("passphrase", status.passphrase_set, status.passphrase_set ? "Saved" : "The game shows it in its telemetry settings.");
	if (app && tasks) {
		mark("hudTask", tasks.hudTask, tasks.hudTask ? "The overlay starts without asking." : "The overlay needs admin rights to read the game's keys. Windows asks once, then never again.");
		ui.register.hidden = Boolean(tasks.hudTask);
		ui.import.hidden = !tasks.canImport;
	}
	const welcome = Boolean(ui.welcome);
	ui.enter.hidden = welcome;
	ui.passForm.hidden = !welcome || status.passphrase_set;
	if (welcome) ui.finish.disabled = !ready(steps);
	drawHome(open);
}

function drawHome(open) {
	const card = document.getElementById("home_setup");
	card.hidden = !open.length;
	document.getElementById("home_setup_steps").textContent = open.map(step => step.label).join(" · ");
}

function draw() {
	if (app && processes) {
		const now = Date.now();
		for (const which of ["server", "hud"]) {
			const { text, state } = which === "hud" ? overlayText(processes, now, overlayHeard) : processText(processes.server, now);
			const { line, toggle, restart: again } = ui[which];
			line.textContent = text;
			line.dataset.state = state;
			toggle.textContent = isOff(which) ? "Start" : "Stop";
			again.hidden = isOff(which);
		}
		ui.hud.toggle.disabled = processes.server.status !== "running";  // the overlay needs the server
	}
	if (app && tasks) {
		ui.login.checked = Boolean(tasks.loginStart);
		ui.loginRow.hidden = !tasks.packaged;  // Windows starts the installed app, never the development copy
		const version = versionText(tasks);
		ui.version.textContent = version;
		document.getElementById("home_version").textContent = `v${version}`;
	}
	if (app) drawUpdate();
	drawSetup();
}

/** The setup screen: over everything below the title bar, with the Setup card of Settings in it. */
function openWelcome() {
	const card = document.getElementById("settings_setup");
	const home = card.parentElement;
	const shell = document.querySelector(".shell");
	const box = el("section", "welcome");
	box.setAttribute("aria-label", "Setup");
	const inner = el("div", "welcome-inner");
	const icon = document.querySelector(".hero-icon").cloneNode();
	const close = () => {
		home.prepend(card);
		box.remove();
		ui.welcome = null;
		shell.inert = false;
		document.documentElement.classList.remove("welcoming");
	};
	const later = button("Later", "ghost", () => {
		sessionStorage.setItem(LATER_KEY, "1");
		close();
	});
	ui.finish = button("Open Starboard", "primary", () => {
		localStorage.setItem(FINISHED_KEY, "1");
		close();
		document.dispatchEvent(new Event("setupfinished"));  // the tour, the first time (app.js)
		return app.startHud();
	});
	const actions = el("div", "welcome-actions");
	actions.append(later, ui.finish);
	inner.append(icon, el("h1", "welcome-title", "Welcome to Starboard"), el("p", "welcome-note", "A few steps and you're ready to fly."), card, actions, el("p", "legal", LEGAL));
	box.appendChild(inner);
	document.body.appendChild(box);
	shell.inert = true;
	document.documentElement.classList.add("welcoming");
	ui.welcome = box;
	draw();
}

// The first-start test's bar: always says that this isn't the user's own Starboard, and leads back to it.
function testBar() {
	const bar = el("div", "test-bar");
	bar.append(el("span", "", "First start test. Your own settings aren't used."), button("End test", "ghost", () => app.firstStartTest(false)));
	document.body.appendChild(bar);
}

/** At the start, before any view shows (app window only): the setup screen while something is open, else the overlay
 *  that waited for it. */
export async function startSetup() {
	if (!app) return;
	await refreshSetup();
	if (tasks && tasks.firstStart) testBar();
	const steps = setupSteps(status, tasks);
	const later = sessionStorage.getItem(LATER_KEY) !== null;
	if (needsWelcome(steps, { finished: localStorage.getItem(FINISHED_KEY) !== null, later })) openWelcome();
	else if (!later) app.startHud();
}

function schedule() {
	clearTimeout(pollTimer);
	if (status && status.assets === "extracting") pollTimer = setTimeout(refreshSetup, 700);
}

export async function refreshSetup() {
	try {
		status = await api("/api/setup/status");
		if (app) tasks = await app.tasks.status();
	} catch (error) {
		// not reachable: the title bar says so; the last known state stays
	}
	draw();
	schedule();
}

/** RSI's badge for fan projects, unchanged. */
function communityBadge() {
	const badge = el("img", "legal-badge");
	badge.src = withToken("/web/made-by-the-community.png");
	badge.alt = "Star Citizen: Made by the Community";
	return badge;
}

/** The badge with the notices that belong to it. */
function legalNotice() {
	const box = el("div", "legal-notice");
	const text = el("div", "");
	text.append(el("p", "", LEGAL), el("p", "", FANKIT_NOTICE));
	box.append(communityBadge(), text);
	return box;
}

function aboutCard() {
	const link = el("a", "", "robertsspaceindustries.com");
	link.href = "https://robertsspaceindustries.com/";
	link.target = "_blank";
	link.rel = "noopener noreferrer";
	const card = section("About",
		legalNotice(),
		el("p", "legal", "No copyrighted game assets are distributed with Starboard, only the official Made by the Community badge; icons and fonts are loaded locally from your existing Star Citizen installation."),
		el("p", "legal", "Starboard is an independent project, neither endorsed nor supported by Roberts Space Industries or Cloud Imperium Games."),
		link,
	);
	card.id = "settings_about";
	return card;
}

/** In the app on this PC: whether Windows lets other devices in, and a button that asks Windows to. */
export async function fillFirewall() {
	const box = document.getElementById("settings_lan_firewall"), network = app && app.network;
	box.hidden = !network || !settings.lan_active;
	if (box.hidden) return;
	const allowed = await network.allowed();
	box.textContent = "";
	box.append(el("span", "setting-note", allowed
		? "Windows Firewall lets devices in your home network in. Still no connection? A VPN on this PC may block them: allow local network access in its settings."
		: "Windows Firewall may keep other devices out."));
	if (allowed) return;
	const allow = el("button", "", "Allow in Windows Firewall");
	allow.type = "button";
	allow.title = "Windows asks for permission once. Only devices in your own network can connect, and only with the link.";
	allow.addEventListener("click", async () => {
		allow.disabled = true;
		if (!(await network.allow())) toast("Windows Firewall wasn't changed");
		fillFirewall();
	});
	box.append(allow);
}

/** Builds the cards into the Settings page's two columns. */
export function initSetup(left, right) {
	if (app) right.prepend(appCard());
	left.prepend(setupCard());
	right.append(aboutCard());
	const legal = document.getElementById("home_legal"), lines = el("span", "");
	lines.append(LEGAL, el("br", ""), TRADEMARKS);
	legal.append(communityBadge(), lines);
	legal.addEventListener("click", () => {
		document.querySelector("[data-view=settings]").click();
		document.getElementById("settings_about").scrollIntoView({ block: "center" });
	});
	document.addEventListener("overlayrunning", event => { overlayHeard = event.detail; draw(); });
	if (app) {
		app.onState(state => { processes = state; draw(); });
		document.getElementById("home_update").addEventListener("click", () => { if (update && update.status === "available") runUpdate(); });
		app.update.onState(state => { update = state; draw(); });
		app.update.state().then(state => { update = state; draw(); }).catch(() => {});
		app.state().then(state => { processes = state; draw(); }).catch(() => {});
	}
	const note = sessionStorage.getItem(NOTE_KEY);
	sessionStorage.removeItem(NOTE_KEY);
	if (note) toast(note);
	refreshSetup();
}
