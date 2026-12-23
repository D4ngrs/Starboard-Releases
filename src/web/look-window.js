// The Look window: design and colour theme in a small window over every view, so a change shows where you are.
import { el } from "./core.js";
import { DESIGNS, THEMES, applyDesign, applyTheme, currentDesign, currentTheme, stepFrom } from "./look.js";

const PLACE_KEY = "sb_look_window";
const ARROWS = { [-1]: "M10 3.5L5.5 8l4.5 4.5", 1: "M6 3.5L10.5 8 6 12.5" };
let box = null;

/** Keep the whole window on the screen: [x, y] for a wanted place. */
export function insideScreen(x, y, width, height, screenWidth, screenHeight, margin = 8) {
	const fit = (value, size, room) => Math.max(margin, Math.min(value, room - size - margin));
	return [fit(x, width, screenWidth), fit(y, height, screenHeight)];
}

function moveTo(x, y) {
	const [left, top] = insideScreen(x, y, box.offsetWidth, box.offsetHeight, innerWidth, innerHeight);
	box.style.left = `${left}px`;
	box.style.top = `${top}px`;
}

/** One choice: a list between two arrows that step through it. */
function row(name, entries, current, apply) {
	const line = el("div", "look-row");
	const select = el("select");
	select.setAttribute("aria-label", name);
	for (const entry of entries) select.add(new Option(entry.name, entry.id));
	select.addEventListener("change", () => apply(select.value));
	const arrow = step => {
		const button = el("button", "look-step");
		button.type = "button";
		button.setAttribute("aria-label", `${step < 0 ? "Previous" : "Next"} ${name.toLowerCase()}`);
		button.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${ARROWS[step]}"/></svg>`;
		button.addEventListener("click", () => apply(stepFrom(entries.map(entry => entry.id), current(), step)));
		return button;
	};
	line.append(el("span", "look-name", name), arrow(-1), select, arrow(1));
	const show = () => { select.value = current(); };
	document.addEventListener("lookchange", show);
	show();
	return line;
}

function build() {
	box = el("section", "look-window");
	box.setAttribute("aria-label", "Look");
	const head = el("div", "look-head");
	const close = el("button", "", "×");
	close.type = "button";
	close.setAttribute("aria-label", "Close the Look window");
	close.addEventListener("click", () => { box.hidden = true; });
	head.append(el("span", "", "Look"), close);
	head.addEventListener("pointerdown", event => {
		if (event.target === close) return;
		head.setPointerCapture(event.pointerId);
		const dx = event.clientX - box.offsetLeft, dy = event.clientY - box.offsetTop;
		const move = e => moveTo(e.clientX - dx, e.clientY - dy);
		head.addEventListener("pointermove", move);
		head.addEventListener("lostpointercapture", () => {
			head.removeEventListener("pointermove", move);
			localStorage.setItem(PLACE_KEY, JSON.stringify([box.offsetLeft, box.offsetTop]));
		}, { once: true });
	});
	box.append(head, row("Design", DESIGNS, currentDesign, applyDesign), row("Colour theme", THEMES, currentTheme, applyTheme));
	document.body.appendChild(box);
	addEventListener("resize", () => { if (!box.hidden) moveTo(box.offsetLeft, box.offsetTop); });
}

export function openLookWindow() {
	if (!box) build();
	box.hidden = false;
	let place = null;
	try { place = JSON.parse(localStorage.getItem(PLACE_KEY)); } catch (error) { /* the default place */ }
	moveTo(...(Array.isArray(place) && place.length === 2 && place.every(Number.isFinite) ? place : [innerWidth - 300, innerHeight - 240]));
}
