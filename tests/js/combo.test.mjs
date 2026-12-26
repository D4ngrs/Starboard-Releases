// Run by tests/test_snap_js.py with Node.
import assert from "node:assert/strict";
import { arrange, comboParts, coveredBy, extent, fill, gripOf, moveInner, put, resizeInner, resizeShell, settle, shrinkBack, takeOut, tilesOf, toShell, unitSize } from "../../src/web/combo.js";

const small = { w: 5, h: 5 }, wide = { w: 11, h: 5 }, labels = { food: "Food", water: "Water", location: "Location", heart_big: "Heart rate (big)" };
const labelOf = tile => labels[tile] || tile, at = tiles => tiles.map(t => [t.x, t.y, t.w, t.h]), names = widget => widget.tiles.map(t => t.tile);
const tidy = widget => {  // inside the shell, whole cells, nothing over another
	for (const [i, a] of widget.tiles.entries()) {
		assert.ok([a.x, a.y, a.w, a.h].every(Number.isInteger) && a.x >= 0 && a.y >= 0 && a.w >= 2 && a.h >= 2 && a.x + a.w <= widget.colspan && a.y + a.h <= widget.rowspan, JSON.stringify(widget));
		for (const b of widget.tiles.slice(i + 1)) assert.ok(a.x >= b.x + b.w || b.x >= a.x + a.w || a.y >= b.y + b.h || b.y >= a.y + a.h, JSON.stringify(widget));
	}
};
assert.deepEqual([1, 2, 3, 5, 6, 17].map(unitSize), [2, 2, 5, 5, 8, 17]);

// Filling a shell: its shape decides.
assert.deepEqual(at(arrange([small, small], 12, 5)), [[0, 0, 6, 5], [6, 0, 6, 5]]);
assert.deepEqual(at(arrange([small, small], 5, 12)), [[0, 0, 5, 6], [0, 6, 5, 6]]);
assert.equal(arrange([small, small, small, small, small], 3, 3), null);

// An empty custom tile takes tiles at their own size, where they are dropped; its name follows.
const custom = { id: "c", kind: "info", tile: "combo", tiles: [], label: "Custom tile", colspan: 11, rowspan: 5 };
assert.equal(put(custom, { tile: "food", parts: { text: false }, ...small }, labelOf, { at: { x: 6, y: 0 } }), null);
assert.deepEqual(custom.tiles, [{ tile: "food", parts: { text: false }, x: 6, y: 0, w: 5, h: 5, was: small }]);
put(custom, { tile: "water", ...small }, labelOf);
assert.deepEqual([custom.label, at(custom.tiles)], ["Food + Water", [[6, 0, 5, 5], [0, 0, 5, 5]]]);
// Full: it grows where the page has room, else the new one or all of them get smaller.
const grown = structuredClone(custom), tight = structuredClone(custom);
put(grown, { tile: "location", ...wide }, labelOf, { room: (cols, rows) => rows <= 11 && cols <= 11 ? { x: 0, y: 0 } : null });
assert.deepEqual([grown.colspan, grown.rowspan, at(grown.tiles)[2]], [11, 11, [0, 6, 11, 5]]);
put(tight, { tile: "location", ...wide }, labelOf);
assert.deepEqual([tight.colspan, tight.rowspan, tight.tiles.length], [11, 5, 3]);
const leftward = structuredClone(custom);  // room only to its left
put(leftward, { tile: "heart_big", ...small }, labelOf, { room: (cols, rows) => rows === 5 ? { x: cols - 11, y: 0 } : null });
assert.deepEqual([leftward.colspan, at(leftward.tiles)], [17, [[12, 0, 5, 5], [6, 0, 5, 5], [0, 0, 5, 5]]]);
tidy(grown); tidy(tight); tidy(leftward);
assert.match(put({ ...custom, colspan: 2, rowspan: 2, tiles: [{ tile: "food", x: 0, y: 0, w: 2, h: 2 }] }, { tile: "water", ...small }, labelOf), /larger/);
const full = { ...custom, colspan: 35, rowspan: 35, tiles: [] };
for (let i = 0; i < 8; i++) assert.equal(put(full, { tile: "food", ...small }, labelOf), null);
assert.match(put(full, { tile: "food", ...small }, labelOf), /At most 8/);
tidy(full);

// An ordinary tile becomes a shell that looks the same, and gives its tiles back with their settings.
const food = { id: "f", kind: "info", tile: "food", label: "Food", col: 2, row: 2, colspan: 5, rowspan: 5, parts: { text: false } };
toShell(food, labelOf);
assert.deepEqual(food, { id: "f", kind: "info", tile: "combo", label: "Food", col: 2, row: 2, colspan: 5, rowspan: 5, merged: true, own: { colspan: 5, rowspan: 5 }, tiles: [{ tile: "food", parts: { text: false }, x: 0, y: 0, w: 5, h: 5, was: small }] });
assert.deepEqual(comboParts(food).map(part => [part.id, part.colspan]), [["f/0", 5]]);
food.label = "Mine";
assert.equal(takeOut(food, 0, labelOf).parts.text, false);
assert.deepEqual([food.tiles, food.label], [[], "Mine"]);
assert.equal(tilesOf({ tile: "heart_big", colspan: 5, rowspan: 5 })[0].w, 5);

