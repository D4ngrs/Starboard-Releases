// Run by tests/test_snap_js.py: the star map's drawing and words (src/web/map-logic.js).
import assert from "node:assert/strict";
import { MAP_PARTS, MapData, SAMPLE_WHERE, atlas, distance, mapSvg, mapTile, moved, placeList, placeNames, placeRows, projection, shownPlaces, whereText, zoomed } from "../../src/web/map-logic.js";

const G = 1e9, place = (id, name, kind, parent, x, y, system = "stanton") => ({ id, name, kind, parent, system, at: [x * G, y * G, 0] });
const PLACES = [place("stanton", "Stanton", "star", null, 0, 0), place("hurston", "Hurston", "planet", "stanton", 10, 0), place("microtech", "microTech", "planet", "stanton", 0, 40),
	place("arial", "Arial", "moon", "hurston", 10.1, 0), place("lorville", "Lorville", "city", "hurston", 10, 0), place("everus-harbor", "Everus Harbor", "station", "hurston", 10, 0),
	place("port-tressler", "Port Tressler", "station", "microtech", 0, 40), place("grim-hex", "Grim HEX", "station", "arial", 10.1, 0),
	place("hur-l1", "HUR-L1 Green Glade Station", "station", "stanton", 9, 0), place("stanton-pyro-gateway", "Pyro Gateway", "gateway", "stanton", -30, -30),
	place("pyro", "Pyro", "star", null, 0, 0, "pyro"), place("bloom", "Bloom", "planet", "pyro", 5, 5, "pyro")];
const book = atlas(PLACES), ids = places => places.map(one => one.id);
const OPTIONS = { orbits: true, gateways: true, stations: false, names: true };
const at = (place, more = {}) => ({ system: "stanton", place, name: book.byId.get(place).name, here: true, since: 1000, jump: null, ...more });
const jump = (more = {}) => ({ from: "everus-harbor", to: "port-tressler", name: "Port Tressler", left: 10 * G, eta_s: 42.9, on: true, done: 0.75, ...more });

// What stands for what
assert.equal(book.anchor("grim-hex").id, "hurston");
assert.equal(book.anchor("hur-l1").id, "hur-l1");
assert.equal(book.anchor("nowhere"), null);
assert.deepEqual(ids(shownPlaces(book, "stanton", OPTIONS)), ["hurston", "microtech", "stanton-pyro-gateway"]);
assert.deepEqual(ids(shownPlaces(book, "stanton", {}, ["hur-l1", "lorville", null])), ["hurston", "microtech", "hur-l1"]);  // where you are always shows

// Words
assert.deepEqual(whereText(null, book, 0).title, "Position not known yet");
assert.deepEqual(whereText({ system: "pyro", place: null, jump: null }, book, 0), { title: "Pyro", note: "Place not known yet" });
assert.deepEqual(whereText(at("lorville"), book, 1000), { title: "Lorville", note: "Hurston, Stanton" });
assert.deepEqual(whereText(at("hurston"), book, 1000), { title: "Hurston", note: "Stanton" });
assert.deepEqual(whereText(at("hurston", { name: "HDMS-Edmond" }), book, 1000), { title: "HDMS-Edmond", note: "Hurston, Stanton" });
assert.deepEqual(whereText(at("grim-hex"), book, 1000), { title: "Grim HEX", note: "Arial, Hurston, Stanton" });
assert.deepEqual(whereText(at("everus-harbor", { here: false }), book, 1240), { title: "Near Hurston", note: "Last at Everus Harbor, 4 min ago" });
assert.deepEqual(whereText(at("hurston", { here: false }), book, 1010), { title: "Near Hurston", note: "Last known just now" });
assert.deepEqual(whereText(at("everus-harbor", { jump: jump() }), book, 0), { title: "To Port Tressler", note: `${distance(10 * G)} left · 0:42` });
assert.equal(whereText(at("everus-harbor", { jump: jump({ on: false }) }), book, 0).note, `Jump ended early, ${distance(10 * G)} left`);
assert.equal(whereText(at("everus-harbor", { jump: jump({ to: null, name: null, left: null, eta_s: null }) }), book, 0).title, "Quantum travel");
const tenth = (1.5).toLocaleString()[1];
assert.deepEqual([distance(31.94 * G), distance(4.2e6), distance(900)], [`31${tenth}9 Gm`, "4 Mm", "1 km"]);

