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
const { NEWS, NEW_TILES, newFirst, firstLook, newsSteps, placeCard, tourDue, tourSteps, union } = await import("../../src/web/tour-logic.js");
const desk = tourSteps(false), phone = tourSteps(true);
assert.deepEqual([...new Set(desk.map(step => step.view))], ["home", "info", "overlay", "map", "history", "settings", "help"]);
assert.ok(phone.length < desk.length && !phone.some(step => step.targets.includes("#edit_start")));
assert.deepEqual(desk.filter(step => step.tryIt).map(step => step.targets), [["#settings_look"]]);  // nothing else can be pressed
// The short tour after an update with big changes; edit mode only on Info
const news = newsSteps(false);
assert.deepEqual(news.slice(1, -1).map(step => step.title), ["Destroyed ships", "Blueprints", "Salvage page", "Tablet and phone"]);
assert.deepEqual(newsSteps(true).map(step => step.view), ["home", "history", "history", "buttons", "help"]);
assert.ok([...desk, ...news].every(step => !step.edit || step.view === "info" && step.desktop));
for (const steps of [desk, phone]) assert.deepEqual(steps.filter(step => step.open).map(step => step.title), ["History", "Blueprints"]);
for (const steps of [desk, phone]) assert.ok(steps.some(step => step.targets.includes("#settings_keys")));
assert.ok(desk.some(step => step.title === "Custom tiles"));
assert.deepEqual(newFirst(["speed", ...NEW_TILES.info, "fuel"], "info"), [...NEW_TILES.info, "speed", "fuel"]);
const { TILES } = await import("../../src/web/tiles.js"), { OVERLAY_TILES } = await import("../../src/web/overlay-tiles.js");
assert.ok(NEW_TILES.info.every(id => TILES[id]) && NEW_TILES.overlay.every(id => OVERLAY_TILES[id]));
assert.equal(tourDue(null, true), "full");   // the first start
assert.equal(tourDue(null, false), null);    // never set up here, such as a tablet
assert.equal(tourDue("1", false), "news");   // had the tour of an older version
assert.equal(tourDue("0.5", true), "news");
assert.equal(tourDue(NEWS, false), null);
// The first look at a page: three pages have one, with the user's own keys
assert.deepEqual(["home", "buttons", "info", "overlay", "map", "history", "settings", "help"].filter(view => firstLook(view, false)), ["overlay", "map", "history"]);
const overlayLook = (phone, keys) => firstLook("overlay", phone, keys).text.join(" ");
assert.match(overlayLook(false, { toggle: "F8", edit: "" }), /playing, F8 hides and shows the overlay\.$/);
assert.doesNotMatch(overlayLook(false, {}) + overlayLook(true, { toggle: "F9", edit: "F10" }), /playing|undefined/);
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
