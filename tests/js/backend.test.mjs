// Run by tests/test_snap_js.py with Node. The app shell's backend commands and token (plan Task 5).
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { commands, ensureToken, gameInList } = require("../../app/backend.js");

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "starboard-backend-"));

// The game itself, not its launcher; tasklist says "no tasks" in the user's language.
assert.equal(gameInList('"StarCitizen.exe","4711","Console","1","9.000.000 K"\r\n'), true);
assert.equal(gameInList('"StarCitizen_Launcher.exe","4711","Console","1","90.000 K"\r\n'), false);
assert.equal(gameInList("INFORMATION: Es werden keine Aufgaben ausgef\u00fchrt.\r\n"), false);

// First run (review focus 2): no config yet: a token is made and written.
{
	const config = path.join(tmp, "a", "config.json");
	const token = ensureToken(config);
	assert.match(token, /^[A-Za-z0-9_-]{32}$/);
	assert.equal(JSON.parse(fs.readFileSync(config, "utf8")).app_token, token);
	assert.equal(ensureToken(config), token);  // stable
}

// An existing config keeps every other key and its token.
{
	const config = path.join(tmp, "b.json");
	fs.writeFileSync(config, JSON.stringify({ passphrase: "pp", app_token: "keep-me", lan_enabled: true }));
	assert.equal(ensureToken(config), "keep-me");
	assert.deepEqual(JSON.parse(fs.readFileSync(config, "utf8")), { passphrase: "pp", app_token: "keep-me", lan_enabled: true });
	// A config without a token gets one added, the rest unchanged.
	fs.writeFileSync(config, JSON.stringify({ passphrase: "pp" }));
	const made = ensureToken(config);
	assert.deepEqual(JSON.parse(fs.readFileSync(config, "utf8")), { passphrase: "pp", app_token: made });
}

// A broken config is not overwritten (it's the user's data): error instead.
{
	const config = path.join(tmp, "broken.json");
	fs.writeFileSync(config, "{ not json");
	assert.throws(() => ensureToken(config), /config/);
	assert.equal(fs.readFileSync(config, "utf8"), "{ not json");
}

// Packaged: the bundled backend, the data folder, the HUD never relaunches itself.
{
	const c = commands({ packaged: true, resourcesPath: "C:/App/resources", repo: null, dataDir: "C:/Users/x/AppData/Roaming/Starboard", token: "tok", exe: "C:/App/Starboard.exe" });
	assert.equal(c.server.cmd, path.join("C:/App/resources", "backend", "starboard-backend.exe"));
	assert.deepEqual(c.server.args, ["server"]);
	assert.deepEqual(c.hud.args, ["hud", "--no-elevate"]);
	for (const which of ["server", "hud"]) {
		assert.equal(c[which].env.SC_APP_TOKEN, "tok");
		assert.equal(c[which].env.STARBOARD_DATA_DIR, "C:/Users/x/AppData/Roaming/Starboard");
		assert.equal(c[which].env.STARBOARD_EXE, "C:/App/Starboard.exe");
	}
}

// Source mode: the repo's Python scripts, data stays in the repo (no STARBOARD_DATA_DIR).
{
	const c = commands({ packaged: false, resourcesPath: null, repo: "D:/repo", dataDir: "D:/repo", token: "tok", exe: "D:/repo/app/node_modules/electron/dist/electron.exe" });
	assert.equal(c.server.cmd, "pythonw");
	assert.deepEqual(c.server.args, [path.join("D:/repo", "src", "server.py")]);
	assert.deepEqual(c.hud.args, [path.join("D:/repo", "src", "hud_overlay.py"), "--no-elevate"]);
	assert.equal(c.server.cwd, "D:/repo");
	assert.equal(c.server.env.STARBOARD_DATA_DIR, undefined);
	assert.equal(c.hud.env.SC_APP_TOKEN, "tok");
}

// Source mode with a data folder of its own (the first-start test): the server uses that one, never the repo's.
{
	const c = commands({ packaged: false, resourcesPath: null, repo: "D:/repo", dataDir: "D:/temp/first", token: "tok", exe: "x.exe" });
	assert.equal(c.server.env.STARBOARD_DATA_DIR, "D:/temp/first");
	assert.deepEqual(c.server.args, [path.join("D:/repo", "src", "server.py")]);
}

fs.rmSync(tmp, { recursive: true, force: true });
console.log("backend ok");
