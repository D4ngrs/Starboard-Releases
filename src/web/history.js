// The History page: the saved play sessions, one of them in detail, or everything of a period together.
// The blueprints received are in blueprints.js.
// Read from GET /api/history/page and /api/history/session/<id>; the counting and drawing is in history-logic.js.
import { api, el, isPhone, onTelemetry, toast, withToken } from "./core.js";
import { money } from "./activity.js";
import { anyBlueprints, blueprintNodes, blueprintTools, exportBlueprints, loadBlueprints } from "./blueprints.js";
import { ask } from "./popup.js";
import { GROUPS, KINDS, MEASURES, PERIODS, balanceLine, barChart, clock, countsOf, csvOf, dayName, dayStart, detailOf, duration, eventsOf, lineChart, noteOf, ofGroup, periodStart, playTime, pointAt, reading, rowsOf, runsOf, shipsOf, withAssists, withBlueprints } from "./history-logic.js";

const ROWS = 200;  // drawn at once; more on request
const REFRESH_MS = 30000;
const ui = { mode: "sessions", period: "30", group: "all", measure: "balance", picked: null, open: false, rows: ROWS };  // open: a phone shows the session instead of the list
let view = null, body = null, parts = {}, data = null, shown = "", flights = new Map(), loading = 0, demo = false;
const now = () => Date.now() / 1000;

function icon(name, color = "var(--ink-muted)", size = 16) {
	const node = el("i", "sc-ic");
	node.style.cssText = `--u:url('${withToken(`/web/sc-icons/${name}.svg`)}');--c:${color};width:${size}px;height:${size}px`;
	return node;
}

function button(text, className, action) {
	const node = el("button", className, text);
	node.type = "button";
	node.addEventListener("click", action);
	return node;
}

function select(label, options, key) {
	const node = el("select");
	node.setAttribute("aria-label", label);
	for (const [value, text] of options) node.append(new Option(text, value));
	node.value = ui[key];
	node.addEventListener("change", () => { ui[key] = node.value; ui.rows = ROWS; if (key === "period") load(); else draw(); });
	return node;
}

function build() {
	const bar = el("div", "pagebar hist-tools");
	const modes = el("div", "segmented");
	modes.setAttribute("role", "group");
	modes.setAttribute("aria-label", "Show");
	parts.modes = [["sessions", "Sessions"], ["all", "Everything"], ["blueprints", "Blueprints"]].map(([mode, text]) => {
		const node = button(text, "", () => { ui.mode = mode; ui.rows = ROWS; ui.open = false; draw(); load(); });
		node.dataset.mode = mode;
		return node;
	});
	modes.append(...parts.modes);
	parts.save = button("Export", "", save);
	parts.save.title = "Save what is shown here as a table (CSV)";
	parts.events = [select("Period", PERIODS, "period"), select("Events", GROUPS, "group")];
	parts.prints = blueprintTools(draw);
	bar.append(el("h1", "page-title", "History"), modes, el("span", "spacer"), ...parts.events, ...parts.prints, parts.save);
	body = el("div", "hist-body");
	view.append(bar, body);
}

async function load() {
	if (ui.mode === "blueprints") return loadPrints();
	const mine = ++loading;
	try {
		const got = await api(`/api/history/page?since=${periodStart(ui.period, now())}`);
		if (mine !== loading) return;
		// Only when something is new: a list that is drawn again loses what the pointer is on.
		const news = JSON.stringify([got, dayStart(now())]);
		if (news === shown) return;
		shown = news;
		data = { ...got, events: withBlueprints(withAssists(got.events)) };
		flights.clear();
		draw();
	} catch (error) {
		if (mine === loading && !data) body.replaceChildren(el("p", "hist-empty", "The history can't be loaded right now."));
	}
}

async function loadPrints() {
	const mine = ++loading;
	try {
		const news = await loadBlueprints(() => { if (!view.hidden && ui.mode === "blueprints") loadPrints(); });
		if (news && mine === loading) draw();
	} catch (error) {
		if (mine === loading && !body.children.length) body.replaceChildren(el("p", "hist-empty", "The blueprints can't be loaded right now."));
	}
}

