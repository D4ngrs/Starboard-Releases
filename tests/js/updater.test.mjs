// Run by tests/test_snap_js.py with Node: the installed app's updates (app/updater.js), with a pretend GitHub.
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { Updater, newer, updateFrom, DOWNLOADS } = require("../../app/updater.js");
const { installerScript } = require("../../app/tasks.js");
const { asksForUpdate, changelog, noteLines, updateText } = await import("../../src/web/setup-logic.js");

assert.deepEqual([newer("0.1.10", "0.1.9"), newer("0.1.3", "0.1.3"), newer("0.1.2", "0.1.3"), newer("1.0.0", "0.9.9")], [true, false, false, true]);

const setup = Buffer.from("a setup file ".repeat(5000));
const sha = crypto.createHash("sha256").update(setup).digest("hex");
const release = (version = "0.2.0", asset = {}, rest = {}) => ({
	tag_name: `v${version}`, draft: false, prerelease: false, body: "- Flight panel", ...rest,
	assets: [{ name: `Starboard-Setup-${version}.exe`, size: setup.length, digest: `sha256:${sha}`,
		browser_download_url: `${DOWNLOADS}v${version}/Starboard-Setup-${version}.exe`, ...asset }],
});

const one = (...args) => [release(...args)];

// What counts as an update: a newer, finished release whose setup file is ours and has a fingerprint.
assert.equal(updateFrom(one(), "0.1.3").version, "0.2.0");
assert.equal(updateFrom(one("0.1.3"), "0.1.3"), null);
assert.equal(updateFrom(one("0.2.0", {}, { prerelease: true }), "0.1.3"), null);
assert.throws(() => updateFrom(one("0.2.0", { browser_download_url: "https://example.com/Starboard-Setup-0.2.0.exe" }), "0.1.3"));
assert.throws(() => updateFrom(one("0.2.0", { digest: null }), "0.1.3"));
assert.throws(() => updateFrom(one("0.2.0", { name: "other.exe" }), "0.1.3"));
assert.equal(updateFrom([{ ...release(), tag_name: "v../../x" }], "0.1.3"), null);
assert.equal(updateFrom([], "0.1.3"), null);

// Everything missed, newest first; the newest is what gets installed. GitHub's order doesn't count.
const several = updateFrom([release("0.2.0"), release("0.4.0"), release("0.1.3"), release("0.3.0", {}, { body: "- Third" }), release("0.5.0", {}, { draft: true })], "0.1.3");
assert.deepEqual([several.version, several.missed.map(m => m.version)], ["0.4.0", ["0.4.0", "0.3.0", "0.2.0"]]);
assert.equal(several.missed[1].notes, "- Third");

// The popup is for new features (a higher first or middle number) and important fixes; a small fix only gets the card.
assert.equal(updateFrom(one("0.2.0"), "0.1.9").ask, true);
assert.equal(updateFrom(one("0.2.1"), "0.2.0").ask, false);
assert.equal(updateFrom(one("1.0.0"), "0.9.0").ask, true);
const urgent = updateFrom([release("0.2.2"), release("0.2.1", {}, { body: "- Fix\n\n<!-- important -->" })], "0.2.0");
assert.deepEqual([urgent.ask, urgent.missed[1].notes], [true, "- Fix"]);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "starboard-update-"));
const make = (answer, file = setup, name = "a") => {
	const states = [], asked = [];
	const u = new Updater({ current: "0.1.3", dir: path.join(tmp, name), fetch: async (url, options) => {
		asked.push({ url, headers: options.headers });
		if (url.startsWith(DOWNLOADS)) return new Response(file);
		return answer();
	} });
	u.on("state", s => states.push(s));
	return { u, states, asked };
};
const json = (value, status = 200) => () => new Response(JSON.stringify(value), { status });

