// The Help page: is the game connected, answers to problems, what each page is for, and the tour. Its texts are in help-logic.js.
import { api, el, onConnection, onTelemetry, toast } from "./core.js";
import { PAGES, connectionHelp, problems } from "./help-logic.js";
import { keyOf } from "./keys.js";
import { section } from "./settings.js";
import { openSetup } from "./setup.js";
import { touchControls } from "./touch-screen.js";

let showView = null, asked = 0, heard = null;
const $ = id => document.getElementById(id);
const shown = () => !$("view_help").hidden;

function button(label, className, action) {
	const node = el("button", className, label);
	node.type = "button";
	node.addEventListener("click", action);
	return node;
}

/** The button of an answer. The setup guide exists only in the app on the PC; elsewhere it leads to the passphrase in Settings. */
const labelOf = go => go.setup && !touchControls() ? "Open the connection settings" : go.label;

async function follow(go) {
	if (go.copy) {
		try {
			await navigator.clipboard.writeText(go.copy);
			return toast("Address copied", true);
		} catch (error) {
			return toast(go.copy);  // no clipboard access (plain http on another device)
		}
	}
	if (go.setup) {
		if (openSetup(true)) return;  // only the app has it; elsewhere the passphrase in Settings
		go = { view: "settings", card: "settings_game" };
	}
	showView(go.view);
	if (go.card) $(go.card).scrollIntoView({ block: "start" });
}

function drawConnection(note) {
	const box = $("help_connection");
	box.dataset.state = note.state;
	const text = el("div", "help-text");
	text.append(el("strong", "", note.title), ...note.text ? [el("p", "", note.text)] : []);
	const actions = el("div", "help-actions");
	if (note.setup) actions.append(button(labelOf({ setup: true, label: "Open the setup guide" }), "", () => follow({ setup: true })));
	if (note.state !== "good" && note.state !== "idle") actions.append(button("Check again", "ghost", check));
	box.replaceChildren(text, ...actions.children.length ? [actions] : []);
}

async function check() {
	const mine = ++asked;
	drawConnection(connectionHelp(null));
	let answer;
	try {
		answer = await api("/api/setup/connection");
	} catch (error) {
		answer = { state: "gone" };
	}
	if (mine === asked) drawConnection(connectionHelp(answer.state, answer.debug));
}

function problem({ title, text, go }) {
	const box = el("details", "help-problem"), body = el("div", "help-text");
	body.append(...text.map(part => el("p", "", part)));
	if (go) body.append(button(labelOf(go), "", () => follow(go)));
	box.append(el("summary", "", title), body);
	return box;
}

function page([view, text]) {
	const row = el("div", "help-page"), body = el("div", "help-text"), source = document.querySelector(`#view_switch [data-view="${view}"]`), name = source.textContent.trim();
	body.append(el("strong", "", name), el("p", "", text));
	const open = button("Open", "ghost", () => showView(view));
	open.setAttribute("aria-label", `Open ${name}`);
	row.append(source.querySelector("svg").cloneNode(true), body, open);
	return row;
}

/** Returns what to do when the view opens. */
export function initHelp(show) {
	showView = show;
	const head = el("div", "settings-head"), tour = button("Show the tour", "", () => document.dispatchEvent(new Event("starttour")));
	tour.id = "help_tour";
	head.append(el("h1", "page-title view-title", "Help"), tour);
	const grid = el("div", "settings-grid"), left = el("div", "settings-column"), right = el("div", "settings-column");
	const connection = el("div", "help-connection"), list = el("div", "help-problems");
	connection.id = "help_connection";
	left.append(section("Connection", connection), section("What's the problem?", list));
	right.append(section("What the pages are for", ...PAGES.map(page)));
	grid.append(left, right);
	$("view_help").append(head, grid);
	const again = state => { if (state !== heard) { heard = state; if (shown()) check(); } };  // the game started, or the passphrase changed
	onTelemetry(data => again(data.demo ? "demo" : data.game));
	onConnection(up => { if (!up) again("gone"); });
	return () => {
		list.replaceChildren(...problems({ toggle: keyOf("toggle"), camera: keyOf("camera") }).map(problem));  // with the keys as they are now
		check();
	};
}
