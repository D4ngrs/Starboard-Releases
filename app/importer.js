// Settings import (spec 2026-12-21-desktop-app-design.md, Data location): copies config.json and layouts.json from an
// old folder (an SC Companion checkout) into Starboard's data folder. Copies, never moves or deletes the source.
// config: merged, the imported keys win (passphrase, token: devices stay signed in), keys only the new one has stay.
// Icons/white (the button icon pack, if the old folder has one): copied while the data folder has none.
// The game's icons and font, when the old folder has them extracted: copied while the data folder has none.
// layouts: copied only while the data folder has none (or an empty one): never over layouts changed since.
const fs = require("node:fs");
const path = require("node:path");

function readJson(file) {
	const value = JSON.parse(fs.readFileSync(file, "utf8"));
	if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(`${file} is not a JSON object`);
	return value;
}

function importFrom(folder, dataDir) {
	const source = { config: path.join(folder, "config.json"), layouts: path.join(folder, "layouts.json") };
	if (!fs.existsSync(source.config) && !fs.existsSync(source.layouts)) {
		throw new Error(`No config.json or layouts.json in ${folder}`);
	}
	fs.mkdirSync(dataDir, { recursive: true });
	const copied = [];
	const skipped = [];
	if (fs.existsSync(source.config)) {
		const target = path.join(dataDir, "config.json");
		const current = fs.existsSync(target) ? readJson(target) : {};
		fs.writeFileSync(target, JSON.stringify({ ...current, ...readJson(source.config) }, null, "\t"));
		copied.push("config.json");
	}
	if (fs.existsSync(source.layouts)) {
		const target = path.join(dataDir, "layouts.json");
		const current = fs.existsSync(target) ? readJson(target) : {};
		if (Object.keys(current).length) {
			skipped.push("layouts.json");
		} else {
			fs.writeFileSync(target, JSON.stringify(readJson(source.layouts), null, "\t"));
			copied.push("layouts.json");
		}
	}
	const icons = path.join(folder, "Icons", "white");
	const ownIcons = path.join(dataDir, "Icons", "white");
	if (fs.existsSync(icons) && !fs.existsSync(ownIcons)) {
		fs.cpSync(icons, ownIcons, { recursive: true });
		copied.push("button icons");
	}
	// hud-font.json is written last by the extraction (src/game_assets.py): with it, the set is complete.
	const complete = dir => fs.existsSync(path.join(dir, "hud-font.json"));
	const extracted = [path.join(folder, "src", "web", "sc-icons"), path.join(folder, "assets")].find(complete);
	const assets = path.join(dataDir, "assets");
	if (extracted && !complete(assets)) {
		for (const name of fs.readdirSync(extracted)) {
			if (!name.startsWith("_")) fs.cpSync(path.join(extracted, name), path.join(assets, name), { recursive: true });
		}
		copied.push("game icons");
	}
	return { copied, skipped };
}

module.exports = { importFrom };
