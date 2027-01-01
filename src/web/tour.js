// The tour. It starts with things to do yourself, on a copy of the user's pages (practice.js): each step waits until you did it, or skip it.
// Then, for those who want it, a short walk through the real app. Each step opens its view, lights up the controls it is about and says
// what they do. The demo plays meanwhile, so nothing is empty. Shown once after the setup, and again from Help.
// After an update with big changes a short one opens with only those (NEWS in tour-logic.js).
import { api, el, isPhone, settings, telemetry } from "./core.js";
import { B, liveTile, setPractice } from "./buttons.js";
import { explained } from "./first-look.js";
import { keyFrom, keyOf } from "./keys.js";
import { isPractice, practicePresses, stepDone } from "./practice.js";
import { NEWS, newsSteps, placeCard, practiceSteps, tourDue, tourSteps, union } from "./tour-logic.js";

const SEEN_KEY = "sb_tour_seen";  // the NEWS of the last tour
const EDGE = 8;  // px of light around the controls
let tour = null;  // the running tour

const visible = node => node && node.getClientRects().length > 0 && getComputedStyle(node).visibility !== "hidden";  // the closed menu
const lit = step => tour.done && step.result || step.targets;
const targets = step => lit(step).flatMap(selector => [...document.querySelectorAll(selector)]).filter(visible).slice(step.last && !tour.done ? -1 : 0);

/** The lit area: the step's controls together, cut to the window. null: nothing of it is on the screen. */
function litArea(step) {
	const top = document.querySelector(".topbar").getBoundingClientRect().bottom;
	const inBar = lit(step).some(selector => document.querySelector(".topbar").contains(document.querySelector(selector)));
	return union(targets(step).map(node => node.getBoundingClientRect()), { left: 4, top: inBar ? 0 : top, right: innerWidth - 4, bottom: innerHeight - 4 }, EDGE);
}

function draw() {
	const { shade, light, card, step } = tour;
	const first = targets(step)[0];
	if (first && first !== tour.shown) {  // into view once it is there: edit mode opens a moment later
		tour.shown = first;
		if (document.querySelector("main").contains(first)) first.scrollIntoView({ block: step.live ? "end" : first.offsetHeight > innerHeight * 0.6 ? "start" : "center" });
	}
	const area = litArea(step);
	light.hidden = !area;
	if (area) {
		const { left: l, top: t, right: r, bottom: b } = area;
		Object.assign(light.style, { left: `${l}px`, top: `${t}px`, width: `${r - l}px`, height: `${b - t}px` });
		// The hole is really cut out, so its controls can be used in a "try it" step.
		shade.style.clipPath = `polygon(evenodd, 0 0, 100% 0, 100% 100%, 0 100%, 0 0, ${l}px ${t}px, ${r}px ${t}px, ${r}px ${b}px, ${l}px ${b}px, ${l}px ${t}px)`;
	} else {
		shade.style.clipPath = "none";
	}
	const place = placeCard(area, { width: card.offsetWidth, height: card.offsetHeight }, { width: innerWidth, height: innerHeight });
	Object.assign(card.style, { left: `${step.side && !tour.done ? innerWidth - card.offsetWidth - 14 : place.left}px`, top: `${place.top}px` });
}

/** The step's little drawing: two tiles become one. */
function drawing(kind) {
	const art = el("div", "tour-art");
	art.setAttribute("aria-hidden", "true");
	if (kind !== "combine") return art;
	const values = () => [["Food", "82%"], ["Water", "64%"]].map(([name, value]) => {
		const tile = el("span", "tour-tile");
		tile.append(el("small", "", name), el("b", "", value));
		return tile;
	});
	const one = el("span", "tour-one");
	one.append(...values());
	art.append(...values(), el("span", "tour-arrow", "→"), one);
	return art;
}

/** The step's tiles as they look on a page, with the values of now. */
function showLive(tiles) {
	const shown = tiles.map(id => liveTile(id));
	const row = el("div", "tour-live");
	row.append(...shown.map(one => one.element));
	tour.art.replaceChildren(row);
	tour.live = () => shown.forEach(one => one.draw());
	tour.live();
}

