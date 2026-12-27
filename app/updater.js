// The installed app's updates: asks GitHub for the releases, downloads the newest one's setup file and checks it before
// main.js runs it. Nothing about the user or this PC is sent. Only files from DOWNLOADS are ever taken.
const crypto = require("node:crypto");
const { EventEmitter } = require("node:events");
const fs = require("node:fs");
const path = require("node:path");

const REPO = "D4ngrs/Starboard-Releases";
const RELEASES = `https://api.github.com/repos/${REPO}/releases?per_page=50`;
const DOWNLOADS = `https://github.com/${REPO}/releases/download/`;
const HEADERS = { "User-Agent": "Starboard", Accept: "application/vnd.github+json" };

function newer(a, b) {
	const [x, y] = [a, b].map(version => version.split(".").map(Number));
	for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i];
	return false;
}

const IMPORTANT = "<!-- important -->";  // in a release's text (scripts/publish_release.ps1): a fix that asks too

// GitHub's list of releases -> the newest one as {version, url, name, size, sha256, missed, ask}, null when none is
// newer. missed: [{version, notes}] of every newer release, newest first. ask: worth a popup, which is a new first or
// middle number or an important fix. Throws when the newest can't be used.
function updateFrom(list, current) {
	const found = list
		.filter(item => !item.draft && !item.prerelease)
		.map(item => ({ item, version: (/^v(\d+\.\d+\.\d+)$/.exec(item.tag_name || "") || [])[1] }))
		.filter(({ version }) => version && newer(version, current))
		.sort((a, b) => newer(a.version, b.version) ? -1 : 1);
	if (!found.length) return null;
	const { item, version } = found[0];
	const name = `Starboard-Setup-${version}.exe`;
	const asset = (item.assets || []).find(entry => entry.name === name);
	const sha256 = /^sha256:([0-9a-f]{64})$/.exec((asset && asset.digest) || "");
	if (!asset || !sha256 || asset.browser_download_url !== `${DOWNLOADS}v${version}/${name}`) throw new Error("the release isn't complete");
	const feature = text => text.split(".").slice(0, 2).join(".");
	return {
		version, name, url: asset.browser_download_url, size: asset.size, sha256: sha256[1],
		missed: found.map(entry => ({ version: entry.version, notes: String(entry.item.body || "").replace(IMPORTANT, "").trim() })),
		ask: feature(version) !== feature(current) || found.some(entry => String(entry.item.body || "").includes(IMPORTANT)),
	};
}

class Updater extends EventEmitter {
	// current: this version; dir: only for downloads, emptied by clean(); fetch: Node's
	constructor({ current, dir, fetch }) {
		super();
		Object.assign(this, { current, dir, fetch, release: null, busy: false, state: { status: "idle" } });
	}

	set(state) {
		this.state = state;
		this.emit("state", state);
	}

	found(extra = {}) {
		this.set({ status: "available", version: this.release.version, missed: this.release.missed, ask: this.release.ask, ...extra });
	}

	async check() {
		if (this.busy) return;
		this.busy = true;
		if (!this.release) this.set({ status: "checking" });
		try {
			const response = await this.fetch(RELEASES, { headers: HEADERS, signal: AbortSignal.timeout(15000) });
			if (response.status === 404) throw new Error("no release found");
			if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
			this.release = updateFrom(await response.json(), this.current);
			if (this.release) this.found();
			else this.set({ status: "current" });
		} catch (error) {
			if (this.release) this.found();  // found earlier: still there
			else this.set({ status: "error", error: error instanceof TypeError || error.name === "TimeoutError" ? "GitHub can't be reached" : error.message });
		} finally {
			this.busy = false;
		}
	}

	// -> the checked setup file's path
	async download() {
		if (this.busy) throw new Error("already busy");
		if (!this.release) throw new Error("no update found");
		this.busy = true;
		const { version, name, url, size, sha256 } = this.release;
		const file = path.join(this.dir, name), part = `${file}.part`;
		try {
			this.clean();
			fs.mkdirSync(this.dir, { recursive: true });
			this.set({ status: "downloading", version, progress: 0 });
			const response = await this.fetch(url, { headers: { "User-Agent": "Starboard" } });
			if (!response.ok) throw new Error(`GitHub answered ${response.status}`);
			const hash = crypto.createHash("sha256");
			const out = fs.openSync(part, "w");
			let got = 0, shown = 0;
			try {
				for await (const chunk of response.body) {
					got += chunk.length;
					if (got > size) break;
					hash.update(chunk);
					fs.writeSync(out, chunk);
					const progress = got / size;
					if (progress - shown >= 0.01 || progress === 1) this.set({ status: "downloading", version, progress: shown = progress });
				}
			} finally {
				fs.closeSync(out);
			}
			if (got !== size || hash.digest("hex") !== sha256) throw new Error("the download was damaged");
			fs.renameSync(part, file);
			this.set({ status: "ready", version });
			return file;
		} catch (error) {
			this.clean();
			this.found({ error: error instanceof TypeError ? "the download stopped" : error.message });
			throw error;
		} finally {
			this.busy = false;
		}
	}

	// -> false while a file is still in use
	clean() {
		try {
			fs.rmSync(this.dir, { recursive: true, force: true });
			fs.mkdirSync(this.dir, { recursive: true });
			return true;
		} catch (error) {
			return false;
		}
	}

	// At the start: the setup file this version came from goes. The installer may still be running then, which keeps it in
	// use, so it tries again. Never while an update is being downloaded or installed.
	async cleanInstalled({ tries = 20, wait = 30000 } = {}) {
		for (let i = 0; i < tries; i++) {
			if (this.busy && this.state.status !== "checking" || this.state.status === "ready") return false;
			if (this.clean()) return true;
			await new Promise(resolve => setTimeout(resolve, wait).unref());
		}
		return false;
	}
}

module.exports = { Updater, newer, updateFrom, DOWNLOADS };
