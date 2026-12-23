// Safety press: costly actions need two or three taps in a row before they are sent. Pure: Node tests import it.

/** Taps these actions need unless the button says otherwise (widget.taps, set in the edit popover). */
const DEFAULT_TAPS = { v_eject: 3, v_self_destruct: 3, v_jettison_volatile_cargo: 2 };
/** The taps start over after this long without one. */
export const SAFETY_RESET_MS = 2000;
/** "Sent" stays this long. */
export const SAFETY_DONE_MS = 1200;

export function safetyTaps(widget) {
	return [1, 2, 3].includes(widget.taps) ? widget.taps : DEFAULT_TAPS[widget.action_name] || 1;
}

const counts = new Map();  // button id -> { count, at, timer }; kept here so a rebuilt page doesn't lose taps

/** Taps already counted for a button (a rebuilt page shows them again). */
export const tapsSoFar = id => counts.has(id) ? counts.get(id).count : 0;

/** Count a tap: { count, fire }. onReset runs when the taps start over without having fired. */
export function press(id, taps, now, onReset = () => {}) {
	const last = counts.get(id);
	if (last) clearTimeout(last.timer);
	const count = (last && now - last.at < SAFETY_RESET_MS ? last.count : 0) + 1;
	if (count >= taps) {
		counts.delete(id);
		return { count, fire: true };
	}
	const timer = setTimeout(() => { counts.delete(id); onReset(); }, SAFETY_RESET_MS);
	counts.set(id, { count, at: now, timer });
	return { count, fire: false };
}