const picked = () => data.sessions.find(session => session.id === ui.picked) || null;
/** The events the page shows now: what Export saves. */
function shownEvents() {
	const session = ui.mode === "sessions" && picked();
	return ofGroup(session ? eventsOf(session, data.events) : data.events, ui.group);
}

function draw() {
	const listing = ui.mode === "blueprints";
	for (const node of parts.modes) node.setAttribute("aria-pressed", String(node.dataset.mode === ui.mode));
	for (const node of parts.events) node.hidden = listing;
	for (const node of parts.prints) node.hidden = !listing;
	if (listing) {
		view.classList.remove("open");
		parts.save.disabled = !anyBlueprints();
		const groups = body.querySelector(".hist-groups"), at = groups ? groups.scrollTop : 0;
		body.replaceChildren(...blueprintNodes());
		if (groups && body.querySelector(".hist-groups")) body.querySelector(".hist-groups").scrollTop = at;
		return;
	}
	if (!data) return body.replaceChildren();
	if (!picked()) ui.picked = data.sessions.length ? data.sessions[0].id : null;
	parts.save.disabled = !shownEvents().length;
	view.classList.toggle("open", ui.open);
	if (!data.sessions.length) return body.replaceChildren(empty());
	const list = body.querySelector(".hist-sessions"), at = list ? list.scrollTop : 0;
	body.replaceChildren(...(ui.mode === "sessions" ? [sessionList(), detail(picked())] : [everything()]));
	const next = body.querySelector(".hist-sessions");
	if (next) next.scrollTop = at;
	for (const box of body.querySelectorAll(".hist-chart")) box.draw();
}

function empty() {
	const { status } = data, box = el("div", "hist-empty");
	if (status.sessions) box.append(el("b", "", "No sessions in this period"), el("span", "", "Choose a longer period above."));
	else if (status.error) box.append(el("b", "", "The history isn't saved"), el("span", "", status.error));
	else if (!status.on) box.append(el("b", "", "Nothing saved yet"), el("span", "", "Saving is switched off. Switch on “Save play sessions” in Settings, History."));
	else box.append(el("b", "", "Nothing saved yet"), el("span", "", "Your play sessions appear here by themselves once you play with Starboard running. Demo, at the top, shows what it looks like."));
	return box;
}

const shipText = ships => ships.length > 2 ? `${ships.length} ships` : ships.join(", ");
function sessionList() {
	const box = el("div", "hist-sessions");
	for (const session of data.sessions) {
		const row = button("", "hist-session", () => { ui.picked = session.id; ui.open = true; ui.rows = ROWS; draw(); if (isPhone()) view.scrollIntoView(); });
		row.setAttribute("aria-pressed", String(session.id === ui.picked));
		const ships = shipText(shipsOf(eventsOf(session, data.events)));
		row.append(el("b", "", `${dayName(session.began, now())}, ${clock(session.began)}`), el("span", "", duration(session.ended - session.began) + (ships ? ` · ${ships}` : "")));
		box.append(row);
	}
	return box;
}

function counts(events, played) {
	const { kills, assists, lost, contracts, blueprints, jumps, money: net } = countsOf(events), box = el("div", "hist-counts");
	const cells = [...(played == null ? [] : [[duration(played), "Play time"]]), [kills, "Ship kills"], ...(assists ? [[assists, "Likely assists"]] : []), [lost, "Ships lost"], [contracts, "Contracts"], ...(blueprints ? [[blueprints, "Blueprints"]] : []), [jumps, "Jumps"], [money(net), "aUEC", net > 0]];
	for (const [value, name, good] of cells) {
		const cell = el("div");
		const number = el("b", good ? "good" : "", String(value));
		cell.append(number, el("span", "", name));
		box.append(cell);
	}
	return box;
}

