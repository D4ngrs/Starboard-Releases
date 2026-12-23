// The logo of your ship's maker (Home). The pictures are RSI's, from the official Fankit, copied to src/web/makers/ by
// scripts/maker_logos.py on the development PC only: not in the repository or the setup file until CIG agrees (user,
// 2026-12-22). Without them nothing shows. They stay as they are: no recolouring, effects or distortion.
const MAKERS = [
	["rsi", /^(roberts space|rsi\b)/i], ["mirai", /^mirai\b/i], ["misc", /^(musashi|misc\b)/i], ["outland", /^(consolidated outland|c\.?o\.? |cnou\b)/i],
	...["aegis", "anvil", "aopoa", "argo", "banu", "crusader", "drake", "esperia", "gatac", "kruger", "origin", "tumbril"]
		.map(name => [name, new RegExp(`^${name}\\b`, "i")]),
];

const find = text => (MAKERS.find(([, pattern]) => pattern.test(text || "")) || [null])[0];

/** The picture's name for the ship you sit in, by its maker or else the first word of its name; null for none. */
export function makerLogo(ship) {
	if (!ship || !ship.name) return null;
	return find(ship.manufacturer) || find(ship.name);
}
