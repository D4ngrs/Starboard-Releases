// Run by tests/test_snap_js.py with Node. The touchscreen window: which screen it opens on (app/touch_window.js), when it
// opens and closes, and which layout fits its parts (src/web/touch-screen.js). Everything here is made up: no real window.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { editedTouchDevice, hasScreens, touchDevice } from "../../src/web/touch-screen.js";

const { TouchWindow, isEdge, keepShape, pickScreen, previewSize } = createRequire(import.meta.url)("../../app/touch_window.js");
const display = (id, width, height, x = 0, more = {}) => ({ id, size: { width, height }, scaleFactor: 1, bounds: { x, y: 0, width, height }, ...more });
const main = display(1, 3440, 1440), left = display(2, 2560, 1440, -2560), edge = display(3, 2560, 720, 3440);

assert.ok(isEdge(edge) && !isEdge(left) && !isEdge(main));
assert.ok(isEdge(display(4, 720, 2560)), "upright");
assert.ok(isEdge(display(5, 1707, 480, 0, { scaleFactor: 1.5 })), "with Windows' scaling");
assert.ok(isEdge(display(6, 1920, 550, 0, { label: "XENEON EDGE" })), "by its name");
assert.equal(pickScreen([main, left, edge], 1), edge);
assert.equal(pickScreen([main, left], 1), null);
assert.equal(pickScreen([main, left], 1, "2"), left);
assert.equal(pickScreen([main, left], 1, "1"), null, "never the main screen");
assert.equal(pickScreen([edge], 3), null);

const windows = [];
class FakeWindow {
	constructor(options) {
		Object.assign(this, { options, bounds: { x: options.x, y: options.y, width: options.width, height: options.height }, urls: [], gone: false });
		this.webContents = { setWindowOpenHandler() {} };
		windows.push(this);
	}
	setMenu() {}
	on(event, callback) { this[event] = callback; }
	once() {}
	getBounds() { return this.bounds; }
	setBounds(bounds) { this.bounds = { ...bounds }; }
	loadURL(url) { this.urls.push(url); }
	isDestroyed() { return this.gone; }
	destroy() { this.gone = true; }
}
let displays = [main, left, edge], settings = {};
const told = [];
const touch = new TouchWindow({
	BrowserWindow: FakeWindow, screen: { on() {}, getAllDisplays: () => displays, getPrimaryDisplay: () => ({ ...main, workAreaSize: { width: 3440, height: 1400 } }) },
	readSettings: () => settings, url: (show, preview) => `page?${show}${preview ? `&${preview}` : ""}`, preload: "", changed: state => told.push(state),
});
touch.setReady(true);
assert.equal(windows.length, 0, "off by default");
assert.deepEqual([touch.state().open, touch.state().edge], [false, true]);
settings = { touch_window: true };
touch.setReady(false);
touch.update();
assert.equal(windows.length, 0, "waits for the server");
touch.setReady(true);
assert.equal(windows.length, 1);
assert.equal(windows[0].options.focusable, false, "never takes the focus from the game");
assert.deepEqual([windows[0].urls, windows[0].bounds], [["page?both"], edge.bounds]);
touch.update();
assert.equal(windows[0].urls.length, 1, "nothing changed: not loaded again");
settings.touch_show = "info";
touch.update();
assert.deepEqual(windows[0].urls, ["page?both", "page?info"]);
touch.setReady(false);
touch.setReady(true);
assert.equal(windows[0].urls.length, 3, "the server started again: maybe a newer page");
displays = [main, left];
touch.update();
assert.ok(windows[0].gone && !touch.state().open, "unplugged");
displays = [main, left, edge];
touch.update();
assert.equal(windows.length, 2, "and back again");
settings.touch_screen = "2";
touch.update();
assert.deepEqual(windows[1].bounds, left.bounds);
settings.touch_window = false;
touch.update();
assert.ok(windows[1].gone && told.at(-1).open === false);

// The preview takes the focus, or its title bar would be dead: without such a screen, whatever the setting, and it doesn't touch the real window.
const count = windows.length;
assert.deepEqual([touch.preview("wide").preview, touch.state().size], ["wide", { width: 2560, height: 720 }]);
const first = windows.at(-1);
assert.deepEqual([first.options.width, first.options.height, first.options.focusable, first.urls], [1600, 450, undefined, ["page?info&wide"]]);
{  // sizing keeps the shape of the inside; the side across from the dragged one stays put
	const edge = { width: 2560, height: 720 }, now = { x: 100, y: 100, width: 1616, height: 489 };
	const size = (wanted, side) => keepShape(edge, now, { ...now, ...wanted }, side, 16, 39);
	assert.deepEqual(size({ width: 1296 }, "right"), { x: 100, y: 100, width: 1296, height: 399 });
	assert.deepEqual(size({ x: 420, width: 1296 }, "left"), { x: 420, y: 100, width: 1296, height: 399 });
	assert.deepEqual(size({ height: 399 }, "bottom"), { x: 100, y: 100, width: 1296, height: 399 });
	assert.deepEqual(size({ width: 1296, height: 900 }, "top-left"), { x: 420, y: 190, width: 1296, height: 399 });
	assert.equal(size({ width: 50 }, "right").width, Math.round(320 * 2560 / 720) + 16);
}
settings.touch_show = "both";
touch.update();
assert.equal(first.urls.at(-1), "page?both&wide");
assert.equal(touch.preview("tall").preview, "tall");
assert.ok(first.gone && windows.length === count + 2 && !touch.state().open);
windows.at(-1).closed();
assert.equal(told.at(-1).preview, "", "closed with its own button");
assert.deepEqual(previewSize({ width: 720, height: 2560 }, { width: 1920, height: 1040 }), { width: 263, height: 936 });

assert.equal(touchDevice(1280, 720), "edge");
assert.equal(touchDevice(2560, 720), "edge-wide");
assert.equal(touchDevice(720, 1280), "edge-tall");
assert.equal(touchDevice(720, 2560), "edge-long");
assert.deepEqual(["both", "buttons", "info"].map(show => editedTouchDevice(show)), ["edge", "edge-wide", "edge-wide"]);
assert.deepEqual(["both", "info"].map(show => editedTouchDevice(show, { width: 720, height: 2560 })), ["edge-tall", "edge-long"]);
assert.ok(hasScreens("phone") && hasScreens("edge-wide") && !hasScreens("tablet"));

{  // the guide on the touchscreen: only about what is there
	const { guideSteps } = await import("../../src/web/touch-guide.js");
	const titles = (...of) => guideSteps(...of).map(step => step.title);
	assert.deepEqual(titles(["buttons", "info"], false, true).slice(0, 2), ["Left: Buttons", "Right: Info"]);
	assert.deepEqual(titles(["buttons", "info"], true, true).slice(0, 2), ["Top: Buttons", "Bottom: Info"]);
	assert.equal(titles(["buttons", "info"], false, true).length, 5);
	assert.deepEqual(titles(["info"], false, false), ["Info", "Different pages for different situations", "More than one page"]);
}