// Separating undoes combining: whichever is taken out, the other is an ordinary tile of its size from before.
const roomy = () => true, everywhere = { room: () => ({ x: 0, y: 0 }) };
const og = () => ({ id: "o", kind: "info", tile: "food", label: "Food", col: 2, row: 2, colspan: 5, rowspan: 5, parts: { text: false } });
let merged = og();
toShell(merged, labelOf);
put(merged, { tile: "location", ...wide }, labelOf, everywhere);
assert.ok(merged.colspan > 5 || merged.rowspan > 5);
const second = structuredClone(merged);
takeOut(merged, 1, labelOf);
shrinkBack(merged, labelOf, roomy);
assert.deepEqual(merged, og());
takeOut(second, 0, labelOf);
shrinkBack(second, labelOf, roomy);
assert.deepEqual([second.tile, second.label, second.colspan, second.rowspan, second.tiles, second.own], ["location", "Location", 11, 5, undefined, undefined]);
// The same when there was no room to grow and both were drawn smaller.
merged = { ...og(), tile: "location", label: "Location", colspan: 11 };
toShell(merged, labelOf);
put(merged, { tile: "food", ...small }, labelOf);
assert.ok(merged.tiles[0].w < 11);
takeOut(merged, 1, labelOf);
shrinkBack(merged, labelOf, roomy);
assert.deepEqual([merged.tile, merged.col, merged.colspan, merged.rowspan], ["location", 2, 11, 5]);
// An own custom tile stays one, but gives back what it grew, also on its left; sized by hand, it stays as it is.
const mine = { id: "m", kind: "info", tile: "combo", tiles: [], label: "Custom tile", col: 14, row: 2, colspan: 5, rowspan: 5 };
put(mine, { tile: "food", ...small }, labelOf);
put(mine, { tile: "water", ...small }, labelOf, { room: cols => { mine.col -= cols - 5; return { x: cols - 5, y: 0 }; } });
assert.deepEqual([mine.col, mine.colspan], [8, 11]);
const byHand = structuredClone(mine);
delete byHand.own;
takeOut(mine, 1, labelOf);
shrinkBack(mine, labelOf, roomy);
assert.deepEqual([mine.tile, mine.col, mine.colspan, at(mine.tiles)], ["combo", 14, 5, [[0, 0, 5, 5]]]);
takeOut(byHand, 1, labelOf);
shrinkBack(byHand, labelOf, roomy);
assert.equal(byHand.colspan, 11);

// Moving inside: free places, swapping, never over another or out of the shell.
const two = [{ tile: "food", x: 0, y: 0, w: 5, h: 5 }, { tile: "water", x: 5, y: 0, w: 5, h: 5 }], uneven = [two[0], { tile: "location", x: 5, y: 0, w: 9, h: 5 }];
assert.deepEqual(at(moveInner(two, 1, 50, 50, 16, 11)), [[0, 0, 5, 5], [11, 6, 5, 5]]);
assert.deepEqual(at(moveInner(two, 0, 5, 1, 10, 5)), [[5, 0, 5, 5], [0, 0, 5, 5]]);
assert.deepEqual(at(moveInner(uneven, 0, 8, 0, 14, 5)), [[9, 0, 5, 5], [0, 0, 9, 5]]);
assert.equal(moveInner(two, 0, 2, 0, 10, 5), null);
// Sizing inside: up to its neighbour and the edge.
assert.deepEqual(at(resizeInner(two, 0, 20, 20, 16, 11))[0], [0, 0, 5, 11]);
assert.deepEqual(at(resizeInner(two, 1, 20, 3, 16, 11))[1], [5, 0, 11, 3]);
assert.deepEqual(at(resizeInner(two, 1, 0, 0, 16, 11))[1], [5, 0, 2, 2]);
assert.deepEqual(extent(two), { w: 10, h: 5 });

// A large tile goes into one with little room around it: the shell grows as far as it can, the tile takes what there is.
const little = { id: "l", kind: "info", tile: "contract", label: "contract", col: 1, row: 1, colspan: 17, rowspan: 5 };
toShell(little, id => id);
assert.equal(put(little, { tile: "activity", w: 17, h: 11 }, id => id, { room: (cols, rows) => cols <= 17 && rows <= 14 ? { x: 0, y: 0 } : null }), null);
assert.deepEqual([little.colspan, little.rowspan, at(little.tiles), little.tiles[1].was], [17, 14, [[0, 0, 17, 5], [0, 6, 12, 8]], { w: 17, h: 11 }]);

