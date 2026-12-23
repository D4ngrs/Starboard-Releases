// Run by tests/test_snap_js.py with Node. The app shell's supervisor (plan 2026-12-21-starboard-desktop-app.md,
// Task 5) with fake processes and a fake clock: no real process is started.
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { Supervisor } = require("../../app/supervisor.js");

function world({ ready = () => true, hudIgnoresQuit = false } = {}) {
	const w = { t: 0, log: [], procs: [], quitCalls: 0 };
	w.deps = {
		now: () => w.t,
		sleep: async ms => { w.t += ms; await null; },
		spawn: (which, onExit) => {
			const proc = { which, pid: w.procs.length + 1, alive: true, exit: (code = 1, err = "") => { proc.alive = false; onExit(code, err); } };
			w.procs.push(proc);
			w.log.push(`start ${which}`);
			return proc;
		},
		kill: proc => { w.log.push(`kill ${proc.which}`); if (proc.alive) proc.exit(1, ""); },
		readyCheck: async () => ready(w),
		quitHud: async () => {
			w.quitCalls++;
			w.log.push("quit hud");
			const hud = w.procs.filter(p => p.which === "hud" && p.alive).pop();
			if (hud && !hudIgnoresQuit) hud.exit(0, "");
		},
	};
	w.live = which => w.procs.filter(p => p.which === which && p.alive);
	return w;
}

// The game runs, so the overlay is wanted.
function inGame(w) {
	const s = new Supervisor(w.deps);
	s.setGame(true);
	return s;
}

const settle = async () => { for (let i = 0; i < 50; i++) await null; };

// Starts the server first and the HUD only once the server answers.
{
	let answers = 0;
	const w = world({ ready: () => ++answers >= 3 });
	const s = inGame(w);
	await s.start();
	assert.deepEqual(w.log, ["start server", "start hud"]);
	assert.equal(answers, 3);
	assert.equal(s.state().server.status, "running");
	assert.equal(s.state().hud.status, "running");
}

// First run: the HUD (and its admin prompt) waits until setup is finished; a server restart keeps it waiting.
{
	const w = world();
	const s = inGame(w);
	await s.start({ holdHud: true });
	assert.deepEqual(w.log, ["start server"]);
	assert.equal(s.state().hud.status, "stopped");
	await s.restart("server");
	assert.equal(w.live("hud").length, 0);
	w.live("server")[0].exit(1, "boom");
	await settle();
	assert.equal(w.live("server").length, 1);
	assert.equal(w.live("hud").length, 0);
	s.releaseHud();
	assert.equal(w.live("hud").length, 1);
	s.releaseHud();  // every page load asks: only the first does something
	assert.equal(w.live("hud").length, 1);
}

// A HUD that dies is started again after 1 s; the state goes through "starting".
{
	const w = world();
	const s = inGame(w);
	const seen = [];
	s.on("state", state => seen.push(state.hud.status));
	await s.start();
	const t0 = w.t;
	w.live("hud")[0].exit(1, "boom");
	await settle();
	assert.equal(w.live("hud").length, 1);
	assert.equal(w.t - t0, 1000);
	assert.ok(seen.includes("starting"));
	assert.equal(s.state().hud.status, "running");
}

// Back-off 1, 2, 4, 8 s; the 5th exit within 120 s gives up: crashed, with the error, no 6th start.
{
	const w = world();
	const s = inGame(w);
	await s.start();
	const t0 = w.t;
	for (let i = 0; i < 5; i++) {
		w.live("hud")[0].exit(1, `fail ${i}`);
		await settle();
	}
	assert.equal(w.procs.filter(p => p.which === "hud").length, 5);
	assert.equal(w.live("hud").length, 0);
	assert.equal(w.t - t0, 1000 + 2000 + 4000 + 8000);
	assert.equal(s.state().hud.status, "crashed");
	assert.equal(s.state().hud.error, "fail 4");
	// A restart from the App tab resets the count.
	await s.restart("hud");
	assert.equal(s.state().hud.status, "running");
	assert.equal(w.live("hud").length, 1);
}

// Port taken (review focus 1): a server that exits at once ends as crashed with its last error line, and no HUD.
{
	const w = world({ ready: () => false });
	w.deps.spawn = ((spawn) => (which, onExit) => {
		const proc = spawn(which, onExit);
		if (which === "server") queueMicrotask(() => proc.exit(1, "ERROR: [Errno 10048] address already in use"));
		return proc;
	})(w.deps.spawn);
	const s = inGame(w);
	await s.start();
	await settle();
	assert.equal(s.state().server.status, "crashed");
	assert.match(s.state().server.error, /address already in use/);
	assert.equal(w.procs.filter(p => p.which === "hud").length, 0);
}

