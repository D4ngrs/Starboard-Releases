// A short explanation the first time the Overlay, Map or History page is opened. The page can be used meanwhile; it goes with
// “Got it” or when another page opens, and never comes again. Not for a page the tour has already explained. Texts: firstLook() in tour-logic.js.
import { el, isPhone } from "./core.js";
import { keyOf } from "./keys.js";
import { firstLook } from "./tour-logic.js";

const SEEN_KEY = "sb_pages_seen";  // the pages explained so far, "map history"
let card = null;

const seen = () => (localStorage.getItem(SEEN_KEY) || "").split(" ").filter(Boolean);

/** This page has been explained. */
export function explained(view) {
	if (!seen().includes(view)) localStorage.setItem(SEEN_KEY, [...seen(), view].join(" "));
}

function close() {
	if (card) card.remove();
	card = null;
}

function open(view) {
	close();
	const what = firstLook(view, isPhone(), { toggle: keyOf("toggle"), edit: keyOf("edit") });
	if (!what || seen().includes(view) || document.documentElement.classList.contains("touring") || document.querySelector(".welcome")) return;
	explained(view);
	card = el("section", "tour-card first-look");
	card.setAttribute("aria-label", what.title);
	const row = el("div", "tour-actions"), done = el("button", "primary", "Got it");
	done.type = "button";
	done.addEventListener("click", close);
	row.append(el("span", "tour-count", isPhone() ? "More under Settings, Help" : "More under “Help” in the menu"), done);
	card.append(el("h2", "tour-title", what.title), ...what.text.map(text => el("p", "tour-text", text)), row);
	document.body.append(card);
}

/** `known`: Starboard was used here before this existed, so nothing is new. */
export function initFirstLook(known) {
	if (localStorage.getItem(SEEN_KEY) === null) localStorage.setItem(SEEN_KEY, known ? "overlay map history" : "");
	document.addEventListener("viewchange", event => open(event.detail));
	document.addEventListener("starttour", close);
}