// The shell leads: tiles that fill it are sized with it, both ways, without overlapping and never too small.
const own = [{ tile: "activity", x: 0, y: 5, w: 17, h: 15 }, { tile: "contract", x: 0, y: 0, w: 17, h: 5 }], big = { w: 17, h: 20 };
assert.deepEqual(at(resizeShell(own, big, { w: 11, h: 20 })), [[0, 5, 11, 15], [0, 0, 11, 5]]);
assert.deepEqual(at(resizeShell(own, big, { w: 17, h: 11 })), [[0, 3, 17, 8], [0, 0, 17, 3]]);
assert.deepEqual(at(resizeShell(own, big, { w: 34, h: 40 })), [[0, 10, 34, 30], [0, 0, 34, 10]]);
assert.equal(resizeShell(own, big, { w: 17, h: 3 }), null);
assert.deepEqual(resizeShell([], big, { w: 2, h: 2 }), []);

// With free space the edge pushes the tiles, and they push each other; only without any they get smaller (the user's example).
const loose = [{ x: 0, y: 0, w: 17, h: 5 }, { x: 0, y: 12, w: 17, h: 5 }], shell = { w: 17, h: 17 };
assert.deepEqual(at(resizeShell(loose, shell, { w: 17, h: 14 })), [[0, 0, 17, 5], [0, 9, 17, 5]]);
assert.deepEqual(at(resizeShell(loose, shell, { w: 14, h: 11 })), [[0, 0, 14, 5], [0, 6, 14, 5]]);
assert.deepEqual(at(resizeShell(loose, shell, { w: 17, h: 8 })), [[0, 0, 17, 4], [0, 4, 17, 4]]);
assert.deepEqual(at(resizeShell([{ x: 3, y: 0, w: 5, h: 5 }, { x: 10, y: 0, w: 5, h: 5 }], shell, { w: 11, h: 17 })), [[1, 0, 5, 5], [6, 0, 5, 5]]);
// Only the line that has no space gets smaller: not the small tile below it.
assert.deepEqual(at(resizeShell([{ x: 0, y: 0, w: 8, h: 5 }, { x: 8, y: 0, w: 9, h: 5 }, { x: 2, y: 6, w: 5, h: 5 }], shell, { w: 11, h: 17 })), [[0, 0, 5, 5], [5, 0, 6, 5], [2, 6, 5, 5]]);
// Larger: free space grows, a tile at the far edge stays at it, one from edge to edge still reaches both.
assert.deepEqual(at(resizeShell(loose, shell, { w: 20, h: 23 })), [[0, 0, 20, 5], [0, 18, 20, 5]]);
assert.deepEqual(at(resizeShell([{ x: 2, y: 3, w: 5, h: 5 }], shell, { w: 23, h: 23 })), [[2, 3, 5, 5]]);

// Whatever the shell's size, nothing overlaps, leaves it, grows when it gets smaller, or shrinks when it gets larger.
let dice = 11;
const roll = n => (dice = dice * 16807 % 2147483647) % n, clear = (a, b) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
for (let round = 0; round < 3000; round++) {
	const size = { w: 5 + roll(25), h: 5 + roll(25) }, tiles = [];
	for (let tries = 0; tries < 25 && tiles.length < 8; tries++) {
		const w = 2 + roll(size.w - 2), h = 2 + roll(size.h - 2), tile = { x: roll(size.w - w + 1), y: roll(size.h - h + 1), w, h };
		if (tiles.every(other => clear(tile, other))) tiles.push(tile);
	}
	const to = { w: 2 + roll(38), h: 2 + roll(38) }, next = resizeShell(tiles, size, to);
	assert.deepEqual(resizeShell(tiles, size, size), tiles);
	if (!next) {
		assert.ok(to.w < size.w || to.h < size.h);
		continue;
	}
	assert.ok(next.every((a, i) => a.x >= 0 && a.y >= 0 && a.w >= 2 && a.h >= 2 && a.x + a.w <= to.w && a.y + a.h <= to.h && next.every((b, j) => j <= i || clear(a, b))));
	assert.ok(next.every((a, i) => to.w >= size.w ? a.w >= tiles[i].w : a.w <= tiles[i].w));
	if (to.w >= size.w) assert.ok(next.every((a, i) => to.h >= size.h ? a.h >= tiles[i].h : a.h <= tiles[i].h));
}

