// History, Blueprints: every blueprint received, by group. From GET /api/blueprints; the logic is in blueprint-logic.js.
import { api, el, toast, withToken } from "./core.js";
import { afterWipes, blueprintCsv, detailsOf, facetsOf, groupsOf, inGroup, matching, pathOf, searched, sorted } from "./blueprint-logic.js";
import { clock, dayName } from "./history-logic.js";
import { popup } from "./popup.js";

const ROWS = 200;
const ORDERS = [["new", "Newest first"], ["name", "By name"], ["type", "By type"], ["source", "By source"]];
const BEFORE = "Before a wipe";
const state = { search: "", before: false, path: [], chosen: {}, order: "new", reverse: false, rows: ROWS };
let data = null, redraw = () => {}, parts = {};

function button(text, className, action) {
	const node = el("button", className, text);
	node.type = "button";
	node.addEventListener("click", action);
	return node;
}
/** Change what is shown, and draw it from the top. */
function change(changes) {
	Object.assign(state, { rows: ROWS }, changes);
	redraw();
}
/** path: a group, or BEFORE for those a wipe took. */
const choose = path => change({ path: path === BEFORE ? [] : path, before: path === BEFORE, chosen: {} });
const chosenGroup = () => state.before ? BEFORE : state.path;

/** The controls for the page's bar. changed: called whenever the list must be drawn anew. */
export function blueprintTools(changed) {
	redraw = changed;
	const search = el("input", "hist-search");
	search.type = "search";
	search.placeholder = "Search blueprints";
	search.setAttribute("aria-label", "Search blueprints");
	search.addEventListener("input", () => change({ search: search.value }));
	// A phone has no room for the groups and the headings: two lists to choose from instead.
	const group = el("select", "hist-small"), order = el("select", "hist-small");
	group.setAttribute("aria-label", "Group");
	group.addEventListener("change", () => choose(JSON.parse(group.value)));
	order.setAttribute("aria-label", "Order");
	order.append(...ORDERS.map(([value, text]) => new Option(text, value)));
	order.addEventListener("change", () => change({ order: order.value, reverse: false }));
	parts = { group, order };
	return [search, group, order];
}

/** Returns whether there is anything new to draw. again: called when the older logs may have been read. */
export async function loadBlueprints(again) {
	const got = await api("/api/blueprints");
	if (got.reading) setTimeout(again, 2000);
	if (JSON.stringify(got) === JSON.stringify(data)) return false;
	data = got;
	if (!split().before.length) state.before = false;
	return true;
}

const split = () => afterWipes(data.blueprints, data.wipes);
const listed = () => split()[state.before ? "before" : "now"];
const found = () => sorted(matching(inGroup(searched(listed(), state.search), state.path), state.chosen), state.order, state.reverse);
export const anyBlueprints = () => Boolean(data && found().length);
export const exportBlueprints = () => blueprintCsv(found());

/** What the page shows. */
export function blueprintNodes() {
	if (!data) return [];
	if (!data.blueprints.length) {
		const none = el("div", "hist-empty");
		none.append(el("b", "", data.reading ? "Reading the game's logs" : "No blueprints yet"), el("span", "", data.reading ? "This takes a moment the first time." : "When a contract gives you a blueprint, it appears here. Starboard also looks through the logs of your earlier play sessions."));
		return [none];
	}
	const { now, before } = split(), hits = searched(now, state.search), gone = searched(before, state.search);
	parts.group.replaceChildren(new Option(`All (${hits.length})`, "[]"), ...groupsOf(hits).map(({ path, name, count, depth }) => new Option(`${"\u2003".repeat(depth + 1)}${name} (${count})`, JSON.stringify(path))),
		...(before.length ? [new Option(`${BEFORE} (${gone.length})`, JSON.stringify(BEFORE))] : []));
	parts.group.value = JSON.stringify(chosenGroup());
	parts.order.value = state.order;
	return [groupList(hits, before.length ? gone : null), list(state.before ? gone : hits)];
}

/** gone: those a wipe took, null if there are none. */
function groupList(hits, gone) {
	const box = el("div", "hist-groups");
	box.setAttribute("role", "group");
	box.setAttribute("aria-label", "Groups");
	for (const { path, name, count, depth } of [{ path: [], name: "All blueprints", count: hits.length, depth: 0 }, ...groupsOf(hits, state.path), ...(gone ? [{ path: BEFORE, name: BEFORE, count: gone.length, depth: 0 }] : [])]) {
		const row = button("", "hist-group", () => {
			choose(path);
			document.querySelector(".hist-group[aria-pressed=true]")?.focus();
		});
		row.style.setProperty("--depth", depth);
		row.setAttribute("aria-pressed", String(JSON.stringify(path) === JSON.stringify(chosenGroup())));
		row.classList.toggle("before", path === BEFORE);
		row.append(el("span", "", name), el("small", "", String(count)));
		box.append(row);
	}
	return box;
}

