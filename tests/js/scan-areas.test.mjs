// Search areas: the dragged frame and what a try found, in words.
import assert from "node:assert/strict";

globalThis.window = { addEventListener() {}, innerWidth: 1200, matchMedia: () => ({ matches: false, addEventListener() {} }) };
globalThis.innerWidth = 1200;
globalThis.location = { search: "", hash: "", host: "", protocol: "http:" };
globalThis.document = { addEventListener() {}, dispatchEvent() {}, getElementById: () => null, documentElement: { dataset: {} }, body: { dataset: {} } };
const { foundText } = await import("../../src/web/scan-areas.js");
const { areaFrom, keepInside, zoomOn } = await import("../../src/web/picture-frame.js");
const { teachText } = await import("../../src/web/scan-teach.js");
const { withSampleScan } = await import("../../src/web/sample.js");

assert.deepEqual(areaFrom(0.8, 0.9, 0.2, 0.1), [0.2, 0.1, 0.8, 0.9]);  // dragged up and to the left
assert.deepEqual(areaFrom(-0.3, 0.12345, 1.4, 0.5), [0, 0.1235, 1, 0.5]);
const near = zoomOn([0.37, 0.46, 0.39, 0.5]);
assert.ok(Math.abs(near.scale - 10) < 1e-9 && Math.abs(near.x + 0.38 * 10 - 0.5) < 1e-9 && Math.abs(near.y + 0.48 * 10 - 0.5) < 1e-9);  // in the middle
assert.deepEqual(zoomOn([0, 0, 0.05, 0.05], 2), { scale: 10, x: 0, y: 0 });  // at the picture's corner
assert.deepEqual(keepInside({ scale: 1, x: 0.4, y: -0.4 }), { scale: 1, x: 0, y: 0 });
assert.equal(foundText("vtol", { vtol: true }), "VTOL is on");
assert.match(foundText("vtol", null), /draw a frame/);
assert.equal(foundText("signature", { signature: 10800, matches: [{ name: "Bexalite", count: 3 }] }), "Read 10,800: 3× Bexalite");
assert.equal(foundText("rock", { name: "Iron", mass: 27519, resistance: 0, instability: null }), "Read Iron, mass 27,519, resistance 0%");
assert.match(foundText("rock", { name: null, mass: null, resistance: null, instability: null }), /aren't clear/);
for (const problem of ["small", "large", "faint", "same"]) assert.doesNotMatch(teachText({ problem }), /^Learned/);
assert.match(teachText({ settings: {} }), /^Learned/);

const live = { scan: { signature: 3170, matches: [] }, you: { uec: 5 } };
const { info, sample } = withSampleScan(live);
assert.equal(info.scan.signature, 3170);
assert.equal(info.you.uec, 5);
assert.ok(info.rock.mass && sample && withSampleScan(null).info.scan);
