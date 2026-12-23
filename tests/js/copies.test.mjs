// Run by tests/test_snap_js.py with Node. Two copies of Starboard on one PC (app/copies.js): the installed one and the
// source folder's share the settings, one closes the other, and the source one backs the settings up first.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { backup, chooseDataDir, otherCopy, takeOver, writeHudDataDir } = require("../../app/copies.js");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "starboard-copies-"));
const repo = path.join(tmp, "repo"), shared = path.join(tmp, "Starboard"), testDir = path.join(tmp, "test");
fs.mkdirSync(repo); fs.mkdirSync(shared);

// Which settings: the installed app's as soon as there are any; the source folder's own without an installed app.
assert.equal(chooseDataDir({ packaged: false, firstStart: false, repo, shared, testDir }), repo);
fs.writeFileSync(path.join(shared, "config.json"), "{}");
assert.equal(chooseDataDir({ packaged: false, firstStart: false, repo, shared, testDir }), shared);
assert.equal(chooseDataDir({ packaged: true, firstStart: false, repo, shared, testDir }), shared);
assert.equal(chooseDataDir({ packaged: false, firstStart: true, repo, shared, testDir }), testDir);

// The HUD's task can't be given a folder at each start: a file in the source folder names it.
writeHudDataDir(repo, shared);
assert.equal(fs.readFileSync(path.join(repo, ".hud-data-dir"), "utf8"), shared);
writeHudDataDir(repo, repo);
assert.equal(fs.existsSync(path.join(repo, ".hud-data-dir")), false);

// Backups: a copy of both files, none when nothing changed since the last, only the newest ones kept.
{
	const files = dir => fs.readdirSync(path.join(shared, "backups", dir)).sort();
	const list = () => fs.readdirSync(path.join(shared, "backups")).sort();
	fs.writeFileSync(path.join(shared, "layouts.json"), "1");
	assert.equal(backup(shared, new Date(2026, 11, 22, 11, 5, 9)), "2026-12-22 11-05-09");
	assert.deepEqual(files("2026-12-22 11-05-09"), ["config.json", "layouts.json"]);
	assert.equal(backup(shared, new Date(2026, 11, 22, 11, 6, 0)), null);
	for (let i = 0; i < 5; i++) {
		fs.writeFileSync(path.join(shared, "layouts.json"), `changed ${i}`);
		backup(shared, new Date(2026, 11, 22, 12, i, 0), 3);
	}
	assert.deepEqual(list(), ["2026-12-22 12-02-00", "2026-12-22 12-03-00", "2026-12-22 12-04-00"]);
	assert.equal(fs.readFileSync(path.join(shared, "backups", "2026-12-22 12-04-00", "layouts.json"), "utf8"), "changed 4");
	fs.mkdirSync(path.join(shared, "backups", "my own"));  // not one of ours: never removed
	fs.writeFileSync(path.join(shared, "layouts.json"), "again");
	backup(shared, new Date(2026, 11, 22, 13, 0, 0), 1);
	assert.deepEqual(list(), ["2026-12-22 13-00-00", "my own"]);
}

// A second start seen by the running copy: which program to change over to, null for the same copy.
const installed = "C:\\Program Files\\Starboard\\Starboard.exe", dev = "D:\\repo\\app\\electron.exe";
assert.equal(otherCopy(installed, installed.toUpperCase(), null), null);
assert.deepEqual(otherCopy(dev, installed, null), { execPath: installed, args: [] });  // 0.1.2 and older say nothing
assert.equal(otherCopy(dev, dev, null), null);
assert.equal(otherCopy(installed, dev, { takesOver: true }), "waits");  // it closes this one itself
assert.equal(otherCopy(dev, "C:\\Windows\\notepad.exe", null), null);

// The starting copy: closes the running one when it is the other copy, then gets the lock.
{
	const world = running => {
		const w = { t: 0, quits: 0, running };
		return Object.assign(w, {
			whoami: async () => w.running,
			quit: async () => { w.quits++; w.running = null; },
			lock: () => w.running === null,
			sleep: async ms => { w.t += ms; }, now: () => w.t,
		});
	};
	let w = world(installed);
	assert.equal(await takeOver(dev, w), true);
	assert.equal(w.quits, 1);
	w = world(dev);
	assert.equal(await takeOver(dev, w), false);
	assert.equal(w.quits, 0);
	w = world(installed);
	w.quit = async () => { w.quits++; };  // doesn't go
	assert.equal(await takeOver(dev, w), false);
	assert.ok(w.t <= 31000);
	w = world(installed);
	w.quit = async () => ({ status: 401 });  // refuses: no waiting
	assert.equal(await takeOver(dev, w), false);
	assert.equal(w.t, 0);
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log("copies ok");
