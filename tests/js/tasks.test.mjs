// Run by tests/test_snap_js.py with Node. The HUD's scheduled task, the remote HUD watcher and the settings import
// (plan 2026-12-21-starboard-desktop-app.md, Task 6, after the switch to "only the HUD runs as administrator").
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const tasks = require("../../app/tasks.js");
const { HudRunner } = require("../../app/hud_runner.js");
const { importFrom } = require("../../app/importer.js");

// --- the task ---------------------------------------------------------------------------------------------
assert.equal(tasks.HUD_TASK, "Starboard HUD");
assert.deepEqual(tasks.queryArgs(), ["/Query", "/TN", "Starboard HUD"]);
assert.deepEqual(tasks.runArgs(), ["/Run", "/TN", "Starboard HUD"]);
assert.deepEqual(tasks.endArgs(), ["/End", "/TN", "Starboard HUD"]);
{
	const spec = { cmd: "C:/Program Files/Python/pythonw.exe", args: ["D:/GitHub Copilot/it's here/src/hud_overlay.py", "--no-elevate"], cwd: "D:/GitHub Copilot/it's here" };
	const script = tasks.registerScript(spec);
	assert.match(script, /-Execute 'C:\/Program Files\/Python\/pythonw\.exe'/);
	assert.match(script, /-Argument '"D:\/GitHub Copilot\/it''s here\/src\/hud_overlay\.py" "--no-elevate"'/);  // ' doubled
	assert.match(script, /-WorkingDirectory 'D:\/GitHub Copilot\/it''s here'/);
	assert.match(script, /-RunLevel Highest/);
	assert.match(script, /-TaskName 'Starboard HUD'/);
	assert.match(script, /-ExecutionTimeLimit \(New-TimeSpan -Seconds 0\)/);  // the HUD runs for hours
	const encoded = tasks.encodeCommand("Write-Output 'ä'");
	assert.equal(Buffer.from(encoded, "base64").toString("utf16le"), "Write-Output 'ä'");
	// The installed app has a task of its own: it must never start the HUD of a source folder on the same PC.
	tasks.useTask(tasks.INSTALLED_TASK);
	assert.deepEqual(tasks.runArgs(), ["/Run", "/TN", "Starboard Overlay"]);
	assert.match(tasks.registerScript({ cmd: "x", args: [], cwd: "y" }), /-TaskName 'Starboard Overlay'/);
	tasks.useTask(tasks.HUD_TASK);
	assert.match(tasks.unregisterScript(), /Unregister-ScheduledTask -TaskName 'Starboard HUD' -Confirm:\$false/);
}
{
	// The firewall rule: one port, only the home network
	const script = tasks.firewallScript(8000);
	assert.match(script, /-Direction Inbound -Action Allow -Protocol TCP -LocalPort 8000 -RemoteAddress LocalSubnet/);
	assert.equal(await tasks.networkAllowed(async () => 1), false);
	assert.equal(await tasks.allowNetwork(8000, async () => 0), true);
	await assert.rejects(tasks.allowNetwork(8000, async () => 1));  // declined
}
{
	const calls = [];
	const run = async (cmd, args) => { calls.push([cmd, ...args]); return args[0] === "/Query" ? 0 : 1; };
	assert.equal(await tasks.exists(run), true);
	assert.deepEqual(calls[0], ["schtasks", "/Query", "/TN", "Starboard HUD"]);
	assert.equal(await tasks.exists(async () => 1), false);
}

// --- the remote HUD: started through the task (or UAC), watched through the server's heartbeat -------------
function runnerWorld({ hasTask = true, elevated = "ok", running = () => true } = {}) {
	const w = { t: 0, calls: [], exits: [] };
	w.runner = new HudRunner({
		spec: { cmd: "pythonw", args: ["hud.py", "--no-elevate"], cwd: "D:/repo" },
		taskExists: async () => hasTask,
		runTask: async () => { w.calls.push("run task"); },
		endTask: async () => { w.calls.push("end task"); },
		startElevated: async () => { w.calls.push("uac"); if (elevated !== "ok") throw new Error(elevated); },
		fetchRunning: async () => running(w),
		sleep: async ms => { w.t += ms; await null; },
		now: () => w.t,
	});
	return w;
}
const settle = async (n = 400) => { for (let i = 0; i < n; i++) await null; };

