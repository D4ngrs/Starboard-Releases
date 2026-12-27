// Starboard, the desktop app (spec 2026-12-21-desktop-app-design.md): one program that opens the web app in its own
// window, runs the server and the in-game overlay (HUD) through the supervisor, keeps them running from the tray, and
// gives the web app a small bridge (preload.js) for the App tab: state, restarts, logs, quit, file pickers.
// Starboard runs with normal rights (so hotkey tools and drag and drop work while its window is active); only the HUD
// runs as administrator, which it needs to read the game's keys: through the "Starboard HUD" task (tasks.js), or one
// UAC prompt per start until that task exists.
// "Starboard.exe --overlay --url=... --parent-pid=..." is the overlay window itself (overlay/main.js), started by
// the HUD in the installed app.
const fs = require("node:fs");
const path = require("node:path");
const { app, BrowserWindow, Menu, Tray, dialog, ipcMain, nativeImage, shell, screen } = require("electron");

if (process.argv.includes("--overlay")) {
	const overlay = app.isPackaged
		? path.join(process.resourcesPath, "overlay", "main.js")
		: path.join(__dirname, "..", "overlay", "main.js");
	// Chromium's own files apart from the user's data, which is where Electron would put them.
	if (app.isPackaged) app.setPath("userData", path.join(app.getPath("appData"), "Starboard", "electron-overlay"));
	require(overlay);
} else {
	runApp();
}

