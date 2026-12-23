// Two copies of Starboard on one PC: the installed one and the source folder's (development). They share the user's
// settings, so a change can be tried without installing it. Only one runs at a time: starting one closes the other.
const fs = require("node:fs");
const path = require("node:path");

const FILES = ["config.json", "layouts.json"];
const STAMP = /^\d{4}-\d\d-\d\d \d\d-\d\d-\d\d$/;

// `shared`: the installed app's data folder. The source copy uses it as soon as it has settings, else its own folder.
function chooseDataDir({ packaged, firstStart, repo, shared, testDir }) {
	if (firstStart) return testDir;
	if (packaged || fs.existsSync(path.join(shared, "config.json"))) return shared;
	return repo;
}

// The HUD starts through its Windows task, which can't pass a folder: it reads it here (src/app_paths.py).
function writeHudDataDir(repo, dataDir) {
	const file = path.join(repo, ".hud-data-dir");
	if (dataDir === repo) fs.rmSync(file, { force: true });
	else fs.writeFileSync(file, dataDir);
}

// Copies the settings to backups/<date time>, unless they are as in the newest backup. Returns its name or null.
function backup(dataDir, date = new Date(), keep = 30) {
	const root = path.join(dataDir, "backups");
	const present = FILES.filter(name => fs.existsSync(path.join(dataDir, name)));
	if (!present.length) return null;
	const list = () => fs.existsSync(root) ? fs.readdirSync(root).filter(name => STAMP.test(name)).sort() : [];
	const newest = list().pop();
	const same = name => {
		const old = path.join(root, newest, name);
		return fs.existsSync(old) && fs.readFileSync(old).equals(fs.readFileSync(path.join(dataDir, name)));
	};
	if (newest && present.every(same)) return null;
	const two = n => String(n).padStart(2, "0");
	const stamp = `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}-${two(date.getMinutes())}-${two(date.getSeconds())}`;
	fs.mkdirSync(path.join(root, stamp), { recursive: true });
	for (const name of present) fs.copyFileSync(path.join(dataDir, name), path.join(root, stamp, name));
	for (const name of list().slice(0, -keep)) fs.rmSync(path.join(root, name), { recursive: true, force: true });
	return stamp;
}

const sameFile = (a, b) => path.win32.normalize(String(a)).toLowerCase() === path.win32.normalize(String(b)).toLowerCase();

// In the running copy, when another start comes in: null (the same copy: show the window), "waits" (the other copy
// closes this one itself) or {execPath, args} to start in its place (an installed 0.1.2 or older only gives up).
function otherCopy(own, started, data) {
	if (!started || sameFile(own, started)) return null;
	if (data && data.takesOver) return "waits";
	return path.win32.basename(started).toLowerCase() === "starboard.exe" ? { execPath: started, args: [] } : null;
}

// In the starting copy, when another Starboard runs: closes it if it is the other copy. True once this one may run.
// deps: whoami() -> the running copy's program, quit(), lock() -> bool, sleep(ms), now()
async function takeOver(own, deps) {
	const running = await deps.whoami();
	if (!running || sameFile(own, running)) return false;
	const answer = await deps.quit();
	if (answer && answer.status !== 200) return false;
	const t0 = deps.now();
	while (deps.now() - t0 < 30000) {
		await deps.sleep(500);
		if (!await deps.whoami() && deps.lock()) return true;
	}
	return false;
}

module.exports = { backup, chooseDataDir, otherCopy, takeOver, writeHudDataDir };