// A server that never answers: crashed after 20 s, killed, no HUD.
{
	const w = world({ ready: () => false });
	const s = inGame(w);
	await s.start();
	assert.equal(s.state().server.status, "crashed");
	assert.match(s.state().server.error, /didn't answer/);
	assert.ok(w.t >= 20000 && w.t < 22000);
	assert.equal(w.procs.filter(p => p.which === "hud").length, 0);
}

// Restarting the server restarts the HUD after it (restart rule), in this order.
{
	const w = world();
	const s = inGame(w);
	await s.start();
	w.log.length = 0;
	await s.restart("server");
	assert.deepEqual(w.log, ["quit hud", "kill server", "start server", "start hud"]);
	assert.equal(w.live("server").length, 1);
	assert.equal(w.live("hud").length, 1);
}

// Restarting the HUD leaves the server alone.
{
	const w = world();
	const s = inGame(w);
	await s.start();
	w.log.length = 0;
	await s.restart("hud");
	assert.deepEqual(w.log, ["quit hud", "start hud"]);
}

// Quit with a HUD that ignores the quit request (review focus 5): tree kill after 5 s, nothing left, no restarts.
{
	const w = world({ hudIgnoresQuit: true });
	const s = inGame(w);
	await s.start();
	const t0 = w.t;
	await s.stop();
	await settle();
	assert.equal(w.live("hud").length + w.live("server").length, 0);
	assert.ok(w.t - t0 >= 5000 && w.t - t0 < 6000);
	assert.ok(w.log.includes("kill hud"));
	assert.equal(s.state().hud.status, "stopped");
	assert.equal(s.state().server.status, "stopped");
	assert.equal(w.procs.length, 2);
}

// UAC declined for the HUD: crashed at once, no retry (no prompt loop).
{
	const w = world();
	const s = inGame(w);
	await s.start();
	w.live("hud")[0].exit("declined", "Admin rights declined");
	await settle();
	assert.equal(s.state().hud.status, "crashed");
	assert.equal(w.procs.filter(p => p.which === "hud").length, 1);
}

// The overlay comes and goes with the game (user, 2026-12-22); the server runs all the time.
{
	const w = world();
	const s = new Supervisor(w.deps);
	await s.start();
	assert.deepEqual(w.log, ["start server"]);
	assert.deepEqual([s.state().hud.status, s.state().game, s.state().hudMode], ["stopped", false, "auto"]);
	s.setGame(true);
	await settle();
	assert.equal(w.live("hud").length, 1);
	s.setGame(true);
	await settle();
	assert.equal(w.procs.length, 2);
	s.setGame(false);
	await settle();
	assert.equal(w.live("hud").length, 0);
	assert.equal(w.live("server").length, 1);
	assert.equal(s.state().hud.status, "stopped");
	assert.ok(!w.log.includes("kill hud"));
	// A server restart without the game brings no overlay.
	await s.restart("server");
	await settle();
	assert.equal(w.live("hud").length, 0);
}

// Stopped by hand: stays off through a server restart, until the next game start.
{
	const w = world();
	const s = inGame(w);
	await s.start();
	await s.stopOne("hud");
	assert.equal(w.live("hud").length, 0);
	await s.restart("server");
	await settle();
	assert.equal(w.live("hud").length, 0);
	assert.equal(s.state().hudMode, "off");
	s.setGame(false);
	s.setGame(true);
	await settle();
	assert.equal(w.live("hud").length, 1);
}

// Started by hand without the game: runs, and closes when a game that came later closes.
{
	const w = world();
	const s = new Supervisor(w.deps);
	await s.start();
	await s.startOne("hud");
	assert.equal(w.live("hud").length, 1);
	s.setGame(true);
	await settle();
	assert.equal(w.procs.length, 2);
	s.setGame(false);
	await settle();
	assert.equal(w.live("hud").length, 0);
}

// The game closes while a crashed overlay waits for its next try: no next try.
{
	const w = world();
	let wake;
	const s = inGame(w);
	await s.start();
	const sleep = w.deps.sleep;
	w.deps.sleep = ms => ms === 1000 ? new Promise(resolve => { wake = resolve; }) : sleep(ms);
	w.live("hud")[0].exit(1, "boom");
	await settle();
	s.setGame(false);
	await settle();
	wake();
	await settle();
	assert.equal(w.live("hud").length, 0);
	assert.equal(s.state().hud.status, "stopped");
}

// An overlay that was given up on is tried again at the next game start.
{
	const w = world();
	const s = inGame(w);
	await s.start();
	w.live("hud")[0].exit("declined", "Admin rights declined");
	await settle();
	s.setGame(false);
	await settle();
	s.setGame(true);
	await settle();
	assert.equal(w.live("hud").length, 1);
}

// Stopping the server stops the overlay first; starting it brings both back; the game's start alone doesn't.
{
	const w = world();
	const s = inGame(w);
	await s.start();
	w.log.length = 0;
	await s.stopOne("server");
	await settle();
	assert.deepEqual(w.log, ["quit hud", "kill server"]);
	assert.deepEqual([s.state().server.status, s.state().hud.status], ["stopped", "stopped"]);
	s.setGame(false);
	s.setGame(true);
	await settle();
	assert.equal(w.live("hud").length + w.live("server").length, 0);
	await s.startOne("server");
	await settle();
	assert.equal(w.live("server").length, 1);
	assert.equal(w.live("hud").length, 1);
}

console.log("supervisor ok");
