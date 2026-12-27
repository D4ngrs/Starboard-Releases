// First-run setup and app state, pure (tests/js/setup-logic.test.mjs); drawn by setup.js.

/** The setup steps with their state. `status`: /api/setup/status (null: not known yet); `tasks`: the app window's own
 *  state, null in a browser, phone or tablet, which can't do that step. */
export function setupSteps(status, tasks) {
	if (!status) return [];
	const steps = [
		{ id: "assets", label: "Game icons and font", needed: true, done: status.assets === "ok" },
		{ id: "passphrase", label: "Telemetry passphrase", needed: true, done: Boolean(status.passphrase_set) },
	];
	if (tasks) steps.push({ id: "hudTask", label: "Start without the admin prompt", done: Boolean(tasks.hudTask) });
	return steps;
}

export function unfinished(steps) {
	return steps.filter(step => !step.done);
}

/** Starboard can be used: every step it needs is done (the admin step is only a convenience). */
export function ready(steps) {
	return steps.length > 0 && steps.every(step => step.done || !step.needed);
}

/** Whether the setup screen comes before everything else. `finished`: setup was finished here once; `later`: put off
 *  for this start. */
export function needsWelcome(steps, { finished, later }) {
	if (later || !steps.length) return false;
	return !ready(steps) || (!finished && unfinished(steps).length > 0);
}

/** The screens of the setup guide, in order (setup-guide.js). The overlay's needs the app window, and only while it isn't allowed yet. */
export function guideScreens(status, tasks) {
	return ["welcome", "game", "switches", "passphrase", ...tasks && tasks.offersOverlay ? ["overlay"] : [], "ready"];
}

/** Where the guide opens: at its start, or at what is still missing once something is done. `again`: opened by hand. */
export function startScreen(status, tasks, again = false) {
	const [assets, passphrase] = setupSteps(status, null).map(step => step.done);
	if (!assets && !passphrase || again && assets && passphrase) return "welcome";
	return !assets ? "game" : !passphrase ? "switches" : guideScreens(status, tasks).includes("overlay") ? "overlay" : "ready";
}

/** What GET /api/setup/connection says, in words. `last`: on the guide's last screen, where nothing is left to do; `debug`: false
 *  while the game sends no performance values. */
export function connectionNote(state, { last = false, debug = null } = {}) {
	if (state === "ok" && debug === false) return { text: "Connected to your game, but “Game Telemetry Debug Info” is still set to No. Without it, Starboard can't show FPS, ping and server values.", state: "warn" };
	if (state === "ok") return { text: "Connected to your game", state: "good" };
	if (state === "wrong") return { text: "This passphrase doesn't match the one in your game. Please check it again, including the dashes. If you clicked “Regenerate”, the old passphrase no longer works.", state: "bad" };
	if (state === "asking") return { text: "Asking the game…", state: "" };
	if (state === "off" && last) return { text: "Starboard will connect automatically when you start the game.", state: "" };  // nothing is wrong
	if (state === "off") {
		return { text: "Your passphrase is saved, but Starboard can't reach the game. Check that it's running and that “Game Telemetry” is set to Yes. You can also continue and connect later.", state: "warn" };
	}
	return { text: "", state: "" };
}

/** The game installs to choose from: the found ones, and the saved one when it is somewhere else. */
export function choices(status) {
	const options = status.installs.map(item => ({ value: item.p4k, label: `${item.channel} (${item.p4k.replace(/[\\/]Data\.p4k$/i, "")})` }));
	const saved = status.game_p4k;
	if (saved && !options.some(option => option.value === saved)) options.push({ value: saved, label: saved.replace(/[\\/]Data\.p4k$/i, "") });
	return { options, selected: saved || (options.length ? options[0].value : "") };
}

/** The version, marked when it runs from the source folder ("" without the app window). */
export function versionText(tasks) {
	if (!tasks || !tasks.version) return "";
	return tasks.packaged ? tasks.version : `${tasks.version} · development`;
}

/** The update line in Settings and its button ("" for none). `state`: app/updater.js, null where nothing updates. */
export function updateText(state) {
	if (!state) return { note: "", action: "" };
	const { status, version, error } = state;
	const check = "Check for updates";
	if (status === "available") return error ? { note: `Not updated: ${error}`, action: "Try again" } : { note: `Starboard ${version} is available`, action: "Update" };
	if (status === "downloading") return { note: `Downloading ${version}: ${Math.floor(state.progress * 100)}%`, action: "" };
	if (status === "ready") return { note: `Installing ${version}…`, action: "" };
	if (status === "checking") return { note: "Checking…", action: "" };
	if (status === "current") return { note: "Up to date", action: check };
	if (status === "error") return { note: `Couldn't check: ${error}`, action: check };
	return { note: "", action: check };
}

/** Whether the popup asks about an update now. Not for small fixes (`ask`, app/updater.js), once
 *  per version (`later`: the one put off); never over the game (its
 *  overlay would close) or the setup screen. */
export function asksForUpdate(state, { later, game, welcome }) {
	return Boolean(state) && state.status === "available" && state.ask && !state.error && state.version !== later && !game && !welcome;
}

/** The points of a version's notes, as plain text. */
export function noteLines(text) {
	return String(text || "").split(/\r?\n/).map(line => line.replace(/^\s*[-*]\s+/, "").trim()).filter(Boolean);
}

/** src/web/CHANGELOG.md -> [{version, date, notes}], newest first. */
export function changelog(text) {
	return text.split(/^## /m).slice(1).map(part => {
		const [, version, date] = /^(\S+) \(([^,)]+)/.exec(part) || [];
		return { version, date, notes: noteLines(part.slice(part.indexOf("\n"))) };
	});
}

export function uptime(seconds) {
	const minutes = Math.floor(seconds / 60);
	if (minutes < 1) return "";
	if (minutes < 60) return `${minutes} min`;
	return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

/** The overlay's line: it runs with the game, so being off isn't a fault. `processes`: the supervisor's state. */
export function overlayText({ hud, game, hudMode }, now, heard) {
	if (hud.status !== "stopped") return processText(hud, now, heard);
	return { text: game && hudMode === "off" ? "Stopped until the next game start" : "Off, starts with the game", state: "idle" };
}

/** One line for a process of the supervisor. `heard`: false while the server hasn't heard from it yet (the overlay). */
export function processText(process, now, heard = true) {
	if (process.status === "running") {
		if (!heard) return { text: "Starting…", state: "warn" };
		const up = uptime((now - process.since) / 1000);
		return { text: up ? `Running · ${up}` : "Running", state: "good" };
	}
	if (process.status === "starting") return { text: process.error ? `Starting again: ${process.error}` : "Starting…", state: "warn" };
	if (process.status === "crashed") return { text: process.error ? `Stopped: ${process.error}` : "Stopped", state: "bad" };
	return { text: "Stopped", state: "idle" };
}
