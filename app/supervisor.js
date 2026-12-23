// Starboard's supervisor (spec 2026-12-21-desktop-app-design.md, "Supervision and control"): starts the server,
// waits until it answers; the HUD (the in-game overlay) comes and goes with the game (setGame, user 2026-12-22) unless
// the user starts or stops it by hand; restarts a process that dies with a back-off and
// gives up after repeated crashes; restarts in the order the restart rule needs (server, then HUD). Every outside
// effect is injected, so tests run it with fake processes and a fake clock:
//   spawn(which, onExit(code, lastErrorLine)) -> handle    kill(handle)    readyCheck() -> Promise<bool>
//   quitHud() -> Promise    sleep(ms) -> Promise    now() -> ms
const { EventEmitter } = require("node:events");

const BACKOFF = [1000, 2000, 4000, 8000, 16000];
const CRASH_WINDOW = 120000;  // 5 exits within 2 minutes: give up
const GIVE_UP = 5;
const READY_MS = 20000;
const QUIT_MS = 5000;  // the HUD gets this long to quit by itself, then its process tree is killed
const KILL_WAIT_MS = 3000;
const POLL_MS = 100;
const READY_POLL_MS = 250;

function blank() {
	return { status: "stopped", since: 0, error: null, handle: null, alive: false, expected: false, exits: [] };
}

class Supervisor extends EventEmitter {
	constructor(deps) {
		super();
		this.d = deps;
		this.p = { server: blank(), hud: blank() };
		this.stopping = false;
		this.holdHud = false;  // first run: no HUD (and no admin prompt) before setup is finished
		this.game = false;     // Star Citizen runs
		this.hudMode = "auto"; // with the game; "on"/"off": the user's choice, until the game starts or closes
		this.busy = 0;         // a restart or server stop is under way, which decides about the HUD at its end
		this.syncing = false;
	}

	state() {
		const pick = p => ({ status: p.status, since: p.since, error: p.error });
		return { server: pick(this.p.server), hud: pick(this.p.hud), game: this.game, hudMode: this.hudMode };
	}

	set(which, status, error = null) {
		const p = this.p[which];
		p.status = status;
		p.since = this.d.now();
		p.error = error;
		this.emit("state", this.state());
	}

	async start({ holdHud = false } = {}) {
		this.stopping = false;
		this.holdHud = holdHud;
		if (await this.startServer()) await this.syncHud();
	}

	// Setup is finished: the HUD that start() held back. Nothing when it wasn't held.
	releaseHud() {
		if (!this.holdHud) return;
		this.holdHud = false;
		this.syncHud();
	}

	// The game started or closed: the HUD follows, and an earlier choice or give-up is forgotten.
	setGame(on) {
		if (on === this.game) return;
		this.game = on;
		this.hudMode = "auto";
		this.forgetCrashes("hud");
		this.emit("state", this.state());
		this.syncHud();
	}

	forgetCrashes(which) {
		const p = this.p[which];
		p.exits = [];
		if (p.status === "crashed" && !p.alive) this.set(which, "stopped");
	}

	hudWanted() {
		return !this.holdHud && (this.hudMode === "on" || (this.hudMode === "auto" && this.game));
	}

	// Brings the HUD to what is wanted now, also when that changes while it stops.
	async syncHud() {
		if (this.syncing || this.busy) return;
		this.syncing = true;
		try {
			while (!this.stopping && !this.busy) {
				const p = this.p.hud, wanted = this.hudWanted();
				if (wanted && !p.alive && p.status === "stopped" && this.p.server.status === "running") this.spawnProc("hud");
				else if (!wanted && (p.alive || p.status === "starting")) await this.stopProc("hud");
				else return;
			}
		} finally {
			this.syncing = false;
		}
	}

	spawnProc(which) {
		const p = this.p[which];
		p.expected = false;
		p.alive = true;
		this.set(which, "starting");
		const handle = this.d.spawn(which, (code, err) => this.exited(which, handle, code, err));
		p.handle = handle;
		if (which === "hud" && p.alive) this.set(which, "running");
		return handle;
	}

	// The server, then up to READY_MS for its first answer. False when it died or never answered.
	async startServer() {
		const p = this.p.server;
		const handle = this.spawnProc("server");
		const t0 = this.d.now();
		while (this.d.now() - t0 < READY_MS) {
			if (p.handle !== handle || !p.alive) return false;
			let ready = false;
			try {
				ready = await this.d.readyCheck();
			} catch (error) {
				ready = false;
			}
			if (p.handle !== handle || !p.alive) return false;
			if (ready) {
				this.set("server", "running");
				return true;
			}
			await this.d.sleep(READY_POLL_MS);
		}
		this.set("server", "crashed", `The server didn't answer within ${READY_MS / 1000} s`);
		p.expected = true;
		this.d.kill(handle);
		return false;
	}

	async exited(which, handle, code, err) {
		const p = this.p[which];
		if (p.handle !== handle) return;
		p.alive = false;
		if (p.expected || this.stopping) {
			if (p.status !== "crashed") this.set(which, "stopped");
			return;
		}
		if (code === "declined") {  // UAC said no: asking again at once would only repeat the prompt
			this.set(which, "crashed", err || "Admin rights declined");
			return;
		}
		const now = this.d.now();
		p.exits = [...p.exits.filter(t => now - t < CRASH_WINDOW), now];
		const error = err || `exited with code ${code}`;
		if (p.exits.length >= GIVE_UP) {
			this.set(which, "crashed", error);
			return;
		}
		this.set(which, "starting", error);
		await this.d.sleep(BACKOFF[p.exits.length - 1]);
		if (this.stopping || p.handle !== handle || p.expected) return;
		if (which === "server") {
			if (await this.startServer()) await this.syncHud();
		} else {
			this.spawnProc("hud");
		}
	}

	async waitGone(p, ms) {
		const t0 = this.d.now();
		while (p.alive && this.d.now() - t0 < ms) await this.d.sleep(POLL_MS);
	}

	async stopProc(which) {
		const p = this.p[which], handle = p.handle;
		p.expected = true;  // also ends the wait for a next try
		if (p.alive) {
			if (which === "hud") {
				try {
					await this.d.quitHud();
				} catch (error) {
					// not answering: killed below
				}
				await this.waitGone(p, QUIT_MS);
			}
			if (p.alive) {
				this.d.kill(p.handle);
				await this.waitGone(p, KILL_WAIT_MS);
			}
		}
		if (p.handle === handle) this.set(which, "stopped");
	}

	// From the App tab: "hud", "server" or "all". A restart forgets earlier crashes.
	async restart(which) {
		this.stopping = false;
		this.p.hud.exits = [];
		this.busy++;
		try {
			await this.stopProc("hud");
			if (which === "hud") {
				this.holdHud = false;
				this.hudMode = this.game ? "auto" : "on";
			} else {
				this.p.server.exits = [];
				await this.stopProc("server");
				await this.startServer();
			}
		} finally {
			this.busy--;
		}
		await this.syncHud();
	}

	// Stopped by hand: the HUD until the next game start, the server (and the HUD with it) until startOne().
	async stopOne(which) {
		if (which === "hud") {
			this.hudMode = "off";
			await this.syncHud();
			return;
		}
		this.busy++;
		try {
			await this.stopProc("hud");
			await this.stopProc("server");
		} finally {
			this.busy--;
		}
	}

	async startOne(which) {
		if (which === "hud") return this.restart("hud");
		return this.restart("server");
	}

	async stop() {
		this.stopping = true;
		await this.stopProc("hud");
		await this.stopProc("server");
	}
}

module.exports = { Supervisor };
