// Starboard's window on a touchscreen beside the game's, made for the Corsair Xeneon Edge (2560 x 720): buttons, info or
// both next to each other (src/web/touch.html). It fills that screen without a frame, stays on top there and never takes the
// focus, so a tap doesn't take keyboard and mouse away from the game. Settings: touch_window, touch_show, touch_screen.

/** A screen's size in its own pixels (Electron gives sizes with Windows' scaling taken off). */
function pixels({ size, scaleFactor = 1 }) {
	return [Math.round(size.width * scaleFactor), Math.round(size.height * scaleFactor)];
}

function isEdge(display) {
	if (/xeneon\s*edge/i.test(display.label || "")) return true;
	const [short, long] = pixels(display).sort((a, b) => a - b);
	return Math.abs(short - 720) <= 2 && Math.abs(long - 2560) <= 2;
}

/** The screens to choose from: never the main one, where the game and Starboard's own window are. */
function usable(displays, primaryId) {
	return displays.filter(display => display.id !== primaryId);
}

/** The screen the window belongs on, or null: "auto" is the Xeneon Edge, else the chosen screen's id. */
function pickScreen(displays, primaryId, wanted = "auto") {
	const others = usable(displays, primaryId);
	return (wanted === "auto" ? others.find(isEdge) : others.find(display => String(display.id) === String(wanted))) || null;
}

/** The preview's shapes: a Xeneon Edge lying down or upright. */
const PREVIEWS = { wide: { width: 2560, height: 720 }, tall: { width: 720, height: 2560 } };