function runApp() {
	const backend = require("./backend.js");
	const tasks = require("./tasks.js");
	const { HudRunner } = require("./hud_runner.js");
	const { Supervisor } = require("./supervisor.js");
	const { importFrom } = require("./importer.js");
	const copies = require("./copies.js");
	const { Updater } = require("./updater.js");
	const { TouchWindow } = require("./touch_window.js");

	const repo = path.resolve(__dirname, "..");
	const packaged = app.isPackaged;
	if (packaged) tasks.useTask(tasks.INSTALLED_TASK);
	// "--first-start-test": Starboard as on a new PC. Its data and Chromium's files are in a folder of their own that is
	// empty at each such start, so the user's settings are neither read nor changed; any normal start removes it.
	const FIRST_START = "--first-start-test";
	const firstStart = process.argv.includes(FIRST_START);
	const testDir = path.join(app.getPath("temp"), "starboard-first-start-test");
	const shared = path.join(app.getPath("appData"), "Starboard");
	const dataDir = copies.chooseDataDir({ packaged, firstStart, repo, testDir, shared });
	const userDir = copies.chooseDataDir({ packaged, firstStart: false, repo, testDir, shared });
	const logsDir = dataDir === repo ? repo : path.join(dataDir, "logs");
	const iconDir = packaged ? path.join(process.resourcesPath, "icon") : path.join(__dirname, "icon");
	// Chromium's own files (cache, storage) apart from the user's data.
	app.setPath("userData", path.join(app.getPath("appData"), "Starboard", "electron"));
	// The lock before the test's own folder: it belongs to the folder, and only one Starboard may run.
	const lock = () => app.requestSingleInstanceLock({ takesOver: true });
	let locked = lock();
	// Once this copy may run: the last test's folder goes, the HUD learns which settings count, and the source copy,
	// which runs code still being worked on, saves the settings first.
	function prepare() {
		try {
			fs.rmSync(testDir, { recursive: true, force: true });
		} catch (error) { /* a file still in use: gone at the next start */ }
		if (packaged) return;
		copies.writeHudDataDir(repo, dataDir);
		if (dataDir !== repo && !firstStart) copies.backup(dataDir);
	}
	if (locked) prepare();
	if (firstStart) app.setPath("userData", path.join(testDir, "electron"));
	// On a new PC the HUD's task doesn't exist yet: the test acts so until its setup step has run.
	let testTask = false;
	const hudTaskExists = async () => firstStart ? testTask : tasks.exists();
	// No HUD before setup is finished, or its admin prompt would come before the setup screen (web app: startHud).
	const startAll = async () => supervisor.start({ holdHud: !await hudTaskExists() });

	// Updates: the installed app only. The source copy is always the newest, the first-start test installs nothing.
	const updater = packaged && !firstStart
		? new Updater({ current: app.getVersion(), dir: path.join(shared, "updates"), fetch: (...args) => fetch(...args) })
		: null;

	let win = null;
	let tray = null;
	let supervisor = null;
	let touch = null;  // the window on a touchscreen (touch_window.js)
	let quitting = false;
	let appLoaded = false;
	let serverWasDown = true;  // since the last restart asked for: only a new server gets the page loaded
	let token = "";
	let cmds = null;
	// The HUD's command for the task and the UAC start: full paths (a task has no PATH lookup or env of ours).
	const hudTaskSpec = () => {
		const spec = cmds.hud;
		const cmd = spec.cmd === "pythonw" ? backend.findOnPath("pythonw.exe") || "pythonw.exe" : spec.cmd;
		return { cmd, args: spec.args, cwd: spec.cwd };
	};
	const loginItem = () => ({ path: process.execPath, args: packaged ? [] : [path.join(__dirname)] });
	const CONTROL_PORT = 8001;
	const appUrl = () => `http://127.0.0.1:${backend.PORT}/?token=${encodeURIComponent(token)}`;

	// The token in config.json is the one that counts: "New link" in Settings changes it while Starboard runs.
	function loadToken() {
		const current = backend.ensureToken(path.join(dataDir, "config.json"));
		if (current === token) return;
		token = current;
		cmds = backend.commands({ packaged, resourcesPath: process.resourcesPath, repo, dataDir, token, exe: process.execPath });
	}
	function refreshToken() {
		try {
			loadToken();
		} catch (error) { /* just being written: the last one until the next try */ }
	}

	function statusPage(title, detail) {
		const esc = text => String(text).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
		const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Starboard</title><style>
			body{margin:0;height:100vh;display:grid;place-items:center;background:#080b0f;-webkit-app-region:drag;color:#d8e2e8;font:15px system-ui,sans-serif}
			div{max-width:560px;text-align:center} h1{font-weight:500;font-size:20px} p{color:#8a9aa4;white-space:pre-wrap}
			</style></head><body><div><h1>${esc(title)}</h1><p>${esc(detail || "")}</p></div></body></html>`;
		return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
	}

	function showWindow() {
		if (!win) return;
		if (win.isMinimized()) win.restore();
		win.show();
		win.focus();
	}

	function onState(state) {
		if (touch) touch.setReady(state.server.status === "running");
		if (win && !win.isDestroyed()) {
			win.webContents.send("starboard:state", state);
			if (state.server.status !== "running") serverWasDown = true;
			if (!appLoaded && serverWasDown && state.server.status === "running") {
				appLoaded = true;
				win.loadURL(appUrl());
			} else if (!appLoaded && state.server.status === "crashed") {
				win.loadURL(statusPage("Starboard couldn't start its server", `${state.server.error || ""}\n\nLogs: ${logsDir}`));
			}
		}
	}

	async function quitAll({ relaunch = false, test = firstStart, instead = null } = {}) {
		if (quitting) return;
		quitting = true;
		if (supervisor) await supervisor.stop();
		if (tray) tray.destroy();
		// A relaunch from here keeps the administrator rights: no UAC prompt.
		if (instead) app.relaunch(instead);  // the other copy
		else if (relaunch) {
			const args = process.argv.slice(1).filter(arg => !arg.startsWith("--restart-app") && arg !== "--quit" && arg !== FIRST_START);
			app.relaunch({ args: test ? [...args, FIRST_START] : args });
		}
		app.exit(0);
	}

	// Everything stops before the new version's setup file runs, as it can't replace files in use. Declined: starts again.
	async function installUpdate() {
		if (quitting || !updater) return;
		const file = await updater.download();
		appLoaded = false;
		win.loadURL(statusPage("Updating Starboard…", "Windows asks for permission. Starboard opens again by itself."));
		await supervisor.stop();
		try {
			copies.backup(dataDir);
			await tasks.startInstaller(file);
		} catch (error) {
			updater.found({ error: String(error.message || error) });
			startAll();
			return;
		}
		quitting = true;
		if (tray) tray.destroy();
		app.exit(0);
	}

	// The overlay comes and goes with the game.
	async function watchGame() {
		while (!quitting) {
			const running = await backend.gameRunning();
			if (running !== null) supervisor.setGame(running);
			refreshToken();  // "New link", or a setting changed on another device
			if (touch) touch.update();
			await new Promise(resolve => setTimeout(resolve, 5000));
		}
	}

	// A second start passes its arguments here: "--quit" quits, "--restart-app" restarts everything; else the window
	// comes up. Windows doesn't pass this from a normal program to the elevated app, so the same commands also come
	// over the control port below.
	function secondInstance(event, argv, cwd, data) {
		const other = copies.otherCopy(process.execPath, argv[0], data);
		if (other === "waits") return;
		if (other) quitAll({ instead: other });
		else if (argv.includes("--quit")) quitAll();
		else if (argv.includes("--restart-app")) quitAll({ relaunch: true });
		else if (argv.includes(FIRST_START)) quitAll({ relaunch: true, test: true });
		else showWindow();
	}

	// Control port, this PC only: POST http://127.0.0.1:8001/restart, /reload or /quit with ?token=<app token>, so a script
	// (or Claude, developing) can restart the elevated app without admin rights or a UAC prompt.
	function startControlPort() {
		const http = require("node:http");
		const crypto = require("node:crypto");
		const same = given => {
			const a = Buffer.from(String(given || "")), b = Buffer.from(token);
			return a.length === b.length && crypto.timingSafeEqual(a, b);
		};
		const server = http.createServer((req, res) => {
			const url = new URL(req.url, "http://127.0.0.1");
			if (req.method === "GET" && url.pathname === "/copy") {  // which program this is, for the other copy
				res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ program: process.execPath }));
				return;
			}
			const action = { "/restart": "restart", "/quit": "quit", "/reload": "reload" }[url.pathname];
			if (req.method !== "POST" || !action) { res.writeHead(404).end(); return; }
			refreshToken();
			if (!same(url.searchParams.get("token"))) { res.writeHead(401).end(); return; }
			res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ ok: true, action }));
			// reload: only the window's page (after web-only changes), no restart and so no UAC prompt for the HUD.
			if (action === "reload") { for (const one of [win, touch && touch.win, touch && touch.test]) if (one) one.webContents.reloadIgnoringCache(); return; }
			setTimeout(() => quitAll({ relaunch: action === "restart" }), 100);
		});
		server.on("error", () => {});  // port taken: the tray menu still works
		server.listen(CONTROL_PORT, "127.0.0.1");
	}

	// Only the app's own pages may use the bridge (not some page a link might open).
	const trusted = event => {
		const url = (event.senderFrame && event.senderFrame.url) || "";
		return url.startsWith(`http://127.0.0.1:${backend.PORT}/`);
	};
	function handle(channel, fn) {
		ipcMain.handle(channel, (event, ...args) => {
			if (!trusted(event)) throw new Error("not allowed");
			return fn(...args);
		});
	}

	function registerBridge() {
		handle("starboard:state", () => supervisor.state());
		handle("starboard:restart", which => {
			if (!["server", "hud", "all"].includes(which)) throw new Error("unknown restart");
			if (which !== "hud") {  // the page reloads once the new server answers
				appLoaded = false;
				serverWasDown = false;
			}
			supervisor.restart(which);
			return true;
		});
		handle("starboard:stop", which => {
			if (!["server", "hud"].includes(which)) throw new Error("unknown stop");
			supervisor.stopOne(which);
			return true;
		});
		handle("starboard:start", which => {
			if (!["server", "hud"].includes(which)) throw new Error("unknown start");
			if (which === "server") appLoaded = false;  // the page loads again once the server answers
			supervisor.startOne(which);
			return true;
		});
		handle("starboard:updateState", () => updater ? updater.state : null);
		handle("starboard:updateCheck", async () => { if (updater) await updater.check(); return true; });
		// What goes wrong is in the state, which the page shows.
		handle("starboard:updateInstall", () => { installUpdate().catch(() => {}); return true; });
		handle("starboard:openLogs", () => shell.openPath(logsDir));
		handle("starboard:startHud", () => { supervisor.releaseHud(); return true; });
		handle("starboard:firstStartTest", on => { quitAll({ relaunch: true, test: Boolean(on) }); return true; });
		handle("starboard:quit", () => { quitAll(); return true; });
		handle("starboard:pickFile", async (options = {}) => {
			const result = await dialog.showOpenDialog(win, {
				title: options.title || "Choose a file",
				properties: ["openFile"],
				filters: options.name ? [{ name: options.name, extensions: [path.extname(options.name).slice(1) || "*"] }] : [],
			});
			return result.canceled ? null : result.filePaths[0];
		});
		handle("starboard:tasks", async () => ({
			hudTask: await hudTaskExists(),
			loginStart: app.getLoginItemSettings(loginItem()).openAtLogin,
			canImport: packaged || firstStart,  // from the source folder the settings are already the old folder's
			firstStart,
			packaged,
			version: app.getVersion(),  // app/package.json
		}));
		// One UAC prompt; after that the HUD starts as administrator without asking.
		handle("starboard:registerHudTask", async () => {
			try {
				testTask = await tasks.register(hudTaskSpec());
				return testTask;
			} catch (error) {
				return false;
			}
		});
		handle("starboard:touchState", () => touch.state());
		handle("starboard:touchApply", () => touch.update());
		handle("starboard:touchPreview", shape => touch.preview(shape));
		handle("starboard:touchShowApp", () => showWindow());  // Edit was tapped on the touchscreen
		handle("starboard:networkAllowed", () => tasks.networkAllowed());
		handle("starboard:allowNetwork", () => tasks.allowNetwork(backend.PORT).catch(() => false));
		// Off by default (user); a normal login start: the app needs no admin rights.
		handle("starboard:setLoginStart", on => {
			app.setLoginItemSettings({ ...loginItem(), openAtLogin: Boolean(on) });
			return app.getLoginItemSettings(loginItem()).openAtLogin;
		});
		handle("starboard:importFrom", async folder => {
			await supervisor.stop();
			appLoaded = false;
			let result;
			try {
				result = importFrom(folder, dataDir);
			} catch (error) {
				result = { copied: [], skipped: [], error: String(error.message || error) };
			}
			refreshToken();  // the imported one, if any
			startAll();
			return result;
		});
		handle("starboard:pickFolder", async (options = {}) => {
			const result = await dialog.showOpenDialog(win, { title: options.title || "Choose a folder", properties: ["openDirectory"] });
			return result.canceled ? null : result.filePaths[0];
		});
	}

	app.whenReady().then(async () => {
		// The lock first: a second start (also without admin rights) only hands its arguments to the running one.
		if (!locked && !process.argv.includes("--quit") && !process.argv.includes("--restart-app")) {
			// The other copy runs (the installed one while this is the source folder's, or the reverse): change over.
			locked = await copies.takeOver(process.execPath, {
				whoami: () => backend.runningCopy(CONTROL_PORT),
				quit: () => backend.control(CONTROL_PORT, "/quit", backend.ensureToken(path.join(userDir, "config.json"))),
				lock,
				sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
				now: () => Date.now(),
			});
			if (locked) prepare();
		}
		if (!locked) {
			app.quit();
			return;
		}
		if (process.argv.includes("--quit") || process.argv.includes("--restart-app")) {
			app.quit();  // nothing running to quit or restart
			return;
		}
		app.on("second-instance", secondInstance);

		// The whole Home page fits, with its setup bar and the note at the bottom; on a small screen as much as there is.
		const room = screen.getPrimaryDisplay().workAreaSize;
		win = new BrowserWindow({
			width: Math.min(1280, room.width), height: Math.min(970, room.height), title: "Starboard", backgroundColor: "#080b0f", autoHideMenuBar: true,
			// No Windows title bar: the web app's top bar is it, with the system buttons drawn over its right end in
			// the page's background colour (--bg in src/web/theme.css); 43 px: the top bar's 44 px in the app (.in-app) less its bottom line, which so runs under the buttons too.
			titleBarStyle: "hidden", titleBarOverlay: { color: "#080b0f", symbolColor: "#a0adb7", height: 43 },
			icon: path.join(iconDir, "starboard-icon-large.png"),
			webPreferences: { preload: path.join(__dirname, "preload.js"), contextIsolation: true, sandbox: true },
		});
		// Links to other sites (Settings, About) open in the user's browser.
		win.webContents.setWindowOpenHandler(({ url }) => {
			if (url.startsWith("https://")) shell.openExternal(url);
			return { action: "deny" };
		});
		win.on("page-title-updated", event => event.preventDefault());
		win.on("close", event => {
			if (!quitting) {  // closing keeps Starboard (and the overlay) running in the tray
				event.preventDefault();
				win.hide();
			}
		});
		win.loadURL(statusPage("Starting Starboard…", ""));

		const trayIcon = nativeImage.createFromPath(path.join(iconDir, "starboard-icon-small.png")).resize({ width: 16, height: 16 });
		tray = new Tray(trayIcon);
		tray.setToolTip("Starboard");
		tray.setContextMenu(Menu.buildFromTemplate([
			{ label: "Open Starboard", click: showWindow },
			{ type: "separator" },
			{ label: "Quit Starboard", click: quitAll },
		]));
		tray.on("click", showWindow);

		try {
			loadToken();
		} catch (error) {
			win.loadURL(statusPage("Starboard can't read its settings", String(error.message || error)));
			return;
		}
		const hud = new HudRunner({
			spec: hudTaskSpec(),
			taskExists: hudTaskExists,
			runTask: () => tasks.runTask(),
			endTask: () => tasks.endTask(),
			startElevated: spec => tasks.startElevated(spec),
			fetchRunning: () => { refreshToken(); return backend.hudRunning(token); },
			sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
			now: () => Date.now(),
		});
		supervisor = new Supervisor({
			spawn: (which, onExit) => {
				if (which === "hud") return hud.spawn(onExit);
				refreshToken();
				return backend.startProcess(cmds.server, path.join(logsDir, "server.log"), onExit);
			},
			kill: handle => handle.remote ? hud.kill(handle) : backend.treeKill(handle),
			readyCheck: backend.readyCheck,
			quitHud: () => { refreshToken(); return backend.quitHud(token); },
			sleep: ms => new Promise(resolve => setTimeout(resolve, ms)),
			now: () => Date.now(),
		});
		let touchSettings = {};
		touch = new TouchWindow({
			BrowserWindow, screen, preload: path.join(__dirname, "preload.js"),
			readSettings: () => {
				try {
					touchSettings = JSON.parse(fs.readFileSync(path.join(dataDir, "config.json"), "utf8")) || {};
				} catch (error) { /* no settings yet, or just being written: the last ones */ }
				return touchSettings;
			},
			url: (show, preview = "") => `http://127.0.0.1:${backend.PORT}/touch?show=${encodeURIComponent(show)}${preview && `&preview=${preview}`}&token=${encodeURIComponent(token)}`,
			changed: state => { if (win && !win.isDestroyed()) win.webContents.send("starboard:touch", state); },
		});
		supervisor.on("state", onState);
		registerBridge();
		startControlPort();
		startAll();
		watchGame();
		if (updater) {
			updater.cleanInstalled();  // the setup file this version came from
			updater.on("state", state => { if (win && !win.isDestroyed()) win.webContents.send("starboard:update", state); });
			setTimeout(() => updater.check(), 10000);
			setInterval(() => updater.check(), 6 * 3600 * 1000);
		}
	});

	app.on("before-quit", event => {
		if (!quitting) {
			event.preventDefault();
			quitAll();
		}
	});
	app.on("window-all-closed", () => {});  // the tray keeps Starboard running
}
