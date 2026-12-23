// Fingers on the panel: what counts as a press, and swiping between a phone's pages.
// A finger that moves is swiping or scrolling, so a touch only fires when it lifts where it went down.

const TAP_MOVE = 10;  // px a finger may slip during a tap

/** True when the pointer lifted close to where it went down. */
export function isTap(start, end) {
	return Math.hypot(end.clientX - start.clientX, end.clientY - start.clientY) < TAP_MOVE;
}

/** Which way a swipe goes: 1 to the next page, -1 to the one before, 0 back to where it was.
 *  A quick flick needs less way than a slow drag. */
export function swipeStep(dx, ms, width) {
	const quick = Math.abs(dx) / Math.max(1, ms) > 0.4;
	if (Math.abs(dx) < (quick ? 24 : Math.min(90, width * 0.25))) return 0;
	return dx < 0 ? 1 : -1;
}

/** Fire a button: a mouse on press or release as the button is set, a finger always when it lifts. */
export function bindPress(button, onRelease, fire) {
	let start = null;
	button.addEventListener("pointerdown", event => {
		if (event.button !== 0) return;
		if (event.pointerType === "mouse" && !onRelease) {
			event.preventDefault();
			fire();
		} else {
			start = event;
		}
	});
	button.addEventListener("pointercancel", () => { start = null; });
	button.addEventListener("pointerup", event => {
		const down = start;
		start = null;
		if (!down || down.pointerId !== event.pointerId) return;
		const over = event.pointerType === "mouse" ? button.contains(document.elementFromPoint(event.clientX, event.clientY)) : isTap(down, event);
		if (over) fire();
	});
	button.addEventListener("click", event => { if (event.detail === 0) fire(); });  // keyboard
}

/** Watch an area for sideways swipes. allowed(event) -> whether this pointer may; drag(dx) while it moves; done(step) after. */
export function watchSwipe(area, { allowed, drag, done }) {
	let start = null, swiping = false;
	area.addEventListener("pointerdown", event => {
		if (!event.isPrimary || event.button !== 0 || !allowed(event)) return;
		start = event;
		swiping = false;
	});
	area.addEventListener("pointermove", event => {
		if (!start || event.pointerId !== start.pointerId) return;
		const dx = event.clientX - start.clientX;
		if (!swiping) {
			if (isTap(start, event) || Math.abs(dx) < Math.abs(event.clientY - start.clientY)) return;
			swiping = true;
			area.setPointerCapture(event.pointerId);  // the button below never sees the finger lift
		}
		drag(dx);
	});
	const end = event => {
		if (!start || event.pointerId !== start.pointerId) return;
		const from = start;
		start = null;
		if (swiping) done(event.type === "pointerup" ? swipeStep(event.clientX - from.clientX, event.timeStamp - from.timeStamp, area.clientWidth) : 0);
	};
	area.addEventListener("pointerup", end);
	area.addEventListener("pointercancel", end);
}