/** How large the preview opens: about as large as the real one on a usual monitor, and never larger than the room. */
function previewSize({ width, height }, room) {
	const scale = Math.min(1600 / Math.max(width, height), room.width * 0.9 / width, room.height * 0.9 / height);
	return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/** The window's bounds while the user drags `edge` to `wanted`: its inside (without the frame) keeps the screen's shape, and the
 *  side across from the dragged one stays where it is. */
function keepShape(size, now, wanted, edge, frameWidth, frameHeight) {
	const ratio = size.width / size.height;
	let inside = wanted.width - frameWidth;
	if (edge === "top" || edge === "bottom") inside = (wanted.height - frameHeight) * ratio;
	inside = Math.max(inside, 320 * Math.max(1, ratio));  // still large enough to read and to grab
	const width = Math.round(inside) + frameWidth, height = Math.round(inside / ratio) + frameHeight;
	return { x: edge.includes("left") ? now.x + now.width - width : now.x, y: edge.includes("top") ? now.y + now.height - height : now.y, width, height };
}

class TouchWindow {
	/** readSettings() -> config.json's content; url(show, preview) -> the page's address; changed(state) tells Settings. */
	constructor({ BrowserWindow, screen, readSettings, url, preload, changed = () => {} }) {
		Object.assign(this, { BrowserWindow, screen, readSettings, url, preload, changed });
		this.win = null;
		this.loaded = "";
		this.ready = false;  // the server answers
		this.told = "";
		this.test = null;  // the preview's window, for a PC without such a screen
		this.shape = "";  // "wide" or "tall" while it is open
		this.testLoaded = "";
		for (const event of ["display-added", "display-removed", "display-metrics-changed"]) screen.on(event, () => this.update());
	}

	state() {
		const { touch_window: on, touch_screen: wanted } = this.readSettings();
		const primary = this.screen.getPrimaryDisplay().id, all = this.screen.getAllDisplays();
		const display = pickScreen(all, primary, wanted);
		return {
			on: Boolean(on),
			open: Boolean(this.win),
			preview: this.shape,
			size: this.shape ? PREVIEWS[this.shape] : display ? { width: display.size.width, height: display.size.height } : null,
			edge: Boolean(pickScreen(all, primary)),
			screens: usable(all, primary).map(one => {
				const [width, height] = pixels(one);
				return { id: String(one.id), name: isEdge(one) ? "Xeneon Edge" : one.label || "Screen", width, height };
			}),
		};
	}

	/** Open, move, load or close the window, whatever the settings and the connected screens ask for. */
	update() {
		const { touch_window: on, touch_show: show, touch_screen: wanted } = this.readSettings();
		const display = on ? pickScreen(this.screen.getAllDisplays(), this.screen.getPrimaryDisplay().id, wanted) : null;
		if (!display) this.close();
		else if (this.ready || this.win) {
			if (!this.win) this.open(display);
			const now = this.win.getBounds(), want = display.bounds;
			if (["x", "y", "width", "height"].some(key => now[key] !== want[key])) this.win.setBounds(want);
			const url = this.url(show || "both");
			if (this.ready && url !== this.loaded) {
				this.loaded = url;
				this.win.loadURL(url);
			}
		}
		this.loadPreview(show || "both");
		const state = this.state(), text = JSON.stringify(state);
		if (text !== this.told) {
			this.told = text;
			this.changed(state);
		}
		return state;
	}

	/** Open the preview in this shape, or close it (""): a normal window to move, size and close.
	 *  It takes the focus: Windows drops every click on the title bar and edges of a window that doesn't. */
	preview(shape) {
		const old = this.test;
		this.test = null;
		this.shape = this.testLoaded = "";
		if (old && !old.isDestroyed()) old.destroy();
		if (PREVIEWS[shape]) {
			const win = new this.BrowserWindow({
				...previewSize(PREVIEWS[shape], this.screen.getPrimaryDisplay().workAreaSize), useContentSize: true, center: true,
				title: "Xeneon Edge preview", backgroundColor: "#080b0f", show: false, maximizable: false, fullscreenable: false,
				webPreferences: { preload: this.preload, contextIsolation: true, sandbox: true, backgroundThrottling: false },
			});
			win.setMenu(null);
			// Its inside keeps the screen's shape while it is sized. (setAspectRatio counts the title bar in.)
			win.on("will-resize", (event, wanted, { edge }) => {
				event.preventDefault();
				const now = win.getBounds(), inside = win.getContentBounds();
				win.setBounds(keepShape(PREVIEWS[shape], now, wanted, edge, now.width - inside.width, now.height - inside.height));
			});
			win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
			win.on("page-title-updated", event => event.preventDefault());
			win.on("closed", () => {
				if (this.test !== win) return;
				this.test = null;
				this.shape = this.testLoaded = "";
				this.update();
			});
			win.once("ready-to-show", () => {
				if (win.isDestroyed()) return;
				win.show();
			});
			this.test = win;
			this.shape = shape;
		}
		return this.update();
	}

	loadPreview(show) {
		const url = this.test && this.ready ? this.url(show, this.shape) : "";
		if (!url || url === this.testLoaded) return;
		this.testLoaded = url;
		this.test.loadURL(url);
	}

	open(display) {
		const win = new this.BrowserWindow({
			...display.bounds, title: "Starboard touchscreen", backgroundColor: "#080b0f", show: false, frame: false, thickFrame: false,
			focusable: false,  // Windows: a tap or click doesn't activate it, and it isn't in the taskbar
			resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true,
			// It is always in the background, and must keep drawing there.
			webPreferences: { preload: this.preload, contextIsolation: true, sandbox: true, backgroundThrottling: false },
		});
		win.setMenu(null);
		win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
		win.on("page-title-updated", event => event.preventDefault());
		win.on("closed", () => {
			if (this.win === win) this.win = null;
			this.loaded = "";
		});
		win.once("ready-to-show", () => {
			if (win.isDestroyed()) return;
			win.showInactive();
			win.setAlwaysOnTop(true, "screen-saver");  // after showing: asked for while hidden, Windows leaves it behind the others
			win.setBounds(display.bounds);  // again on its own screen: another scaling there changes the size
		});
		this.win = win;
	}

	close() {
		const win = this.win;
		this.win = null;
		this.loaded = "";
		if (win && !win.isDestroyed()) win.destroy();
	}

	/** The server came or went. Once it is back the page loads anew, as it may be a newer one. */
	setReady(ready) {
		if (ready && !this.ready) this.loaded = this.testLoaded = "";
		if (ready === this.ready) return;
		this.ready = ready;
		this.update();
	}
}

module.exports = { TouchWindow, isEdge, keepShape, pickScreen, previewSize };
