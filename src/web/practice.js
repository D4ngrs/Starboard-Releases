// The tour's practice (tour.js): the user's own pages as a copy. What is changed on it stays in memory and is never saved, no press
// reaches the game (buttons.js and editor.js ask isPractice() by the page's own name). Pure: tests/js/practice.test.mjs.

const PREFIX = "practice:";
export const isPractice = view => String(view || "").startsWith(PREFIX);
export const practiceView = view => PREFIX + view;
/** The page a practice page is a copy of. */
export const realView = view => isPractice(view) ? view.slice(PREFIX.length) : view;
export const practicePages = pages => pages.map(page => ({ ...page, view: practiceView(page.view) }));

let kept = new Map(), pressed = {}, presses = 0;

/** Everything as on the user's pages again. */
export function resetPractice() {
	kept = new Map();
	pressed = {};
	presses = 0;
}

/** The page with what was changed on it, null while it is still as the user's own. */
export const practiceLayout = view => kept.has(view) ? JSON.parse(kept.get(view)) : null;

/** What the editor would save. */
export function keepPractice(view, layout) {
	kept.set(view, JSON.stringify({ ...layout, view }));
}

/** The game's states (the demo's) with what was pressed. */
export const practiceStates = states => ({ ...states, ...pressed });
export const practicePresses = () => presses;

/** A press on a practice button: its state changes as it would in the game. `source`: what the button follows, or null; `states`: as shown now. */
export function pressPractice(source, states) {
	presses++;
	if (!source) return;
	const steady = Object.keys(source.icons).filter(state => !(source.moving || []).includes(state));
	const on = source.active.includes(states[source.id]);
	const next = steady.find(state => source.active.includes(state) !== on);
	if (next) pressed[source.id] = next;
}

/** Whether a step's task is done. `before` and `now`: {page, view, editing, presses, keys, widgets: [{id, col, row, colspan, rowspan}]}. */
export function stepDone(task, before, now) {
	const changed = (...sides) => now.widgets.some(one => before.widgets.some(old => old.id === one.id && sides.some(side => old[side] !== one[side])));
	switch (task) {
	case "press": return now.presses > before.presses;
	case "page": return now.page !== before.page;
	case "info": return now.view === "info";
	case "edit": return now.editing;
	case "add": return now.widgets.length > before.widgets.length;
	case "move": return changed("col", "row");
	case "size": return changed("colspan", "rowspan");
	case "remove": return now.widgets.length < before.widgets.length;
	case "finish": return !now.editing;
	case "keys": return now.keys >= 2;
	default: return false;
	}
}