/** A chart that knows its width: `make(width)` returns { svg, move(x) -> { x, y, text } or null }. */
function chart(title, make, choice = null) {
	const box = el("div", "hist-chart"), head = el("div", "hist-chart-head"), name = el("span", "", title), read = el("span", "hist-read"), plot = el("div", "hist-plot");
	head.append(choice || name, read);
	box.append(head, plot);
	let made = null;
	const show = found => {
		read.textContent = found ? found.text : "";
		const cursor = plot.querySelector(".hist-cursor");
		if (!cursor) return;
		cursor.toggleAttribute("hidden", !found);
		if (!found) return;
		cursor.querySelector("path").setAttribute("transform", `translate(${found.x} 0)`);
		const dot = cursor.querySelector("circle");
		dot.toggleAttribute("hidden", found.y == null);
		dot.setAttribute("transform", `translate(${found.x} ${found.y || 0})`);
	};
	box.draw = () => {
		if (!plot.clientWidth) return;
		made = make(plot.clientWidth);
		if (made) plot.innerHTML = made.svg;
		else plot.replaceChildren();
	};
	box.at = t => made && made.at && show(t == null ? null : made.at(t));
	plot.addEventListener("pointermove", event => made && made.move && show(made.move(event.clientX - plot.getBoundingClientRect().left, event)));
	plot.addEventListener("pointerleave", () => show(null));
	return box;
}

function lineOf(runs, from, to, kind, marks, width) {
	const made = lineChart({ width, height: 168, runs, from, to, kind, marks, now: now() });
	const day = to - from > 86400;
	const at = t => {
		if (t < from || t > to) return null;
		const point = pointAt(runs, t), time = (day ? `${dayName(t, now())}, ` : "") + clock(t);
		return { x: made.x(t), y: point ? made.y(point[1]) : null, text: point ? `${time} · ${reading(point[1], kind)}` : time };
	};
	return { svg: made.svg, at, move: x => at(made.timeAt(x)) };
}

const message = text => ({ svg: `<p class="hist-none">${text}</p>` });
function detail(session) {
	const events = eventsOf(session, data.events), box = el("div", "hist-detail"), head = el("div", "hist-head"), words = el("div");
	const ships = shipsOf(events);
	words.append(el("h2", "", `${dayName(session.began, now())}, ${clock(session.began)} to ${clock(session.ended)}`), el("span", "", [duration(session.ended - session.began), ...ships].join(" · ")));
	const back = button("‹ Sessions", "ghost hist-back", () => { ui.open = false; draw(); });
	head.append(back, words);
	if (!data.demo) head.append(button("Delete", "ghost danger", () => remove(session)));
	const choice = el("div", "segmented hist-measures");
	choice.setAttribute("role", "group");
	choice.setAttribute("aria-label", "Graph");
	const graph = chart("", width => {
		const kind = MEASURES.find(one => one.key === ui.measure), marks = ofGroup(events, ui.group).map(event => event[0]);
		if (kind.key === "balance") {
			const line = balanceLine(events, session.began, session.ended);
			return line.length ? lineOf([line], session.began, session.ended, kind, marks, width) : message("The balance didn't change in this session");
		}
		const flight = flights.get(session.id);
		if (!flight) {
			fetchFlight(session.id, graph);
			return message("Loading");
		}
		if (flight.error) return message(flight.error);
		const runs = runsOf(flight.samples, kind.at, flight.step);
		return runs.length ? lineOf(runs, session.began, session.ended, kind, marks, width) : message("No flight values saved for this session");
	}, choice);
	for (const kind of MEASURES) {
		const node = button(kind.label, "", () => {
			ui.measure = kind.key;
			for (const one of choice.children) one.setAttribute("aria-pressed", String(one === node));
			graph.draw();
		});
		node.setAttribute("aria-pressed", String(kind.key === ui.measure));
		choice.append(node);
	}
	box.append(head, counts(events), graph, eventList(ofGroup(events, ui.group), t => graph.at(t)));
	return box;
}

async function fetchFlight(id, graph) {
	try {
		flights.set(id, await api(`/api/history/session/${id}`));
	} catch (error) {
		flights.set(id, { error: error.message });
	}
	if (graph.isConnected) graph.draw();
}