/** One line of filters, only those that tell the items of this group apart. */
function facets(own) {
	const box = el("div", "hist-facets");
	for (const { key, label, values } of facetsOf(own, state.path)) {
		const group = el("div");
		group.setAttribute("role", "group");
		group.setAttribute("aria-label", label);
		group.append(el("span", "", label), ...values.map(value => {
			const on = state.chosen[key] === value, node = button(value, "ghost", () => change({ chosen: { ...state.chosen, [key]: on ? null : value } }));
			node.setAttribute("aria-pressed", String(on));
			return node;
		}));
		box.append(group);
	}
	return box;
}

/** The headings; a click sorts by one, another click turns the order around. */
function headings() {
	const head = el("div", "hist-event print hist-heads");
	head.append(el("span"), ...[["name", "Blueprint"], ["type", "Type"], ["source", "Source"], ["new", "Date"]].map(([order, text]) => {
		const node = button(text, "ghost", () => {
			change({ order, reverse: state.order === order && !state.reverse });
			document.querySelector(`.hist-heads [data-order=${order}]`)?.focus();
		});
		node.dataset.order = order;
		if (state.order === order) {
			const up = (order === "new") === state.reverse;  // the newest first is downwards, like Z to A
			node.dataset.sorted = up ? "up" : "down";
			node.setAttribute("aria-label", `${text}, sorted ${order === "new" ? up ? "oldest first" : "newest first" : up ? "A to Z" : "Z to A"}`);
		}
		return node;
	}));
	return head;
}

function row({ name, t, contract, ...item }) {
	const node = el("div", "hist-event print"), said = el("span", "hist-said", name), what = el("span", "hist-what", item.type || ""), icon = el("i", "sc-ic");
	const end = el("span", "hist-end", dayName(t, Date.now() / 1000)), details = detailsOf(item);
	icon.style.cssText = `--u:url('${withToken("/web/sc-icons/crafting.svg")}');--c:var(--ink-muted);width:16px;height:16px`;
	if (details) what.append(el("small", "", details));
	what.title = pathOf(item).join(", ");
	end.title = clock(t);
	node.append(icon, said, what, el("span", "hist-from", contract || ""), end);
	return node;
}

/** Send a change, then show what is true now. */
async function send(path, options) {
	try {
		await api(path, options);
		await loadBlueprints(() => {});
	} catch (error) {
		toast(error.message);
	}
	redraw();
}

/** Asks for the day of a wipe. It is about all blueprints, whatever the group, the search and the filters show. */
function askWipe() {
	const text = el("p", "popup-text", "Use this if a wipe also took your blueprints. Some wipes only reset things like money, ships or reputation; then there is nothing to do here.");
	const label = el("label", "wipe-day", "Day of the wipe"), day = el("input"), count = el("p", "popup-text wipe-count"), now = new Date();
	day.type = "date";
	day.value = day.max = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(part => String(part).padStart(2, "0")).join("-");
	label.append(day);
	count.setAttribute("aria-live", "polite");
	const at = () => day.value && day.value <= day.max ? new Date(`${day.value}T00:00`).getTime() / 1000 : null;
	const cancel = button("Cancel", "ghost", () => box.close()), go = button("Move them", "primary", () => {
		const since = at();
		box.close();
		Object.assign(state, { path: [], chosen: {} });  // the open group may be empty now
		send("/api/blueprints/wipes", { method: "POST", body: { at: since } });
	});
	const tell = () => {
		const since = at(), moved = since ? split().before.length : 0, more = since ? afterWipes(data.blueprints, [...data.wipes, { at: since }]).before.length - moved : 0;
		count.textContent = !since ? "Choose a day up to today." : !more ? "You received no blueprints before that day." : `${more.toLocaleString()} ${more === 1 ? "blueprint" : "blueprints"} from before that day will move to the group "${BEFORE}".`;
		go.disabled = !more;
	};
	day.addEventListener("input", tell);
	tell();
	const box = popup("popup-ask", "Blueprints were wiped", [text, label, count, el("p", "popup-note", "Nothing is deleted, and you can undo this at any time.")], [cancel, go]);
	day.focus();
}

/** The wipes the player told of, each with its way back. */
function wipeList() {
	const box = el("div", "hist-wipes");
	for (const { id, at } of data.wipes) {
		const row = el("div");
		row.append(el("span", "", `Wiped on ${new Date(at * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}`),
			button("Undo", "ghost", () => send(`/api/blueprints/wipes/${id}`, { method: "DELETE" })));
		box.append(row);
	}
	return box;
}

function list(hits) {
	const box = el("div", "hist-prints"), own = inGroup(hits, state.path), shown = found(), rows = el("div", "hist-events"), filters = facets(own);
	if (state.before) box.append(wipeList());
	if (filters.children.length) box.append(filters);
	if (shown.length) rows.append(headings(), ...shown.slice(0, state.rows).map(row));
	else rows.append(el("p", "hist-none", state.search ? "No blueprint matches" : "No blueprints since the wipe"));
	if (shown.length > state.rows) rows.append(button(`Show more (${(shown.length - state.rows).toLocaleString()})`, "ghost", () => change({ rows: state.rows + ROWS })));
	box.append(rows, el("p", "hist-about", "This list comes from the game's logs on this PC. If a log was deleted before Starboard could read it, its blueprints are missing here."));
	if (!state.before && data.wipes && !data.demo) box.append(button("Blueprints were wiped", "hist-wipe", askWipe));
	return box;
}