// A phone cuts a wide shell to its width: the tiles share it then; one that fits is left alone.
const cut = { ...custom, colspan: 17, rowspan: 5, tiles: [{ tile: "location", x: 0, y: 0, w: 17, h: 5 }, { tile: "food", x: 18, y: 0, w: 5, h: 5 }] }, before = structuredClone(cut.tiles);
settle(cut, tile => tile === "food" ? small : wide);
tidy(cut);
assert.notDeepEqual(cut.tiles, before);
const same = structuredClone(cut);
settle(cut, () => small);
assert.deepEqual(cut, same);

// A leftover shell of the first version (the user's Fuel tile) is an ordinary tile again; a custom tile of today stays one.
const stuck = { id: "s", kind: "info", tile: "combo", label: "Fuel", colspan: 14, rowspan: 5, own: { colspan: 14, rowspan: 5 }, tiles: [{ tile: "fuel", parts: { text: false }, x: 0, y: 0, w: 14, h: 5 }] };
settle(stuck, () => small);
assert.deepEqual(stuck, { id: "s", kind: "info", tile: "fuel", label: "Fuel", colspan: 14, rowspan: 5, parts: { text: false } });
const kept1 = { ...custom, colspan: 5, tiles: [] };
put(kept1, { tile: "food", ...small }, labelOf);
settle(kept1, () => small);
assert.equal(kept1.tile, "combo");

// A tile in the shell's corner is sized by its own top left corner, and its bottom right one stays.
{
	const two = [{ tile: "contract", x: 0, y: 0, w: 11, h: 5 }, { tile: "activity", x: 0, y: 6, w: 11, h: 11 }];
	assert.deepEqual(two.map(tile => gripOf(tile, 11, 17)), ["se", "nw"]);
	assert.equal(gripOf({ x: 0, y: 6, w: 6, h: 11 }, 11, 17), "se");
	assert.deepEqual(at(resizeInner(two, 1, 8, 9, 11, 17, "nw"))[1], [3, 8, 8, 9]);
	assert.deepEqual(at(resizeInner(two, 1, 11, 20, 11, 17, "nw"))[1], [0, 5, 11, 12]);  // as far as the other one
}

// The tile a dragged one is over: under the pointer, or covered by the dragged one wherever that was grabbed.
{
	const spot = (item, x, y, w, h, now = {}) => ({ item, home: { x, y, w, h }, now: { x, y, w, h, ...now } });
	const contract = spot("contract", 2, 2, 11, 5), far = spot("far", 14, 2, 11, 5, { y: 20 }), tall = { x: 2.4, y: 1.8, w: 11, h: 11 };
	assert.equal(coveredBy({ x: 8, y: 11 }, tall, [contract, far]), "contract");  // held low, the pointer is on nothing
	assert.equal(coveredBy({ x: 15, y: 3 }, tall, [contract, far]), "far");  // the pointer decides
	assert.equal(coveredBy({ x: 15, y: 21 }, { ...tall, x: 40 }, [contract, far]), "far");  // where it stands now
	assert.equal(coveredBy({ x: 2, y: 9 }, { ...tall, y: 5 }, [contract, far]), null);  // only touching it
	assert.equal(coveredBy({ x: 1, y: 1 }, tall, []), null);
}

// Whatever is done to it, it stays tidy.
let seed = 7;
const any = n => (seed = seed * 16807 % 2147483647) % n;
const wild = { ...custom, col: 200, row: 200, colspan: 17, rowspan: 11, tiles: [] };
for (let step = 0; step < 4000; step++) {
	const i = wild.tiles.length && any(wild.tiles.length), kind = any(12);
	if (kind < 2) put(wild, { tile: "food", w: 2 + any(12), h: 2 + any(9) }, labelOf, { room: (c, r) => c <= 23 && r <= 17 ? any(2) ? { x: 0, y: 0 } : { x: c - wild.colspan, y: r - wild.rowspan } : null, at: any(2) ? { x: any(20), y: any(20) } : null });
	else if (!wild.tiles.length) continue;
	else if (kind === 2) {
		takeOut(wild, i, labelOf);
		if (any(2)) shrinkBack(wild, labelOf, roomy);
	}
	else if (kind === 3) fill(wild, () => small);
	else if (kind < 8) wild.tiles = moveInner(wild.tiles, i, any(26) - 3, any(20) - 3, wild.colspan, wild.rowspan) || wild.tiles;
	else wild.tiles = resizeInner(wild.tiles, i, any(20), any(20), wild.colspan, wild.rowspan, any(2) ? "nw" : "se");
	tidy(wild);
}
assert.ok(names(wild).length <= 8);
console.log("combo ok");

// A tile's own settings go into the shell with it.
{
	const widget = { kind: "info", tile: "activity", label: "Activity", col: 2, row: 2, colspan: 17, rowspan: 11, activity: { period: "week" } };
	toShell(widget, id => id);
	assert.deepEqual([widget.activity, tilesOf(widget)[0].activity], [undefined, { period: "week" }]);
}
