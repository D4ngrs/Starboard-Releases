// Run by tests/test_snap_js.py with Node: which maker logo belongs to the ship (src/web/makers.js).
import assert from "node:assert/strict";
import { makerLogo } from "../../src/web/makers.js";

const pairs = {
	"Roberts Space Industries": "rsi", "RSI": "rsi", "Aegis Dynamics": "aegis", "Anvil Aerospace": "anvil", "Aopoa": "aopoa",
	"ARGO Astronautics": "argo", "Banu": "banu", "Consolidated Outland": "outland", "Crusader Industries": "crusader",
	"Drake Interplanetary": "drake", "Esperia": "esperia", "Gatac Manufacture": "gatac", "Kruger Intergalactic": "kruger",
	"Musashi Industrial & Starflight Concern": "misc", "MISC": "misc", "Mirai": "mirai", "Origin Jumpworks": "origin", "Tumbril": "tumbril",
};
for (const [name, file] of Object.entries(pairs)) assert.equal(makerLogo({ manufacturer: name, name: "x" }), file, name);
assert.equal(makerLogo({ manufacturer: null, name: "Drake Cutlass Black" }), "drake");
assert.equal(makerLogo({ manufacturer: "Greycat Industrial", name: "Greycat ROC" }), null);
assert.equal(makerLogo({ manufacturer: "Drake Interplanetary", name: null }), null, "not in a ship");
assert.equal(makerLogo({ manufacturer: "", name: "Original Thing" }), null);
assert.equal(makerLogo(null), null);
console.log("makers ok");
