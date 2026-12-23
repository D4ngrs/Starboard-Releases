import assert from "node:assert/strict";
import { hitSides } from "../../src/web/combat-text.js";

assert.equal(hitSides([], 4), "");
assert.equal(hitSides(["Left"], 4), "Left");
assert.equal(hitSides(["Front", "Left"], 4), "Front + Left");
assert.equal(hitSides(["Left", "Right"], 4), "Left + Right");
assert.equal(hitSides(["Front", "Back", "Left"], 4), "L+F+B");
assert.equal(hitSides(["Front", "Left", "Right"], 4), "L+R+F");
assert.equal(hitSides(["Front", "Back", "Left", "Right"], 4), "All shields");
assert.equal(hitSides(["Front", "Back"], 2), "Front + Back");
assert.equal(hitSides(["Back"], 2), "Back");
assert.equal(hitSides(["Shields"], 1), "Shields");
console.log("hit-sides ok");
