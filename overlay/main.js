// Starboard's in-game overlay window (spec 2026-12-20-overlay-rework-design.md). One frameless, see-through
// window that never takes focus and lets clicks through; it shows src/web/overlay.html from the companion server.
// src/hud_overlay.py starts it and owns everything else through its window handle: place, size, showing, Z-order
// and click-through (edit mode). So no hotkeys and no timers here, apart from quitting with the HUD.
// Run by src/overlay_window.py: electron overlay --url=<page url> --parent-pid=<HUD pid>
const { app, BrowserWindow } = require("electron");

const arg = name => {
	const hit = process.argv.find(a => a.startsWith(`--${name}=`));
	return hit ? hit.slice(name.length + 3) : null;
};
const url = arg("url");
const parentPid = Number(arg("parent-pid")) || null;

app.whenReady().then(() => {
	if (!url) {
		console.error("--url=<page> is required");
		app.quit();
		return;
	}
	const win = new BrowserWindow({
		// A fixed place, so Electron doesn't centre it on first show over where the HUD put it.
		x: 0, y: 0, width: 800, height: 600, show: false,  // shown below, after click-through is on
		// resizable: Chromium locks a non-resizable window's size, and the HUD sizes it (frameless: no edge to drag).
		transparent: true, frame: false, resizable: true, hasShadow: false,
		skipTaskbar: true, focusable: false, alwaysOnTop: false, backgroundColor: "#00000000",
		// The HUD finds the window by this title (src/overlay_window.find_window); pages never change it.
		title: "Starboard Overlay",
		webPreferences: { backgroundThrottling: false },
	});
	win.setIgnoreMouseEvents(true);  // clicks go through to the game; the HUD turns this off for edit mode
	// Shown by Electron itself, at once and without focus: Chromium only paints a window it showed (one shown only
	// from outside draws a frame or two and stops). It is see-through until the page loads; the HUD takes over showing,
	// hiding and placing it once it is visible (src/overlay_window.find_window).
	win.showInactive();
	win.on("page-title-updated", event => event.preventDefault());
	// The companion server may not be up yet (or restarts): keep trying, the window stays see-through meanwhile.
	win.webContents.on("did-fail-load", (event, code, description, failedUrl, isMainFrame) => {
		if (isMainFrame) setTimeout(() => win.loadURL(url), 2000);
	});
	win.loadURL(url);
	// The HUD may end without telling us (killed, crashed): quit with it.
	if (parentPid) {
		setInterval(() => {
			try {
				process.kill(parentPid, 0);
			} catch (error) {
				app.quit();
			}
		}, 2000);
	}
});
app.on("window-all-closed", () => app.quit());