// Directions stay real, further out is further out
const shown = shownPlaces(book, "stanton", OPTIONS), { at: spot, centre } = projection(shown, { width: 400, height: 300, edge: 30 });
assert.deepEqual(centre, [200, 150]);
const [hx, hy] = spot(book.byId.get("hurston")), [mx, my] = spot(book.byId.get("microtech"));
assert.ok(hx > 200 && hy === 150 && mx === 200 && my < 150 && 150 - my > hx - 200);
for (const one of shown) { const [x, y] = spot(one); assert.ok(x >= 0 && x <= 400 && y >= 0 && y <= 300); }

// The drawing
const draw = more => mapSvg({ width: 400, height: 300, atlas: book, system: "stanton", where: at("everus-harbor"), options: OPTIONS, buttons: true, ...more });
assert.ok(!/NaN|undefined|null/.test(draw() + draw({ where: null }) + draw({ where: at("everus-harbor", { jump: jump({ from: null }) }) }) + draw({ where: at("everus-harbor", { jump: jump({ to: null }) }) })));
assert.ok(draw().includes('class="map-you"') && draw({ where: at("everus-harbor", { here: false }) }).includes('class="map-you old"'));
const jumping = draw({ where: at("everus-harbor", { jump: jump() }) });
assert.ok(jumping.includes("map-done") && jumping.includes("map-now") && jumping.includes("map-target") && !jumping.includes("map-you"));
// A jump to somewhere that isn't on the map: the last known place stays marked and named.
const offMap = at("everus-harbor", { here: false, jump: jump({ to: null, name: "QV Breaker Station BRK-320", on: false }) });
assert.ok(draw({ where: offMap }).includes('class="map-you old"') && !draw({ where: offMap }).includes("map-target"));
assert.deepEqual(whereText(offMap, book, 0), { title: "On the way to QV Breaker Station BRK-320", note: `Jump ended early, ${distance(10 * G)} left. Last at Everus Harbor` });
assert.ok(!draw({ system: "pyro" }).includes("map-you") && draw({ system: "pyro" }).includes('data-id="bloom"'));  // you aren't there
assert.ok(!draw({ options: { ...OPTIONS, orbits: false } }).includes("map-orbit") && !draw({ options: { ...OPTIONS, gateways: false } }).includes("gateway"));
const route = [["hurston", "port-tressler", "lorville"], ["bloom", "bloom"]];
assert.ok(!draw({ route }).includes("map-route") && draw({ route, options: { ...OPTIONS, route: true } }).match(/map-route/g).length === 1);
assert.ok(draw({ selected: "lorville" }).includes('map-place on" role="button" tabindex="0" data-id="hurston"') && draw({ selected: "hur-l1" }).includes(">HUR-L1<"));

// Names cover neither each other nor dots; without room they stay away, but not the one picked
const near = [{ id: "a", text: "Hurston", x: 100, y: 100, r: 8 }, { id: "b", text: "HUR-L1", x: 112, y: 100, r: 5 }, { id: "c", text: "HUR-L2", x: 118, y: 104, r: 5 }];
const boxes = placeNames(near, { width: 300, height: 200, size: 13 }).map(({ text, x, y }) => [x - text.length * 3.64, y - 11.4, x + text.length * 3.64, y + 2.8]);
for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) assert.ok(a[2] <= b[0] + 0.1 || b[2] <= a[0] + 0.1 || a[3] <= b[1] + 0.1 || b[3] <= a[1] + 0.1);
assert.equal(placeNames(near, { width: 20, height: 20, size: 13 }).length, 0);
assert.deepEqual([60, 300].map(width => placeNames([{ id: "g", text: "Terra Gateway", brief: "Terra", x: 30, y: 30, r: 5 }], { width, height: 60, size: 13 })[0].text), ["Terra", "Terra Gateway"]);
assert.equal(placeNames([{ ...near[0], must: true }], { width: 20, height: 20, size: 13 }).length, 1);

