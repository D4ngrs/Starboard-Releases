// Tile rules without any drawing, shared by the info tiles (tiles.js) and the in-game overlay (overlay-logic.js).
// Levels are words ("good", "warn", "bad", "off"); each view picks its own colours for them. Pure: Node imports it.

/** "61%", or "" for no value (user rule: no "—"; the symbol and colour tell the state). */
export const pct = fraction => fraction == null ? "" : Math.round(fraction * 100) + "%";

/** A 0..1 level where low is bad: "bad" under 20 %, "warn" under 40 %, else null (the view's normal colour). */
export function levelOf(fraction) {
	if (fraction == null) return null;
	return fraction < 0.2 ? "bad" : fraction < 0.4 ? "warn" : null;
}

/** Shield and hull HP, the same everywhere: "good" from 70 %, "warn" 40-69 %, "bad" under 40 %, null unknown. */
export function hpLevel(fraction) {
	return fraction == null ? null : fraction < 0.4 ? "bad" : fraction < 0.7 ? "warn" : "good";
}

/** Boost reserve as a word: Full, Ready, Low (under 40 %), Critical (under 20 %, or when the game says so). */
export function boostLevel(boost) {
	const reserves = boost.reserves || 0;
	if (boost.critical || reserves < 0.2) return { level: "bad", text: "Critical" };
	if (reserves < 0.4) return { level: "warn", text: "Low" };
	return { level: "good", text: reserves > 0.99 ? "Full" : "Ready" };
}

/** Helmet from the air and blood oxygen (user, 2026-12-20). The telemetry has no helmet field: without breathable
 * air, blood oxygen tells it (100 % = helmet on, 0 = off and suffocating); in breathable air it can't be told. */
export function helmetLevel(you) {
	if (you.breathable == null || (you.breathable === false && you.oxygen == null)) return { level: "off", text: "", alert: false };
	if (you.breathable) return { level: "off", text: "Air OK", alert: false };
	if (you.oxygen >= 0.95) return { level: "good", text: "Helmet on", alert: false };
	return { level: "bad", text: "No helmet!", alert: true };
}