{	// Found, downloaded, checked.
	const { u, states, asked } = make(json(one()));
	await u.check();
	assert.deepEqual([u.state.status, u.state.version, u.state.ask, u.state.missed], ["available", "0.2.0", true, [{ version: "0.2.0", notes: "- Flight panel" }]]);
	const file = await u.download();
	assert.ok(fs.readFileSync(file).equals(setup));
	assert.equal(path.basename(file), "Starboard-Setup-0.2.0.exe");
	assert.equal(u.state.status, "ready");
	assert.ok(states.some(s => s.status === "downloading" && s.progress === 1));
	assert.ok(asked.every(a => !JSON.stringify(a).includes("0.1.3")), "nothing about this PC is sent");
	u.clean();
	assert.equal(fs.existsSync(file), false);
}
{	// A changed or cut-off file is never kept, and the update can be tried again.
	for (const bad of [Buffer.concat([setup.subarray(1), Buffer.from("x")]), setup.subarray(0, 100), Buffer.concat([setup, setup])]) {
		const { u } = make(json(one()), bad, "bad");
		await u.check();
		await assert.rejects(u.download());
		assert.deepEqual([u.state.status, Boolean(u.state.error)], ["available", true]);
		assert.deepEqual(fs.readdirSync(path.join(tmp, "bad")), []);
	}
}
{	// Nothing new; no internet; nothing published.
	let { u } = make(json(one("0.1.3")));
	await u.check();
	assert.equal(u.state.status, "current");
	({ u } = make(() => { throw new TypeError("fetch failed"); }));
	await u.check();
	assert.equal(u.state.status, "error");
	await assert.rejects(u.download());
	({ u } = make(json({}, 404)));
	await u.check();
	assert.equal(u.state.status, "error");
}
{	// The setup file goes once the installer lets go of it, and never one that is about to be installed.
	const { u } = make(json(one()));
	let left = 3;
	u.clean = () => --left === 0;
	const alive = setInterval(() => {}, 1000);  // the updater's own waiting doesn't keep a program open
	assert.equal(await u.cleanInstalled({ wait: 1 }), true);
	assert.equal(left, 0);
	u.clean = () => false;
	assert.equal(await u.cleanInstalled({ tries: 2, wait: 1 }), false);
	delete u.clean;
	await u.check();
	const file = await u.download();
	assert.equal(await u.cleanInstalled({ wait: 1 }), false);
	assert.ok(fs.existsSync(file));
	clearInterval(alive);
}
{	// A check that fails later doesn't hide an update already found.
	let fail = false;
	const { u } = make(() => { if (fail) throw new Error("offline"); return json(one())(); });
	await u.check();
	fail = true;
	await u.check();
	assert.equal(u.state.status, "available");
}

// The installer: silent, keeps the settings and the shortcuts, opens Starboard again. NSIS doesn't see a quoted "/S".
const script = installerScript("C:\\Users\\O'Neil\\Starboard-Setup-0.2.0.exe");
assert.ok(script.includes("'C:\\Users\\O''Neil\\Starboard-Setup-0.2.0.exe'") && script.includes("'--updated /S --force-run'") && script.includes("-Verb RunAs"));

assert.deepEqual(updateText(null), { note: "", action: "" });
assert.deepEqual(updateText({ status: "idle" }), { note: "", action: "Check for updates" });
assert.deepEqual(updateText({ status: "current" }), { note: "Up to date", action: "Check for updates" });
assert.deepEqual(updateText({ status: "available", version: "0.2.0" }), { note: "Starboard 0.2.0 is available", action: "Update" });
assert.deepEqual(updateText({ status: "available", version: "0.2.0", error: "No permission" }), { note: "Not updated: No permission", action: "Try again" });
assert.deepEqual(updateText({ status: "downloading", version: "0.2.0", progress: 0.42 }), { note: "Downloading 0.2.0: 42%", action: "" });
assert.deepEqual(updateText({ status: "error", error: "offline" }), { note: "Couldn't check: offline", action: "Check for updates" });

// The popup: once per version, never over the game, the setup screen or an update already under way.
const found = { status: "available", version: "0.2.0", ask: true }, free = { later: null, game: false, welcome: false };
assert.equal(asksForUpdate(found, free), true);
assert.equal(asksForUpdate(found, { ...free, later: "0.2.0" }), false);
assert.equal(asksForUpdate(found, { ...free, later: "0.1.9" }), true);
assert.equal(asksForUpdate(found, { ...free, game: true }), false);
assert.equal(asksForUpdate(found, { ...free, welcome: true }), false);
assert.equal(asksForUpdate({ ...found, error: "No permission" }, free), false);
assert.equal(asksForUpdate({ status: "downloading", version: "0.2.0" }, free), false);
assert.equal(asksForUpdate({ ...found, ask: false }, free), false);
assert.equal(asksForUpdate(null, free), false);

// The changelog: every version with its points; the newest one is the version being built.
assert.deepEqual(noteLines("- One\r\n- Two\n\nmore"), ["One", "Two", "more"]);
const file = fs.readFileSync(new URL("../../src/web/CHANGELOG.md", import.meta.url), "utf8");
const versions = changelog(file);
assert.equal(versions[0].version, require("../../app/package.json").version);
assert.ok(versions.length >= 2 && versions.every(v => /^\d+\.\d+\.\d+$/.test(v.version) && /^(\d{4}-\d\d-\d\d|next version)$/.test(v.date) && v.notes.length));
assert.ok(versions.slice(1).every((v, i) => newer(versions[i].version, v.version)));
assert.ok(versions.slice(1).every(v => v.date !== "next version"));
assert.deepEqual(changelog("## 1.2.3 (2027-01-02, important)\n- x\n"), [{ version: "1.2.3", date: "2027-01-02", notes: ["x"] }]);
assert.deepEqual(changelog("<html>"), []);

fs.rmSync(tmp, { recursive: true, force: true });
console.log("updater ok");
