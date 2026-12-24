// Follow one pointer from its press until it is let go. A drag always ends, once: on release, when the browser takes the
// pointer away (pointercancel, lostpointercapture), and when it moves on with no button down because the release went to
// another window (a screenshot tool, the game). Only a real release comes to `end` as "pointerup".

/** event: the pointerdown. move(event) and end(event) get that pointer's events only, not a second finger's. */
export function track(event, element, move, end) {
	const listening = new AbortController(), { signal } = listening, id = event.pointerId;
	const stop = last => {
		listening.abort();
		end(last);
	};
	const on = (type, act) => element.addEventListener(type, next => { if (next.pointerId === id && !signal.aborted) act(next); }, { signal });
	on("pointermove", next => next.buttons ? move(next) : stop(next));
	for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) on(type, stop);
	element.setPointerCapture(id);
}