function everything() {
	const box = el("div", "hist-detail"), { sessions, events } = data, played = sessions.reduce((sum, one) => sum + one.ended - one.began, 0);
	// A long period begins with the first session, not with months of nothing.
	const from = Number(ui.period) > 31 ? 0 : periodStart(ui.period, now()), { weekly, bars } = playTime(sessions, from, now()), charts = el("div", "hist-charts");
	const line = balanceLine(events, from || dayStart(sessions.at(-1).began), now());
	charts.append(chart(`Play time per ${weekly ? "week" : "day"}`, width => ({
		svg: barChart({ width, height: 168, bars, weekly, now: now() }),
		move: (x, event) => {
			const group = event.target.closest("[data-i]"), bar = group && bars[group.dataset.i];
			return bar ? { x, text: `${weekly ? "Week from " : ""}${dayName(bar.from, now())} · ${duration(bar.played)}` } : null;
		},
	})));
	if (line.length) charts.append(chart("Balance", width => lineOf([line], line[0][0], line.at(-1)[0], MEASURES[0], [], width)));
	box.append(counts(events, played), charts, eventList(ofGroup(events, ui.group), null));
	return box;
}

/** Newest first; with `point`, the event under the pointer is shown in the graph too. */
function eventList(events, point) {
	const box = el("div", "hist-events"), list = rowsOf(events, ui.group).toReversed();
	if (!list.length) box.append(el("p", "hist-none", ui.group === "all" ? "Nothing happened that Starboard notes" : "No such events here"));
	let day = null;
	for (const [t, kind, value, text, balance, more] of list.slice(0, ui.rows)) {
		const about = KINDS[kind], name = dayName(t, now());
		if (!point && name !== day) box.append(el("h3", "", day = name));
		const row = el("div", "hist-event"), said = el("span", "hist-said", text || about.name), end = el("span", "hist-end");
		row.classList.toggle("ship", Boolean(more));
		if (detailOf(kind, more)) said.append(el("small", "", detailOf(kind, more)));
		if (kind === "balance") {
			if (balance != null) end.append(el("small", "", Math.round(balance).toLocaleString()));
			end.append(el("b", value > 0 ? "good" : "", money(value)));
		} else if (text || about.note) {
			end.textContent = noteOf(kind, more);
			if (about.color) end.style.color = about.color;
		}
		row.append(el("time", "", clock(t)), icon(about.icon, about.color), said, end);
		if (point) {
			row.addEventListener("pointerenter", () => point(t));
			row.addEventListener("pointerleave", () => point(null));
		}
		box.append(row);
	}
	if (list.length > ui.rows) box.append(button(`Show more (${(list.length - ui.rows).toLocaleString()})`, "ghost", () => { ui.rows += ROWS; draw(); }));
	return box;
}

async function remove(session) {
	const sure = await ask("Delete this session?", `${dayName(session.began, now())}, ${clock(session.began)}, with everything saved from it. This can't be undone.`, "Delete", { danger: true });
	if (!sure) return;
	try {
		await api(`/api/history/session/${session.id}`, { method: "DELETE" });
		ui.open = false;
	} catch (error) {
		toast(error.message);
	}
	load();
}

function save() {
	if (ui.mode === "blueprints") return saveAs(exportBlueprints(), "blueprints", new Date());
	const session = ui.mode === "sessions" && picked(), day = new Date((session ? session.began : now()) * 1000);
	saveAs(csvOf(shownEvents()), session ? "session" : "history", day);
}

function saveAs(csv, what, day) {
	const link = el("a");
	link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
	link.download = `Starboard ${what} ${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}.csv`;
	link.click();
	setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

/** Returns what to do when the page is opened. */
export function initHistory() {
	view = document.getElementById("view_history");
	build();
	setInterval(() => { if (!view.hidden && !document.hidden) load(); }, REFRESH_MS);
	onTelemetry(message => {
		if (demo === Boolean(message.demo)) return;
		demo = Boolean(message.demo);
		if (!view.hidden) load();
	});
	let width = 0;
	new ResizeObserver(() => {
		if (!body.clientWidth || body.clientWidth === width) return;
		width = body.clientWidth;
		for (const box of body.querySelectorAll(".hist-chart")) box.draw();
	}).observe(body);
	return () => { ui.open = false; draw(); load(); };
}
