// Keys: what a browser key press is stored as, and the texts that name a key.
import assert from "node:assert/strict";

globalThis.window = { addEventListener() {}, innerWidth: 1200, matchMedia: () => ({ matches: false, addEventListener() {} }) };
globalThis.location = { search: "", hash: "", host: "", protocol: "http:" };
globalThis.document = { addEventListener() {}, dispatchEvent() {}, getElementById: () => null, documentElement: { dataset: {} }, body: { dataset: {} } };
const { keyFrom, keyOf, keyText } = await import("../../src/web/keys.js");
const { tourSteps } = await import("../../src/web/tour-logic.js");
const press = (keyCode, key, code, more = {}) => keyFrom({ keyCode, key, code, ctrlKey: false, shiftKey: false, altKey: false, ...more });

assert.deepEqual(press(120, "F9", "F9"), { vk: 120, ctrl: false, shift: false, alt: false, name: "F9" });
assert.equal(keyText(press(72, "h", "KeyH", { ctrlKey: true, shiftKey: true })), "Ctrl + Shift + H");
assert.equal(keyText(press(89, "z", "KeyZ")), "Y");  // the letter Windows reports
assert.equal(keyText(press(107, "+", "NumpadAdd")), "Num +");
assert.equal(keyText(press(97, "1", "Numpad1")), "Num 1");
assert.equal(keyText(press(33, "PageUp", "PageUp")), "Page Up");
assert.equal(keyText(press(32, " ", "Space", { altKey: true })), "Alt + Space");
for (const alone of [[17, "Control", "ControlLeft"], [16, "Shift", "ShiftLeft"], [18, "Alt", "AltLeft"], [91, "Meta", "MetaLeft"], [229, "Process", "KeyA"]]) assert.equal(press(...alone), null);
assert.equal(keyOf("edit", { edit: null }), "");
assert.equal(keyOf("edit", undefined), "");
const overlayText = keys => tourSteps(false, keys).find(step => step.view === "overlay").text;
assert.match(overlayText({ toggle: "F8", edit: "Ctrl + E" }), /F8 hides the overlay and Ctrl \+ E edits it/);
assert.doesNotMatch(overlayText({ toggle: "", edit: "" }), /In the game/);
console.log("keys ok");