/** Edit mode for the steps about it (editor.js); nothing can be changed there, the page is inert. */
function editing(on) {
	if (tour.editing === on) return;
	tour.editing = on;
	document.dispatchEvent(new CustomEvent("touredit", { detail: on }));
}

/** What the practice looks like now. */
function look() {
	const overlay = tour.step.view === "overlay";
	return { ready: overlay || isPractice(B.layout.view), view: overlay ? "overlay" : B.surface, page: B.layout.view, editing: B.editing, presses: practicePresses(), keys: tour.keys,
		widgets: B.layout.widgets.map(({ id, col, row, colspan, rowspan }) => ({ id, col, row, colspan, rowspan })) };
}

/** Has the step's task been done? */
function watch() {
	const { step, card, text, next } = tour;
	if (!step.done || tour.done || document.querySelector("#canvas .dragging")) return;
	const now = look();
	if (!tour.before) {  // the page opens a moment later
		if (now.ready && now.view === step.view && now.editing === Boolean(step.edit)) tour.before = now;
		return;
	}
	if (!stepDone(step.done, tour.before, now)) return;
	tour.done = true;
	card.classList.add("done");
	text.textContent = step.yes;  // in place of the task, which is done
	showNext();
	next.focus({ preventScroll: true });
}

function showNext() {
	const { step, steps, index, next, end } = tour, open = Boolean(step.done) && !tour.done;
	next.textContent = step.choice ? "Show me the rest" : open ? "Skip" : index === steps.length - 1 ? "Done" : "Next";
	next.className = open || step.choice ? "ghost" : "primary";
	end.textContent = step.choice ? "Done" : "End tour";
	end.className = step.choice ? "primary" : "ghost";
	end.hidden = index === steps.length - 1;
}

/** Switch the History page to the part a step is about; the end of the tour goes back to what was open before. */
function openPart(selector) {
	tour.part ||= document.querySelector("#view_history [data-mode][aria-pressed=true]");
	document.querySelector(selector)?.click();
}

function hideStage(on) {
	document.getElementById("ovt_stage")?.classList.toggle("tour-away", on);
}

function go(index) {
	const { steps, title, text, count, back, next, showView } = tour;
	if (index >= steps.length) return endTour();
	const step = tour.step = steps[tour.index = Math.max(0, index)];
	Object.assign(tour, { done: false, before: null, keys: 0 });
	tour.card.classList.remove("done");
	hideStage(false);
	if (tour.practice !== Boolean(step.practice)) setPractice(tour.practice = Boolean(step.practice));
	if (step.practice) tour.editing = B.editing;  // the steps switch it themselves
	if (!step.edit) editing(false);
	showView(step.view);
	if (step.edit) editing(true);
	if (step.open) openPart(step.open);
	if (!step.practice) explained(step.view);
	if (B.editing) B.editHooks.deselect();  // the settings of the last step's tile would cover others
	tour.live = null;
	tour.card.classList.toggle("wide", Boolean(step.live));
	tour.card.classList.toggle("practice", Boolean(step.practice && !step.choice));
	tour.art.replaceChildren(...step.art ? [drawing(step.art)] : []);
	if (step.live) showLive(step.live);
	tour.shown = null;
	document.querySelector(".shell").inert = !step.tryIt && !step.done;  // only look, except where trying is the point
	document.querySelector(".topbar").inert = !step.menu;
	title.textContent = step.title;
	text.textContent = step.text;
	const part = steps.filter(one => Boolean(one.practice) === Boolean(step.practice));  // the practice and the rest count for themselves
	count.textContent = `${part.indexOf(step) + 1} of ${part.length}`;
	back.hidden = tour.index === 0;
	showNext();
	draw();
	(step.choice ? tour.end : next).focus({ preventScroll: true });
}

