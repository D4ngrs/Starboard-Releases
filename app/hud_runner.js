// The HUD as the supervisor sees it, now that it runs as administrator apart from the app: started through the
// "Starboard HUD" task (or one UAC prompt without it), and watched through the server, which knows from the HUD's
// heartbeat whether it runs (GET /api/hud/control -> running). spawn/kill match the supervisor's process interface.
const START_MS = 30000;  // to show up after the start (a UAC prompt may be open)
const GONE_MS = 4000;    // no heartbeat for this long after it ran: it stopped
const POLL_MS = 1000;

class HudRunner {
	// deps: spec, taskExists(), runTask(), endTask(), startElevated(spec), fetchRunning(), sleep(ms), now()
	constructor(deps) {
		this.d = deps;
	}

	spawn(onExit) {
		const handle = { pid: null, remote: true, ended: false, killed: false };
		const end = (code, error) => {
			if (handle.ended) return;
			handle.ended = true;
			onExit(code, error);
		};
		handle.end = end;
		this.watch(handle, end);
		return handle;
	}

	async watch(handle, end) {
		try {
			if (await this.d.taskExists()) await this.d.runTask();
			else await this.d.startElevated(this.d.spec);
		} catch (error) {
			end("declined", String(error.message || error));
			return;
		}
		const t0 = this.d.now();
		let lastSeen = null;
		while (!handle.ended) {
			await this.d.sleep(POLL_MS);
			if (handle.killed) return end(-1, "");
			let running = false;
			try {
				running = await this.d.fetchRunning();
			} catch (error) {
				running = false;
			}
			const now = this.d.now();
			if (running) lastSeen = now;
			else if (lastSeen === null && now - t0 >= START_MS) return end(-1, "The overlay didn't start");
			else if (lastSeen !== null && now - lastSeen >= GONE_MS) return end(-1, "The overlay stopped");
		}
	}

	kill(handle) {
		handle.killed = true;
		Promise.resolve(this.d.endTask()).catch(() => {}).finally(() => handle.end(-1, ""));
	}
}

module.exports = { HudRunner };