// With the task: no UAC; a HUD that stops sending heartbeats ends as exited.
{
	let alive = true;
	const w = runnerWorld({ running: () => alive });
	const handle = w.runner.spawn((code, err) => w.exits.push([code, err]));
	await settle();
	assert.deepEqual(w.calls, ["run task"]);
	assert.equal(w.exits.length, 0);
	alive = false;
	await settle();
	assert.equal(w.exits.length, 1);
	assert.match(w.exits[0][1], /stopped/);
	assert.ok(handle);
}
// Without the task: the UAC prompt; declined → "declined", no watching.
{
	const w = runnerWorld({ hasTask: false, elevated: "The operation was canceled by the user." });
	w.runner.spawn((code, err) => w.exits.push([code, err]));
	await settle();
	assert.deepEqual(w.calls, ["uac"]);
	assert.equal(w.exits[0][0], "declined");
}
// Never shows up (30 s): exited with an error.
{
	const w = runnerWorld({ running: () => false });
	w.runner.spawn((code, err) => w.exits.push([code, err]));
	await settle(5000);
	assert.equal(w.exits.length, 1);
	assert.match(w.exits[0][1], /didn't start/);
	assert.ok(w.t >= 30000 && w.t < 33000);
}
// kill: ends the task and reports the exit at once.
{
	const w = runnerWorld();
	const handle = w.runner.spawn((code, err) => w.exits.push([code, err]));
	await settle();
	w.runner.kill(handle);
	await settle();
	assert.ok(w.calls.includes("end task"));
	assert.equal(w.exits.length, 1);
}

// --- import from an old folder ----------------------------------------------------------------------------
{
	const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "starboard-import-"));
	const old = path.join(tmp, "old SC Companion");
	const data = path.join(tmp, "data");
	fs.mkdirSync(old);
	fs.writeFileSync(path.join(old, "config.json"), JSON.stringify({ passphrase: "pp", app_token: "old-token", overlay_tint: 0.4 }));
	fs.writeFileSync(path.join(old, "layouts.json"), JSON.stringify({ "overlay:foot": { tiles: [1] } }));
	fs.mkdirSync(path.join(old, "Icons", "white"), { recursive: true });
	fs.writeFileSync(path.join(old, "Icons", "white", "gear.png"), "png");
	// The game's icons and font, extracted before (source folder: src/web/sc-icons, "_" folders are only for developing).
	const extracted = path.join(old, "src", "web", "sc-icons");
	fs.mkdirSync(path.join(extracted, "visor"), { recursive: true });
	fs.mkdirSync(path.join(extracted, "_all"));
	for (const name of ["hud-font.json", "health.svg", "visor/base.png", "_all/x.svg"]) fs.writeFileSync(path.join(extracted, name), name);
	fs.mkdirSync(path.join(data, "assets"), { recursive: true });  // the server makes it, empty
	// The data folder already has a fresh config (the server made a token) and no layouts.
	fs.mkdirSync(data, { recursive: true });
	fs.writeFileSync(path.join(data, "config.json"), JSON.stringify({ app_token: "new-token", game_p4k: "D:/x/Data.p4k" }));
	const result = importFrom(old, data);
	assert.deepEqual(result.copied.sort(), ["button icons", "config.json", "game icons", "layouts.json"]);
	assert.deepEqual(fs.readdirSync(path.join(data, "assets")).sort(), ["health.svg", "hud-font.json", "visor"]);
	assert.equal(fs.readFileSync(path.join(data, "assets", "visor", "base.png"), "utf8"), "visor/base.png");
	assert.equal(fs.readFileSync(path.join(data, "Icons", "white", "gear.png"), "utf8"), "png");
	assert.deepEqual(JSON.parse(fs.readFileSync(path.join(data, "config.json"), "utf8")),
		{ app_token: "old-token", game_p4k: "D:/x/Data.p4k", passphrase: "pp", overlay_tint: 0.4 });
	assert.deepEqual(JSON.parse(fs.readFileSync(path.join(data, "layouts.json"), "utf8")), { "overlay:foot": { tiles: [1] } });
	// The old folder is untouched (copied, never moved).
	assert.equal(JSON.parse(fs.readFileSync(path.join(old, "config.json"), "utf8")).app_token, "old-token");
	// Its own extraction is never replaced by an older one.
	fs.writeFileSync(path.join(data, "assets", "health.svg"), "newer");
	// A second import doesn't overwrite layouts the user has since changed.
	fs.writeFileSync(path.join(data, "layouts.json"), JSON.stringify({ "overlay:foot": { tiles: [1, 2] } }));
	const again = importFrom(old, data);
	assert.equal(fs.readFileSync(path.join(data, "assets", "health.svg"), "utf8"), "newer");
	assert.deepEqual(again.skipped, ["layouts.json"]);  // icons already there: nothing to tell
	assert.deepEqual(JSON.parse(fs.readFileSync(path.join(data, "layouts.json"), "utf8")), { "overlay:foot": { tiles: [1, 2] } });
	// A folder without either file: nothing copied, an error to show.
	assert.throws(() => importFrom(path.join(tmp, "empty"), data), /config\.json|layouts\.json/);
	fs.rmSync(tmp, { recursive: true, force: true });
}

console.log("tasks ok");