function onKey(event) {
	if (tour.step.done) {  // the keys belong to what is tried
		const key = tour.step.done === "keys" && !event.repeat && keyFrom(event), wanted = settings.keys && settings.keys.toggle;
		if (!key || !wanted || ["vk", "ctrl", "shift", "alt"].some(part => key[part] !== wanted[part])) return;
		hideStage(++tour.keys % 2 === 1);
		event.preventDefault();
		return event.stopPropagation();
	}
	const inField = event.target.closest && event.target.closest("select, input");
	if (event.key === "Escape") endTour();
	else if (event.key === "ArrowRight" && !inField) go(tour.index + 1);
	else if (event.key === "ArrowLeft" && !inField) go(tour.index - 1);
	else return;
	event.preventDefault();
	event.stopPropagation();
}

function button(text, className, action) {
	const b = el("button", className, text);
	b.type = "button";
	b.addEventListener("click", action);
	return b;
}

/** Whether some tour, also one of an older version, was shown here. */
export const tourSeen = () => localStorage.getItem(SEEN_KEY) !== null;

/** The tour that is due by itself, if any: the full one after the setup, the short one after an update with big changes. */
export function startDueTour(showView, { setup = false, keepDemo = false } = {}) {
	const due = tourDue(localStorage.getItem(SEEN_KEY), setup);
	if (due) startTour(showView, due === "news", keepDemo);
}

export async function startTour(showView, news = false, keepDemo = false) {
	if (tour) return;
	localStorage.setItem(SEEN_KEY, NEWS);
	const shade = el("div", "tour-shade"), light = el("div", "tour-light"), card = el("section", "tour-card");
	const title = el("h2", "tour-title"), text = el("p", "tour-text"), count = el("span", "tour-count"), art = el("div");
	card.setAttribute("role", "dialog");
	card.setAttribute("aria-label", "Tour");
	text.setAttribute("aria-live", "polite");
	const back = button("Back", "ghost", () => go(tour.index - 1)), next = button("Next", "primary", () => go(tour.index + 1));
	const row = el("div", "tour-actions"), end = button("End tour", "ghost", endTour);
	row.append(count, end, back, next);
	card.append(title, art, text, row);
	document.body.append(shade, light, card);
	document.documentElement.classList.add("touring");
	const keys = { toggle: keyOf("toggle"), edit: keyOf("edit") };
	tour = { showView, steps: news ? newsSteps(isPhone()) : [...practiceSteps(isPhone(), keys), ...tourSteps(isPhone(), keys)], practice: false, end, editing: false, art, shade, light, card, title, text, count, back, next, demo: false };
	addEventListener("keydown", onKey, true);
	addEventListener("resize", draw);
	let ticks = 0;
	tour.timer = setInterval(() => {
		if (++ticks % 5 === 0 && tour.live) tour.live();
		watch();
		draw();
	}, 150);  // the pages under it change while the demo plays
	go(0);
	const running = tour;
	if (keepDemo || telemetry && telemetry.demo) return;  // already playing: leave it on afterwards too
	try {
		running.demo = (await api("/api/demo", { method: "POST", body: { on: true } })).demo;
	} catch (error) { /* the game is running: its own data shows */ }
	if (tour !== running) stopDemo(running);  // ended before the answer came
}

function stopDemo(ended) {
	if (ended.demo) api("/api/demo", { method: "POST", body: { on: false } }).catch(() => {});
	ended.demo = false;
}

export function endTour() {
	if (!tour) return;
	hideStage(false);
	if (tour.practice) setPractice(false);  // ends its edit mode too
	else editing(false);
	const ended = tour;
	ended.part?.click();
	tour = null;
	clearInterval(ended.timer);
	removeEventListener("keydown", onKey, true);
	removeEventListener("resize", draw);
	for (const node of [ended.shade, ended.light, ended.card]) node.remove();
	document.documentElement.classList.remove("touring");
	document.querySelector(".topbar").inert = document.querySelector(".shell").inert = false;
	ended.showView("home");
	stopDemo(ended);
}
