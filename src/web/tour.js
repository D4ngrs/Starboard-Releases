// The tour: a short walk through the real app. Each step opens its view, lights up the controls it is about and says
// what they do. The demo plays meanwhile, so nothing is empty. Shown once after the setup, and again from Settings.
import { api, el, isPhone, telemetry } from "./core.js";
import { placeCard, tourSteps, union } from "./tour-logic.js";

export const SEEN_KEY = "sb_tour_seen";
const EDGE = 8;  // px of light around the controls
let tour = null;  // the running tour

const visible = node => node && node.getClientRects().length > 0;
const targets = step => step.targets.map(selector => document.querySelector(selector)).filter(visible);

/** The lit area: the step's controls together, cut to the window. null: nothing of it is on the screen. */
function litArea(step) {
	const top = document.querySelector(".topbar").getBoundingClientRect().bottom;
	const inBar = step.targets.some(selector => document.querySelector(".topbar").contains(document.querySelector(selector)));
	return union(targets(step).map(node => node.getBoundingClientRect()), { left: 4, top: inBar ? 0 : top, right: innerWidth - 4, bottom: innerHeight - 4 }, EDGE);
}

function draw() {
	const { shade, light, card, step } = tour;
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
	Object.assign(card.style, { left: `${place.left}px`, top: `${place.top}px` });
}

function go(index) {
	const { steps, title, text, count, back, next, showView } = tour;
	if (index >= steps.length) return endTour();
	const step = tour.step = steps[tour.index = Math.max(0, index)];
	showView(step.view);
	document.querySelector(".shell").inert = !step.tryIt;  // only look, except where trying is the point
	title.textContent = step.title;
	text.textContent = step.text;
	count.textContent = `${tour.index + 1} of ${steps.length}`;
	back.hidden = tour.index === 0;
	next.textContent = tour.index === steps.length - 1 ? "Done" : "Next";
	const first = targets(step)[0];
	if (first && document.querySelector("main").contains(first)) first.scrollIntoView({ block: first.offsetHeight > innerHeight * 0.6 ? "start" : "center" });
	draw();
	next.focus({ preventScroll: true });
}

function onKey(event) {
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

export async function startTour(showView) {
	if (tour) return;
	localStorage.setItem(SEEN_KEY, "1");
	const shade = el("div", "tour-shade"), light = el("div", "tour-light"), card = el("section", "tour-card");
	const title = el("h2", "tour-title"), text = el("p", "tour-text"), count = el("span", "tour-count");
	card.setAttribute("role", "dialog");
	card.setAttribute("aria-label", "Tour");
	text.setAttribute("aria-live", "polite");
	const back = button("Back", "ghost", () => go(tour.index - 1)), next = button("Next", "primary", () => go(tour.index + 1));
	const row = el("div", "tour-actions");
	row.append(count, button("End tour", "ghost", endTour), back, next);
	card.append(title, text, row);
	document.body.append(shade, light, card);
	document.documentElement.classList.add("touring");
	document.querySelector(".topbar").inert = true;
	tour = { showView, steps: tourSteps(isPhone()), shade, light, card, title, text, count, back, next, demo: false };
	addEventListener("keydown", onKey, true);
	addEventListener("resize", draw);
	tour.timer = setInterval(draw, 150);  // the pages under it change while the demo plays
	go(0);
	const running = tour;
	if (telemetry && telemetry.demo) return;  // already playing: leave it on afterwards too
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
	const ended = tour;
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
