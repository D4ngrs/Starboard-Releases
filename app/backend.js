// The Python side of Starboard as the shell runs it: the commands for the server and the HUD (source mode: the
// repo's scripts; packaged: the bundled backend), the app token, and the process helpers the supervisor is given.
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { execFile, execFileSync, spawn } = require("node:child_process");

const PORT = 8000;

// The app token from config.json; made and written on the first run (other keys kept). A config that isn't valid
// JSON is the user's data: never overwritten, an error instead.
function ensureToken(configPath) {
	let config = {};
	if (fs.existsSync(configPath)) {
		const text = fs.readFileSync(configPath, "utf8");
		try {
			config = text.trim() ? JSON.parse(text) : {};
		} catch (error) {
			throw new Error(`Starboard's config is not valid JSON: ${configPath}`);
		}
		if (!config || typeof config !== "object" || Array.isArray(config)) {
			throw new Error(`Starboard's config is not a JSON object: ${configPath}`);
		}
	}
	if (typeof config.app_token === "string" && config.app_token.trim()) return config.app_token.trim();
	const token = crypto.randomBytes(24).toString("base64url");
	fs.mkdirSync(path.dirname(configPath), { recursive: true });
	fs.writeFileSync(configPath, JSON.stringify({ ...config, app_token: token }, null, "\t"));
	return token;
}

// {server, hud}: {cmd, args, env, cwd}. The shell runs as administrator, so the HUD never relaunches itself.
function commands({ packaged, resourcesPath, repo, dataDir, token, exe }) {
	const env = { ...process.env, SC_APP_TOKEN: token, STARBOARD_EXE: exe, PYTHONUNBUFFERED: "1" };
	delete env.STARBOARD_DATA_DIR;
	if (!packaged && dataDir !== repo) env.STARBOARD_DATA_DIR = dataDir;  // the first-start test
	if (packaged) {
		env.STARBOARD_DATA_DIR = dataDir;
		const cmd = path.join(resourcesPath, "backend", "starboard-backend.exe");
		const cwd = path.dirname(cmd);
		return {
			server: { cmd, args: ["server"], env, cwd },
			hud: { cmd, args: ["hud", "--no-elevate"], env, cwd },
		};
	}
	return {
		server: { cmd: "pythonw", args: [path.join(repo, "src", "server.py")], env, cwd: repo },
		hud: { cmd: "pythonw", args: [path.join(repo, "src", "hud_overlay.py"), "--no-elevate"], env, cwd: repo },
	};
}

// Starts one backend process; its output is appended to `logFile` (stderr too), and onExit(code, lastErrorLine) is
// called once when it ends.
function startProcess(spec, logFile, onExit) {
	fs.mkdirSync(path.dirname(logFile), { recursive: true });
	const log = fs.createWriteStream(logFile, { flags: "a" });
	let lastError = "";
	let child;
	try {
		child = spawn(spec.cmd, spec.args, { cwd: spec.cwd, env: spec.env, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
	} catch (error) {
		setImmediate(() => onExit(-1, String(error.message || error)));
		return { pid: null };
	}
	child.stdout.on("data", chunk => log.write(chunk));
	child.stderr.on("data", chunk => {
		log.write(chunk);
		const lines = String(chunk).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
		if (lines.length) lastError = lines[lines.length - 1];
	});
	let done = false;
	const finish = (code, error) => {
		if (done) return;
		done = true;
		log.end();
		onExit(code, error || lastError);
	};
	child.on("error", error => finish(-1, String(error.message || error)));
	child.on("exit", code => finish(code, ""));
	return { pid: child.pid };
}

// The whole process tree (the HUD's Electron overlay included).
function treeKill(handle) {
	if (handle && handle.pid) execFile("taskkill", ["/PID", String(handle.pid), "/T", "/F"], { windowsHide: true }, () => {});
}

function request(method, urlPath, body) {
	return new Promise(resolve => {
		const req = http.request({ host: "127.0.0.1", port: PORT, path: urlPath, method, timeout: 1500,
			headers: body ? { "Content-Type": "application/json" } : {} }, res => {
			res.resume();
			resolve(res.statusCode);
		});
		req.on("timeout", () => req.destroy());
		req.on("error", () => resolve(null));
		if (body) req.write(body);
		req.end();
	});
}

// Any HTTP answer counts: the server is up (there is no status route; / may answer 401 without the token).
async function readyCheck() {
	return (await request("GET", "/")) !== null;
}

function quitHud(token) {
	return request("POST", `/api/hud/control?token=${encodeURIComponent(token)}`, JSON.stringify({ quit: true }));
}

// Whether the HUD runs: the server knows it from the HUD's heartbeat.
function hudRunning(token) {
	return new Promise(resolve => {
		const req = http.get({ host: "127.0.0.1", port: PORT, path: `/api/hud/control?token=${encodeURIComponent(token)}`, timeout: 1500 }, res => {
			let body = "";
			res.on("data", chunk => { body += chunk; });
			res.on("end", () => {
				try {
					resolve(JSON.parse(body).running === true);
				} catch (error) {
					resolve(false);
				}
			});
		});
		req.on("timeout", () => req.destroy());
		req.on("error", () => resolve(false));
	});
}

// A command on the running Starboard's control port (main.js). -> {status, body} or null when nothing answers.
function control(port, urlPath, token = "", method = "POST") {
	return new Promise(resolve => {
		const req = http.request({ host: "127.0.0.1", port, path: `${urlPath}?token=${encodeURIComponent(token)}`, method, timeout: 1500 }, res => {
			let body = "";
			res.on("data", chunk => { body += chunk; });
			res.on("end", () => resolve({ status: res.statusCode, body }));
		});
		req.on("timeout", () => req.destroy());
		req.on("error", () => resolve(null));
		req.end();
	});
}

// Whether Star Citizen runs; null when Windows can't say. The exact program: not its launcher.
const gameInList = text => /^"StarCitizen\.exe"/im.test(text);
function gameRunning() {
	return new Promise(resolve => execFile("tasklist", ["/FI", "IMAGENAME eq StarCitizen.exe", "/FO", "CSV", "/NH"],
		{ windowsHide: true, timeout: 10000 }, (error, stdout) => resolve(error ? null : gameInList(stdout))));
}

// The program of the running Starboard, null when none runs. 0.1.2 and older can't say: "unknown", so never one's own.
async function runningCopy(port) {
	const answer = await control(port, "/copy", "", "GET");
	if (!answer) return null;
	try {
		return JSON.parse(answer.body).program || "unknown";
	} catch (error) {
		return "unknown";
	}
}

// The full path of a program on PATH (where.exe), or null.
function findOnPath(name) {
	try {
		return execFileSync("where", [name], { windowsHide: true, encoding: "utf8" }).split(/\r?\n/)[0].trim() || null;
	} catch (error) {
		return null;
	}
}

module.exports = { PORT, ensureToken, commands, startProcess, treeKill, readyCheck, quitHud, hudRunning, gameInList, gameRunning, control, runningCopy, findOnPath };
