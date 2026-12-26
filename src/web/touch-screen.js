// The window on a touchscreen such as the Corsair Xeneon Edge (app/touch_window.js, touch.html): which of the
// touchscreen's layouts belongs to a part of it. The sizes themselves are in src/page_layouts.py, TOUCH_SIZES.

/** The window's controls (app/preload.js: state, onState, apply, preview), only in the app on the PC itself; else null. */
export function touchControls() {
	const { touch } = globalThis.starboard || {};
	return touch || null;
}

/** Width by height of the part each layout is made for, on a 2560 x 720 screen. */
const SHAPES = { edge: 1280 / 720, "edge-wide": 2560 / 720, "edge-tall": 720 / 1280, "edge-long": 720 / 2560 };

/** The layout whose shape is nearest to this room's. */
export function touchDevice(width, height) {
	const ratio = Math.log(Math.max(1, width) / Math.max(1, height));
	const off = device => Math.abs(Math.log(SHAPES[device]) - ratio);
	return Object.keys(SHAPES).reduce((best, device) => off(device) < off(best) ? device : best);
}

/** The layout to edit for a whole screen of this size: show is "both", "buttons" or "info". */
export function editedTouchDevice(show, { width, height } = { width: 2560, height: 720 }) {
	if (show !== "both") return touchDevice(width, height);
	return width >= height ? touchDevice(width / 2, height) : touchDevice(width, height / 2);
}

export const isTouchLayout = device => device in SHAPES;

/** Phones and touchscreens: a page is one or more screens of a fixed size to swipe through, so nothing scrolls. */
export const hasScreens = device => device === "phone" || isTouchLayout(device);