// What the page tells
const rows = (id, where) => Object.fromEntries(placeRows(id, book, where).map(row => [row.label, row.text || row.system || ids(row.places)]));
assert.deepEqual(rows("hurston", at("lorville")), { "You are here": "Lorville", "Landing zone": ["lorville"], Station: ["everus-harbor"], "In orbit": ["arial"] });
assert.equal(rows("microtech", at("hurston"))["From you"], distance(Math.hypot(10, 40) * G));
assert.equal(rows("microtech", at("hurston", { jump: jump() }))["Your jump"], distance(10 * G) + " left");
assert.equal(rows("hurston", at("hurston", { jump: jump() }))["You left from"], "Everus Harbor");
assert.deepEqual(rows("stanton-pyro-gateway", null), { "Leads to": "pyro" });
assert.deepEqual(rows("grim-hex", null), { "Belongs to": ["arial"] });
assert.ok(!("From you" in rows("bloom", at("hurston"))));
assert.deepEqual(placeList(book, "stanton").map(([heading, places]) => [heading, ids(places)]), [["Planets", ["hurston", "microtech"]], ["Gateways", ["stanton-pyro-gateway"]], ["Stations", ["hur-l1"]]]);

// Zoom keeps what is under the pointer; at full view nothing moves
const whole = { zoom: 1, x: 0, y: 0 }, twice = zoomed(whole, 2, [50, 20]);
assert.deepEqual(twice, { zoom: 2, x: 50, y: 20 });
assert.deepEqual(zoomed(twice, 0.1), whole);
assert.equal(zoomed(whole, 100).zoom, 6);
assert.deepEqual(moved(whole, 30, 30), whole);
assert.deepEqual(moved(twice, 10, -10), { zoom: 2, x: 40, y: 30 });
assert.equal(moved(twice, -9999, 0, 100).x, 200);

// The tile, in any shape
const show = Object.fromEntries(MAP_PARTS.map(part => [part.key, part.on]));
for (const [width, height] of [[250, 178], [106, 106], [600, 100], [900, 500], [106, 400]]) {
	const html = mapTile({ width, height, data: { book }, where: SAMPLE_WHERE, show, now: 0 }), [, w, h] = html.match(/<svg class="map-svg" width="(\d+)" height="(\d+)"/).map(Number);
	assert.ok(w <= width && h <= height && w > 40 && h > 40 && !/NaN/.test(html), `${width} x ${height}`);
	assert.equal(html.includes("beside"), width > height * 1.9);
}
assert.ok(!mapTile({ width: 250, height: 178, data: { book }, where: SAMPLE_WHERE, show: { ...show, text: false }, now: 0 }).includes("map-said"));
assert.equal(mapTile({ width: 250, height: 178, data: { book: atlas([]) }, where: null, show, now: 0 }), null);

// Everything shown: the planets fill the tile, a gateway far outside doesn't make them small, and all stays inside
{
	const far = atlas([...PLACES, place("stanton-nyx-gateway", "Nyx Gateway", "gateway", "stanton", -300, 40), place("stanton-terra-gateway", "Terra Gateway", "gateway", "stanton", 200, -250)]), all = { text: true, names: true, orbits: true, gateways: true };
	for (const [width, height] of [[271, 271], [250, 178], [178, 178], [600, 400], [400, 178]]) {
		const html = mapTile({ width, height, data: { book: far }, where: SAMPLE_WHERE, show: all, now: 0 }), [, w, h] = html.match(/<svg class="map-svg" width="(\d+)" height="(\d+)"/).map(Number);
		const orbit = Math.max(...[...html.matchAll(/map-orbit" cx="[\d.]+" cy="[\d.]+" r="([\d.]+)"/g)].map(found => Number(found[1])));
		assert.ok(orbit > Math.min(w, h) / 2 - 17, `${width} x ${height}: orbit ${orbit} of ${w} x ${h}`);
		for (const [, x, y] of html.matchAll(/map-dot[^>]*?(?:cx="|d="M)(-?[\d.]+)(?:" cy="| )(-?[\d.]+)/g)) assert.ok(x > 5 && y > 1 && x < w - 5 && y < h - 5, `${width} x ${height}: dot at ${x} ${y}`);
	}
}

// Loaded once; asked again while the server is still reading
let clock = 0, asked = 0, answer = { places: [], reading: true, error: null };
const data = new MapData(async () => { asked++; if (!answer) throw new Error("gone"); return answer; }, () => clock);
await data.want();
assert.ok(data.reading && asked === 1);
await data.want();
assert.equal(asked, 1);
clock = 4000; answer = null;
await data.want();
assert.ok(data.failed && asked === 2);
clock = 8000; answer = { places: PLACES, reading: false, error: null };
await data.want();
assert.ok(!data.failed && data.book.places.length === PLACES.length);
clock = 99999;
await data.want();
assert.equal(asked, 3);
console.log("map ok");
