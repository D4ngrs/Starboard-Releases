// Run by tests/test_snap_js.py with Node.
import assert from "node:assert/strict";
import { partShown, partValue, hiddenParts, setPart, AUTO_MODES } from "../../src/web/tile-text.js";

const widget = (colspan, rowspan, extra = {}) => ({ colspan, rowspan, ...extra });
const VALUE = { key: "value", label: "Value", on: true };
const TEXT = { key: "text", label: "Text", on: false };
const SIDE = { key: "text", label: "Text", on: "auto" };
const tile = { parts: [VALUE, TEXT] };

assert.deepEqual(AUTO_MODES.map(m => m[0]), ["auto", "show", "hide"]);
// Defaults come from the tile's part list.
assert.equal(partShown(widget(5, 5), VALUE), true);
assert.equal(partShown(widget(5, 5), TEXT), false);
assert.deepEqual(hiddenParts(widget(5, 5), tile), ["text"]);
assert.deepEqual(hiddenParts(widget(5, 5), {}), []);  // tiles without parts hide nothing
// The widget's own choice wins.
assert.equal(partShown(widget(5, 5, { parts: { text: true } }), TEXT), true);
assert.equal(partShown(widget(5, 5, { parts: { value: false } }), VALUE), false);
// Auto: shown while the tile is at least twice as wide as tall.
assert.equal(partShown(widget(11, 5), SIDE), true);   // 4x2 units
assert.equal(partShown(widget(5, 5), SIDE), false);   // 2x2 units
assert.equal(partShown(widget(8, 5), SIDE), false);   // 3x2 units
assert.equal(partValue(widget(5, 5), SIDE), "auto");
// The older single Text setting still counts.
assert.equal(partShown(widget(5, 5, { text: "show" }), TEXT), true);
assert.equal(partShown(widget(11, 5, { text: "hide" }), SIDE), false);
assert.equal(partShown(widget(11, 5, { text: "auto" }), SIDE), true);
// setPart stores only differences from the default, and moves the old setting over.
const w = widget(5, 5, { text: "show" });
setPart(w, VALUE, false);
assert.deepEqual(w.parts, { text: true, value: false });
assert.equal(w.text, undefined);
setPart(w, VALUE, true);
setPart(w, TEXT, false);
assert.equal(w.parts, undefined);
console.log("tile text ok");
