// The Look window and the title bar arrows: stepping round a list, and staying on the screen.
import assert from "node:assert/strict";
globalThis.window = { addEventListener() {} };
globalThis.location = { search: "", pathname: "/", href: "http://x/", protocol: "http:", host: "x" };
globalThis.localStorage = { getItem: () => null, setItem() {}, removeItem() {} };
globalThis.history = { replaceState() {} };
const { stepFrom } = await import("../../src/web/look.js");
const { insideScreen } = await import("../../src/web/look-window.js");
assert.deepEqual([stepFrom(["a", "b", "c"], "a", 1), stepFrom(["a", "b", "c"], "c", 1), stepFrom(["a", "b", "c"], "a", -1)], ["b", "a", "c"]);
assert.deepEqual(insideScreen(-50, 900, 268, 180, 1280, 720), [8, 532]);
assert.deepEqual(insideScreen(100, 100, 268, 180, 1280, 720), [100, 100]);
assert.deepEqual(insideScreen(100, 100, 500, 180, 375, 720), [8, 100]);

// The tour: its steps, the lit area and the card beside it
const { placeCard, tourSteps, union } = await import("../../src/web/tour-logic.js");
const desk = tourSteps(false), phone = tourSteps(true);
assert.deepEqual([...new Set(desk.map(step => step.view))], ["home", "buttons", "info", "overlay", "settings"]);
assert.ok(phone.length < desk.length && !phone.some(step => step.targets.includes("#edit_start")));
assert.deepEqual(desk.filter(step => step.tryIt).map(step => step.targets), [["#settings_look"]]);  // nothing else can be pressed
const bounds = { left: 0, top: 50, right: 1000, bottom: 700 };
assert.deepEqual(union([{ left: 100, top: 60, right: 200, bottom: 90 }, { left: 300, top: 70, right: 400, bottom: 2000 }], bounds, 8), { left: 92, top: 52, right: 408, bottom: 700 });
assert.equal(union([], bounds, 8), null);
assert.equal(union([{ left: 0, top: 800, right: 50, bottom: 900 }], bounds, 8), null);
const card = { width: 400, height: 160 }, size = { width: 1000, height: 700 };
assert.deepEqual(placeCard({ left: 0, top: 0, right: 100, bottom: 40 }, card, size), { left: 14, top: 54 });  // below
assert.deepEqual(placeCard({ left: 400, top: 500, right: 600, bottom: 690 }, card, size), { left: 300, top: 326 });  // above
assert.deepEqual(placeCard({ left: 10, top: 60, right: 500, bottom: 690 }, card, size), { left: 514, top: 295 });  // beside
assert.deepEqual(placeCard({ left: 0, top: 50, right: 1000, bottom: 700 }, card, size), { left: 300, top: 512 });  // no room: inside
console.log("look ok");
